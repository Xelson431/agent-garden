/**
 * Ambient soundscape + Garden life mixer. Seven nature beds and a set of soft
 * agent one-shots (work signatures, footsteps, snores, done chime) are
 * synthesized live with the Web Audio API (looped noise buffers, filters,
 * oscillators, sparse scheduled events) — no audio files, samples or network.
 * Pure config helpers live next to the engine so tests can run in node without
 * audio hardware.
 */

import {
  DEFAULT_AGENT_ENABLED,
  DEFAULT_AGENT_VOLUME,
  allowAgentCue,
  createCueGate,
  type AgentCue,
} from './agentSounds';
import type { RoleId } from '../../shared/types';

export type AmbientId = 'rain' | 'wind' | 'crickets' | 'birds' | 'stream' | 'campfire' | 'waves';

export interface AmbientSoundDef {
  id: AmbientId;
  label: string;
  defaultVolume: number;
}

export const AMBIENT_SOUNDS: readonly AmbientSoundDef[] = [
  { id: 'rain', label: 'Rain', defaultVolume: 48 },
  { id: 'wind', label: 'Wind', defaultVolume: 46 },
  { id: 'crickets', label: 'Crickets', defaultVolume: 46 },
  { id: 'birds', label: 'Birds', defaultVolume: 46 },
  { id: 'stream', label: 'Stream', defaultVolume: 52 },
  { id: 'campfire', label: 'Campfire', defaultVolume: 48 },
  { id: 'waves', label: 'Waves', defaultVolume: 52 },
];

export const AMBIENT_IDS: readonly AmbientId[] = AMBIENT_SOUNDS.map((s) => s.id);

export interface AmbientSoundState {
  enabled: boolean;
  volume: number;
}

export interface AmbientAgentsState {
  enabled: boolean;
  volume: number;
}

export interface AmbientConfig {
  master: number;
  sounds: Record<AmbientId, AmbientSoundState>;
  /** Garden life layer: agent work cues, footsteps, snores and done chimes. */
  agents: AmbientAgentsState;
}

export interface AmbientPreset {
  id: string;
  label: string;
  /** Curated mix: each listed bed is enabled at this volume; unlisted beds are off. */
  mix: Partial<Record<AmbientId, number>>;
}

/**
 * Generic mood presets (never named after maps). Each map simply picks one of
 * these as its default bed mix — see MAP_AMBIENT_PRESETS below.
 */
export const AMBIENT_PRESETS: readonly AmbientPreset[] = [
  { id: 'morning', label: 'Morning', mix: { birds: 46, stream: 46, wind: 30 } },
  { id: 'woodland', label: 'Woodland', mix: { stream: 44, wind: 34, birds: 30, crickets: 18 } },
  { id: 'gentle-rain', label: 'Gentle rain', mix: { rain: 46, wind: 20, campfire: 24 } },
  { id: 'dusk', label: 'Fireside dusk', mix: { campfire: 44, crickets: 30, stream: 24, wind: 16 } },
  { id: 'starry-night', label: 'Starry night', mix: { crickets: 40, wind: 34, campfire: 16 } },
  { id: 'sea-breeze', label: 'Sea breeze', mix: { waves: 48, wind: 30, birds: 24 } },
  { id: 'off', label: 'Off', mix: {} },
];

/**
 * Internal map → default ambient preset. Reasoning by map mood; several maps
 * share a preset. The UI never exposes this table — presets stay generic.
 */
export const MAP_AMBIENT_PRESETS: Readonly<Record<string, string>> = {
  'garden-square': 'morning',
  'riverside-market': 'morning',
  'pinehollow-camp': 'woodland',
  'amberfield-farm': 'woodland',
  'lantern-works': 'gentle-rain',
  'moonpetal-market': 'dusk',
  'frostpeak-observatory': 'starry-night',
  'tidewater-pier': 'sea-breeze',
  'lagoon-docks': 'sea-breeze',
};

export const DEFAULT_MAP_PRESET = 'morning';

export const AMBIENT_STORAGE_KEY = 'agent-garden:ambient';
export const DEFAULT_MASTER_VOLUME = 60;
export const FADE_SECONDS = 0.4;
/** Master gain is the squared slider value times this scale (60% → ~0.94). */
export const MASTER_GAIN_SCALE = 2.6;
/** Garden-life layer gain scale; low default volume keeps cues under the beds. */
export const AGENT_GAIN_SCALE = 2.2;

/* ------------------------------------------------------------------ */
/*  Pure helpers: clamping, defaults, validation, presets              */
/* ------------------------------------------------------------------ */

/** Clamps a slider value to an integer 0..100; non-numeric input returns fallback. */
export function clampVolume(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(100, Math.max(0, Math.round(value)))
    : fallback;
}

/** Square-law slider curve shared by per-sound, garden-life and master volumes. */
export function volumeToGain(volume: number): number {
  const v = clampVolume(volume, 0) / 100;
  return v * v;
}

export function defaultAmbientConfig(): AmbientConfig {
  const sounds = {} as Record<AmbientId, AmbientSoundState>;
  for (const sound of AMBIENT_SOUNDS) sounds[sound.id] = { enabled: false, volume: sound.defaultVolume };
  return {
    master: DEFAULT_MASTER_VOLUME,
    sounds,
    agents: { enabled: DEFAULT_AGENT_ENABLED, volume: DEFAULT_AGENT_VOLUME },
  };
}

/** Merges untrusted stored data onto defaults, clamping every field. */
export function normalizeAmbientConfig(data: unknown): AmbientConfig {
  const config = defaultAmbientConfig();
  if (!data || typeof data !== 'object' || Array.isArray(data)) return config;
  const record = data as { master?: unknown; sounds?: unknown; agents?: unknown };
  config.master = clampVolume(record.master, DEFAULT_MASTER_VOLUME);
  const rawAgents = record.agents;
  if (rawAgents && typeof rawAgents === 'object' && !Array.isArray(rawAgents)) {
    const agents = rawAgents as { enabled?: unknown; volume?: unknown };
    config.agents = {
      enabled: agents.enabled === undefined ? DEFAULT_AGENT_ENABLED : agents.enabled === true,
      volume: clampVolume(agents.volume, DEFAULT_AGENT_VOLUME),
    };
  }
  const rawSounds = record.sounds;
  if (rawSounds && typeof rawSounds === 'object' && !Array.isArray(rawSounds)) {
    const sounds = rawSounds as Record<string, unknown>;
    for (const def of AMBIENT_SOUNDS) {
      const entry = sounds[def.id];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const { enabled, volume } = entry as { enabled?: unknown; volume?: unknown };
      config.sounds[def.id] = {
        enabled: enabled === true,
        volume: clampVolume(volume, def.defaultVolume),
      };
    }
  }
  return config;
}

