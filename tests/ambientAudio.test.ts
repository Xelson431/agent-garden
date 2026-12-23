import { describe, expect, it } from 'vitest';
import {
  AMBIENT_IDS,
  AMBIENT_PRESETS,
  AMBIENT_SOUNDS,
  AMBIENT_STORAGE_KEY,
  AmbientEngine,
  DEFAULT_MASTER_VOLUME,
  MAP_AMBIENT_PRESETS,
  activePresetId,
  applyAmbientPreset,
  clampVolume,
  defaultAmbientConfig,
  hasEnabledAmbient,
  mapAmbientConfig,
  mapAmbientPreset,
  normalizeAmbientConfig,
  presetById,
  readAmbientConfig,
  readStoredAmbientConfig,
  volumeToGain,
  writeAmbientConfig,
  type AmbientStorage,
} from '../src/web/lib/ambientAudio';

function memoryStorage(): AmbientStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('clampVolume', () => {
  it('rounds and clamps finite numbers to 0..100', () => {
    expect(clampVolume(0)).toBe(0);
    expect(clampVolume(55.6)).toBe(56);
    expect(clampVolume(150)).toBe(100);
    expect(clampVolume(-20)).toBe(0);
  });

  it('returns the fallback for non-numeric or non-finite input', () => {
    for (const bad of [undefined, null, '50', NaN, Infinity, -Infinity, {}, []]) {
      expect(clampVolume(bad, 42)).toBe(42);
    }
    expect(clampVolume('loud')).toBe(0);
  });
});

describe('volumeToGain', () => {
  it('maps 0..100 to a squared 0..1 curve', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(50)).toBeCloseTo(0.25);
    expect(volumeToGain(100)).toBe(1);
    expect(volumeToGain(150)).toBe(1);
    expect(volumeToGain(50)).toBeLessThan(volumeToGain(75));
  });
});

describe('defaultAmbientConfig', () => {
  it('defines seven soft beds (including waves), all off by default, with gentle default volumes', () => {
    const config = defaultAmbientConfig();
    expect(AMBIENT_IDS).toEqual(['rain', 'wind', 'crickets', 'birds', 'stream', 'campfire', 'waves']);
    expect(config.master).toBe(DEFAULT_MASTER_VOLUME);
    expect(DEFAULT_MASTER_VOLUME).toBe(60);
    for (const def of AMBIENT_SOUNDS) {
      expect(def.defaultVolume).toBeGreaterThanOrEqual(44);
      expect(def.defaultVolume).toBeLessThanOrEqual(54);
      expect(config.sounds[def.id]).toEqual({ enabled: false, volume: def.defaultVolume });
    }
    // Garden life is on by default at a soft level.
    expect(config.agents).toEqual({ enabled: true, volume: 45 });
  });
});

describe('normalizeAmbientConfig', () => {
  it('falls back to defaults for junk input', () => {
    for (const junk of [null, undefined, 'nope', 42, [], true]) {
      expect(normalizeAmbientConfig(junk)).toEqual(defaultAmbientConfig());
    }
  });

  it('fills missing fields, clamps volumes and coerces enabled flags', () => {
    const config = normalizeAmbientConfig({
      master: 250,
      sounds: {
        rain: { enabled: true, volume: 999 },
        wind: { enabled: 'yes', volume: -10 },
        crickets: { enabled: true, volume: 'loud' },
        birds: 'broken',
        stream: [],
        waves: { enabled: true, volume: 61 },
        unknown: { enabled: true, volume: 50 },
      },
      agents: { enabled: false, volume: 400 },
    });
    expect(config.master).toBe(100);
    expect(config.sounds.rain).toEqual({ enabled: true, volume: 100 });
    expect(config.sounds.wind).toEqual({ enabled: false, volume: 0 });
    expect(config.sounds.crickets.enabled).toBe(true);
    expect(config.sounds.crickets.volume).toBe(
      AMBIENT_SOUNDS.find((s) => s.id === 'crickets')?.defaultVolume,
    );
    expect(config.sounds.birds).toEqual({ enabled: false, volume: 46 });
    expect(config.sounds.stream).toEqual({ enabled: false, volume: 52 });
    expect(config.sounds.campfire).toEqual({ enabled: false, volume: 48 });
    expect(config.sounds.waves).toEqual({ enabled: true, volume: 61 });
    expect(config.agents).toEqual({ enabled: false, volume: 100 });
    expect(Object.keys(config.sounds).sort()).toEqual([...AMBIENT_IDS].sort());
  });

  it('keeps default garden life for old configs without an agents block', () => {
    const old = normalizeAmbientConfig({
      master: 70,
      sounds: { rain: { enabled: true, volume: 60 } },
    });
    expect(old.agents).toEqual({ enabled: true, volume: 45 });
    // Partial/invalid agents blocks fall back field by field.
    expect(normalizeAmbientConfig({ agents: { enabled: 'yes', volume: 'loud' } }).agents).toEqual({
      enabled: false,
      volume: 45,
    });
    expect(normalizeAmbientConfig({ agents: [] }).agents).toEqual({ enabled: true, volume: 45 });
    expect(normalizeAmbientConfig({ agents: { volume: 12 } }).agents).toEqual({ enabled: true, volume: 12 });
  });
});

