import type {
  GardenEvent,
  GardenEventKind,
  GardenSnapshot,
  RawAgentSession,
  RoleOverride,
  SessionState,
  SessionView,
  SourceSnapshot,
} from './types';
import { ROLE_PROFILES, resolveRole } from './roles';
import { harnessInfo } from './harness';

/** Sessions idle longer than this fade out of the diorama (still in OpenCode). */
export const RECENT_WINDOW_MS = 20 * 60 * 1000;
export const MAX_VISIBLE_SESSIONS = 28;
export const MAX_EVENTS = 40;

const ACTIVE_STATES: SessionState[] = ['working', 'thinking', 'waiting'];

export function isActiveState(s: SessionState): boolean {
  return ACTIVE_STATES.includes(s);
}

export interface ReduceInput {
  snapshot: SourceSnapshot;
  project: { id: string; name: string; root: string };
  now: number;
  isDemo: boolean;
  prev?: GardenSnapshot | null;
  roleOverrides?: RoleOverride[];
  startedAt?: number;
}

function eventText(kind: GardenEventKind, agent: string, title: string): string {
  const who = agent || 'agent';
  const job = title ? `"${title}"` : 'a job';
  switch (kind) {
    case 'spawned':
      return `${who} picked up ${job}`;
    case 'started':
      return `${who} got back to ${job}`;
    case 'completed':
      return `${who} finished ${job}`;
    case 'failed':
      return `${who} hit a snag on ${job}`;
    case 'waiting':
      return `${who} needs your approval on ${job}`;
    case 'resting':
      return `${who} is taking a nap`;
    case 'notice':
    default:
      return `${who} arrived at the notice board with ${job}`;
  }
}

export function describeEvent(e: Pick<GardenEvent, 'kind' | 'agent' | 'title'>): string {
  return eventText(e.kind, e.agent, e.title);
}