export interface AmbientStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): AmbientStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Returns the stored config only when a valid one exists; null on first run / corrupt data. */
export function readStoredAmbientConfig(storage?: AmbientStorage | null): AmbientConfig | null {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return null;
  try {
    const raw = store.getItem(AMBIENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return normalizeAmbientConfig(parsed);
  } catch {
    return null;
  }
}

export function readAmbientConfig(storage?: AmbientStorage | null): AmbientConfig {
  return readStoredAmbientConfig(storage) ?? defaultAmbientConfig();
}

export function writeAmbientConfig(config: AmbientConfig, storage?: AmbientStorage | null): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  const clean = normalizeAmbientConfig(config);
  try {
    store.setItem(
      AMBIENT_STORAGE_KEY,
      JSON.stringify({ version: 2, master: clean.master, sounds: clean.sounds, agents: clean.agents }),
    );
  } catch {
    // Storage can be unavailable (private mode/quota); settings still apply this visit.
  }
}

export function presetById(id: string): AmbientPreset | undefined {
  return AMBIENT_PRESETS.find((p) => p.id === id);
}

/** Internal: which generic preset a map uses by default. */
export function mapAmbientPreset(mapId: string | null | undefined): string {
  return (mapId && MAP_AMBIENT_PRESETS[mapId]) || DEFAULT_MAP_PRESET;
}

/** Applies a preset's curated mix (enabled beds + their volumes); master and garden life stay untouched. */
export function applyAmbientPreset(
  config: AmbientConfig,
  presetOrId: AmbientPreset | string,
): AmbientConfig {
  const preset = typeof presetOrId === 'string' ? presetById(presetOrId) : presetOrId;
  const mix = preset?.mix ?? {};
  const sounds = {} as Record<AmbientId, AmbientSoundState>;
  for (const def of AMBIENT_SOUNDS) {
    const level = mix[def.id];
    sounds[def.id] =
      level === undefined
        ? { enabled: false, volume: config.sounds[def.id]?.volume ?? def.defaultVolume }
        : { enabled: true, volume: clampVolume(level, def.defaultVolume) };
  }
  return { master: config.master, sounds, agents: { ...config.agents } };
}

/** Config for first launch (no stored settings): the map's default preset on fresh defaults. */
export function mapAmbientConfig(mapId: string | null | undefined): AmbientConfig {
  return applyAmbientPreset(defaultAmbientConfig(), mapAmbientPreset(mapId));
}

/** True when at least one ambient bed or the Garden life layer is switched on. */
export function hasEnabledAmbient(config: AmbientConfig): boolean {
  return AMBIENT_IDS.some((id) => config.sounds[id]?.enabled) || config.agents.enabled;
}

export function activePresetId(config: AmbientConfig): string | null {
  for (const preset of AMBIENT_PRESETS) {
    let matches = true;
    for (const def of AMBIENT_SOUNDS) {
      const mixLevel = preset.mix[def.id];
      const state = config.sounds[def.id];
      if (mixLevel === undefined) {
        if (state.enabled) {
          matches = false;
          break;
        }
      } else if (!state.enabled || state.volume !== clampVolume(mixLevel, def.defaultVolume)) {
        matches = false;
        break;
      }
    }
    if (matches) return preset.id;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Web Audio environment                                              */
/* ------------------------------------------------------------------ */

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as typeof window & { webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function isAmbientAudioSupported(): boolean {
  return getAudioContextCtor() !== null;
}

/** Relative loudness trim per bed so the seven sounds sit at similar perceived levels. */
const BED_TRIMS: Record<AmbientId, number> = {
  rain: 0.7,
  wind: 0.3,
  crickets: 0.55,
  birds: 1.8,
  stream: 0.34,
  campfire: 0.26,
  waves: 0.3,
};

interface NoiseBank {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
}
type NoiseColor = keyof NoiseBank;

function normalizeNoise(data: Float32Array, targetRms = 0.5): void {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  const rms = Math.sqrt(sum / Math.max(1, data.length)) || 1;
  const scale = targetRms / rms;
  for (let i = 0; i < data.length; i++) data[i] *= scale;
}

/** 6 s white, pink (Paul Kellet filter) and brown (leaky integrator) loops, RMS-matched. */
function createNoiseBuffers(ctx: AudioContext): NoiseBank {
  const length = Math.max(1, Math.floor(ctx.sampleRate * 6));
  const make = () => ctx.createBuffer(1, length, ctx.sampleRate);
  const white = make();
  const pink = make();
  const brown = make();
  const w = white.getChannelData(0);
  const p = pink.getChannelData(0);
  const b = brown.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let last = 0;
  for (let i = 0; i < length; i++) {
    const x = Math.random() * 2 - 1;
    w[i] = x;
    b0 = 0.99886 * b0 + x * 0.0555179;
    b1 = 0.99332 * b1 + x * 0.0750759;
    b2 = 0.969 * b2 + x * 0.153852;
    b3 = 0.8665 * b3 + x * 0.3104856;
    b4 = 0.55 * b4 + x * 0.5329522;
    b5 = -0.7616 * b5 - x * 0.016898;
    p[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362;
    b6 = x * 0.115926;
    last = (last + 0.02 * x) / 1.02;
    b[i] = last;
  }
  normalizeNoise(w);
  normalizeNoise(p);
  normalizeNoise(b);
  return { white, pink, brown };
}

function makePanner(ctx: AudioContext, value: number): AudioNode {
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, value));
    return panner;
  }
  return ctx.createGain();
}

type Timer = ReturnType<typeof setTimeout>;

interface Scheduler {
  later(fn: () => void, ms: number): void;
  stop(): void;
}

function createScheduler(): Scheduler {
  const timers = new Set<Timer>();
  let alive = true;
  return {
    later(fn, ms) {
      if (!alive) return;
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (alive) fn();
      }, Math.max(0, ms));
      timers.add(timer);
    },
    stop() {
      alive = false;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    },
  };
}

/** Shared builder for one sound bed: tracks persistent nodes and owns the bed's output gain. */
class Bed {
  readonly output: GainNode;
  readonly sched = createScheduler();
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];

  constructor(
    readonly ctx: AudioContext,
    master: GainNode,
    readonly noises: NoiseBank,
  ) {
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    this.output.connect(master);
    this.nodes.push(this.output);
  }

  track<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  gain(value = 1): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    return this.track(g);
  }

  filter(type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return this.track(f);
  }

  filterGain(type: BiquadFilterType, freq: number, q: number, gainDb: number): BiquadFilterNode {
    const f = this.filter(type, freq, q);
    f.gain.value = gainDb;
    return f;
  }

  pan(value: number): AudioNode {
    return this.track(makePanner(this.ctx, value));
  }

  osc(type: OscillatorType, freq: number): OscillatorNode {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.start();
    this.sources.push(osc);
    this.nodes.push(osc);
    return osc;
  }

  noiseLoop(playbackRate = 1, color: NoiseColor = 'pink'): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noises[color];
    src.loop = true;
    src.playbackRate.value = playbackRate;
    const offset = Math.random() * Math.max(0, src.buffer.duration - 0.05);
    src.start(0, offset);
    this.sources.push(src);
    this.nodes.push(src);
    return src;
  }

  /** Slow sine modulation of an AudioParam (gusts, drift, flutter). */
  lfo(freq: number, depth: number, target: AudioParam): OscillatorNode {
    const osc = this.osc('sine', freq);
    const depthGain = this.gain(depth);
    osc.connect(depthGain);
    depthGain.connect(target);
    return osc;
  }

  dispose(): void {
    this.sched.stop();
    for (const src of this.sources) {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    }
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        /* already detached */
      }
    }
  }
}

