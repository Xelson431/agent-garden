/**
 * Claude Code adapter — read-only observer of local Claude Code transcripts.
 *
 * Claude Code keeps one JSONL transcript per session under
 *   ~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl
 * and subagent transcripts next to it:
 *   ~/.claude/projects/<encoded-cwd>/<sessionId>/subagents/agent-*.jsonl (+ .meta.json)
 *
 * There is no local HTTP API to ask "what is running", so this adapter is
 * best-effort: it tail-reads recently modified transcripts and infers activity
 * from pending tool calls / file freshness. Nothing is ever written.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RawAgentSession, SourceSnapshot } from '../shared/types';
import type { AdapterContext, AdapterDetection, AgentSourceAdapter, ProjectCandidate } from './types';
import { clampHint, isDir, isWithinRoot, mtimeMs, parseJsonLines, readHead, readTail } from './fsutil';

const SOURCE_ID = 'claude-code';
const LABEL = 'Claude Code';
const RECENT_MS = 20 * 60 * 1000;
const ACTIVE_MS = 70_000;
const MAX_SESSION_FILES = 18;
const HINT_KEYS = ['file_path', 'path', 'command', 'pattern', 'query', 'url', 'description', 'prompt'];

function claudeHome(): string {
  return process.env.AGENT_GARDEN_CLAUDE_DIR || path.join(os.homedir(), '.claude');
}
function projectsDir(): string {
  return path.join(claudeHome(), 'projects');
}

interface ParsedTail {
  customTitle?: string;
  aiTitle?: string;
  firstUserText?: string;
  lastAssistantText?: string;
  model?: string;
  tokens: number;
  pendingTool?: { name: string; hint: string | null; id: string };
  firstTs?: number;
  lastTs?: number;
}

interface AnyLine {
  type?: string;
  timestamp?: string;
  cwd?: string;
  customTitle?: string;
  aiTitle?: string;
  message?: {
    role?: string;
    model?: string;
    content?: unknown;
    usage?: Record<string, unknown>;
  };
}

function parseTail(lines: unknown[], isSubagent = false): ParsedTail {
  const out: ParsedTail = { tokens: 0 };
  const toolUses = new Map<string, { name: string; hint: string | null; ts: number }>();
  const results = new Set<string>();
  for (const raw of lines) {
    const o = raw as AnyLine;
    if (!o || typeof o !== 'object') continue;
    const ts = o.timestamp ? Date.parse(o.timestamp) : NaN;
    if (Number.isFinite(ts)) {
      out.firstTs = out.firstTs === undefined ? ts : Math.min(out.firstTs, ts);
      out.lastTs = out.lastTs === undefined ? ts : Math.max(out.lastTs, ts);
    }
    if (o.type === 'custom-title' && typeof o.customTitle === 'string' && o.customTitle.trim()) out.customTitle = o.customTitle.trim();
    if (o.type === 'ai-title' && typeof o.aiTitle === 'string' && o.aiTitle.trim()) out.aiTitle = o.aiTitle.trim();
    if (o.type !== 'user' && o.type !== 'assistant') continue;
    const msg = o.message;
    if (!msg) continue;
    const content = msg.content;
    if (o.type === 'user') {
      if (typeof content === 'string') {
        if (!out.firstUserText && content.trim() && !content.startsWith('<')) out.firstUserText = content.trim();
      } else if (Array.isArray(content)) {
        for (const block of content as Array<Record<string, unknown>>) {
          if (block?.type === 'tool_result' && typeof block.tool_use_id === 'string') results.add(block.tool_use_id);
          if (block?.type === 'text' && typeof block.text === 'string' && !out.firstUserText && !block.text.startsWith('<')) {
            out.firstUserText = block.text.trim();
          }
        }
      }
    } else {
      if (typeof msg.model === 'string' && msg.model) out.model = msg.model;
      const usage = msg.usage;
      if (usage && typeof usage === 'object') {
        const u = usage as Record<string, unknown>;
        const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
        const total = n(u.input_tokens) + n(u.output_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens);
        if (total > 0) out.tokens = Math.max(out.tokens, total);
      }
      if (Array.isArray(content)) {
        for (const block of content as Array<Record<string, unknown>>) {
          if (block?.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
            toolUses.set(block.id, { name: block.name, hint: clampHint(block.input, HINT_KEYS), ts: ts || 0 });
          } else if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
            out.lastAssistantText = block.text.trim();
          }
        }
      }
    }
  }
  // last unresolved tool call (by order in map) is the active one
  let pending: ParsedTail['pendingTool'];
  for (const [id, t] of toolUses) {
    if (!results.has(id)) pending = { id, name: t.name, hint: t.hint };
  }
  out.pendingTool = pending;
  void isSubagent;
  return out;
}

function shortTitle(text: string | undefined, fallback: string): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  if (!t) return fallback;
  return t.length > 78 ? `${t.slice(0, 77)}…` : t;
}

function slugToPath(slug: string): string | null {
  // "-Users-name-project" → "/Users/name/project" (best-effort; cwd from transcript is preferred)
  if (!slug.startsWith('-')) return null;
  const guess = slug.replace(/-/g, '/');
  return path.resolve(guess);
}

async function findJsonls(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

async function cwdOfProjectDir(dir: string): Promise<string | null> {
  const slug = path.basename(dir);
  const files = await findJsonls(dir);
  // newest first
  const stats = await Promise.all(files.map(async (f) => ({ f, m: (await mtimeMs(f)) ?? 0 })));
  stats.sort((a, b) => b.m - a.m);
  for (const { f } of stats.slice(0, 3)) {
    const lines = parseJsonLines(await readHead(f, 96 * 1024));
    for (const raw of lines) {
      const cwd = (raw as AnyLine).cwd;
      if (typeof cwd === 'string' && cwd) return cwd;
    }
  }
  const guess = slugToPath(slug);
  return guess && (await isDir(guess)) ? guess : null;
}

// Resolved cwd per project dir, keyed by the dir's mtime. A transcript's cwd is
// stable once written; dir mtime changes when transcripts are added/removed, and
// unresolved dirs are retried on every poll (a transcript may get its cwd later).
const cwdCache = new Map<string, { dirM: number; cwd: string }>();

async function cachedCwdOfProjectDir(dir: string): Promise<string | null> {
  const dirM = (await mtimeMs(dir)) ?? -1;
  const hit = cwdCache.get(dir);
  if (hit && hit.dirM === dirM) return hit.cwd;
  const cwd = await cwdOfProjectDir(dir);
  if (cwd && dirM >= 0) cwdCache.set(dir, { dirM, cwd });
  else cwdCache.delete(dir);
  return cwd;
}

function pruneCwdCache(base: string, slugs: string[]): void {
  const live = new Set(slugs.map((slug) => path.join(base, slug)));
  for (const key of cwdCache.keys()) if (!live.has(key)) cwdCache.delete(key);
}

async function projectDirsFor(projectRoot: string): Promise<{ dir: string; slug: string; cwd: string }[]> {
  const base = projectsDir();
  let entries: string[] = [];
  try {
    entries = (await fs.readdir(base, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    cwdCache.clear();
    return [];
  }
  pruneCwdCache(base, entries);
  const resolved = await Promise.all(
    entries.map(async (slug) => {
      const dir = path.join(base, slug);
      const cwd = await cachedCwdOfProjectDir(dir);
      return cwd ? { dir, slug, cwd } : null;
    }),
  );
  return resolved.filter((x): x is { dir: string; slug: string; cwd: string } => x !== null && isWithinRoot(x.cwd, projectRoot));
}

async function listProjects(): Promise<ProjectCandidate[]> {
  const base = projectsDir();
  let entries: string[] = [];
  try {
    entries = (await fs.readdir(base, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    cwdCache.clear();
    return [];
  }
  pruneCwdCache(base, entries);
  const out: ProjectCandidate[] = [];
  const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
  for (const slug of entries) {
    const dir = path.join(base, slug);
    const files = await findJsonls(dir);
    let newest = 0;
    for (const f of files) newest = Math.max(newest, (await mtimeMs(f)) ?? 0);
    if (newest < cutoff) continue;
    const cwd = await cachedCwdOfProjectDir(dir);
    if (cwd && (await isDir(cwd))) out.push({ root: cwd, harness: SOURCE_ID, lastActive: newest });
  }
  return out;
}

async function readSessionFile(file: string, now: number): Promise<ParsedTail | null> {
  const mtime = await mtimeMs(file);
  if (mtime === null || now - mtime > RECENT_MS) return null;
  const tail = parseTail(parseJsonLines(await readTail(file, 160 * 1024)));
  return { ...tail, lastTs: mtime };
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
  if (!(await isDir(claudeHome()))) {
    cwdCache.clear();
    return { ...base, note: 'Claude Code transcripts not found on this machine.' };
  }
  try {
    const dirs = await projectDirsFor(ctx.projectRoot);
    const sessions: RawAgentSession[] = [];
    for (const { dir, cwd } of dirs) {
      const files = await findJsonls(dir);
      const withStats = await Promise.all(files.map(async (f) => ({ f, m: (await mtimeMs(f)) ?? 0 })));
      const recent = withStats.filter((x) => now - x.m <= RECENT_MS).sort((a, b) => b.m - a.m).slice(0, MAX_SESSION_FILES);
      for (const { f, m } of recent) {
        const sessionId = path.basename(f, '.jsonl');
        const parsed = await readSessionFile(f, now);
        if (!parsed) continue;
        const pending = parsed.pendingTool;
        const active = Boolean(pending) || now - m < ACTIVE_MS;
        const title = shortTitle(parsed.customTitle || parsed.aiTitle || parsed.firstUserText, `Claude session ${sessionId.slice(0, 8)}`);
        sessions.push({
          id: `claude:${sessionId}`,
          parentId: null,
          title,
          agent: 'claude',
          harness: SOURCE_ID,
          active,
          waiting: false,
          currentTool: pending?.name ?? null,
          toolStatus: pending ? 'running' : null,
          toolHint: pending?.hint ?? null,
          model: parsed.model ?? null,
          tokens: parsed.tokens || 0,
          cost: null,
          createdAt: parsed.firstTs ?? m,
          updatedAt: m,
          outcome: null,
          directory: cwd,
        });

        // subagent transcripts
        const subDir = path.join(dir, sessionId, 'subagents');
        let metaFiles: string[] = [];
        try {
          metaFiles = (await fs.readdir(subDir)).filter((n) => n.endsWith('.meta.json'));
        } catch {
          metaFiles = [];
        }
        for (const metaName of metaFiles) {
          const agentId = metaName.replace(/^agent-/, '').replace(/\.meta\.json$/, '');
          const jsonl = path.join(subDir, `agent-${agentId}.jsonl`);
          const subM = await mtimeMs(jsonl);
          const metaM = (await mtimeMs(path.join(subDir, metaName))) ?? subM ?? 0;
          if (subM === null || now - subM > RECENT_MS) continue;
          let meta: Record<string, unknown> = {};
          try {
            meta = JSON.parse(await fs.readFile(path.join(subDir, metaName), 'utf8')) as Record<string, unknown>;
          } catch {
            meta = {};
          }
          const sub = parseTail(parseJsonLines(await readTail(jsonl, 120 * 1024)));
          const subPending = sub.pendingTool;
          const finished = meta.finished === true;
          const subActive = !finished && (Boolean(subPending) || now - subM < ACTIVE_MS);
          const agentType = typeof meta.agentType === 'string' && meta.agentType ? meta.agentType : 'general-purpose';
          const desc = typeof meta.description === 'string' ? meta.description : '';
          sessions.push({
            id: `claude:${sessionId}:${agentId}`,
            parentId: `claude:${sessionId}`,
            title: shortTitle(desc, `${agentType} task`),
            agent: agentType,
            harness: SOURCE_ID,
            active: subActive,
            waiting: false,
            currentTool: subPending?.name ?? null,
            toolStatus: subPending ? 'running' : null,
            toolHint: subPending?.hint ?? null,
            model: typeof meta.model === 'string' ? meta.model : (sub.model ?? null),
            tokens: sub.tokens || 0,
            cost: null,
            createdAt: sub.firstTs ?? metaM,
            updatedAt: subM,
            outcome: finished ? 'succeeded' : null,
            directory: cwd,
          });
        }
      }
    }
    return {
      ...base,
      connected: true,
      note: sessions.length === 0 ? 'Claude Code found, no recent sessions in this project.' : null,
      sessions,
    };
  } catch (err) {
    return { ...base, note: `Claude Code adapter error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export const claudeCodeAdapter: AgentSourceAdapter = {
  id: SOURCE_ID,
  label: LABEL,
  kind: 'live',
  async detect(): Promise<AdapterDetection> {
    const ok = await isDir(claudeHome());
    return { available: ok, note: ok ? null : '~/.claude not found' };
  },
  snapshot,
  listProjects,
};

/** Test-only cache hooks (not part of the adapter contract). */
export const __claudeCacheTest = {
  size: () => cwdCache.size,
  clear: () => cwdCache.clear(),
};
