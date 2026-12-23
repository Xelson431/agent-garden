import { describe, expect, it } from 'vitest';
import {
  CUE_GAPS_MS,
  DEFAULT_AGENT_ENABLED,
  DEFAULT_AGENT_VOLUME,
  ROLE_IDS,
  SNORE_FIRST_MAX_MS,
  SNORE_FIRST_MIN_MS,
  SNORE_MAX_MS,
  SNORE_MIN_MS,
  STEP_INTERVAL_MS,
  WORK_CUES,
  allowAgentCue,
  createCueGate,
  emitAgentCue,
  subscribeAgentCues,
  workCueCadence,
} from '../src/web/lib/agentSounds';

describe('agent cue definitions', () => {
  it('gives every role a signature work cue with a gentle cadence and low defaults', () => {
    expect(ROLE_IDS).toEqual([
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
    ]);
    for (const role of ROLE_IDS) {
      expect(WORK_CUES[role].label.length).toBeGreaterThan(3);
      expect(WORK_CUES[role].cadence).toBeGreaterThanOrEqual(0.7);
      expect(WORK_CUES[role].cadence).toBeLessThanOrEqual(2.2);
      expect(workCueCadence(role)).toBe(WORK_CUES[role].cadence);
    }
    expect(WORK_CUES.artisan.label).toMatch(/anvil/);
    expect(DEFAULT_AGENT_ENABLED).toBe(true);
    expect(DEFAULT_AGENT_VOLUME).toBeGreaterThanOrEqual(35);
    expect(DEFAULT_AGENT_VOLUME).toBeLessThanOrEqual(50);
    expect(STEP_INTERVAL_MS).toBeGreaterThanOrEqual(280);
    expect(SNORE_FIRST_MIN_MS).toBeLessThan(SNORE_FIRST_MAX_MS);
    expect(SNORE_MIN_MS).toBeLessThan(SNORE_MAX_MS);
  });
});

describe('allowAgentCue', () => {
  it('enforces global, per-kind and per-role gaps', () => {
    const gate = createCueGate();
    expect(allowAgentCue(gate, { kind: 'work', role: 'artisan' }, 1000)).toBe(true);
    expect(allowAgentCue(gate, { kind: 'work', role: 'artisan' }, 1200)).toBe(false);
    // Different role allowed after the global work gap.
    expect(allowAgentCue(gate, { kind: 'work', role: 'scout' }, 1000 + CUE_GAPS_MS.workGlobal + 1)).toBe(true);
    // Same role blocked by its longer per-role gap.
    const gate2 = createCueGate();
    expect(allowAgentCue(gate2, { kind: 'work', role: 'artisan' }, 1000)).toBe(true);
    expect(allowAgentCue(gate2, { kind: 'work', role: 'artisan' }, 1000 + CUE_GAPS_MS.workGlobal + 10)).toBe(false);
    expect(
      allowAgentCue(gate2, { kind: 'work', role: 'artisan' }, 1000 + CUE_GAPS_MS.workPerRole + 1),
    ).toBe(true);

    const gate3 = createCueGate();
    expect(allowAgentCue(gate3, { kind: 'step', role: 'scout' }, 2000)).toBe(true);
    expect(allowAgentCue(gate3, { kind: 'step', role: 'scout' }, 2000 + CUE_GAPS_MS.step - 1)).toBe(false);
    expect(allowAgentCue(gate3, { kind: 'snore', role: 'keeper' }, 4000)).toBe(true);
    expect(allowAgentCue(gate3, { kind: 'snore', role: 'keeper' }, 4000 + CUE_GAPS_MS.snore - 1)).toBe(false);
    expect(allowAgentCue(gate3, { kind: 'done', role: 'painter' }, 6000)).toBe(true);
    expect(allowAgentCue(gate3, { kind: 'done', role: 'painter' }, 6000 + CUE_GAPS_MS.done - 1)).toBe(false);
  });

  it('rejects non-finite timestamps and leaves the gate untouched', () => {
    const gate = createCueGate();
    expect(allowAgentCue(gate, { kind: 'step', role: 'helper' }, NaN)).toBe(false);
    expect(allowAgentCue(gate, { kind: 'step', role: 'helper' }, Infinity)).toBe(false);
    expect(gate.lastAny).toBe(-Infinity);
    expect(allowAgentCue(gate, { kind: 'step', role: 'helper' }, 0)).toBe(true);
  });
});

describe('agent cue bus', () => {
  it('delivers cues to subscribers, isolates listener errors and unsubscribes', () => {
    const seen: string[] = [];
    const offBad = subscribeAgentCues(() => {
      throw new Error('boom');
    });
    const off = subscribeAgentCues((cue) => seen.push(`${cue.kind}:${cue.role}`));
    expect(() => emitAgentCue({ kind: 'work', role: 'artisan' })).not.toThrow();
    expect(() => emitAgentCue({ kind: 'snore', role: 'keeper' })).not.toThrow();
    expect(seen).toEqual(['work:artisan', 'snore:keeper']);
    off();
    emitAgentCue({ kind: 'done', role: 'painter' });
    expect(seen).toEqual(['work:artisan', 'snore:keeper']);
    offBad();
  });
});