function holdParam(param: AudioParam, now: number): void {
  try {
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(now);
      return;
    }
  } catch {
    /* fall through to the older two-step form */
  }
  try {
    param.cancelScheduledValues(now);
  } catch {
    /* ignore */
  }
  param.setValueAtTime(param.value, now);
}

/* ------------------------------------------------------------------ */
/*  One-shot synth primitives                                          */
/* ------------------------------------------------------------------ */

const rnd = (min: number, max: number) => min + Math.random() * (max - min);

interface BlipOpts {
  type?: OscillatorType;
  f0: number;
  f1?: number;
  t: number;
  dur: number;
  peak: number;
  attack?: number;
  pan?: number;
  lp?: number;
  q?: number;
  vibratoHz?: number;
  vibratoDepth?: number;
}

/** Soft enveloped oscillator tone with optional low-pass and vibrato. */
function blip(ctx: AudioContext, out: AudioNode, o: BlipOpts): void {
  const { t, dur, peak } = o;
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1 !== undefined && o.f1 !== o.f0) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + dur);
  }
  const extra: AudioNode[] = [osc];
  if (o.vibratoHz) {
    const v = ctx.createOscillator();
    v.frequency.value = o.vibratoHz;
    const vd = ctx.createGain();
    vd.gain.value = o.vibratoDepth ?? 30;
    v.connect(vd);
    vd.connect(osc.frequency);
    v.start(t);
    v.stop(t + dur + 0.05);
    extra.push(v, vd);
  }
  let head: AudioNode = osc;
  if (o.lp) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lp;
    f.Q.value = o.q ?? 0.7;
    head.connect(f);
    head = f;
    extra.push(f);
  }
  const g = ctx.createGain();
  const attack = Math.min(o.attack ?? 0.008, dur * 0.45);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  head.connect(g);
  const p = makePanner(ctx, o.pan ?? 0);
  g.connect(p);
  p.connect(out);
  extra.push(g, p);
  osc.start(t);
  osc.stop(t + dur + 0.06);
  osc.onended = () => {
    for (const n of extra) {
      try {
        n.disconnect();
      } catch {
        /* already detached */
      }
    }
  };
}

interface BurstOpts {
  t: number;
  dur: number;
  peak: number;
  type?: BiquadFilterType;
  freq: number;
  q?: number;
  pan?: number;
  rate?: number;
  attack?: number;
  sweepTo?: number;
  lp?: number;
}

/** Short filtered-noise burst (paper, brush, step, stamp, crackle). */
function noiseBurst(
  ctx: AudioContext,
  out: AudioNode,
  noise: AudioBuffer,
  o: BurstOpts,
): void {
  const { t, dur, peak } = o;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = o.rate ?? 1;
  const f = ctx.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq, t);
  f.Q.value = o.q ?? 0.8;
  if (o.sweepTo !== undefined) {
    f.frequency.exponentialRampToValueAtTime(Math.max(20, o.sweepTo), t + dur);
  }
  const g = ctx.createGain();
  const attack = Math.min(o.attack ?? 0.006, dur * 0.4);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const p = makePanner(ctx, o.pan ?? 0);
  let head: AudioNode = src;
  if (o.lp) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = o.lp;
    lp.Q.value = 0.7;
    src.connect(lp);
    head = lp;
  }
  head.connect(f);
  f.connect(g);
  g.connect(p);
  p.connect(out);
  const offset = Math.random() * Math.max(0, noise.duration - 0.1);
  src.start(t, offset, dur + 0.02);
  src.onended = () => {
    try {
      f.disconnect();
      g.disconnect();
      p.disconnect();
    } catch {
      /* already detached */
    }
  };
}

/* ------------------------------------------------------------------ */
/*  Agent life one-shots                                               */
/* ------------------------------------------------------------------ */

/** Role signature work cue — soft, short, lower-mid heavy (no harsh clangs). */
function playWorkCue(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, role: RoleId, t: number): void {
  const pan = rnd(-0.25, 0.25);
  switch (role) {
    case 'artisan': {
      // Anvil tap: hammer thump + warm inharmonic ring (musical, never a harsh clang).
      const base = rnd(560, 650);
      blip(ctx, out, { f0: 115, f1: 72, t, dur: 0.05, peak: 0.12, attack: 0.004, pan, lp: 320 });
      blip(ctx, out, { f0: base, t, dur: 0.32, peak: 0.17, attack: 0.004, pan, lp: 2200 });
      blip(ctx, out, { f0: base * 1.5, t, dur: 0.24, peak: 0.08, attack: 0.004, pan, lp: 2100 });
      blip(ctx, out, { f0: base * 2.25, t, dur: 0.16, peak: 0.035, attack: 0.003, pan, lp: 2000 });
      break;
    }
    case 'keeper': {
      // Ticket stamp: soft paper-and-stamp thump.
      blip(ctx, out, { f0: 132, f1: 86, t, dur: 0.11, peak: 0.2, attack: 0.006, pan, lp: 420 });
      noiseBurst(ctx, out, noise, { t: t + 0.012, dur: 0.06, peak: 0.08, freq: 760, q: 0.7, pan });
      break;
    }
    case 'inspector': {
      // Approval stamp + small tick.
      blip(ctx, out, { f0: 158, f1: 108, t, dur: 0.09, peak: 0.17, attack: 0.005, pan, lp: 460 });
      noiseBurst(ctx, out, noise, { t, dur: 0.045, peak: 0.07, freq: 900, q: 0.8, pan });
      noiseBurst(ctx, out, noise, { t: t + 0.05, dur: 0.02, peak: 0.045, freq: 1700, q: 1.1, pan });
      break;
    }
    case 'scout': {
      // Soft keyboard ticks (three tiny taps + a hint of key body).
      for (let i = 0; i < 3; i++) {
        const at = t + i * rnd(0.05, 0.07);
        noiseBurst(ctx, out, noise, {
          t: at,
          dur: 0.012,
          peak: 0.05 * rnd(0.8, 1.15),
          freq: rnd(1500, 2150),
          q: 1.4,
          pan,
        });
        blip(ctx, out, { type: 'triangle', f0: rnd(480, 560), t: at, dur: 0.02, peak: 0.02, attack: 0.003, pan, lp: 1400 });
      }
      break;
    }
    case 'painter': {
      // Brush strokes on paper: two gentle airy swishes.
      noiseBurst(ctx, out, noise, { t, dur: 0.16, peak: 0.065, freq: 620, sweepTo: 880, q: 0.6, attack: 0.04, pan });
      noiseBurst(ctx, out, noise, {
        t: t + 0.17,
        dur: 0.15,
        peak: 0.052,
        freq: 820,
        sweepTo: 580,
        q: 0.6,
        attack: 0.04,
        pan: -pan,
      });
      break;
    }
    case 'warden': {
      // Portable lantern: soft warm chime (C5 + G5 + quiet C6).
      blip(ctx, out, { f0: 523, t, dur: 0.7, peak: 0.065, attack: 0.012, pan, lp: 2400 });
      blip(ctx, out, { f0: 784, t, dur: 0.55, peak: 0.032, attack: 0.014, pan, lp: 2200 });
      blip(ctx, out, { f0: 1046, t, dur: 0.4, peak: 0.014, attack: 0.016, pan, lp: 2000 });
      break;
    }
    case 'gardener': {
      // Watering-can sweep + two soft leaf/water plinks.
      noiseBurst(ctx, out, noise, { t, dur: 0.35, peak: 0.045, freq: 700, sweepTo: 1400, q: 0.6, attack: 0.12, pan });
      blip(ctx, out, { f0: rnd(780, 920), f1: 1200, t: t + 0.16, dur: 0.08, peak: 0.02, pan, lp: 1800 });
      blip(ctx, out, { f0: rnd(720, 860), f1: 1120, t: t + 0.26, dur: 0.07, peak: 0.016, pan, lp: 1800 });
      break;
    }
    case 'scribe': {
      // Pen scratches on paper.
      for (let i = 0; i < 3; i++) {
        noiseBurst(ctx, out, noise, {
          t: t + i * rnd(0.085, 0.105),
          dur: rnd(0.06, 0.09),
          peak: 0.042,
          freq: rnd(2100, 2500),
          sweepTo: rnd(2500, 2900),
          q: 0.9,
          attack: 0.015,
          pan,
        });
      }
      break;
    }
    case 'starfarer': {
      // Telescope focus hum with a faint starry overtone.
      blip(ctx, out, { type: 'sine', f0: 210, f1: 320, t, dur: 0.46, peak: 0.055, attack: 0.14, pan, lp: 700 });
      blip(ctx, out, { f0: rnd(860, 940), t, dur: 0.42, peak: 0.018, attack: 0.05, pan, lp: 2000 });
      break;
    }
    case 'helper':
    default: {
      // Tool tinker: two tiny triangle ticks.
      for (let i = 0; i < 2; i++) {
        blip(ctx, out, {
          type: 'triangle',
          f0: rnd(1150, 1550),
          t: t + i * rnd(0.09, 0.14),
          dur: 0.03,
          peak: 0.06,
          attack: 0.003,
          pan,
          lp: 2600,
        });
      }
      noiseBurst(ctx, out, noise, { t, dur: 0.02, peak: 0.03, freq: rnd(1300, 1800), q: 1.2, pan });
      break;
    }
  }
}

