import type { RoleId } from '../../shared/types';

/**
 * Garden life sounds: gentle signature work cues per role (only while an agent
 * is actually working), soft footsteps while walking, a quiet shared snore for
 * nappers and a tiny done chime. Pure definitions + cue gate live here so the
 * renderer (`world.ts`) and the synth engine (`ambientAudio.ts`) share them and
 * unit tests can run without audio hardware. Everything is synthesized live —
 * no audio files, samples or network.
 */

export type AgentCueKind = 'work' | 'step' | 'snore' | 'done';

export interface AgentCue {
  kind: AgentCueKind;
  role: RoleId;
}

export const ROLE_IDS: readonly RoleId[] = [
  'keeper',
  'artisan',
  'scout',
  'painter',
  'inspector',
  'warden',
  'gardener',
  'scribe',
  'starfarer',
  'helper',
];

export interface WorkCueDef {
  /** Human description used in tests/docs. */
  label: string;
  /** Seconds between signature work cues for this role (jittered in the world). */
  cadence: number;
}

export const WORK_CUES: Record<RoleId, WorkCueDef> = {
  keeper: { label: 'ticket stamp', cadence: 1.45 },
  artisan: { label: 'anvil tap', cadence: 0.92 },
  scout: { label: 'keyboard ticks', cadence: 0.78 },
  painter: { label: 'brush strokes', cadence: 0.84 },
  inspector: { label: 'approval stamp', cadence: 1.5 },
  warden: { label: 'lantern chime', cadence: 1.95 },
  gardener: { label: 'watering can', cadence: 1.15 },
  scribe: { label: 'pen scratch', cadence: 0.8 },
  starfarer: { label: 'telescope hum', cadence: 2.1 },
  helper: { label: 'tool tinker', cadence: 1.0 },
};

export const DEFAULT_AGENT_ENABLED = true;
/** Soft default (0..100) so life cues sit under the ambient beds. */
export const DEFAULT_AGENT_VOLUME = 45;
/** Footstep spacing for walkers, in milliseconds (before jitter). */
export const STEP_INTERVAL_MS = 360;
/** First snore delay range after lying down, and rest between snores. */
export const SNORE_FIRST_MIN_MS = 1400;
export const SNORE_FIRST_MAX_MS = 3200;
export const SNORE_MIN_MS = 3400;
export const SNORE_MAX_MS = 6800;

export function workCueCadence(role: RoleId): number {
  return (WORK_CUES[role] ?? WORK_CUES.helper).cadence;
}

/* ------------------------------------------------------------------ */
/*  Cue gate: keeps overlapping agents from turning into a cacophony   */
/* ------------------------------------------------------------------ */

export interface CueGate {
  lastAny: number;
  lastStep: number;
  lastSnore: number;
  lastDone: number;
  lastWorkGlobal: number;
  lastWorkByRole: Partial<Record<RoleId, number>>;
}

export const CUE_GAPS_MS = {
  any: 85,
  step: 125,
  snore: 1500,
  done: 450,
  workGlobal: 150,
  workPerRole: 420,
} as const;

export function createCueGate(): CueGate {
  return {
    lastAny: -Infinity,
    lastStep: -Infinity,
    lastSnore: -Infinity,
    lastDone: -Infinity,
    lastWorkGlobal: -Infinity,
    lastWorkByRole: {},
  };
}

/** Returns true and records the cue when it fits the per-kind / global gaps. */
export function allowAgentCue(gate: CueGate, cue: AgentCue, nowMs: number): boolean {
  if (!Number.isFinite(nowMs)) return false;
  if (nowMs - gate.lastAny < CUE_GAPS_MS.any) return false;
  if (cue.kind === 'step') {
    if (nowMs - gate.lastStep < CUE_GAPS_MS.step) return false;
    gate.lastStep = nowMs;
  } else if (cue.kind === 'snore') {
    if (nowMs - gate.lastSnore < CUE_GAPS_MS.snore) return false;
    gate.lastSnore = nowMs;
  } else if (cue.kind === 'done') {
    if (nowMs - gate.lastDone < CUE_GAPS_MS.done) return false;
    gate.lastDone = nowMs;
  } else {
    const role = cue.role in WORK_CUES ? cue.role : 'helper';
    if (nowMs - gate.lastWorkGlobal < CUE_GAPS_MS.workGlobal) return false;
    if (nowMs - (gate.lastWorkByRole[role] ?? -Infinity) < CUE_GAPS_MS.workPerRole) return false;
    gate.lastWorkGlobal = nowMs;
    gate.lastWorkByRole[role] = nowMs;
  }
  gate.lastAny = nowMs;
  return true;
}

/* ------------------------------------------------------------------ */
/*  Tiny in-page bus: WorldStage/world emits cues, MusicPlayer synth   */
/* ------------------------------------------------------------------ */

type CueListener = (cue: AgentCue) => void;
const cueListeners = new Set<CueListener>();

export function subscribeAgentCues(listener: CueListener): () => void {
  cueListeners.add(listener);
  return () => {
    cueListeners.delete(listener);
  };
}

export function emitAgentCue(cue: AgentCue): void {
  for (const listener of cueListeners) {
    try {
      listener(cue);
    } catch {
      /* never let a listener break the game loop */
    }
  }
}
