import { describe, expect, it } from 'vitest';
import { ROLE_IDS, ROLE_PROFILES, isRoleId, pickStation, resolveRole, stationSlot } from '../src/shared/roles';
import type { MapManifest } from '../src/shared/types';

const map: Pick<MapManifest, 'stations'> = {
  stations: [
    { id: 'kiosk', kind: 'kiosk', label: 'Board', at: [0.5, 0.6] },
    { id: 'workshop', kind: 'workshop', label: 'Forge', at: [0.4, 0.5] },
    { id: 'library', kind: 'library', label: 'Library', at: [0.65, 0.64] },
    { id: 'watch', kind: 'watch', label: 'Watch', at: [0.7, 0.5] },
  ],
};

describe('resolveRole', () => {
  it('maps stock agent names across harnesses to garden roles', () => {
    expect(resolveRole('orchestrator')).toBe('keeper');
    expect(resolveRole('build')).toBe('artisan');
    expect(resolveRole('codex')).toBe('artisan');
    expect(resolveRole('claude')).toBe('artisan');
    expect(resolveRole('general-purpose')).toBe('artisan');
    expect(resolveRole('worker')).toBe('artisan');
    expect(resolveRole('plan')).toBe('scout');
    expect(resolveRole('Explore')).toBe('scout');
    expect(resolveRole('claude-code-guide')).toBe('scout');
    expect(resolveRole('fixer')).toBe('artisan');
    expect(resolveRole('frontend-developer')).toBe('artisan');
    expect(resolveRole('explorer')).toBe('scout');
    expect(resolveRole('researcher')).toBe('scout');
    expect(resolveRole('designer')).toBe('painter');
    expect(resolveRole('ui-ux-designer')).toBe('painter');
    expect(resolveRole('validator')).toBe('inspector');
    expect(resolveRole('arbiter')).toBe('inspector');
    expect(resolveRole('paladin')).toBe('warden');
    expect(resolveRole('hunter')).toBe('warden');
    expect(resolveRole('janitor')).toBe('gardener');
    expect(resolveRole('documenter')).toBe('scribe');
    expect(resolveRole('observer')).toBe('starfarer');
    expect(resolveRole('oracle')).toBe('starfarer');
  });

  it('maps newer / non-coding agent names to sensible roles', () => {
    expect(resolveRole('social media agent')).toBe('painter');
    expect(resolveRole('instagram content manager')).toBe('keeper');
    expect(resolveRole('marketing agent')).toBe('painter');
    expect(resolveRole('inventory manager agent')).toBe('keeper');
    expect(resolveRole('inventory agent')).toBe('keeper');
    expect(resolveRole('warehouse bot')).toBe('keeper');
    expect(resolveRole('sales agent')).toBe('keeper');
    expect(resolveRole('customer support agent')).toBe('keeper');
    expect(resolveRole('data analyst')).toBe('scout');
    expect(resolveRole('newsletter writer')).toBe('scribe');
  });

  it('falls back to helper for unknown, empty or hostile agent names without crashing', () => {
    for (const weird of [
      undefined,
      null,
      '',
      '   ',
      'quantum basket weaver',
      '__proto__',
      'constructor',
      'toString',
      'hasOwnProperty',
      'a'.repeat(5000),
      '🤖✨ unknown',
    ]) {
      const role = resolveRole(weird as string | null | undefined);
      expect(isRoleId(role), String(weird)).toBe(true);
      expect(role).toBe('helper');
      expect(ROLE_PROFILES[role]).toBeTruthy();
    }
  });

  it('ignores invalid override roles and keeps a valid profile for every role id', () => {
    const bad = resolveRole('anything', [{ match: 'anything', role: '__proto__' as never }]);
    expect(bad).toBe('helper');
    expect(resolveRole('social media agent', [{ match: 'social*', role: 'scribe' }])).toBe('scribe');
    expect(ROLE_IDS.length).toBe(10);
    for (const id of ROLE_IDS) {
      expect(ROLE_PROFILES[id].id).toBe(id);
      expect(ROLE_PROFILES[id].label.length).toBeGreaterThan(0);
      expect(ROLE_PROFILES[id].stations.length).toBeGreaterThan(0);
      expect(ROLE_PROFILES[id].signature).toMatch(/^[0-9a-f]{4,5}$/);
    }
  });

  it('falls back to helper for unknown or empty agents', () => {
    expect(resolveRole('mystery-worker')).toBe('helper');
    expect(resolveRole('')).toBe('helper');
    expect(resolveRole(null)).toBe('helper');
  });

  it('honours explicit overrides first, including * suffixes', () => {
    const overrides = [
      { match: 'release-captain', role: 'keeper' },
      { match: 'my-custom-*', role: 'painter' },
      { match: 'bogus-role', role: 'not-a-role' },
    ];
    expect(resolveRole('release-captain', overrides)).toBe('keeper');
    expect(resolveRole('my-custom-agent', overrides)).toBe('painter');
    expect(resolveRole('fixer', overrides)).toBe('artisan');
    // a bogus role id is ignored, not crashed on
    expect(resolveRole('bogus-role', overrides)).toBe('helper');
  });
});