function playStep(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number): void {
  const pan = rnd(-0.18, 0.18);
  const pitch = rnd(0.92, 1.08);
  // Soft grass/stone step: short pink-noise brush over a tiny low body tap.
  noiseBurst(ctx, out, noise, {
    t,
    dur: 0.055,
    peak: 0.07 * pitch,
    freq: rnd(300, 760),
    q: 0.8,
    attack: 0.006,
    pan,
    lp: 2000,
  });
  blip(ctx, out, { f0: rnd(92, 112) * pitch, f1: 68 * pitch, t, dur: 0.05, peak: 0.04, attack: 0.004, pan, lp: 260 });
}

function playSnore(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number): void {
  const pan = rnd(-0.2, 0.2);
  const base = rnd(86, 108);
  const dur = rnd(0.62, 0.82);
  const peak = rnd(0.085, 0.115);
  // Soft nasal inhale: a low harmonic "hnnn-rrr" (filtered saw + formant) with gentle flutter,
  // not broadband wind noise. Two formant peaks give it a human nasal buzz.
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(base, t);
  osc.frequency.linearRampToValueAtTime(base * 0.9, t + dur);
  const formant1 = ctx.createBiquadFilter();
  formant1.type = 'bandpass';
  formant1.frequency.value = rnd(330, 420);
  formant1.Q.value = 1.5;
  const formant2 = ctx.createBiquadFilter();
  formant2.type = 'peaking';
  formant2.frequency.value = rnd(700, 900);
  formant2.Q.value = 1.2;
  formant2.gain.value = 6;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1500;
  lp.Q.value = 0.4;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(peak, t + 0.15);
  env.gain.setValueAtTime(peak * rnd(0.85, 1), t + dur * 0.62);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  // Gentle ~26 Hz uvular flutter ("rrr").
  const flut = ctx.createOscillator();
  flut.frequency.value = rnd(23, 29);
  const flutDepth = ctx.createGain();
  flutDepth.gain.value = peak * 0.45;
  flut.connect(flutDepth);
  flutDepth.connect(env.gain);
  const panner = makePanner(ctx, pan);
  osc.connect(formant1);
  formant1.connect(formant2);
  formant2.connect(lp);
  lp.connect(env);
  env.connect(panner);
  panner.connect(out);
  osc.start(t);
  flut.start(t);
  osc.stop(t + dur + 0.06);
  flut.stop(t + dur + 0.06);
  osc.onended = () => {
    try {
      formant1.disconnect();
      formant2.disconnect();
      lp.disconnect();
      env.disconnect();
      panner.disconnect();
      flutDepth.disconnect();
      flut.disconnect();
    } catch {
      /* already detached */
    }
  };
  // A whisper of breathy air behind the buzz (very quiet, warm), plus an occasional soft snort.
  noiseBurst(ctx, out, noise, {
    t: t + 0.02,
    dur: dur * 0.8,
    peak: 0.02,
    freq: rnd(480, 640),
    q: 0.7,
    attack: 0.16,
    pan,
  });
  if (Math.random() < 0.35) {
    const st = t + dur * 0.45;
    const snort = ctx.createOscillator();
    snort.type = 'sawtooth';
    snort.frequency.setValueAtTime(base * 1.25, st);
    snort.frequency.exponentialRampToValueAtTime(base * 0.95, st + 0.16);
    const sf = ctx.createBiquadFilter();
    sf.type = 'bandpass';
    sf.frequency.value = rnd(420, 520);
    sf.Q.value = 1.2;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, st);
    sg.gain.linearRampToValueAtTime(peak * 0.5, st + 0.04);
    sg.gain.exponentialRampToValueAtTime(0.0001, st + 0.18);
    const sp = makePanner(ctx, pan);
    snort.connect(sf);
    sf.connect(sg);
    sg.connect(sp);
    sp.connect(out);
    snort.start(st);
    snort.stop(st + 0.22);
    snort.onended = () => {
      try {
        sf.disconnect();
        sg.disconnect();
        sp.disconnect();
      } catch {
        /* already detached */
      }
    };
  }
}

