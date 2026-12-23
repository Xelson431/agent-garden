import type { MapManifest } from '../../shared/types';

export interface NavPoint {
  x: number;
  y: number;
}

const COLS = 96;
const ROWS = 54;

function pointInPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Walkability grid + A* path finder built from a map's `nav.walk` polygons.
 * Agents can only occupy walk polygons, so they never stroll into water,
 * through walls, or across roofs.
 */
export class NavGrid {
  readonly cols = COLS;
  readonly rows = ROWS;
  readonly cellW: number;
  readonly cellH: number;
  private walk: Uint8Array;
  private anyWalk: boolean;

  constructor(
    private width: number,
    private height: number,
    nav?: MapManifest['nav'],
  ) {
    this.cellW = width / COLS;
    this.cellH = height / ROWS;
    this.walk = new Uint8Array(COLS * ROWS);
    const polys = nav?.walk ?? [];
    const blocks = nav?.block ?? [];
    const hasWalk = polys.length > 0;
    const hasBlock = blocks.length > 0;
    this.anyWalk = hasWalk || hasBlock;
    if (!this.anyWalk) {
      this.walk.fill(1);
      return;
    }
    for (let cy = 0; cy < ROWS; cy++) {
      for (let cx = 0; cx < COLS; cx++) {
        const nx = (cx + 0.5) / COLS;
        const ny = (cy + 0.5) / ROWS;
        let ok = !hasWalk;
        if (hasWalk) {
          for (const poly of polys) {
            if (pointInPoly(nx, ny, poly)) {
              ok = true;
              break;
            }
          }
        }
        if (ok && hasBlock) {
          for (const poly of blocks) {
            if (pointInPoly(nx, ny, poly)) {
              ok = false;
              break;
            }
          }
        }
        if (ok) this.walk[cy * COLS + cx] = 1;
      }
    }
  }

  private cellOf(x: number, y: number): [number, number] {
    return [
      Math.max(0, Math.min(COLS - 1, Math.floor((x / this.width) * COLS))),
      Math.max(0, Math.min(ROWS - 1, Math.floor((y / this.height) * ROWS))),
    ];
  }

  isWalkableCell(cx: number, cy: number): boolean {
    return cx >= 0 && cy >= 0 && cx < COLS && cy < ROWS && this.walk[cy * COLS + cx] === 1;
  }

