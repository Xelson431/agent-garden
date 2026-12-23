/**
 * Demo adapter — a scripted troupe of agents that lives entirely in memory.
 * It lets anyone (and every GitHub visitor) see a living garden before
 * connecting a real CLI. It emits the exact same RawAgentSession shape.
 */
import type { RawAgentSession, SourceSnapshot } from '../shared/types';
import type { AdapterContext, AdapterDetection, AgentSourceAdapter, ProjectCandidate } from './types';

interface Phase {
  kind: 'working' | 'waiting' | 'resting';
  dur: number;
  tool?: string;
  hint?: string;
}

interface DemoAgent {
  id: string;
  agent: string;
  title: string;
  spawnAfter: number;
  phases: Phase[];
  tokensPerSec?: number;
}

const AGENTS: DemoAgent[] = [
  {
    id: 'demo-scout', agent: 'explorer', title: 'Map the codebase for hidden routes', spawnAfter: 1.2,
    phases: [
      { kind: 'working', dur: 7, tool: 'glob', hint: 'src/**/*.tsx' },
      { kind: 'working', dur: 5, tool: 'grep', hint: 'useAuth(' },
      { kind: 'resting', dur: 9 },
    ],
  },
  {
    id: 'demo-artisan', agent: 'fixer', title: 'Fix checkout totals on mobile', spawnAfter: 3.4,
    phases: [
      { kind: 'working', dur: 6, tool: 'read', hint: 'src/cart/totals.ts' },
      { kind: 'working', dur: 8, tool: 'edit', hint: 'src/cart/totals.ts' },
      { kind: 'waiting', dur: 6 },
      { kind: 'working', dur: 6, tool: 'shell', hint: 'npm test -- cart' },
      { kind: 'resting', dur: 10 },
    ],
  },
  {
    id: 'demo-painter', agent: 'designer', title: 'Redraw the hero banner', spawnAfter: 5.6,
    phases: [
      { kind: 'working', dur: 7, tool: 'read', hint: 'web/hero.tsx' },
      { kind: 'working', dur: 9, tool: 'edit', hint: 'web/hero.css' },
      { kind: 'resting', dur: 8 },
    ],
  },
  {
    id: 'demo-scout2', agent: 'researcher', title: 'Compare three font pairings', spawnAfter: 7.8,
    phases: [
      { kind: 'working', dur: 6, tool: 'websearch', hint: 'cozy pixel font pairings' },
      { kind: 'working', dur: 5, tool: 'webfetch', hint: 'fonts.google.com' },
      { kind: 'resting', dur: 11 },
    ],
  },
  {
    id: 'demo-inspector', agent: 'validator', title: 'Verify the signup flow end to end', spawnAfter: 10.0,
    phases: [
      { kind: 'working', dur: 6, tool: 'read', hint: 'tests/signup.spec.ts' },
      { kind: 'working', dur: 7, tool: 'shell', hint: 'npm run test:e2e' },
      { kind: 'waiting', dur: 5 },
      { kind: 'resting', dur: 10 },
    ],
  },
  {
    id: 'demo-warden', agent: 'paladin', title: 'Audit dependencies for risky patches', spawnAfter: 12.2,
    phases: [
      { kind: 'working', dur: 6, tool: 'shell', hint: 'npm audit --omit=dev' },
      { kind: 'working', dur: 5, tool: 'grep', hint: 'eval\\(' },
      { kind: 'resting', dur: 12 },
    ],
  },
  {
    id: 'demo-gardener', agent: 'janitor', title: 'Tidy up unused exports', spawnAfter: 14.4,
    phases: [
      { kind: 'working', dur: 6, tool: 'grep', hint: 'export function' },
      { kind: 'working', dur: 6, tool: 'edit', hint: 'src/lib/legacy.ts' },
      { kind: 'resting', dur: 9 },
    ],
  },
  {
    id: 'demo-scribe', agent: 'documenter', title: 'Update the README quick start', spawnAfter: 16.6,
    phases: [
      { kind: 'working', dur: 5, tool: 'read', hint: 'README.md' },
      { kind: 'working', dur: 8, tool: 'edit', hint: 'README.md' },
      { kind: 'resting', dur: 10 },
    ],
  },
  {
    id: 'demo-starfarer', agent: 'observer', title: 'Sketch the release train map', spawnAfter: 18.8,
    phases: [
      { kind: 'working', dur: 7, tool: 'read', hint: 'docs/roadmap.md' },
      { kind: 'working', dur: 5, tool: 'write', hint: 'docs/release-plan.md' },
      { kind: 'resting', dur: 12 },
    ],
  },
];

/** Cross-harness cast: the demo shows OpenCode, Claude Code and Codex badges side by side. */
const DEMO_HARNESS: Record<string, string> = {
  'demo-scout': 'claude-code',
  'demo-artisan': 'opencode',
  'demo-painter': 'claude-code',
  'demo-scout2': 'codex',
  'demo-inspector': 'opencode',
  'demo-warden': 'claude-code',
  'demo-gardener': 'codex',
  'demo-scribe': 'opencode',
  'demo-starfarer': 'claude-code',
};

/** A second, solo root: stock Codex with no orchestrator, heads to the workshop itself. */
const CODEX_SOLO_PHASES: Phase[] = [
  { kind: 'working', dur: 8, tool: 'read', hint: 'src/api/settings.ts' },
  { kind: 'working', dur: 9, tool: 'exec', hint: 'npm test -- settings' },
  { kind: 'resting', dur: 7 },
];