function playDone(ctx: AudioContext, out: AudioNode, t: number): void {
  const pan = rnd(-0.1, 0.1);
  // Soft rising three-note chime (C5–E5–G5).
  blip(ctx, out, { f0: 523, t, dur: 0.4, peak: 0.085, attack: 0.008, pan, lp: 2600 });
  blip(ctx, out, { f0: 659, t: t + 0.07, dur: 0.45, peak: 0.075, attack: 0.008, pan, lp: 2600 });
  blip(ctx, out, { f0: 784, t: t + 0.14, dur: 0.6, peak: 0.07, attack: 0.008, pan, lp: 2600 });
}

/** 1. Rain — smooth, airy windowsill rain: soft stereo pink wash low-passed at 1.5 kHz, gentle murmur, sparse warm drops (never a wall of hiss). */
function buildRain(bed: Bed): void {
  const { ctx } = bed;
  const out = bed.output;

  // Wide stereo body: two decorrelated pink loops panned left/right, softly low-passed twice.
  const bodyL = bed.noiseLoop(0.92, 'pink');
  const bodyR = bed.noiseLoop(1.05, 'pink');
  const lpL = bed.filter('lowpass', 1500, 0.25);
  const lpR = bed.filter('lowpass', 1450, 0.25);
  const hpL = bed.filter('highpass', 140, 0.4);
  const hpR = bed.filter('highpass', 140, 0.4);
  const gL = bed.gain(0.42);
  const gR = bed.gain(0.42);
  const panL = bed.pan(-0.35);
  const panR = bed.pan(0.35);
  bodyL.connect(hpL); hpL.connect(lpL); lpL.connect(gL); gL.connect(panL); panL.connect(out);
  bodyR.connect(hpR); hpR.connect(lpR); lpR.connect(gR); gR.connect(panR); panR.connect(out);
  // Slow breathing swells (incommensurable LFOs) for a natural, unhurried feel.
  bed.lfo(0.05, 0.07, gL.gain);
  bed.lfo(0.08, 0.06, gR.gain);
  bed.lfo(0.033, 0.05, gL.gain);
  bed.lfo(0.041, 45, lpL.frequency);
  bed.lfo(0.037, 40, lpR.frequency);

  // Soft mid murmur rather than a harsh patter band.
  const murSrc = bed.noiseLoop(1.03, 'pink');
  const murBp = bed.filter('bandpass', 520, 0.6);
  const murLp = bed.filter('lowpass', 1200, 0.3);
  const murGain = bed.gain(0.2);
  murSrc.connect(murBp); murBp.connect(murLp); murLp.connect(murGain); murGain.connect(out);
  bed.lfo(0.047, 0.04, murGain.gain);

  // Very low warm room tone.
  const rumbleSrc = bed.noiseLoop(0.84, 'brown');
  const rumbleLp = bed.filter('lowpass', 130, 0.5);
  const rumbleGain = bed.gain(0.28);
  rumbleSrc.connect(rumbleLp); rumbleLp.connect(rumbleGain); rumbleGain.connect(out);

  // Sparse, musical warm drops (soft attack, low-passed, gently panned).
  const drop = () => {
    const t = ctx.currentTime + 0.03;
    const f = rnd(520, 1150);
    blip(ctx, out, {
      f0: f,
      f1: f * rnd(0.78, 0.9),
      t,
      dur: rnd(0.05, 0.09),
      peak: rnd(0.022, 0.048),
      attack: 0.005,
      pan: rnd(-0.55, 0.55),
      lp: 1700,
    });
    bed.sched.later(drop, rnd(600, 1700));
  };
  bed.sched.later(drop, rnd(450, 1000));
}

/** 2. Wind — slow breathing breeze: pink + brown body, gentle cutoff drift, soft airy band, sparse gusts. */
function buildWind(bed: Bed): void {
  const { ctx } = bed;
  const out = bed.output;

  const pinkSrc = bed.noiseLoop(0.95, 'pink');
  const lowLp = bed.filter('lowpass', 450, 0.25);
  const pinkGain = bed.gain(0.8);
  pinkSrc.connect(lowLp);
  lowLp.connect(pinkGain);
  pinkGain.connect(out);
  bed.lfo(0.06, 60, lowLp.frequency);
  bed.lfo(0.11, 30, lowLp.frequency);
  bed.lfo(0.07, 0.12, pinkGain.gain);

  const brownSrc = bed.noiseLoop(0.86, 'brown');
  const brownLp = bed.filter('lowpass', 200, 0.3);
  const brownGain = bed.gain(0.4);
  brownSrc.connect(brownLp);
  brownLp.connect(brownGain);
  brownGain.connect(out);
  bed.lfo(0.045, 0.05, brownGain.gain);

  const airSrc = bed.noiseLoop(1.09, 'pink');
  const airBp = bed.filter('bandpass', 650, 0.6);
  const airGain = bed.gain(0.3);
  airSrc.connect(airBp);
  airBp.connect(airGain);
  airGain.connect(out);
  bed.lfo(0.08, 0.07, airGain.gain);
  bed.lfo(0.05, 90, airBp.frequency);

  const gust = () => {
    const t = ctx.currentTime;
    try {
      lowLp.frequency.setTargetAtTime(rnd(380, 540), t, 1.5);
      pinkGain.gain.setTargetAtTime(rnd(0.8, 1.05), t, 1.5);
      brownGain.gain.setTargetAtTime(rnd(0.38, 0.55), t, 1.5);
      airGain.gain.setTargetAtTime(rnd(0.24, 0.38), t, 1.7);
    } catch {
      /* automation unsupported — steady breeze still plays */
    }
    bed.sched.later(gust, rnd(6000, 12000));
  };
  bed.sched.later(gust, rnd(2500, 5000));
}

/** 3. Crickets — warm night: three lower trillers (~1.9–2.25 kHz), 15 ms syllables, quiet brown night air. */
function buildCrickets(bed: Bed): void {
  const { ctx } = bed;
  const out = bed.output;

  const airSrc = bed.noiseLoop(0.9, 'brown');
  const airLp = bed.filter('lowpass', 250, 0.5);
  const airGain = bed.gain(0.5);
  airSrc.connect(airLp);
  airLp.connect(airGain);
  airGain.connect(out);
  bed.lfo(0.04, 0.05, airGain.gain);

  const cricket = (
    freq: number,
    panValue: number,
    peak: number,
    periodMin: number,
    periodMax: number,
    startDelay: number,
  ) => {
    const osc = bed.osc('sine', freq);
    const lp = bed.filter('lowpass', 3200, 0.25);
    const env = bed.gain(0);
    const panner = bed.pan(panValue);
    osc.connect(lp);
    lp.connect(env);
    env.connect(panner);
    panner.connect(out);
    bed.lfo(rnd(0.035, 0.06), 5, osc.frequency);

    const chirp = () => {
      const t0 = ctx.currentTime + 0.03;
      const syllables = 3 + Math.floor(Math.random() * 3);
      const step = 0.026; // 15 ms on + 11 ms gap
      for (let i = 0; i < syllables; i++) {
        const t = t0 + i * step;
        const level = peak * rnd(0.85, 1.12);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(level, t + 0.004);
        env.gain.setValueAtTime(level, t + 0.014);
        env.gain.linearRampToValueAtTime(0, t + 0.022);
      }
      let next = rnd(periodMin, periodMax) * 1000;
      if (Math.random() < 0.1) next += rnd(1500, 3500);
      bed.sched.later(chirp, next);
    };
    bed.sched.later(chirp, startDelay);
  };

  cricket(2080, -0.5, 0.05, 540, 800, 400);
  cricket(2240, 0.45, 0.042, 620, 940, 1700);
  cricket(1900, 0.1, 0.03, 760, 1200, 2900);
}

