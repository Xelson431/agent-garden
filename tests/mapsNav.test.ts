import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NavGrid } from '../src/web/game/nav';
import type { MapManifest } from '../src/shared/types';

const MAPS_DIR = fileURLToPath(new URL('../maps', import.meta.url));

function pointInPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

type BuiltinManifest = MapManifest;

const mapIds = fs
  .readdirSync(MAPS_DIR)
  .filter((name) => fs.existsSync(path.join(MAPS_DIR, name, 'map.json')))
  .sort();

describe('builtin map navigation data', () => {
  it('ships all nine builtin maps', () => {
    expect(mapIds).toHaveLength(9);
  });

  for (const id of mapIds) {
    it(`${id}: every anchor is on walkable art, outside obstacles, and reachable from the kiosk`, () => {
      const manifest = JSON.parse(fs.readFileSync(path.join(MAPS_DIR, id, 'map.json'), 'utf8')) as BuiltinManifest;
      const walk = manifest.nav?.walk ?? [];
      const block = manifest.nav?.block ?? [];
      const anchors: Array<{ label: string; at: [number, number] }> = [
        ...manifest.stations.map((s) => ({ label: `station ${s.id}`, at: s.at })),
        ...(manifest.rest ?? []).map((at, i) => ({ label: `rest ${i}`, at })),
      ];
      const kiosk = manifest.stations.find((s) => s.kind === 'kiosk') ?? manifest.stations[0];
      const grid = new NavGrid(manifest.width, manifest.height, manifest.nav);

      // Raw polygon containment: anchors must sit inside walk polygons and outside every obstacle.
      for (const a of anchors) {
        expect(walk.some((poly) => pointInPoly(a.at[0], a.at[1], poly)), `${id} ${a.label} outside walk`).toBe(true);
        expect(block.some((poly) => pointInPoly(a.at[0], a.at[1], poly)), `${id} ${a.label} inside obstacle`).toBe(false);
      }

      // Kiosk cell and all snapped anchor cells must be connected by walkable cells.
      const cellOf = (p: { x: number; y: number }) => [
        Math.min(grid.cols - 1, Math.max(0, Math.floor(p.x / grid.cellW))),
        Math.min(grid.rows - 1, Math.max(0, Math.floor(p.y / grid.cellH))),
      ] as const;
      const kioskSnap = grid.nearestWalkable(kiosk.at[0] * manifest.width, kiosk.at[1] * manifest.height);
      const [kx, ky] = cellOf(kioskSnap);
      expect(grid.isWalkableCell(kx, ky), `${id} kiosk not walkable`).toBe(true);
      const seen = new Uint8Array(grid.cols * grid.rows);
      const queue = [ky * grid.cols + kx];
      seen[queue[0]] = 1;
      for (let qi = 0; qi < queue.length; qi++) {
        const cur = queue[qi];
        const cx = cur % grid.cols;
        const cy = Math.floor(cur / grid.cols);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (!grid.isWalkableCell(nx, ny)) continue;
          const ni = ny * grid.cols + nx;
          if (!seen[ni]) {
            seen[ni] = 1;
            queue.push(ni);
          }
        }
      }
      for (const a of anchors) {
        const snap = grid.nearestWalkable(a.at[0] * manifest.width, a.at[1] * manifest.height);
        const [ax, ay] = cellOf(snap);
        expect(seen[ay * grid.cols + ax], `${id} ${a.label} unreachable from kiosk`).toBe(1);
      }

      // Every station/rest route from the kiosk must exist and stay on walkable cells along every segment.
      for (const a of anchors) {
        const from = { x: kiosk.at[0] * manifest.width, y: kiosk.at[1] * manifest.height };
        const to = { x: a.at[0] * manifest.width, y: a.at[1] * manifest.height };
        if (Math.hypot(to.x - from.x, to.y - from.y) < 4) continue;
        const route = grid.findPath(from, to);
        expect(route.length, `${id} ${a.label} has no route`).toBeGreaterThan(0);
        let prev = grid.nearestWalkable(from.x, from.y);
        for (const wp of route) {
          for (let t = 0; t <= 1; t += 0.1) {
            const x = prev.x + (wp.x - prev.x) * t;
            const y = prev.y + (wp.y - prev.y) * t;
            expect(grid.isWalkable(x, y), `${id} route to ${a.label} leaves walkable ground`).toBe(true);
          }
          prev = wp;
        }
      }
    });
  }
});