describe('readAmbientConfig / readStoredAmbientConfig / writeAmbientConfig', () => {
  it('round-trips through storage under agent-garden:ambient (version 2 with agents)', () => {
    const storage = memoryStorage();
    const config = defaultAmbientConfig();
    config.master = 55;
    config.sounds.rain = { enabled: true, volume: 42 };
    config.sounds.waves = { enabled: true, volume: 38 };
    config.agents = { enabled: true, volume: 22 };
    writeAmbientConfig(config, storage);

    const raw = storage.data.get(AMBIENT_STORAGE_KEY);
    expect(AMBIENT_STORAGE_KEY).toBe('agent-garden:ambient');
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw ?? '{}')).toMatchObject({ version: 2, master: 55, agents: { enabled: true, volume: 22 } });

    expect(readStoredAmbientConfig(storage)).toEqual(config);
    expect(readAmbientConfig(storage)).toEqual(config);
  });

  it('returns null from readStoredAmbientConfig when missing or corrupt, defaults from readAmbientConfig', () => {
    const storage = memoryStorage();
    expect(readStoredAmbientConfig(storage)).toBeNull();
    expect(readAmbientConfig(storage)).toEqual(defaultAmbientConfig());

    storage.data.set(AMBIENT_STORAGE_KEY, '{not json');
    expect(readStoredAmbientConfig(storage)).toBeNull();
    expect(readAmbientConfig(storage)).toEqual(defaultAmbientConfig());

    storage.data.set(AMBIENT_STORAGE_KEY, JSON.stringify('junk'));
    expect(readStoredAmbientConfig(storage)).toBeNull();

    storage.data.set(
      AMBIENT_STORAGE_KEY,
      JSON.stringify({ master: -5, sounds: { campfire: { enabled: true, volume: 400 } } }),
    );
    const restored = readAmbientConfig(storage);
    expect(restored.master).toBe(0);
    expect(restored.sounds.campfire).toEqual({ enabled: true, volume: 100 });
    expect(restored.agents).toEqual({ enabled: true, volume: 45 });
  });

  it('survives unavailable or throwing storage', () => {
    expect(readAmbientConfig(null)).toEqual(defaultAmbientConfig());
    expect(readStoredAmbientConfig(null)).toBeNull();
    expect(() => writeAmbientConfig(defaultAmbientConfig(), null)).not.toThrow();

    const throwing: AmbientStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readAmbientConfig(throwing)).toEqual(defaultAmbientConfig());
    expect(readStoredAmbientConfig(throwing)).toBeNull();
    expect(() => writeAmbientConfig(defaultAmbientConfig(), throwing)).not.toThrow();
  });
});

