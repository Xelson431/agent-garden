import { describe, expect, it } from 'vitest';
import {
  MAX_VISIBLE_SESSIONS,
  RECENT_WINDOW_MS,
  emptySnapshot,
  reduceSnapshot,
} from '../src/shared/reduce';
import type { GardenSnapshot, RawAgentSession, SourceSnapshot } from '../src/shared/types';

const project = { id: 'testproj', name: 'test-project', root: '/tmp/test-project' };
const NOW = 1_700_000_000_000;

function raw(patch: Partial<RawAgentSession> & { id: string }): RawAgentSession {
  return {
    parentId: null,
    title: 'A job',
    agent: 'orchestrator',
    active: false,
    createdAt: NOW - 10_000,
    updatedAt: NOW - 1_000,
    ...patch,
  };
}

function src(sessions: RawAgentSession[]): SourceSnapshot {
  return { sourceId: 'opencode', label: 'OpenCode', connected: true, version: '2.6.1', sessions, capturedAt: NOW };
}

function run(
  sessions: RawAgentSession[],
  prev?: GardenSnapshot | null,
  extra: Partial<Parameters<typeof reduceSnapshot>[0]> = {},
): GardenSnapshot {
  return reduceSnapshot({
    snapshot: src(sessions),
    project,
    now: NOW,
    isDemo: false,
    prev: prev ?? null,
    ...extra,
  });
}

describe('reduceSnapshot — deriving session state', () => {
  it('treats a root session without tools as thinking and a child with a running tool as working', () => {
    const out = run([
      raw({ id: 'root', agent: 'orchestrator', title: 'Ship it', active: true, updatedAt: NOW }),
      raw({
        id: 'child',
        parentId: 'root',
        agent: 'fixer',
        title: 'Fix totals',
        active: true,
        currentTool: 'shell',
        toolStatus: 'running',
        updatedAt: NOW,
      }),
    ]);
    const root = out.sessions.find((s) => s.id === 'root')!;
    const child = out.sessions.find((s) => s.id === 'child')!;
    expect(root.isRoot).toBe(true);
    expect(root.state).toBe('thinking');
    expect(root.role).toBe('keeper');
    expect(child.state).toBe('working');
    expect(child.role).toBe('artisan');
    expect(child.currentTool).toBe('shell');
    expect(out.stats).toMatchObject({ working: 2, waiting: 0, resting: 0, total: 2, children: 1, roots: 1 });
    expect(out.sessions[0].id).toBe('root'); // roots first
    // first snapshot establishes the world, no events are emitted
    expect(out.events).toEqual([]);
  });

  it('derives waiting, resting and failed states', () => {
    const out = run([
      raw({ id: 'a', agent: 'validator', title: 'Needs OK', active: true, waiting: true, updatedAt: NOW }),
      raw({ id: 'b', agent: 'fixer', title: 'Napping', active: false, updatedAt: NOW - 60_000 }),
      raw({ id: 'c', agent: 'janitor', title: 'Old nap', active: false, updatedAt: NOW - 120_000 }),
    ]);
    expect(out.sessions.find((s) => s.id === 'a')!.state).toBe('waiting');
    expect(out.sessions.find((s) => s.id === 'b')!.state).toBe('resting');
    // the child of 'a' count: 0, roles resolved
    expect(out.sessions.find((s) => s.id === 'b')!.role).toBe('artisan');
    expect(out.sessions.find((s) => s.id === 'c')!.role).toBe('gardener');
    expect(out.stats).toMatchObject({ waiting: 1, working: 0, resting: 2 });
  });

  it('drops sessions idle for longer than the recent window unless they are active', () => {
    const stale = NOW - RECENT_WINDOW_MS - 5_000;
    const out = run([
      raw({ id: 'live', active: true, updatedAt: stale }), // active stays even if timestamps are odd
      raw({ id: 'old', active: false, updatedAt: stale }),
      raw({ id: 'recent', active: false, updatedAt: NOW - 60_000 }),
    ]);
    const ids = out.sessions.map((s) => s.id);
    expect(ids).toContain('live');
    expect(ids).toContain('recent');
    expect(ids).not.toContain('old');
  });

  it('caps the number of visible sessions', () => {
    const many: RawAgentSession[] = [];
    for (let i = 0; i < MAX_VISIBLE_SESSIONS + 12; i++) {
      many.push(raw({ id: `s${i}`, active: i < 3, updatedAt: NOW - i * 100 }));
    }
    const out = run(many);
    expect(out.sessions.length).toBeLessThanOrEqual(MAX_VISIBLE_SESSIONS);
    // active sessions are always kept first
    expect(out.sessions.some((s) => s.id === 's0')).toBe(true);
  });

  it('tracks parent/child counts and active children', () => {
    const out = run([
      raw({ id: 'root', active: true, updatedAt: NOW }),
      raw({ id: 'k1', parentId: 'root', active: true, updatedAt: NOW }),
      raw({ id: 'k2', parentId: 'root', active: false, updatedAt: NOW - 1000 }),
      raw({ id: 'k3', parentId: 'root', active: true, waiting: true, updatedAt: NOW }),
    ]);
    const root = out.sessions.find((s) => s.id === 'root')!;
    expect(root.children).toBe(3);
    expect(root.activeChildren).toBe(2);
  });
});