/** 4. Birds — soft distant morning whistles: two phrase loops at 1.7–2.9 kHz, 60–140 ms notes, gentle attack, long rests. */
function buildBirds(bed: Bed): void {
  const { ctx } = bed;
  const out = bed.output;

  const chirp = (t: number, dur: number, baseFreq: number, basePan: number) => {
    const f0 = baseFreq * rnd(0.92, 1.1);
    const f1 = Math.random() < 0.6 ? f0 * rnd(1.06, 1.26) : f0 * rnd(0.76, 0.92);
    const osc = ctx.createOscillator();
    osc.type = Math.random() < 0.25 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const vibrato = ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.value = rnd(24, 40);
    const vibratoDepth = ctx.createGain();
    vibratoDepth.gain.value = f0 * 0.02;
    vibrato.connect(vibratoDepth);
    vibratoDepth.connect(osc.frequency);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3000;
    lp.Q.value = 0.2;
    const env = ctx.createGain();
    const peak = rnd(0.3, 0.5);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.01);
    env.gain.setValueAtTime(peak, t + Math.max(0.012, dur * 0.35));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    const panner = makePanner(ctx, basePan + rnd(-0.1, 0.1));
    osc.connect(lp);
    lp.connect(env);
    env.connect(panner);
    panner.connect(out);
    osc.start(t);
    vibrato.start(t);
    osc.stop(t + dur + 0.1);
    vibrato.stop(t + dur + 0.1);
    osc.onended = () => {
      try {
        lp.disconnect();
        env.disconnect();
        panner.disconnect();
        vibratoDepth.disconnect();
        vibrato.disconnect();
      } catch {
        /* already detached */
      }
    };
  };

  const phraseLoop = (restMin: number, restMax: number, startDelay: number) => {
    const phrase = () => {
      const count = 2 + Math.floor(Math.random() * 3);
      const baseFreq = rnd(1700, 2900);
      const basePan = rnd(-0.55, 0.55);
      let t = ctx.currentTime + 0.03;
      for (let i = 0; i < count; i++) {
        const dur = rnd(0.06, 0.14);
        chirp(t, dur, baseFreq, basePan);
        t += dur + rnd(0.045, 0.1);
      }
      bed.sched.later(phrase, rnd(restMin, restMax));
    };
    bed.sched.later(phrase, startDelay);
  };
  phraseLoop(4200, 9000, rnd(800, 1800));
  phraseLoop(5500, 11000, rnd(2800, 4600));
}

/** 5. Stream — rounded brook: pink noise low-passed twice, soft brown body, gentle low bubbles (no hiss). */
function buildStream(bed: Bed): void {
  const { ctx } = bed;
  const out = bed.output;

  const midSrc = bed.noiseLoop(0.98, 'pink');
  const midHp = bed.filter('highpass', 180, 0.4);
  const midLp1 = bed.filter('lowpass', 1600, 0.3);
  const midLp2 = bed.filter('lowpass', 1600, 0.3);
  const midDip = bed.filterGain('peaking', 2500, 0.7, -2);
  const midGain = bed.gain(0.95);
  midSrc.connect(midHp);
  midHp.connect(midLp1);
  midLp1.connect(midLp2);
  midLp2.connect(midDip);
  midDip.connect(midGain);
  midGain.connect(out);
  bed.lfo(0.17, 0.08, midGain.gain);

  const bodySrc = bed.noiseLoop(0.87, 'brown');
  const bodyBp = bed.filter('bandpass', 320, 0.8);
  const bodyGain = bed.gain(0.55);
  bodySrc.connect(bodyBp);
  bodyBp.connect(bodyGain);
  bodyGain.connect(out);
  bed.lfo(0.3, 40, bodyBp.frequency);
  bed.lfo(0.13, 0.06, bodyGain.gain);

  const shimmerSrc = bed.noiseLoop(1.12, 'pink');
  const shimmerBp = bed.filter('bandpass', 1200, 0.6);
  const shimmerGain = bed.gain(0.16);
  shimmerSrc.connect(shimmerBp);
  shimmerBp.connect(shimmerGain);
  shimmerGain.connect(out);
  bed.lfo(0.21, 0.04, shimmerGain.gain);

  const bubble = () => {
    const t = ctx.currentTime + 0.015;
    const f0 = rnd(360, 1050);
    blip(ctx, out, {
      f0,
      f1: f0 * rnd(1.25, 1.9),
      t,
      dur: rnd(0.03, 0.065),
      peak: rnd(0.03, 0.06),
      attack: 0.002,
      pan: rnd(-0.5, 0.5),
      lp: 1600,
    });
    bed.sched.later(bubble, rnd(90, 220));
  };
  bed.sched.later(bubble, rnd(150, 400));
}

/** 6. Campfire — soft hearth: brown roar + soft pink band, small frequent crackles, rare low thumps (no sharp pops). */
function buildCampfire(bed: Bed): void {
  const { ctx, noises } = bed;
  const out = bed.output;

  const roarSrc = bed.noiseLoop(0.88, 'brown');
  const roarLp = bed.filter('lowpass', 350, 0.3);
  const roarGain = bed.gain(1.0);
  roarSrc.connect(roarLp);
  roarLp.connect(roarGain);
  roarGain.connect(out);
  bed.lfo(0.2, 0.1, roarGain.gain);

  const pinkSrc = bed.noiseLoop(1.05, 'pink');
  const pinkBp = bed.filter('bandpass', 700, 0.6);
  const pinkGain = bed.gain(0.42);
  pinkSrc.connect(pinkBp);
  pinkBp.connect(pinkGain);
  pinkGain.connect(out);
  bed.lfo(0.13, 0.04, pinkGain.gain);

  const crackle = () => {
    const t = ctx.currentTime + 0.008;
    noiseBurst(ctx, out, noises.pink, {
      t,
      dur: rnd(0.006, 0.015),
      peak: rnd(0.05, 0.11),
      freq: rnd(1200, 2500),
      q: 1.2,
      pan: rnd(-0.5, 0.5),
    });
    bed.sched.later(crackle, rnd(130, 260));
  };
  bed.sched.later(crackle, 150);

  const snap = () => {
    const t = ctx.currentTime + 0.02;
    const pan = rnd(-0.35, 0.35);
    noiseBurst(ctx, out, noises.pink, { t, dur: 0.03, peak: 0.14, freq: rnd(500, 1200), q: 0.9, pan, lp: 2600 });
    blip(ctx, out, { f0: 90, f1: 60, t, dur: 0.03, peak: 0.09, attack: 0.004, pan, lp: 500 });
    bed.sched.later(snap, rnd(3000, 5200));
  };
  bed.sched.later(snap, rnd(2200, 4000));
}