export function reduceSnapshot(input: ReduceInput): GardenSnapshot {
  const { snapshot, project, now, isDemo, prev, roleOverrides = [], startedAt } = input;
  const prevById = new Map<string, SessionView>((prev?.sessions ?? []).map((s) => [s.id, s]));

  // 1. keep the sessions worth showing, most relevant first
  const raw = snapshot.sessions
    .filter((s) => s && s.id)
    .filter((s) => s.active || s.waiting || now - s.updatedAt <= RECENT_WINDOW_MS)
    .sort((a, b) => {
      const aa = a.active || a.waiting ? 0 : 1;
      const bb = b.active || b.waiting ? 0 : 1;
      return aa - bb || b.updatedAt - a.updatedAt;
    })
    .slice(0, MAX_VISIBLE_SESSIONS);

  const rawById = new Map(raw.map((s) => [s.id, s]));
  const childrenByParent = new Map<string, RawAgentSession[]>();
  for (const s of raw) {
    if (s.parentId) {
      const arr = childrenByParent.get(s.parentId) ?? [];
      arr.push(s);
      childrenByParent.set(s.parentId, arr);
    }
  }

  // 2. derive views
  const views: SessionView[] = raw.map((s) => {
    const p = prevById.get(s.id);
    const role = resolveRole(s.agent, roleOverrides);
    const profile = ROLE_PROFILES[role];
    const active = Boolean(s.active);
    const waiting = Boolean(s.waiting);
    const toolStatus = s.toolStatus ?? null;
    let state: SessionState;
    if (waiting) state = 'waiting';
    else if (active) {
      state = s.currentTool && (toolStatus === 'running' || toolStatus === 'streaming') ? 'working' : 'thinking';
    } else if (s.outcome === 'failed' || s.outcome === 'interrupted') {
      state = p && p.state === 'failed' ? 'resting' : 'failed';
    } else if (p && (isActiveState(p.state) || p.active)) {
      state = 'done';
    } else state = 'resting';

    const kids = childrenByParent.get(s.id);
    const activeKids = kids ? kids.filter((k) => k.active || k.waiting).length : 0;
    const directChildren = kids ? kids.length : 0;
    const harness = s.harness || (isDemo ? 'demo' : snapshot.sourceId || 'generic');
    const harnessLabel = isDemo && harness === 'demo' ? 'Demo' : harnessInfo(harness).label;
    const isRoot = !s.parentId;
    const delegator = isRoot && (directChildren > 0 || profile.staysAtKiosk === true);

    return {
      id: s.id,
      parentId: s.parentId ?? null,
      title: (s.title || 'Untitled job').trim(),
      agent: s.agent || 'agent',
      role,
      roleLabel: profile.label,
      state,
      active,
      waiting,
      isRoot,
      currentTool: s.currentTool ?? null,
      toolStatus,
      toolHint: s.toolHint ?? null,
      model: s.model ?? null,
      tokens: Math.max(0, Math.round(s.tokens ?? 0)),
      cost: typeof s.cost === 'number' ? s.cost : null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      elapsedMs: Math.max(0, now - s.createdAt),
      children: directChildren,
      activeChildren: activeKids,
      directory: s.directory ?? undefined,
      harness,
      harnessLabel,
      delegator,
    };
  });

  // stable order: roots first then creation time
  views.sort((a, b) => Number(b.isRoot) - Number(a.isRoot) || a.createdAt - b.createdAt);

  // 3. chronicle events (diffed against the previous snapshot)
  const fresh: GardenEvent[] = [];
  const pushEvent = (rawS: RawAgentSession, kind: GardenEventKind) => {
    const role = resolveRole(rawS.agent, roleOverrides);
    fresh.push({
      id: `${rawS.id}:${kind}:${now}`,
      at: now,
      kind,
      sessionId: rawS.id,
      agent: rawS.agent || 'agent',
      role,
      title: (rawS.title || '').trim(),
    });
  };
  for (const s of raw) {
    const p = prevById.get(s.id);
    const active = Boolean(s.active || s.waiting);
    if (!p) {
      if (prev) pushEvent(s, s.parentId ? 'spawned' : 'notice');
      continue;
    }
    if (p.state !== 'waiting' && s.waiting) pushEvent(s, 'waiting');
    if (!p.active && active && p.state !== 'waiting') pushEvent(s, 'started');
    if ((p.active || isActiveState(p.state)) && !active) {
      if (s.outcome === 'failed' || s.outcome === 'interrupted') pushEvent(s, 'failed');
      else if (!p.waiting || !s.waiting) pushEvent(s, 'completed');
    }
  }
  const events = [...fresh, ...(prev?.events ?? [])]
    .filter((e, i, arr) => arr.findIndex((x) => x.id === e.id) === i)
    .slice(0, MAX_EVENTS);

  const working = views.filter((v) => v.state === 'working' || v.state === 'thinking').length;
  const waiting = views.filter((v) => v.state === 'waiting').length;
  const resting = views.filter((v) => v.state === 'resting' || v.state === 'done' || v.state === 'failed').length;

  return {
    project,
    mode: isDemo ? 'demo' : 'live',
    source: {
      id: snapshot.sourceId,
      label: snapshot.label,
      connected: snapshot.connected,
      version: snapshot.version ?? null,
      note: snapshot.note ?? null,
    },
    capturedAt: snapshot.capturedAt || now,
    startedAt: startedAt ?? prev?.startedAt ?? now,
    sessions: views,
    events,
    stats: {
      working,
      waiting,
      resting,
      total: views.length,
      children: views.filter((v) => !v.isRoot).length,
      roots: views.filter((v) => v.isRoot).length,
    },
  };
}

/** A tiny empty snapshot used before the first poll / on failures. */
export function emptySnapshot(
  project: { id: string; name: string; root: string },
  note = 'Starting the garden…',
  now = Date.now(),
): GardenSnapshot {
  return {
    project,
    mode: 'live',
    source: { id: 'none', label: 'Waiting', connected: false, note },
    capturedAt: now,
    startedAt: now,
    sessions: [],
    events: [],
    stats: { working: 0, waiting: 0, resting: 0, total: 0, children: 0, roots: 0 },
  };
}