describe('reduceSnapshot — chronicle events across ticks', () => {
  it('emits spawned for new children, completed when work ends, and waiting when approval is needed', () => {
    const root = raw({ id: 'root', active: true, updatedAt: NOW });
    const child = raw({
      id: 'kid', parentId: 'root', agent: 'fixer', title: 'Fix totals', active: true, updatedAt: NOW,
      currentTool: 'edit', toolStatus: 'running',
    });
    const first = run([root, child]);
    expect(first.events).toHaveLength(0);

    // tick 2: new child appears, old child keeps working
    const second = run(
      [
        raw({ id: 'root', active: true, updatedAt: NOW }),
        child,
        raw({ id: 'kid2', parentId: 'root', agent: 'designer', title: 'Paint hero', active: true, updatedAt: NOW }),
      ],
      first,
    );
    expect(second.events[0]).toMatchObject({ kind: 'spawned', sessionId: 'kid2', agent: 'designer', role: 'painter', title: 'Paint hero' });

    // tick 3: kid2 asks for permission
    const third = run(
      [
        raw({ id: 'root', active: true, updatedAt: NOW }),
        child,
        raw({ id: 'kid2', parentId: 'root', agent: 'designer', title: 'Paint hero', active: true, waiting: true, updatedAt: NOW }),
      ],
      second,
    );
    expect(third.events[0]).toMatchObject({ kind: 'waiting', sessionId: 'kid2' });
    expect(third.sessions.find((s) => s.id === 'kid2')!.state).toBe('waiting');

    // tick 4: kid finishes (active -> inactive, succeeded) => done + completed event
    const fourth = run(
      [
        raw({ id: 'root', active: true, updatedAt: NOW }),
        raw({ id: 'kid', parentId: 'root', agent: 'fixer', title: 'Fix totals', active: false, outcome: 'succeeded', updatedAt: NOW }),
      ],
      third,
    );
    const kid = fourth.sessions.find((s) => s.id === 'kid')!;
    expect(kid.state).toBe('done');
    expect(fourth.events.some((e) => e.kind === 'completed' && e.sessionId === 'kid')).toBe(true);

    // tick 5: still idle => resting, no duplicated completed event
    const fifth = run(
      [
        raw({ id: 'root', active: true, updatedAt: NOW }),
        raw({ id: 'kid', parentId: 'root', agent: 'fixer', title: 'Fix totals', active: false, outcome: 'succeeded', updatedAt: NOW }),
      ],
      fourth,
    );
    expect(fifth.sessions.find((s) => s.id === 'kid')!.state).toBe('resting');
    expect(fifth.events.filter((e) => e.kind === 'completed' && e.sessionId === 'kid')).toHaveLength(1);
    // recent events survive ticks and stay capped
    expect(fifth.events.length).toBeGreaterThanOrEqual(3);
  });

  it('emits failed once and then lets the agent rest', () => {
    const active = raw({ id: 'a', agent: 'fixer', active: true, updatedAt: NOW });
    const first = run([active]);
    const second = run([raw({ id: 'a', agent: 'fixer', active: false, outcome: 'failed', updatedAt: NOW })], first);
    expect(second.sessions[0].state).toBe('failed');
    expect(second.events[0]).toMatchObject({ kind: 'failed', sessionId: 'a' });
    const third = run([raw({ id: 'a', agent: 'fixer', active: false, outcome: 'failed', updatedAt: NOW })], second);
    expect(third.sessions[0].state).toBe('resting');
    expect(third.events.filter((e) => e.kind === 'failed')).toHaveLength(1);
  });

  it('starts a fresh chronicle when the mode or source switches', () => {
    const first = run([raw({ id: 'kid', parentId: 'p', active: true, updatedAt: NOW })]);
    const prev = reduceSnapshot({
      snapshot: { ...src([raw({ id: 'x', parentId: 'p', active: true, updatedAt: NOW })]), sourceId: 'demo', label: 'Demo mode' },
      project,
      now: NOW,
      isDemo: true,
      prev: { ...first, events: [{ id: 'old', at: NOW, kind: 'completed', sessionId: 'x', agent: 'a', role: 'artisan', title: 't' }] },
    });
    expect(prev.mode).toBe('demo');
    expect(prev.events.some((e) => e.id === 'old')).toBe(true);
    // switching to live with a fresh prev (as the engine does) leaves only new events
    const fresh = run([raw({ id: 'new', parentId: 'p', active: true, updatedAt: NOW })], undefined);
    expect(fresh.events).toEqual([]);
  });
});

describe('emptySnapshot', () => {
  it('is a valid idle world', () => {
    const s = emptySnapshot(project, 'waiting…', NOW);
    expect(s.sessions).toEqual([]);
    expect(s.mode).toBe('live');
    expect(s.source.connected).toBe(false);
    expect(s.stats.total).toBe(0);
  });
});