function phaseAt(agent: DemoAgent, t: number): { phase: Phase; offset: number; cycle: number; updatedAt: number; startedAt: number } | null {
  if (t < 0) return null;
  const total = agent.phases.reduce((sum, p) => sum + p.dur, 0);
  const cycle = Math.floor(t / total);
  let cursor = cycle * total;
  for (const phase of agent.phases) {
    if (t < cursor + phase.dur) {
      return { phase, offset: t - cursor, cycle, updatedAt: 0, startedAt: cursor };
    }
    cursor += phase.dur;
  }
  return { phase: agent.phases[agent.phases.length - 1], offset: 0, cycle, updatedAt: 0, startedAt: cursor };
}

export class DemoAdapter implements AgentSourceAdapter {
  id = 'demo';
  label = 'Demo mode';
  kind = 'demo' as const;
  private startedAt = Date.now();

  reset() {
    this.startedAt = Date.now();
  }

  async detect(_ctx: AdapterContext): Promise<AdapterDetection> {
    return { available: true, version: null, note: null };
  }

  async listProjects(_ctx?: AdapterContext): Promise<ProjectCandidate[]> {
    return [];
  }

  async snapshot(_ctx: AdapterContext): Promise<SourceSnapshot> {
    const now = Date.now();
    const elapsed = (now - this.startedAt) / 1000;
    const sessions: RawAgentSession[] = [];

    // The keeper at the notice board always runs the show.
    let justSpawned = false;
    for (const agent of AGENTS) {
      const spawn = agent.spawnAfter;
      if (elapsed >= spawn && elapsed < spawn + 2.4) justSpawned = true;
    }
    sessions.push({
      id: 'demo-root',
      parentId: null,
      title: 'Ship the Moonpetal festival site',
      agent: 'orchestrator',
      active: true,
      currentTool: justSpawned ? 'task' : null,
      toolStatus: justSpawned ? 'running' : null,
      toolHint: justSpawned ? 'hand out a job ticket' : null,
      model: 'demo/orchestrator',
      tokens: Math.floor(elapsed * 95),
      cost: 0.02 + elapsed * 0.001,
      createdAt: this.startedAt,
      updatedAt: now,
      outcome: null,
      harness: 'opencode',
    });

    // Solo Codex root (no orchestrator, no subagents): adaptive routing sends it to the workshop.
    const cs = Math.max(0, elapsed - 4.0);
    if (elapsed >= 4.0) {
      const total = CODEX_SOLO_PHASES.reduce((sum, p) => sum + p.dur, 0);
      let tIn = cs % total;
      let cur = CODEX_SOLO_PHASES[0];
      let start = 0;
      for (const ph of CODEX_SOLO_PHASES) {
        if (tIn < ph.dur) {
          cur = ph;
          break;
        }
        tIn -= ph.dur;
        start += ph.dur;
      }
      const resting = cur.kind === 'resting';
      sessions.push({
        id: 'demo-codex',
        parentId: null,
        title: 'Refactor the settings API',
        agent: 'codex',
        harness: 'codex',
        active: !resting,
        currentTool: resting ? null : (cur.tool ?? null),
        toolStatus: resting ? 'completed' : 'running',
        toolHint: resting ? null : (cur.hint ?? null),
        model: 'codex/gpt-6.3-codex',
        tokens: Math.floor(cs * 70),
        cost: null,
        createdAt: this.startedAt + 4000,
        updatedAt: resting ? this.startedAt + (4000 + start + cur.dur) * 1000 : now,
        outcome: resting ? 'succeeded' : null,
        directory: null,
      });
    }

    for (let i = 0; i < AGENTS.length; i++) {
      const agent = AGENTS[i];
      const t = elapsed - agent.spawnAfter;
      const at = phaseAt(agent, t);
      if (!at) continue;
      const { phase, offset, cycle, startedAt: phaseStart } = at;
      const base = {
        id: agent.id,
        parentId: 'demo-root',
        title: agent.title,
        agent: agent.agent,
        model: 'demo/worker',
        harness: DEMO_HARNESS[agent.id] ?? 'opencode',
        createdAt: this.startedAt + agent.spawnAfter * 1000,
        directory: null,
        cost: null,
        tokens: Math.floor((t + 1) * 55),
        outcome: null,
      } as const;

      const phaseStartAbs = this.startedAt + (agent.spawnAfter + phaseStart) * 1000 + offset * 0;
      if (phase.kind === 'resting') {
        sessions.push({
          ...base,
          active: false,
          currentTool: null,
          toolStatus: 'completed',
          toolHint: null,
          updatedAt: phaseStartAbs,
          outcome: 'succeeded',
        });
      } else if (phase.kind === 'waiting') {
        sessions.push({
          ...base,
          active: true,
          waiting: true,
          currentTool: null,
          toolStatus: null,
          toolHint: null,
          updatedAt: now,
        });
      } else {
        sessions.push({
          ...base,
          active: true,
          waiting: false,
          currentTool: phase.tool ?? null,
          toolStatus: 'running',
          toolHint: phase.hint ?? null,
          updatedAt: now,
        });
      }
      void cycle;
      void i;
    }

    return {
      sourceId: 'demo',
      label: 'Demo mode',
      connected: true,
      version: null,
      note: null,
      sessions,
      capturedAt: now,
    };
  }
}

export const demoAdapter = new DemoAdapter();