/** 7. Waves — slow ocean surf: brown rumble, a pink+brown swell swept 300→1500 Hz over ~3 s, foam wash after the crest. */
function buildWaves(bed: Bed): void {
  const { ctx } = bed;
  const out = bed.output;

  const rumbleSrc = bed.noiseLoop(0.82, 'brown');
  const rumbleLp = bed.filter('lowpass', 180, 0.3);
  const rumbleGain = bed.gain(0.55);
  rumbleSrc.connect(rumbleLp);
  rumbleLp.connect(rumbleGain);
  rumbleGain.connect(out);
  bed.lfo(0.03, 0.12, rumbleGain.gain);

  const swellPink = bed.noiseLoop(1.0, 'pink');
  const swellBrown = bed.noiseLoop(0.86, 'brown');
  const pinkIn = bed.gain(0.6);
  const brownIn = bed.gain(0.6);
  const swellLp = bed.filter('lowpass', 300, 0.3);
  const swellGain = bed.gain(0.42);
  swellPink.connect(pinkIn);
  swellBrown.connect(brownIn);
  pinkIn.connect(swellLp);
  brownIn.connect(swellLp);
  swellLp.connect(swellGain);
  swellGain.connect(out);

  const foamSrc = bed.noiseLoop(1.22, 'pink');
  const foamHp = bed.filter('highpass', 1400, 0.4);
  const foamLp = bed.filter('lowpass', 3800, 0.4);
  const foamGain = bed.gain(0.015);
  foamSrc.connect(foamHp);
  foamHp.connect(foamLp);
  foamLp.connect(foamGain);
  foamGain.connect(out);

  const cycle = () => {
    const t = ctx.currentTime + 0.05;
    const rise = rnd(2.6, 3.4);
    const fall = rnd(4.5, 5.8);
    try {
      const f = swellLp.frequency;
      f.cancelScheduledValues(t);
      f.setValueAtTime(300, t);
      f.linearRampToValueAtTime(1500, t + rise);
      f.linearRampToValueAtTime(300, t + rise + fall);

      const g = swellGain.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(0.42, t);
      g.linearRampToValueAtTime(0.95, t + rise);
      g.linearRampToValueAtTime(0.42, t + rise + fall);

      const ft = t + rise - 0.4;
      const fg = foamGain.gain;
      fg.cancelScheduledValues(t);
      fg.setValueAtTime(0.015, ft);
      fg.linearRampToValueAtTime(0.12, ft + rise * 0.9);
      fg.linearRampToValueAtTime(0.015, ft + rise * 0.9 + fall);
    } catch {
      /* automation unsupported — steady swell still plays */
    }
    bed.sched.later(cycle, (rise + fall) * 1000 + rnd(600, 1600));
  };
  bed.sched.later(cycle, 200);
}

function createBed(id: AmbientId, ctx: AudioContext, master: GainNode, noises: NoiseBank): Bed {
  const bed = new Bed(ctx, master, noises);
  switch (id) {
    case 'rain':
      buildRain(bed);
      break;
    case 'wind':
      buildWind(bed);
      break;
    case 'crickets':
      buildCrickets(bed);
      break;
    case 'birds':
      buildBirds(bed);
      break;
    case 'stream':
      buildStream(bed);
      break;
    case 'campfire':
      buildCampfire(bed);
      break;
    case 'waves':
      buildWaves(bed);
      break;
  }
  return bed;
}

/* ------------------------------------------------------------------ */
/*  Engine                                                             */
/* ------------------------------------------------------------------ */

export interface AmbientEngineState {
  supported: boolean;
  started: boolean;
  running: boolean;
  master: number;
  sounds: Record<AmbientId, AmbientSoundState>;
  agents: AmbientAgentsState;
}

interface LiveBed {
  bed: Bed;
  fadingOut: boolean;
  disposeTimer: Timer | null;
}

/**
 * Owns the AudioContext, all live beds and the garden-life one-shot synth.
 * Nothing is created until resume() (called from a user gesture); enabled
 * flags saved on disk stay silent until then.
 */
export class AmbientEngine {
  private config: AmbientConfig;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private agentsGain: GainNode | null = null;
  private noises: NoiseBank | null = null;
  private readonly beds = new Map<AmbientId, LiveBed>();
  private readonly timers = new Set<Timer>();
  private readonly cueGate = createCueGate();
  private disposed = false;

  constructor(initial: AmbientConfig, private readonly onChange?: () => void) {
    this.config = normalizeAmbientConfig(initial);
  }

  getState(): AmbientEngineState {
    const ctx = this.ctx;
    const sounds = {} as Record<AmbientId, AmbientSoundState>;
    for (const id of AMBIENT_IDS) sounds[id] = { ...this.config.sounds[id] };
    return {
      supported: getAudioContextCtor() !== null,
      started: ctx !== null,
      running: ctx?.state === 'running',
      master: this.config.master,
      sounds,
      agents: { ...this.config.agents },
    };
  }

  setEnabled(id: AmbientId, on: boolean): void {
    if (this.disposed) return;
    this.config.sounds[id] = { ...this.config.sounds[id], enabled: on };
    if (!on) {
      this.stopBed(id);
      return;
    }
    const live = this.beds.get(id);
    if (live) {
      if (live.fadingOut) {
        live.fadingOut = false;
        if (live.disposeTimer) {
          clearTimeout(live.disposeTimer);
          this.timers.delete(live.disposeTimer);
          live.disposeTimer = null;
        }
        this.rampGain(live.bed.output.gain, this.bedGain(id), FADE_SECONDS);
      }
      return;
    }
    if (this.ctx) this.startBed(id);
  }

  setVolume(id: AmbientId, volume: number): void {
    if (this.disposed) return;
    const next = clampVolume(volume, this.config.sounds[id].volume);
    this.config.sounds[id] = { ...this.config.sounds[id], volume: next };
    const live = this.beds.get(id);
    if (!live || live.fadingOut || !this.ctx) return;
    this.rampGain(live.bed.output.gain, this.bedGain(id), 0.08);
  }

  setMaster(volume: number): void {
    if (this.disposed) return;
    this.config.master = clampVolume(volume, this.config.master);
    if (!this.master || !this.ctx) return;
    this.rampGain(this.master.gain, this.masterGain(), 0.08);
  }

  setAgentsEnabled(on: boolean): void {
    if (this.disposed) return;
    this.config.agents = { ...this.config.agents, enabled: on };
  }

  setAgentsVolume(volume: number): void {
    if (this.disposed) return;
    const next = clampVolume(volume, this.config.agents.volume);
    this.config.agents = { ...this.config.agents, volume: next };
    if (!this.agentsGain || !this.ctx) return;
    this.rampGain(this.agentsGain.gain, this.agentsGainValue(), 0.08);
  }

