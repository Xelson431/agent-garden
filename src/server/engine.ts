import type {
  GardenSnapshot,
  RoleOverride,
  SourceSnapshot,
} from '../shared/types';
import { emptySnapshot, reduceSnapshot } from '../shared/reduce';
import type { AgentSourceAdapter } from '../adapters/types';
import { liveAdapters as defaultLiveAdapters, demoAdapter } from '../adapters';

export interface EngineOptions {
  project: { id: string; name: string; root: string };
  roleOverrides: RoleOverride[];
  /** Starts the garden in demo mode (the UI switcher can still flip to live). */
  demoForced?: boolean;
  liveAdapters?: AgentSourceAdapter[];
  demoAdapter?: AgentSourceAdapter;
  tickMs?: number;
}

type Listener = (snapshot: GardenSnapshot) => void;

/**
 * The beating heart of the bridge: polls every live adapter on a short
 * interval, merges their sessions (tagged with `harness`), reduces them into a
 * GardenSnapshot and notifies SSE subscribers whenever something changed.
 */
export class GardenEngine {
  project: EngineOptions['project'];
  private roleOverrides: RoleOverride[];
  private live: AgentSourceAdapter[];
  private demo: AgentSourceAdapter;
  private demoOverride = false;
  private tickMs: number;
  private startedAt = Date.now();
  private snapshot: GardenSnapshot;
  private listeners = new Set<Listener>();
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private pendingTick = false;
  private lastSignature = '';
  /** Bumped whenever the watched project or demo mode changes; in-flight ticks from an older epoch are discarded. */
  private epoch = 0;

  constructor(opts: EngineOptions) {
    this.project = opts.project;
    this.roleOverrides = opts.roleOverrides;
    this.live = opts.liveAdapters ?? defaultLiveAdapters;
    this.demo = opts.demoAdapter ?? demoAdapter;
    // --demo starts the garden in demo mode, but the switcher in the UI can still flip to live.
    this.demoOverride = opts.demoForced ?? false;
    this.tickMs = opts.tickMs ?? 1000;
    this.snapshot = emptySnapshot(opts.project, 'Looking for agents…', this.startedAt);
  }

  getSnapshot(): GardenSnapshot {
    return this.snapshot;
  }

  get demoMode(): boolean {
    return this.demoOverride;
  }

  get tickInterval(): number {
    return this.tickMs;
  }

  /** Live adapters used for session polling (also used for project discovery). */
  get adapters(): AgentSourceAdapter[] {
    return this.live;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async start(): Promise<void> {
    await this.tick(true);
    this.timer = setInterval(() => void this.tick(false), this.tickMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Toggle demo mode at runtime. Turning it on restarts the show. */
  setDemo(enabled: boolean): void {
    if (enabled && !this.demoOverride) {
      (this.demo as unknown as { reset?: () => void }).reset?.();
    }
    this.demoOverride = enabled;
    this.epoch += 1;
    void this.tick(true);
  }

  /** Switch the watched project at runtime (the web UI can do this from its project panel). */
  setProject(project: { id: string; name: string; root: string }, roleOverrides: RoleOverride[]): void {
    this.epoch += 1;
    this.project = project;
    this.roleOverrides = roleOverrides;
    this.startedAt = Date.now();
    this.lastSignature = '';
    this.snapshot = emptySnapshot(project, 'Looking for agents…', this.startedAt);
    void this.tick(true);
  }

  private async collectLive(): Promise<SourceSnapshot> {
    const ctx = {
      projectRoot: this.project.root,
      projectName: this.project.name,
      timeoutMs: 2400,
    };
    const adapters = this.live;
    const results = await Promise.all(
      adapters.map(async (adapter) => {
        try {
          return await adapter.snapshot(ctx);
        } catch (err) {
          return {
            sourceId: adapter.id,
            label: adapter.label,
            connected: false,
            note: err instanceof Error ? err.message : String(err),
            sessions: [],
            capturedAt: Date.now(),
          } satisfies SourceSnapshot;
        }
      }),
    );
    const connected = results.filter((r) => r.connected);
    const sessions = results.flatMap((r) =>
      r.sessions.map((s) => ({ ...s, harness: s.harness ?? r.sourceId })),
    );
    const label = connected.length
      ? connected.map((r) => `${r.label}${r.version ? ` ${r.version}` : ''}`).join(' · ')
      : results[0]?.label ?? 'No harness';
    return {
      sourceId: 'live',
      label,
      connected: connected.length > 0,
      version: null,
      note: connected.length > 0 ? null : results.find((r) => r.note)?.note ?? 'No harness connected. Open OpenCode, Claude Code or Codex in this project.',
      sessions,
      capturedAt: Date.now(),
    };
  }

  private async tick(force: boolean): Promise<void> {
    if (this.inFlight) {
      this.pendingTick = true;
      return;
    }
    this.inFlight = true;
    const now = Date.now();
    const demoMode = this.demoMode;
    const epoch = this.epoch;
    const project = this.project;
    const roleOverrides = this.roleOverrides;
    const prev = this.snapshot;
    try {
      const raw: SourceSnapshot = demoMode
        ? await this.demo.snapshot({ projectRoot: this.project.root, projectName: this.project.name }).catch((err: unknown) => ({
            sourceId: 'demo',
            label: 'Demo mode',
            connected: false,
            note: err instanceof Error ? err.message : String(err),
            sessions: [],
            capturedAt: Date.now(),
          }))
        : await this.collectLive();

      // Project or demo mode changed while we were collecting — drop this stale snapshot; a pending tick will refresh.
      if (epoch !== this.epoch) return;
      const sameWorld = prev.project.id === project.id && prev.mode === (demoMode ? 'demo' : 'live') && prev.source.id === raw.sourceId;
      const next = reduceSnapshot({
        snapshot: raw,
        project,
        now,
        isDemo: demoMode,
        prev: sameWorld ? prev : undefined,
        roleOverrides,
        startedAt: sameWorld ? prev.startedAt : now,
      });
      next.mode = demoMode ? 'demo' : 'live';
      if (demoMode) {
        next.source = {
          id: raw.sourceId,
          label: raw.label,
          connected: true,
          version: null,
          note: null,
        };
      }

      const signature = JSON.stringify([next.project.id, next.sessions, next.events, next.source, next.stats]);
      const changed = signature !== this.lastSignature;
      this.snapshot = next;
      this.lastSignature = signature;
      if (changed || force) {
        for (const fn of this.listeners) {
          try {
            fn(next);
          } catch {
            // a broken subscriber must never stop the bridge
          }
        }
      }
    } catch (err) {
      console.error('[agent-garden] tick failed:', err instanceof Error ? err.message : err);
    } finally {
      this.inFlight = false;
      if (this.pendingTick) {
        this.pendingTick = false;
        void this.tick(true);
      }
    }
  }
}

export { liveAdapters } from '../adapters';