describe('pickStation', () => {
  it('keeps a root delegator at the kiosk, but sends a solo root coder to its station', () => {
    expect(pickStation(map, { isRoot: true, role: 'artisan', delegator: true })?.kind).toBe('kiosk');
    expect(pickStation(map, { isRoot: true, role: 'artisan', delegator: false })?.kind).toBe('workshop');
    // keeper roots stay at the kiosk even before they have children
    expect(pickStation(map, { isRoot: true, role: 'keeper', delegator: false })?.kind).toBe('kiosk');
    // a root that has handed out tickets is a dispatcher
    expect(pickStation(map, { isRoot: true, role: 'artisan', children: 2 })?.kind).toBe('kiosk');
  });

  it('picks the first available preferred station for a role', () => {
    expect(pickStation(map, { isRoot: false, role: 'artisan' })?.kind).toBe('workshop');
    expect(pickStation(map, { isRoot: false, role: 'scout' })?.kind).toBe('library');
  });

  it('balances duplicate stations of the same preferred kind using usage counts', () => {
    const twin: Pick<MapManifest, 'stations'> = {
      stations: [
        { id: 'kiosk', kind: 'kiosk', label: 'Board', at: [0.5, 0.6] },
        { id: 'forge-a', kind: 'workshop', label: 'Forge A', at: [0.3, 0.5] },
        { id: 'forge-b', kind: 'workshop', label: 'Forge B', at: [0.7, 0.5] },
      ],
    };
    const session = { isRoot: false, role: 'artisan' as const };
    expect(pickStation(twin, session)?.id).toBe('forge-a');
    expect(pickStation(twin, session, { 'forge-a': 2, 'forge-b': 1 })?.id).toBe('forge-b');
    expect(pickStation(twin, session, { 'forge-a': 1, 'forge-b': 2 })?.id).toBe('forge-a');
    expect(pickStation(twin, session, { 'forge-a': 1, 'forge-b': 1 })?.id).toBe('forge-a');
  });

  it('falls back to the kiosk when none of the preferred stations exist in the map', () => {
    const tiny: Pick<MapManifest, 'stations'> = {
      stations: [{ id: 'kiosk', kind: 'kiosk', label: 'Board', at: [0.5, 0.5] }],
    };
    expect(pickStation(tiny, { isRoot: false, role: 'painter' })?.kind).toBe('kiosk');
    expect(pickStation({ stations: [] }, { isRoot: false, role: 'painter' })).toBeNull();
  });
});

describe('stationSlot', () => {
  it('places the first agent exactly on the anchor and fans out extras', () => {
    const s0 = stationSlot(0, 1920);
    expect(s0).toEqual({ dx: 0, dy: 0 });
    const s1 = stationSlot(1, 1920);
    const s2 = stationSlot(2, 1920);
    expect(s1.dx).toBeLessThan(0);
    expect(s2.dx).toBeGreaterThan(0);
    expect(s1.dy).toBe(0);
    const s3 = stationSlot(3, 1920);
    expect(s3.dx).toBe(0);
    expect(s3.dy).toBeGreaterThan(0);
  });

  it('never returns NaN for huge or negative indexes', () => {
    for (const i of [-3, 0, 99]) {
      const s = stationSlot(i, 1920);
      expect(Number.isFinite(s.dx)).toBe(true);
      expect(Number.isFinite(s.dy)).toBe(true);
    }
  });
});