  /** Called from the world cue bus; plays only while audio is running and garden life is on. */
  cueAgent(cue: AgentCue): void {
    if (this.disposed) return;
    const ctx = this.ctx;
    const out = this.agentsGain;
    const noise = this.noises?.pink ?? null;
    if (!ctx || !out || !noise || ctx.state !== 'running') return;
    if (!this.config.agents.enabled || this.config.agents.volume <= 0) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!allowAgentCue(this.cueGate, cue, nowMs)) return;
    const t = ctx.currentTime + 0.008;
    try {
      if (cue.kind === 'work') playWorkCue(ctx, out, noise, cue.role, t);
      else if (cue.kind === 'step') playStep(ctx, out, noise, t);
      else if (cue.kind === 'snore') playSnore(ctx, out, noise, t);
      else playDone(ctx, out, t);
    } catch {
      /* one-shots must never break playback */
    }
  }

  /** Creates/resumes the AudioContext (call from a user gesture) and starts enabled beds. */
  resume(): boolean {
    if (this.disposed) return false;
    if (!this.ensureContext()) return false;
    const ctx = this.ctx;
    if (!ctx) return false;
    this.syncBeds();
    if (ctx.state !== 'running') {
      try {
        const result = ctx.resume();
        if (result && typeof result.then === 'function') {
          void result.then(
            () => this.notify(),
            () => this.notify(),
          );
        }
      } catch {
        /* resume can reject without user activation; next gesture retries */
      }
    }
    this.notify();
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const live of this.beds.values()) {
      if (live.disposeTimer) {
        clearTimeout(live.disposeTimer);
        this.timers.delete(live.disposeTimer);
      }
      try {
        live.bed.dispose();
      } catch {
        /* ignore */
      }
    }
    this.beds.clear();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    const ctx = this.ctx;
    if (ctx) {
      ctx.onstatechange = null;
      try {
        this.agentsGain?.disconnect();
      } catch {
        /* ignore */
      }
      try {
        this.master?.disconnect();
      } catch {
        /* ignore */
      }
      try {
        const closing = ctx.close();
        if (closing && typeof closing.catch === 'function') closing.catch(() => {});
      } catch {
        /* ignore */
      }
      this.ctx = null;
      this.master = null;
      this.agentsGain = null;
      this.noises = null;
    }
  }

  private notify(): void {
    if (this.disposed) return;
    try {
      this.onChange?.();
    } catch {
      /* listener errors must never break audio */
    }
  }

  private masterGain(): number {
    return volumeToGain(this.config.master) * MASTER_GAIN_SCALE;
  }

  private bedGain(id: AmbientId): number {
    return volumeToGain(this.config.sounds[id].volume) * BED_TRIMS[id];
  }

  private agentsGainValue(): number {
    return volumeToGain(this.config.agents.volume) * AGENT_GAIN_SCALE;
  }

  private ensureContext(): boolean {
    if (this.ctx) return true;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return false;
    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return false;
    }
    try {
      const master = ctx.createGain();
      master.gain.value = this.masterGain();
      // Warm, soft master chain: low lift, 3.2 kHz dip, gentle highshelf, glue comp + limiter.
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 120;
      low.gain.value = 1.5;
      const dip = ctx.createBiquadFilter();
      dip.type = 'peaking';
      dip.frequency.value = 3200;
      dip.Q.value = 0.7;
      dip.gain.value = -2.5;
      const high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 7000;
      high.gain.value = -2;
      const glue = ctx.createDynamicsCompressor();
      glue.threshold.value = -16;
      glue.knee.value = 12;
      glue.ratio.value = 2;
      glue.attack.value = 0.03;
      glue.release.value = 0.3;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;
      master.connect(low);
      low.connect(dip);
      dip.connect(high);
      high.connect(glue);
      glue.connect(limiter);
      limiter.connect(ctx.destination);

      // Garden-life bus: high-passed, low-passed and dipped so cues stay soft.
      const agentsGain = ctx.createGain();
      agentsGain.gain.value = this.agentsGainValue();
      const sfxHp = ctx.createBiquadFilter();
      sfxHp.type = 'highpass';
      sfxHp.frequency.value = 60;
      sfxHp.Q.value = 0.4;
      const sfxLp = ctx.createBiquadFilter();
      sfxLp.type = 'lowpass';
      sfxLp.frequency.value = 4000;
      sfxLp.Q.value = 0.3;
      const sfxDip = ctx.createBiquadFilter();
      sfxDip.type = 'peaking';
      sfxDip.frequency.value = 3000;
      sfxDip.Q.value = 0.7;
      sfxDip.gain.value = -2;
      agentsGain.connect(sfxHp);
      sfxHp.connect(sfxLp);
      sfxLp.connect(sfxDip);
      sfxDip.connect(master);

      const noises = createNoiseBuffers(ctx);
      this.ctx = ctx;
      this.master = master;
      this.agentsGain = agentsGain;
      this.noises = noises;
      ctx.onstatechange = () => this.notify();
      return true;
    } catch {
      try {
        const closing = ctx.close();
        if (closing && typeof closing.catch === 'function') closing.catch(() => {});
      } catch {
        /* ignore */
      }
      return false;
    }
  }

  private syncBeds(): void {
    if (!this.ctx) return;
    for (const id of AMBIENT_IDS) {
      const enabled = this.config.sounds[id].enabled;
      const live = this.beds.get(id);
      if (enabled) {
        if (!live) this.startBed(id);
        else if (live.fadingOut) this.setEnabled(id, true);
      } else if (live) {
        this.stopBed(id);
      }
    }
  }

  private startBed(id: AmbientId): void {
    const ctx = this.ctx;
    const master = this.master;
    const noises = this.noises;
    if (!ctx || !master || !noises) return;
    let bed: Bed;
    try {
      bed = createBed(id, ctx, master, noises);
    } catch {
      return;
    }
    const live: LiveBed = { bed, fadingOut: false, disposeTimer: null };
    this.beds.set(id, live);
    const now = ctx.currentTime;
    bed.output.gain.cancelScheduledValues(now);
    bed.output.gain.setValueAtTime(0, now);
    bed.output.gain.linearRampToValueAtTime(this.bedGain(id), now + FADE_SECONDS);
  }

  private stopBed(id: AmbientId): void {
    const live = this.beds.get(id);
    const ctx = this.ctx;
    if (!live || !ctx || live.fadingOut) return;
    live.fadingOut = true;
    const param = live.bed.output.gain;
    const now = ctx.currentTime;
    holdParam(param, now);
    param.linearRampToValueAtTime(0, now + FADE_SECONDS);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (this.beds.get(id) !== live) return;
      this.beds.delete(id);
      try {
        live.bed.dispose();
      } catch {
        /* ignore */
      }
    }, (FADE_SECONDS + 0.08) * 1000);
    live.disposeTimer = timer;
    this.timers.add(timer);
  }

  private rampGain(param: AudioParam, target: number, seconds: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    holdParam(param, now);
    param.linearRampToValueAtTime(target, now + seconds);
  }
}