describe('presets', () => {
  it('keeps generic mood presets (never named after maps) with curated mixes + Off', () => {
    expect(AMBIENT_PRESETS.map((p) => p.id)).toEqual([
      'morning',
      'woodland',
      'gentle-rain',
      'dusk',
      'starry-night',
      'sea-breeze',
      'off',
    ]);
    const labels = AMBIENT_PRESETS.map((p) => p.label.toLowerCase());
    for (const map of Object.keys(MAP_AMBIENT_PRESETS)) {
      expect(labels.some((label) => label.includes(map.split('-')[0]))).toBe(false);
    }
    expect(presetById('off')?.mix).toEqual({});
    for (const preset of AMBIENT_PRESETS) {
      for (const [id, level] of Object.entries(preset.mix)) {
        expect(AMBIENT_IDS).toContain(id);
        expect(level).toBeGreaterThanOrEqual(12);
        expect(level).toBeLessThanOrEqual(52);
      }
    }
  });

  it('applies the curated mix volumes, preserves master and garden life, and can turn everything off', () => {
    const base = defaultAmbientConfig();
    base.master = 80;
    base.agents = { enabled: true, volume: 24 };
    base.sounds.rain.volume = 33;

    const morning = applyAmbientPreset(base, 'morning');
    expect(AMBIENT_IDS.filter((id) => morning.sounds[id].enabled)).toEqual(['wind', 'birds', 'stream']);
    expect(morning.sounds.birds.volume).toBe(46);
    expect(morning.sounds.stream.volume).toBe(46);
    expect(morning.sounds.wind.volume).toBe(30);
    expect(morning.master).toBe(80);
    expect(morning.agents).toEqual({ enabled: true, volume: 24 });
    expect(base.sounds.birds.enabled).toBe(false); // input untouched
    expect(base.sounds.rain.volume).toBe(33);

    const off = applyAmbientPreset(morning, 'off');
    expect(AMBIENT_IDS.every((id) => !off.sounds[id].enabled)).toBe(true);
    expect(applyAmbientPreset(morning, 'nope').sounds.birds.enabled).toBe(false);
  });

  it('detects the active preset only when enabled beds and volumes match the mix', () => {
    const config = defaultAmbientConfig();
    expect(activePresetId(config)).toBe('off');
    const morning = applyAmbientPreset(config, 'morning');
    expect(activePresetId(morning)).toBe('morning');
    const tweaked = { ...morning, sounds: { ...morning.sounds, birds: { ...morning.sounds.birds, volume: 43 } } };
    expect(activePresetId(tweaked)).toBeNull();
    expect(activePresetId({ ...morning, sounds: { ...morning.sounds, rain: { enabled: true, volume: 50 } } })).toBeNull();
  });

  it('reports whether any bed or Garden life is switched on', () => {
    const off = applyAmbientPreset(defaultAmbientConfig(), 'off');
    off.agents.enabled = false;
    expect(hasEnabledAmbient(off)).toBe(false);
    expect(hasEnabledAmbient({ ...off, agents: { enabled: true, volume: 45 } })).toBe(true);
    expect(hasEnabledAmbient(mapAmbientConfig('garden-square'))).toBe(true);
    expect(hasEnabledAmbient({ ...off, sounds: { ...off.sounds, rain: { enabled: true, volume: 40 } } })).toBe(true);
  });

  it('maps every builtin map to an internal default preset (shared across maps) with valid ids', () => {
    const mapIds = [
      'garden-square',
      'lantern-works',
      'tidewater-pier',
      'frostpeak-observatory',
      'moonpetal-market',
      'riverside-market',
      'pinehollow-camp',
      'lagoon-docks',
      'amberfield-farm',
    ];
    const presetIds = new Set(AMBIENT_PRESETS.map((p) => p.id));
    const used = new Set<string>();
    for (const id of mapIds) {
      const preset = mapAmbientPreset(id);
      expect(presetIds.has(preset), `${id} -> ${preset}`).toBe(true);
      expect(preset).not.toBe('off');
      used.add(preset);
    }
    expect(used.size).toBeLessThan(mapIds.length); // several maps share a preset
    expect(mapAmbientPreset('unknown-map')).toBe('morning');
    expect(mapAmbientPreset(null)).toBe('morning');
    expect(activePresetId(mapAmbientConfig('pinehollow-camp'))).toBe(mapAmbientPreset('pinehollow-camp'));
    expect(mapAmbientConfig('tidewater-pier').sounds.waves.enabled).toBe(true);
  });
});

describe('AmbientEngine in a non-browser environment', () => {
  it('stays inert without AudioContext and never throws (beds + garden life)', () => {
    const engine = new AmbientEngine(defaultAmbientConfig());
    const state = engine.getState();
    expect(state.supported).toBe(false);
    expect(state.started).toBe(false);
    expect(state.sounds.rain).toEqual({ enabled: false, volume: 48 });
    expect(state.agents).toEqual({ enabled: true, volume: 45 });

    expect(engine.resume()).toBe(false);
    engine.setEnabled('rain', true);
    engine.setVolume('rain', 150);
    engine.setMaster(-3);
    engine.setAgentsEnabled(false);
    engine.setAgentsVolume(300);
    const updated = engine.getState();
    expect(updated.sounds.rain).toEqual({ enabled: true, volume: 100 });
    expect(updated.master).toBe(0);
    expect(updated.agents).toEqual({ enabled: false, volume: 100 });
    expect(() => engine.cueAgent({ kind: 'work', role: 'artisan' })).not.toThrow();
    expect(() => engine.cueAgent({ kind: 'step', role: 'scout' })).not.toThrow();
    expect(() => engine.cueAgent({ kind: 'snore', role: 'keeper' })).not.toThrow();
    expect(() => engine.cueAgent({ kind: 'done', role: 'painter' })).not.toThrow();
    expect(engine.resume()).toBe(false); // still no context, no throw
    expect(() => engine.dispose()).not.toThrow();
    expect(engine.resume()).toBe(false); // disposed engine ignores resume
  });
});
