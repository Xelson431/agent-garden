/**
 * OpenCode adapter — read-only observer of the local OpenCode background service.
 *
 * Works with a stock OpenCode install (tested against OpenCode 2.6.x v2 HTTP API):
 *   ~/.local/state/opencode/service.json  -> { url, password }
 *   GET  /api/info
 *   GET  /api/session?limit=80&order=desc
 *   GET  /api/session/active
 *   GET  /api/session/{id}/message?limit=8
 *   GET  /api/permission/request
 *
 * Nothing is ever written to OpenCode and no configuration changes are required.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RawAgentSession, SourceSnapshot } from '../shared/types';
import type { AdapterContext, AdapterDetection, AgentSourceAdapter, ProjectCandidate } from './types';
import { isWithinRoot } from './fsutil';

const SOURCE_ID = 'opencode';
const LABEL = 'OpenCode';

interface ServiceInfo {
  url: string;
  password: string;
}

export function discoverOpenCodeService(): ServiceInfo | null {
  const envUrl = process.env.AGENT_GARDEN_OPENCODE_URL || process.env.OPENCODE_URL;
  const envPass = process.env.AGENT_GARDEN_OPENCODE_PASSWORD || process.env.OPENCODE_PASSWORD;
  if (envUrl && envPass) return { url: envUrl.replace(/\/+$/, ''), password: envPass };

  const stateHome = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  const candidates = [
    path.join(stateHome, 'opencode', 'service.json'),
    path.join(os.homedir(), '.local', 'state', 'opencode', 'service.json'),
    path.join(os.homedir(), '.config', 'opencode', 'service.json'),
  ];
  for (const file of candidates) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
      const password = typeof raw.password === 'string' ? raw.password : '';
      if (!password) continue;
      const url = typeof raw.url === 'string' ? raw.url : typeof envUrl === 'string' ? envUrl : 'http://127.0.0.1:4096';
      return { url: url.replace(/\/+$/, ''), password };
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function authHeader(svc: ServiceInfo): Record<string, string> {
  const token = Buffer.from(`opencode:${svc.password}`, 'utf8').toString('base64');
  return { Authorization: `Basic ${token}`, Accept: 'application/json' };
}

async function getJson<T>(svc: ServiceInfo, apiPath: string, timeoutMs: number): Promise<T> {
  const res = await fetch(`${svc.url}${apiPath}`, {
    headers: authHeader(svc),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OpenCode ${apiPath} -> HTTP ${res.status}${text ? ` (${text.slice(0, 120)})` : ''}`);
  }
  return (await res.json()) as T;
}

function pathMatchesProject(dir: string | null | undefined, projectRoot: string): boolean {
  return isWithinRoot(dir, projectRoot);
}

interface OcSession {
  id: string;
  parentID?: string | null;
  agent?: string;
  title?: string;
  model?: { id?: string; providerID?: string } | null;
  cost?: number | null;
  tokens?: { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } } | null;
  outcome?: string | null;
  time?: { created?: number; updated?: number } | null;
  location?: { directory?: string } | null;
}

interface OcContentBlock {
  type: string;
  name?: string;
  state?: { status?: string; input?: Record<string, unknown> | string };
  text?: string;
}

interface OcMessage {
  type?: string;
  time?: { created?: number; completed?: number } | null;
  content?: OcContentBlock[];
}

const HINT_KEYS = ['command', 'filePath', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'target'];

function extractHint(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as Record<string, unknown>;
  for (const key of HINT_KEYS) {
    const v = obj[key];
    if (typeof v === 'string' && v.trim()) {
      return v.replace(/\s+/g, ' ').trim().slice(0, 52);
    }
  }
  return null;
}

function parseActivity(messages: OcMessage[]): {
  currentTool: string | null;
  toolStatus: RawAgentSession['toolStatus'];
  toolHint: string | null;
} {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.type !== 'assistant' || !Array.isArray(msg.content)) continue;
    for (let j = msg.content.length - 1; j >= 0; j--) {
      const block = msg.content[j];
      if (block?.type !== 'tool') continue;
      const rawStatus = String(block.state?.status ?? '');
      const status: RawAgentSession['toolStatus'] =
        rawStatus === 'running' || rawStatus === 'streaming' || rawStatus === 'error' ? rawStatus : 'completed';
      if (status === 'running' || status === 'streaming') {
        return { currentTool: block.name ?? 'tool', toolStatus: status, toolHint: extractHint(block.state?.input) };
      }
      // Latest tool already finished: the agent is thinking about its next move.
      return { currentTool: null, toolStatus: status, toolHint: null };
    }
    // Assistant message without tools: still generating or done describing something.
    return { currentTool: null, toolStatus: null, toolHint: null };
  }
  return { currentTool: null, toolStatus: null, toolHint: null };
}

function pendingPermissionSessionIds(payload: unknown): Set<string> {
  const ids = new Set<string>();
  const visit = (node: unknown, depth: number) => {
    if (!node || depth > 4 || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    const obj = node as Record<string, unknown>;
    for (const key of ['sessionID', 'sessionId', 'session_id']) {
      if (typeof obj[key] === 'string' && (obj[key] as string).startsWith('ses')) ids.add(obj[key] as string);
    }
    if (obj.session && typeof obj.session === 'object') visit(obj.session, depth + 1);
  };
  visit(payload, 0);
  return ids;
}

function totalTokens(t: OcSession['tokens']): number {
  if (!t) return 0;
  return (t.input ?? 0) + (t.output ?? 0) + (t.reasoning ?? 0) + (t.cache?.read ?? 0);
}

async function readSnapshot(ctx: AdapterContext, opts: { detectOnly?: boolean } = {}): Promise<SourceSnapshot> {
  const now = Date.now();
  const timeoutMs = ctx.timeoutMs ?? 2200;
  const base: SourceSnapshot = {
    sourceId: SOURCE_ID,
    label: LABEL,
    connected: false,
    note: null,
    sessions: [],
    capturedAt: now,
  };
  const svc = discoverOpenCodeService();
  if (!svc) {
    return { ...base, note: 'OpenCode service not found. Open it in this project, then refresh.' };
  }

  try {
    const info = await getJson<{ version?: string }>(svc, '/api/info', timeoutMs);
    if (opts.detectOnly) {
      return { ...base, connected: true, version: info?.version ?? null };
    }
    const [sessionsRes, activeRes] = await Promise.all([
      getJson<{ data?: OcSession[] }>(svc, '/api/session?limit=80&order=desc', timeoutMs),
      getJson<{ data?: Record<string, { type?: string }> }>(svc, '/api/session/active', timeoutMs),
    ]);
    const all = Array.isArray(sessionsRes?.data) ? sessionsRes.data : [];
    const activeIds = new Set(Object.keys(activeRes?.data ?? {}));

    // keep sessions that live in this project (including sub-sessions of matched roots)
    const matched = new Set<string>();
    const byId = new Map(all.map((s) => [s.id, s]));
    for (const s of all) {
      if (pathMatchesProject(s.location?.directory, ctx.projectRoot)) matched.add(s.id);
    }
    for (const s of all) {
      let cur: OcSession | undefined = s;
      let hops = 0;
      while (cur?.parentID && hops < 12) {
        if (matched.has(cur.parentID)) {
          matched.add(s.id);
          break;
        }
        cur = byId.get(cur.parentID);
        hops++;
      }
    }
    const scoped = all.filter((s) => matched.has(s.id));

    let waitingIds = new Set<string>();
    try {
      const perms = await getJson<unknown>(svc, '/api/permission/request', timeoutMs);
      waitingIds = pendingPermissionSessionIds(perms);
    } catch {
      // permissions endpoint is optional / version dependent
    }

    // pull recent messages for active sessions to know the current tool
    const activeScoped = scoped.filter((s) => activeIds.has(s.id)).slice(0, 12);
    const activity = new Map<string, ReturnType<typeof parseActivity>>();
    await Promise.all(
      activeScoped.map(async (s) => {
        try {
          const res = await getJson<{ data?: OcMessage[] }>(
            svc,
            `/api/session/${encodeURIComponent(s.id)}/message?limit=8`,
            timeoutMs,
          );
          activity.set(s.id, parseActivity(Array.isArray(res?.data) ? res.data : []));
        } catch {
          // a session might finish between polls — ignore
        }
      }),
    );

    const sessions: RawAgentSession[] = scoped.map((s) => {
      const act = activity.get(s.id);
      const active = activeIds.has(s.id);
      const waiting = waitingIds.has(s.id);
      const model = s.model?.id ? `${s.model.providerID ?? 'model'}/${s.model.id}` : null;
      return {
        id: s.id,
        parentId: s.parentID ?? null,
        title: s.title || 'Untitled session',
        agent: s.agent || 'build',
        active: active || waiting,
        waiting,
        currentTool: act?.currentTool ?? null,
        toolStatus: act?.toolStatus ?? null,
        toolHint: act?.toolHint ?? null,
        model,
        tokens: totalTokens(s.tokens),
        cost: typeof s.cost === 'number' ? s.cost : null,
        createdAt: s.time?.created ?? s.time?.updated ?? now,
        updatedAt: s.time?.updated ?? s.time?.created ?? now,
        outcome: (s.outcome as RawAgentSession['outcome']) ?? null,
        directory: s.location?.directory ?? null,
        harness: SOURCE_ID,
      };
    });

    return {
      ...base,
      connected: true,
      version: info?.version ?? null,
      note: sessions.length === 0 ? 'No sessions in this project yet.' : null,
      sessions,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ...base, note: `Cannot reach OpenCode: ${msg}` };
  }
}

/** Projects recently active in OpenCode (for the project switcher). */
async function listProjects(): Promise<ProjectCandidate[]> {
  const svc = discoverOpenCodeService();
  if (!svc) return [];
  try {
    const res = await getJson<Array<{ canonical?: string; time?: { active?: number; updated?: number } }>>(
      svc,
      '/api/project',
      2200,
    );
    const out: ProjectCandidate[] = [];
    for (const p of Array.isArray(res) ? res : []) {
      if (p?.canonical && fs.existsSync(p.canonical)) {
        out.push({ root: p.canonical, harness: SOURCE_ID, lastActive: p.time?.active ?? p.time?.updated });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export const openCodeAdapter: AgentSourceAdapter = {
  id: SOURCE_ID,
  label: LABEL,
  kind: 'live',
  async detect(ctx): Promise<AdapterDetection> {
    const snap = await readSnapshot(ctx, { detectOnly: true });
    return { available: snap.connected, version: snap.version ?? null, note: snap.note ?? null };
  },
  snapshot(ctx): Promise<SourceSnapshot> {
    return readSnapshot(ctx);
  },
  listProjects,
};
