import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadRegistry, validateMapManifest } from '../src/server/maps';
import { packageRoot } from '../src/server/config';

const temps: string[] = [];
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-garden-test-'));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const validStations = [
  { id: 'kiosk', kind: 'kiosk', label: 'Board', at: [0.5, 0.6] },
  { id: 'forge', kind: 'workshop', label: 'Forge', at: [0.4, 0.5] },
];

describe('validateMapManifest', () => {
  it('accepts a minimal valid map and fills defaults', () => {
    const m = validateMapManifest(
      { id: 'my-map', name: 'My Map', tagline: 'Cozy', background: 'bg.png', stations: validStations },
      'test',
    );
    expect(m.width).toBe(1920);
    expect(m.height).toBe(1080);
    expect(m.rest).toEqual([]);
    expect(m.ambient).toEqual([]);
    expect(m.palette.accent).toBeTruthy();
  });

  it('rejects missing fields, bad ids and maps without a kiosk', () => {
    expect(() => validateMapManifest(null, 't')).toThrow(/object/);
    expect(() => validateMapManifest({ id: 'x', name: 'X', tagline: 't' }, 't')).toThrow(/background/);
    expect(() => validateMapManifest({ id: 'bad id!', name: 'X', tagline: 't', background: 'b.png', stations: validStations }, 't')).toThrow(/invalid map id/);
    expect(() =>
      validateMapManifest({ id: 'x', name: 'X', tagline: 't', background: 'b.png', stations: [{ ...validStations[1] }] }, 't'),
    ).toThrow(/kiosk/);
    expect(() =>
      validateMapManifest({ id: 'x', name: 'X', tagline: 't', background: 'b.png', stations: [{ id: 'k' }] }, 't'),
    ).toThrow(/station #0/);
  });
});

describe('loadRegistry', () => {
  it('loads all bundled dioramas with previews and kiosks', () => {
    const reg = loadRegistry(packageRoot(), []);
    expect(reg.maps.length).toBe(9);
    expect(reg.defaultMapId).toBe('garden-square');
    for (const m of reg.maps) {
      expect(m.stations.some((s) => s.kind === 'kiosk')).toBe(true);
      expect(m.background).toMatch(/^\/assets\/maps\/.+\.(webp|png)$/);
      expect(m.preview).toMatch(/^\/assets\/maps\/thumb\/.+\.jpg$/);
      const loaded = reg.byId.get(m.id)!;
      expect(fs.existsSync(loaded.backgroundFile)).toBe(true);
    }
    const ids = reg.maps.map((m) => m.id);
    expect(ids).toEqual(
      expect.arrayContaining(['garden-square', 'lantern-works', 'tidewater-pier', 'frostpeak-observatory', 'moonpetal-market', 'riverside-market', 'pinehollow-camp', 'lagoon-docks', 'amberfield-farm']),
    );
  });

  it('falls back to a valid default when the configured map is unknown', () => {
    const reg = loadRegistry(packageRoot(), [], 'does-not-exist');
    expect(reg.defaultMapId).toBe('garden-square');
    const other = loadRegistry(packageRoot(), [], 'moonpetal-market');
    expect(other.defaultMapId).toBe('moonpetal-market');
  });

  it('loads a project mod that ships a map and role overrides', () => {
    const root = tempDir();
    const modDir = path.join(root, 'mods', 'sky-island');
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(path.join(modDir, 'bg.png'), Buffer.from('not-a-real-png'));
    fs.writeFileSync(
      path.join(modDir, 'mod.json'),
      JSON.stringify({
        name: 'Sky Island Mod',
        version: '1.2.3',
        description: 'A test mod',
        roles: [{ match: 'sky-*', role: 'starfarer' }],
        maps: [{ id: 'sky-island', name: 'Sky Island', tagline: 'Above the clouds', background: 'bg.png', stations: validStations }],
      }),
    );
    const reg = loadRegistry(root, ['mods']);
    const modMap = reg.byId.get('sky-island');
    expect(modMap).toBeTruthy();
    expect(modMap!.manifest.background).toBe('/mods/sky-island/bg.png');
    expect(modMap!.manifest.mod).toEqual({ id: 'sky-island', name: 'Sky Island Mod' });
    expect(reg.mods).toHaveLength(1);
    expect(reg.roleOverrides).toEqual([{ match: 'sky-*', role: 'starfarer' }]);
    // builtin maps remain available alongside the mod map
    expect(reg.maps.length).toBe(10);
  });

  it('skips broken, escaping or conflicting mods without crashing', () => {
    const root = tempDir();
    // 1. path traversal attempt
    const evil = path.join(root, 'mods', 'evil');
    fs.mkdirSync(evil, { recursive: true });
    fs.writeFileSync(path.join(evil, 'mod.json'), JSON.stringify({ name: 'Evil', maps: [{ id: 'evil', name: 'E', tagline: 't', background: '../secret.png', stations: validStations }] }));
    // 2. invalid role id
    const badRole = path.join(root, 'mods', 'bad-role');
    fs.mkdirSync(badRole, { recursive: true });
    fs.writeFileSync(path.join(badRole, 'mod.json'), JSON.stringify({ name: 'Bad', roles: [{ match: 'x', role: 'nope' }] }));
    // 3. duplicate builtin map id
    const dup = path.join(root, 'mods', 'dup');
    fs.mkdirSync(dup, { recursive: true });
    fs.writeFileSync(path.join(dup, 'bg.png'), Buffer.from('x'));
    fs.writeFileSync(path.join(dup, 'mod.json'), JSON.stringify({ name: 'Dup', maps: [{ id: 'garden-square', name: 'Dup', tagline: 't', background: 'bg.png', stations: validStations }] }));
    // 4. valid mod still loads
    const good = path.join(root, 'mods', 'good');
    fs.mkdirSync(good, { recursive: true });
    fs.writeFileSync(path.join(good, 'bg.png'), Buffer.from('x'));
    fs.writeFileSync(path.join(good, 'mod.json'), JSON.stringify({ name: 'Good', maps: [{ id: 'good-map', name: 'Good', tagline: 't', background: 'bg.png', stations: validStations }] }));

    const reg = loadRegistry(root, ['mods']);
    expect(reg.byId.has('evil')).toBe(false);
    expect(reg.byId.has('good-map')).toBe(true);
    expect(reg.mods.map((m) => m.id)).toContain('good');
    expect(reg.mods.map((m) => m.id)).not.toContain('evil');
    // builtin maps untouched
    expect(reg.byId.get('garden-square')!.modId).toBeNull();
  });

  it('always exposes at least one map even if a mod dir is missing', () => {
    const root = tempDir();
    const reg = loadRegistry(root, ['mods-not-there']);
    expect(reg.maps.length).toBe(9);
  });
});