  isWalkable(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x > this.width || y > this.height) return false;
    const [cx, cy] = this.cellOf(x, y);
    return this.isWalkableCell(cx, cy);
  }

  private centerOf(cx: number, cy: number): NavPoint {
    return { x: (cx + 0.5) * this.cellW, y: (cy + 0.5) * this.cellH };
  }

  /** Closest walkable world position (returns the input if it's already walkable). */
  nearestWalkable(x: number, y: number, maxRing = 26): NavPoint {
    if (this.isWalkable(x, y)) return { x, y };
    const [sx, sy] = this.cellOf(Math.max(0, Math.min(this.width, x)), Math.max(0, Math.min(this.height, y)));
    let best: NavPoint | null = null;
    let bestD = Infinity;
    for (let r = 1; r <= maxRing; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const cx = sx + dx;
          const cy = sy + dy;
          if (!this.isWalkableCell(cx, cy)) continue;
          const p = this.centerOf(cx, cy);
          const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
      }
      if (best && r >= 2) break;
    }
    return best ?? { x, y };
  }

  /** Straight-line walkability test sampled every tenth of a cell, with a tiny
   *  thickness pad so diagonal lines cannot slip through a blocked cell corner. */
  private lineClear(a: NavPoint, b: NavPoint): boolean {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / (Math.min(this.cellW, this.cellH) * 0.1)));
    const pad = Math.min(this.cellW, this.cellH) * 0.04;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      if (!this.isWalkable(x, y)) return false;
      if (i > 0 && i < steps) {
        if (
          !this.isWalkable(x + pad, y + pad) ||
          !this.isWalkable(x - pad, y + pad) ||
          !this.isWalkable(x + pad, y - pad) ||
          !this.isWalkable(x - pad, y - pad)
        ) {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * A* on the grid from `from` to `to`. Returns waypoints (excluding start,
   * including the end) smoothed by line-of-sight. Returns [] when no walkable
   * route exists — never a straight line across blocked cells or roofs.
   */
  findPath(from: NavPoint, toRaw: NavPoint): NavPoint[] {
    const to = this.nearestWalkable(toRaw.x, toRaw.y);
    const start = this.nearestWalkable(from.x, from.y);
    if (Math.hypot(to.x - start.x, to.y - start.y) < 4) return [];
    if (!this.anyWalk || this.lineClear(start, to)) return [to];

    const [sx, sy] = this.cellOf(start.x, start.y);
    const [tx, ty] = this.cellOf(to.x, to.y);
    const startIdx = sy * COLS + sx;
    const goalIdx = ty * COLS + tx;
    const N = COLS * ROWS;
    const g = new Float32Array(N).fill(Infinity);
    const f = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    g[startIdx] = 0;
    const h = (idx: number) => {
      const cx = idx % COLS;
      const cy = (idx / COLS) | 0;
      const dx = Math.abs(cx - tx);
      const dy = Math.abs(cy - ty);
      return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
    };
    f[startIdx] = h(startIdx);
    // simple binary heap of [f, idx]
    const heap: number[] = [startIdx];
    const heapF: number[] = [f[startIdx]];
    const push = (idx: number) => {
      heap.push(idx);
      heapF.push(f[idx]);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= heapF[i]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
        i = p;
      }
    };
    const pop = (): number => {
      const top = heap[0];
      const lastI = heap.length - 1;
      heap[0] = heap[lastI];
      heapF[0] = heapF[lastI];
      heap.pop();
      heapF.pop();
      let i = 0;
      const n = heap.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < n && heapF[l] < heapF[m]) m = l;
        if (r < n && heapF[r] < heapF[m]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        [heapF[m], heapF[i]] = [heapF[i], heapF[m]];
        i = m;
      }
      return top;
    };

    const dirs: Array<[number, number, number]> = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142],
    ];
    let expansions = 0;
    let found = false;
    while (heap.length > 0 && expansions < 4500) {
      const cur = pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      expansions++;
      if (cur === goalIdx) {
        found = true;
        break;
      }
      const cx = cur % COLS;
      const cy = (cur / COLS) | 0;
      for (const [dx, dy, cost] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!this.isWalkableCell(nx, ny)) continue;
        if (dx !== 0 && dy !== 0) {
          // no corner cutting through diagonal gaps
          if (!this.isWalkableCell(cx + dx, cy) || !this.isWalkableCell(cx, cy + dy)) continue;
        }
        const ni = ny * COLS + nx;
        if (closed[ni]) continue;
        const tentative = g[cur] + cost;
        if (tentative < g[ni]) {
          g[ni] = tentative;
          came[ni] = cur;
          f[ni] = tentative + h(ni);
          push(ni);
        }
      }
    }
    if (!found) return [];

    // reconstruct cells, then smooth with string pulling
    const cells: NavPoint[] = [];
    let cur = goalIdx;
    let guard = 0;
    while (cur !== -1 && guard++ < 6000) {
      const cx = cur % COLS;
      const cy = (cur / COLS) | 0;
      cells.push(this.centerOf(cx, cy));
      if (cur === startIdx) break;
      cur = came[cur];
    }
    cells.reverse();
    cells[0] = start;
    cells[cells.length - 1] = to;

    const smooth: NavPoint[] = [];
    let i = 0;
    let hops = 0;
    while (i < cells.length - 1 && hops++ < 80) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.lineClear(cells[i], cells[j])) j--;
      smooth.push(cells[j]);
      i = j;
    }
    return smooth.length > 0 ? smooth : [];
  }
}
