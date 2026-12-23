/**
 * Codex CLI adapter — read-only observer of ~/.codex/sessions rollouts.
 *
 * Codex stores each session as a JSONL "rollout" under
 *   ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl
 * Lines are envelopes (session_meta, turn_context, response_item, event_msg…).
 * We tail-read recently touched rollouts and infer running tool calls / turns.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RawAgentSession, SourceSnapshot } from '../shared/types';
import type { AdapterContext, AdapterDetection, AgentSourceAdapter, ProjectCandidate } from './types';
import { clampHint, isDir, isWithinRoot, mtimeMs, parseJsonLines, readHead, readTail } from './fsutil';

const SOURCE_ID = 'codex';
const LABEL = 'Codex';
const RECENT_MS = 20 * 60 * 1000;
const MAX_RECENT_FILES = 60;
const SCAN_TTL_MS = 4000;
const MAX_CACHED_FILES = 400;
const HOT_MS = 30 * 60 * 1000;
const FULL_STAT_MS = 60_000;
const HEAD_CACHE_MAX = 600;
const STAT_BATCH = 64;

interface RolloutFile {
  file: string;
  m: number;
}

interface HeadInfo {
  m: number;
  id?: string;
  cwd?: string;
  title?: string;
  model?: string;
}

interface DirCacheEntry {
  m: number;
  files: RolloutFile[];
  subdirs: string[];
}

let filesCache: { root: string; at: number; files: RolloutFile[] } = { root: '', at: 0, files: [] };
const dirCache = new Map<string, DirCacheEntry>();
const headCache = new Map<string, HeadInfo>();
let scanInFlight: { root: string; promise: Promise<RolloutFile[]> } | null = null;
let lastFullStat = 0;

function codexHome(): string {
  return process.env.AGENT_GARDEN_CODEX_DIR || path.join(os.homedir(), '.codex');
}
function sessionsRoot(): string {
  return path.join(codexHome(), 'sessions');
}

// Per-directory cache keyed by dir mtime: unchanged dirs reuse their file list
// (no readdir/stat per rollout), new/removed files bump the dir mtime.
async function walkRollouts(dir: string, out: RolloutFile[], visited: Set<string>, depth = 0): Promise<void> {
  if (depth > 4) return;
  const m = await mtimeMs(dir);
  if (m === null) return;
  visited.add(dir);
  const hit = dirCache.get(dir);
  if (hit && hit.m === m) {
    out.push(...hit.files);
    await Promise.all(hit.subdirs.map((sub) => walkRollouts(path.join(dir, sub), out, visited, depth + 1)));
    return;
  }
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => null);
  if (!entries) return;
  const subdirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  const fileNames = entries.filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => path.join(dir, e.name));
  const files: RolloutFile[] = [];
  await Promise.all(
    fileNames.map(async (file) => {
      const fm = await mtimeMs(file);
      if (fm !== null) files.push({ file, m: fm });
    }),
  );
  dirCache.set(dir, { m, files, subdirs });
  out.push(...files);
  await Promise.all(subdirs.map((sub) => walkRollouts(path.join(dir, sub), out, visited, depth + 1)));
}

// Mutates cached RolloutFile entries in place so dirCache stays in sync.
async function refreshMtimes(files: RolloutFile[]): Promise<void> {
  for (let i = 0; i < files.length; i += STAT_BATCH) {
    await Promise.all(
      files.slice(i, i + STAT_BATCH).map(async (f) => {
        const m = await mtimeMs(f.file);
        f.m = m === null ? -1 : m;
      }),
    );
  }
}

async function scanRollouts(root: string, now: number): Promise<RolloutFile[]> {
  const cold = dirCache.size === 0;
  const refreshAll = !cold && now - lastFullStat > FULL_STAT_MS;
  const out: RolloutFile[] = [];
  const visited = new Set<string>();
  await walkRollouts(root, out, visited);
  for (const key of dirCache.keys()) if (!visited.has(key)) dirCache.delete(key);
  // Only recently active files can be appended between dir changes; refresh their
  // mtimes each scan, and re-stat everything occasionally to catch old rollouts resuming.
  const targets = refreshAll ? out : out.filter((f) => now - f.m <= HOT_MS);
  if (targets.length) await refreshMtimes(targets);
  if (cold || refreshAll) lastFullStat = now;
  const live = out.filter((f) => f.m >= 0).sort((a, b) => b.m - a.m);
  const top = live.slice(0, MAX_CACHED_FILES);
  filesCache = { root, at: now, files: top };
  const keep = new Set(top.map((f) => f.file));
  for (const key of headCache.keys()) if (!keep.has(key)) headCache.delete(key);
  return top;
}

async function recentRollouts(): Promise<RolloutFile[]> {
  const root = sessionsRoot();
  const now = Date.now();
  if (filesCache.root === root && now - filesCache.at < SCAN_TTL_MS) return filesCache.files;
  if (scanInFlight && scanInFlight.root === root) return scanInFlight.promise;
  const promise = scanRollouts(root, now).finally(() => {
    if (scanInFlight?.promise === promise) scanInFlight = null;
  });
  scanInFlight = { root, promise };
  return promise;
}

function parseHead(file: string, m: number, text: string): HeadInfo {
  const info: HeadInfo = { m };
  const lines = parseJsonLines(text);
  for (const raw of lines) {
    const o = raw as Record<string, unknown>;
    const p = (o.payload ?? {}) as Record<string, unknown>;
    if (o.type === 'session_meta') {
      if (typeof p.id === 'string') info.id = p.id;
      if (typeof p.cwd === 'string') info.cwd = p.cwd;
      if (typeof p.model === 'string') info.model = p.model;
    } else if (o.type === 'turn_context') {
      if (!info.cwd && typeof p.cwd === 'string') info.cwd = p.cwd;
      if (typeof p.model === 'string' && !info.model) info.model = p.model;
    } else if (o.type === 'response_item' && p.type === 'message' && p.role === 'user' && !info.title) {
      const content = p.content;
      if (Array.isArray(content)) {
        for (const part of content as Array<Record<string, unknown>>) {
          const t = typeof part.text === 'string' ? part.text : typeof part.input_text === 'string' ? part.input_text : '';
          const clean = t.replace(/\s+/g, ' ').trim();
          if (clean && !clean.startsWith('<') && !clean.startsWith('#')) {
            info.title = clean.length > 78 ? `${clean.slice(0, 77)}…` : clean;
            break;
          }
        }
      }
    }
  }
  return info;
}

async function headInfo(r: RolloutFile): Promise<HeadInfo> {
  const hit = headCache.get(r.file);
  // Head of an append-only rollout is stable once cwd + title are known.
  if (hit && (hit.m === r.m || (hit.cwd && hit.title))) {
    hit.m = r.m;
    return hit;
  }
  const info = parseHead(r.file, r.m, await readHead(r.file, 96 * 1024));
  headCache.set(r.file, info);
  if (headCache.size > HEAD_CACHE_MAX) {
    const oldest = headCache.keys().next().value;
    if (oldest !== undefined) headCache.delete(oldest);
  }
  return info;
}

interface ParsedRollout {
  id?: string;
  cwd?: string;
  model?: string;
  title?: string;
  tokens: number;
  activeTurn: boolean;
  sawTurnMarkers: boolean;
  pending?: { name: string; hint: string | null };
  startedAt?: number;
  updatedAt?: number;
}

function parseTail(lines: unknown[], fallback: HeadInfo, m: number): ParsedRollout {
  const out: ParsedRollout = {
    id: fallback.id,
    cwd: fallback.cwd,
    model: fallback.model,
    title: fallback.title,
    tokens: 0,
    activeTurn: false,
    sawTurnMarkers: false,
    startedAt: m,
    updatedAt: m,
  };
  const pending = new Map<string, { name: string; hint: string | null }>();
  for (const raw of lines) {
    const o = raw as Record<string, unknown>;
    const p = (o.payload ?? {}) as Record<string, unknown>;
    const ts = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN;
    if (Number.isFinite(ts)) {
      out.startedAt = out.startedAt === undefined ? ts : Math.min(out.startedAt, ts);
      out.updatedAt = Math.max(out.updatedAt ?? 0, ts);
    }
    if (o.type === 'session_meta') {
      if (typeof p.id === 'string') out.id = p.id;
      if (typeof p.cwd === 'string') out.cwd = p.cwd;
      if (typeof p.model === 'string') out.model = p.model;
    } else if (o.type === 'turn_context') {
      if (typeof p.cwd === 'string') out.cwd = p.cwd;
      if (typeof p.model === 'string') out.model = p.model;
    } else if (o.type === 'event_msg') {
      const pt = p.type;
      if (pt === 'task_started') {
        out.sawTurnMarkers = true;
        out.activeTurn = true;
      } else if (pt === 'task_complete' || pt === 'turn_aborted') {
        out.sawTurnMarkers = true;
        out.activeTurn = false;
      } else if (pt === 'token_count') {
        let info = p.info as unknown;
        if (typeof info === 'string') {
          try {
            info = JSON.parse(info);
          } catch {
            info = null;
          }
        }
        const usage = (info as Record<string, unknown> | null)?.total_token_usage as Record<string, unknown> | undefined;
        if (usage) {
          const n = (k: string) => (typeof usage[k] === 'number' ? (usage[k] as number) : 0);
          const total = n('total_tokens') || n('input_tokens') + n('output_tokens') + n('cached_input_tokens');
          if (total) out.tokens = total;
        }
      }
    } else if (o.type === 'response_item') {
      const pt = p.type;
      if (pt === 'custom_tool_call' || pt === 'function_call' || pt === 'local_shell_call' || pt === 'web_search_call') {
        const callId = typeof p.call_id === 'string' ? p.call_id : typeof p.id === 'string' ? p.id : null;
        const name = typeof p.name === 'string' ? p.name : pt === 'local_shell_call' ? 'shell' : pt === 'web_search_call' ? 'web_search' : 'tool';
        let hint: string | null = null;
        if (pt === 'function_call' && typeof p.arguments === 'string') {
          const m2 = /"(?:command|cmd|path|file_path|query|pattern)"\s*:\s*"([^"]{1,60})"/.exec(p.arguments);
          hint = m2 ? m2[1].slice(0, 52) : null;
        } else if (pt === 'custom_tool_call' && typeof p.input === 'string') {
          hint = p.input.replace(/text\(/g, '').replace(/[`\n]+/g, ' ').trim().slice(0, 52) || null;
        } else {
          hint = clampHint(p.action ?? p, ['command', 'query', 'url'], 52);
        }
        if (callId) pending.set(callId, { name, hint });
      } else if (pt === 'custom_tool_call_output' || pt === 'function_call_output' || pt === 'local_shell_call_output') {
        if (typeof p.call_id === 'string') pending.delete(p.call_id);
      } else if (pt === 'message' && p.role === 'user' && !out.title) {
        const content = p.content;
        if (Array.isArray(content)) {
          for (const part of content as Array<Record<string, unknown>>) {
            const t = typeof part.text === 'string' ? part.text : typeof part.input_text === 'string' ? part.input_text : '';
            const clean = t.replace(/\s+/g, ' ').trim();
            if (clean && !clean.startsWith('<') && !clean.startsWith('#')) {
              out.title = clean.length > 78 ? `${clean.slice(0, 77)}…` : clean;
              break;
            }
          }
        }
      }
    }
  }
  const last = [...pending.values()].pop();
  if (last) out.pending = last;
  return out;
}

async function readRolloutSession(r: RolloutFile, now: number): Promise<RawAgentSession | null> {
  const info = await headInfo(r);
  if (!info.cwd) return null;
  const parsed = parseTail(parseJsonLines(await readTail(r.file, 180 * 1024)), info, r.m);
  const pending = parsed.pending;
  const fresh = now - r.m < 70_000;
  const active = parsed.sawTurnMarkers
    ? (parsed.activeTurn || Boolean(pending)) && now - r.m < 5 * 60_000
    : Boolean(pending) || fresh;
  const sessionId = parsed.id || path.basename(r.file, '.jsonl');
  const title = parsed.title || `Codex session ${sessionId.slice(0, 8)}`;
  return {
    id: `codex:${sessionId}`,
    parentId: null,
    title,
    agent: 'codex',
    harness: SOURCE_ID,
    active,
    waiting: false,
    currentTool: pending?.name ?? null,
    toolStatus: pending ? 'running' : null,
    toolHint: pending?.hint ?? null,
    model: parsed.model ?? null,
    tokens: parsed.tokens || 0,
    cost: null,
    createdAt: parsed.startedAt ?? r.m,
    updatedAt: Math.max(r.m, parsed.updatedAt ?? 0),
    outcome: null,
    directory: parsed.cwd,
  };
}

async function snapshot(ctx: AdapterContext): Promise<SourceSnapshot> {
  const now = Date.now();
  const base: SourceSnapshot = {
    sourceId: SOURCE_ID,
    label: LABEL,
    connected: false,
    version: null,
    note: null,
    sessions: [],
    capturedAt: now,
  };
  if (!(await isDir(codexHome()))) return { ...base, note: 'Codex sessions not found on this machine.' };
  try {
    const files = (await recentRollouts()).filter((r) => now - r.m <= RECENT_MS).slice(0, MAX_RECENT_FILES);
    const sessions: RawAgentSession[] = [];
    for (const r of files) {
      const info = await headInfo(r);
      if (!info.cwd || !isWithinRoot(info.cwd, ctx.projectRoot)) continue;
      const s = await readRolloutSession(r, now);
      if (s) sessions.push(s);
    }
    return {
      ...base,
      connected: true,
      note: sessions.length === 0 ? 'Codex found, no recent sessions in this project.' : null,
      sessions,
    };
  } catch (err) {
    return { ...base, note: `Codex adapter error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function listProjects(): Promise<ProjectCandidate[]> {
  const files = await recentRollouts();
  const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
  const seen = new Map<string, { lastActive: number }>();
  for (const r of files.slice(0, 260)) {
    if (r.m < cutoff) break;
    const info = await headInfo(r);
    if (!info.cwd) continue;
    const root = path.resolve(info.cwd);
    if (!(await isDir(root))) continue;
    const cur = seen.get(root);
    if (!cur || r.m > cur.lastActive) seen.set(root, { lastActive: r.m });
  }
  return [...seen.entries()].map(([root, v]) => ({ root, harness: SOURCE_ID, lastActive: v.lastActive }));
}

export const codexAdapter: AgentSourceAdapter = {
  id: SOURCE_ID,
  label: LABEL,
  kind: 'live',
  async detect(): Promise<AdapterDetection> {
    const ok = await isDir(codexHome());
    return { available: ok, note: ok ? null : '~/.codex not found' };
  },
  snapshot,
  listProjects,
};

/** Test-only cache hooks (not part of the adapter contract). */
export const __codexCacheTest = {
  sizes: () => ({ dirs: dirCache.size, heads: headCache.size, files: filesCache.files.length }),
  /** Expire the scan TTL so the next call re-walks (dir cache still applies). */
  expire: () => {
    filesCache = { root: '', at: 0, files: [] };
    lastFullStat = 0;
  },
  clear: () => {
    dirCache.clear();
    headCache.clear();
    filesCache = { root: '', at: 0, files: [] };
    scanInFlight = null;
    lastFullStat = 0;
  },
};
