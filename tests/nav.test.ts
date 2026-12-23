import { describe, expect, it } from 'vitest';
import { NavGrid } from '../src/web/game/nav';

// Two separate walkable islands on a 1920x1080 map.
const nav = {
  walk: [
    [
      [0.1, 0.1],
      [0.3, 0.1],
      [0.3, 0.3],
      [0.1, 0.3],
    ],
    [
      [0.7, 0.7],
      [0.9, 0.7],
      [0.9, 0.9],
      [0.7, 0.9],
    ],
  ] as Array<Array<[number, number]>>,
};

describe('NavGrid obstacles & anchors', () => {
  const square: Array<Array<[number, number]>> = [
    [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]],
  ];
  const block: Array<Array<[number, number]>> = [
    [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]],
  ];

  it('carves obstacle polygons out of the walkable area', () => {
    const grid = new NavGrid(1920, 1080, { walk: square, block });
    expect(grid.isWalkable(1920 * 0.2, 1080 * 0.2)).toBe(true);
    expect(grid.isWalkable(1920 * 0.5, 1080 * 0.5)).toBe(false);
    const path = grid.findPath({ x: 1920 * 0.2, y: 1080 * 0.5 }, { x: 1920 * 0.8, y: 1080 * 0.5 });
    // path must detour around the blocked centre
    expect(path.length).toBeGreaterThan(1);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      for (let t = 0; t <= 1; t += 0.1) {
        expect(grid.isWalkable(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)).toBe(true);
      }
    }
  });

  it('never carves obstacle cells out of the grid (no anchor carve-outs)', () => {
    const grid = new NavGrid(1920, 1080, { walk: square, block });
    expect(grid.isWalkable(1920 * 0.5, 1080 * 0.5)).toBe(false);
    // Targets inside obstacles snap to the nearest walkable cell outside the block.
    const path = grid.findPath({ x: 1920 * 0.2, y: 1080 * 0.2 }, { x: 1920 * 0.5, y: 1080 * 0.5 });
    expect(path.length).toBeGreaterThan(0);
    const last = path[path.length - 1];
    expect(grid.isWalkable(last.x, last.y)).toBe(true);
    expect(Math.hypot(last.x - 960, last.y - 540)).toBeGreaterThan(18);
  });

  it('returns an empty route instead of cutting straight across for unreachable targets', () => {
    const grid = new NavGrid(1920, 1080, nav);
    expect(grid.findPath({ x: 1920 * 0.2, y: 1080 * 0.2 }, { x: 1920 * 0.8, y: 1080 * 0.8 })).toEqual([]);
  });
});

describe('NavGrid', () => {
  it('marks only polygon cells walkable and snaps points onto them', () => {
    const grid = new NavGrid(1920, 1080, nav);
    expect(grid.isWalkable(1920 * 0.2, 1080 * 0.2)).toBe(true);
    expect(grid.isWalkable(1920 * 0.5, 1080 * 0.5)).toBe(false);
    const snap = grid.nearestWalkable(0.5 * 1920, 0.5 * 1080);
    expect(grid.isWalkable(snap.x, snap.y)).toBe(true);
  });

  it('returns a direct waypoint when the straight line is clear', () => {
    const grid = new NavGrid(1920, 1080, nav);
    const path = grid.findPath({ x: 1920 * 0.15, y: 1080 * 0.15 }, { x: 1920 * 0.25, y: 1080 * 0.25 });
    expect(path.length).toBe(1);
    expect(path[0].x).toBeCloseTo(1920 * 0.25, 0);
  });

  it('never routes through non-walkable cells on unreachable targets', () => {
    const grid = new NavGrid(1920, 1080, nav);
    const path = grid.findPath({ x: 1920 * 0.15, y: 1080 * 0.15 }, { x: 1920 * 0.8, y: 1080 * 0.8 });
    // Unreachable islands return no route rather than a straight line across the gap.
    expect(path).toEqual([]);
  });

  it('treats maps without nav data as fully walkable', () => {
    const grid = new NavGrid(1920, 1080, undefined);
    expect(grid.isWalkable(960, 540)).toBe(true);
  });
});
