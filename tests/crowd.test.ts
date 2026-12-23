import { describe, expect, it } from 'vitest';
import {
  BLOCK_MIN_SPEED,
  DEFAULT_SPACING,
  FOLLOW_MIN_SPEED,
  MAX_AVOID,
  MAX_STEER,
  MIN_SPEED_SCALE,
  PASS_SPEED,
  STEER_SPACING,
  YIELD_SPEED,
  avoidanceVector,
  pickFreeSlot,
  resolveOverlaps,
  walkerSteering,
  type CrowdBody,
} from '../src/web/game/crowd';

function body(id: string, x: number, y: number, moving: boolean, radius?: number): CrowdBody {
  return radius === undefined ? { id, x, y, moving } : { id, x, y, moving, radius };
}

function walker(id: string, x: number, y: number, hx: number, hy: number, moving = true): CrowdBody {
  return { id, x, y, moving, hx, hy };
}

const IDLE = { speed: 1, steerX: 0, steerY: 0 };

function mag(v: { x: number; y: number }): number {
  return Math.hypot(v.x, v.y);
}

function pairwiseOverlap(bodies: CrowdBody[], spacing = DEFAULT_SPACING): number {
  let total = 0;
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const d = Math.hypot(bodies[i].x - bodies[j].x, bodies[i].y - bodies[j].y);
      if (d < spacing) total += spacing - d;
    }
  }
  return total;
}

describe('avoidanceVector', () => {
  it('returns zero for far agents and empty others', () => {
    const self = body('a', 0, 0, true);
    expect(avoidanceVector(self, [])).toEqual({ x: 0, y: 0 });
    const far = body('b', 500, 0, true);
    expect(avoidanceVector(self, [far])).toEqual({ x: 0, y: 0 });
    // Just outside the notice radius (spacing * 1.6 = 70.4).
    const edge = body('c', 71, 0, true);
    expect(avoidanceVector(self, [edge])).toEqual({ x: 0, y: 0 });
  });

  it('returns finite non-zero repulsion for coincident agents, deterministically', () => {
    const a = body('alpha', 100, 100, true);
    const b = body('beta', 100, 100, true);
    const va = avoidanceVector(a, [b]);
    const vb = avoidanceVector(b, [a]);
    expect(Number.isFinite(va.x) && Number.isFinite(va.y)).toBe(true);
    expect(Number.isFinite(vb.x) && Number.isFinite(vb.y)).toBe(true);
    expect(mag(va)).toBeGreaterThan(0);
    expect(mag(vb)).toBeGreaterThan(0);
    // Opposite directions, same magnitude.
    expect(va.x).toBeCloseTo(-vb.x, 6);
    expect(va.y).toBeCloseTo(-vb.y, 6);
    // Deterministic across runs.
    expect(avoidanceVector(a, [b])).toEqual(va);
  });

  it('pushes two overlapping walkers in opposite directions', () => {
    const a = body('a', 100, 100, true);
    const b = body('b', 120, 100, true);
    const va = avoidanceVector(a, [b]);
    const vb = avoidanceVector(b, [a]);
    expect(va.x).toBeLessThan(0);
    expect(Math.abs(va.y)).toBeLessThan(1e-9);
    expect(vb.x).toBeGreaterThan(0);
    expect(Math.abs(vb.y)).toBeLessThan(1e-9);
    expect(mag(va)).toBeCloseTo(mag(vb), 6);
    expect(va.x + vb.x).toBeCloseTo(0, 6);
    expect(va.y + vb.y).toBeCloseTo(0, 6);
  });

  it('produces larger vectors for closer agents', () => {
    const self = body('self', 0, 0, true);
    const near = mag(avoidanceVector(self, [body('o', 10, 0, true)]));
    const mid = mag(avoidanceVector(self, [body('o', 30, 0, true)]));
    const far = mag(avoidanceVector(self, [body('o', 50, 0, true)]));
    const edge = mag(avoidanceVector(self, [body('o', 68, 0, true)]));
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(edge);
    expect(edge).toBeGreaterThan(0);
  });

  it('gives a stationary self a weaker push than a moving self', () => {
    const other = body('o', 20, 0, true);
    const moving = mag(avoidanceVector(body('s', 0, 0, true), [other]));
    const standing = mag(avoidanceVector(body('s', 0, 0, false), [other]));
    expect(standing).toBeGreaterThan(0);
    expect(standing).toBeLessThan(moving);
    expect(standing / moving).toBeCloseTo(0.35, 5);
  });

  it('clamps total magnitude to MAX_AVOID and never produces NaN', () => {
    const self = body('self', 500, 500, true);
    const ring: CrowdBody[] = [];
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      ring.push(body(`n${i}`, 500 + Math.cos(angle) * 8, 500 + Math.sin(angle) * 8, true));
    }
    ring.push(body('coincident', 500, 500, true));
    const v = avoidanceVector(self, ring, { strength: 5 });
    expect(mag(v)).toBeLessThanOrEqual(MAX_AVOID + 1e-9);
    expect(Number.isFinite(v.x) && Number.isFinite(v.y)).toBe(true);

    // Single very-close agent with boosted strength also caps.
    const single = avoidanceVector(self, [body('x', 500, 500, true)], { strength: 100 });
    expect(mag(single)).toBeLessThanOrEqual(MAX_AVOID + 1e-9);
    expect(mag(single)).toBeCloseTo(MAX_AVOID, 6);
  });

  it('respects strength scaling and per-body radius overrides', () => {
    const self = body('s', 0, 0, true);
    const other = body('o', 25, 0, true);
    const base = avoidanceVector(self, [other]);
    const half = avoidanceVector(self, [other], { strength: 0.5 });
    expect(half.x).toBeCloseTo(base.x * 0.5, 6);
    expect(half.y).toBeCloseTo(base.y * 0.5, 6);

    // A larger radius widens personal space so the same distance pushes harder.
    const wide = avoidanceVector(self, [body('o', 50, 0, true, 60)]);
    const narrow = avoidanceVector(self, [body('o', 50, 0, true, 20)]);
    expect(mag(wide)).toBeGreaterThan(mag(narrow));
  });

  it('ignores itself when included in others', () => {
    const self = body('s', 10, 10, true);
    expect(avoidanceVector(self, [self])).toEqual({ x: 0, y: 0 });
  });
});

describe('resolveOverlaps', () => {
  it('separates two overlapping bodies to spacing', () => {
    const a = body('a', 0, 0, true);
    const b = body('b', 34, 0, true);
    const fixes = resolveOverlaps([a, b]);
    const fa = fixes.get('a')!;
    const fb = fixes.get('b')!;
    expect(fa.x).toBeCloseTo(-5, 6);
    expect(fa.y).toBeCloseTo(0, 6);
    expect(fb.x).toBeCloseTo(5, 6);
    expect(fb.y).toBeCloseTo(0, 6);
    const ax = a.x + fa.x;
    const bx = b.x + fb.x;
    expect(Math.hypot(bx - ax, b.y + fb.y - (a.y + fa.y))).toBeCloseTo(DEFAULT_SPACING, 6);
  });

  it('splits moving/stationary corrections 0.7 / 0.3', () => {
    const mover = body('m', 0, 0, true);
    const stander = body('s', 34, 0, false);
    const fixes = resolveOverlaps([mover, stander]);
    expect(fixes.get('m')!.x).toBeCloseTo(-7, 6); // 0.7 * overlap(10)
    expect(fixes.get('s')!.x).toBeCloseTo(3, 6); // 0.3 * overlap(10)

    // Order-independent: same geometry, reversed array order.
    const fixes2 = resolveOverlaps([stander, mover]);
    expect(fixes2.get('s')!.x).toBeCloseTo(3, 6);
    expect(fixes2.get('m')!.x).toBeCloseTo(-7, 6);

    // Stationary on the left, moving on the right.
    const fixes3 = resolveOverlaps([body('s', 0, 0, false), body('m', 34, 0, true)]);
    expect(fixes3.get('s')!.x).toBeCloseTo(-3, 6);
    expect(fixes3.get('m')!.x).toBeCloseTo(7, 6);
  });

  it('omits already-separated bodies', () => {
    const fixes = resolveOverlaps([
      body('a', 0, 0, true),
      body('b', 100, 0, true),
      body('c', 0, 100, false),
    ]);
    expect(fixes.size).toBe(0);
    expect(resolveOverlaps([]).size).toBe(0);
  });

  it('handles coincident points deterministically without NaN', () => {
    const bodies = [body('zeta', 50, 50, true), body('alpha', 50, 50, true)];
    const first = resolveOverlaps(bodies);
    const second = resolveOverlaps(bodies);
    expect([...first.entries()]).toEqual([...second.entries()]);
    for (const id of ['zeta', 'alpha']) {
      const c = first.get(id);
      expect(c, `missing correction for ${id}`).toBeTruthy();
      expect(Number.isFinite(c!.x) && Number.isFinite(c!.y)).toBe(true);
      expect(mag(c!)).toBeGreaterThan(0);
    }
    // Opposite pushes along the same line.
    const fa = first.get('alpha')!;
    const fz = first.get('zeta')!;
    expect(fa.x).toBeCloseTo(-fz.x, 6);
    expect(fa.y).toBeCloseTo(-fz.y, 6);

    // Three bodies on the exact same point: still finite and capped.
    const tri = resolveOverlaps([
      body('a', 10, 10, true),
      body('b', 10, 10, true),
      body('c', 10, 10, false),
    ]);
    for (const c of tri.values()) {
      expect(Number.isFinite(c.x) && Number.isFinite(c.y)).toBe(true);
      expect(mag(c)).toBeLessThanOrEqual(10 + 1e-9);
    }
  });

  it('reduces total overlap in a 3-body cluster', () => {
    const bodies = [body('a', 0, 0, true), body('b', 20, 0, true), body('c', 40, 0, true)];
    const before = pairwiseOverlap(bodies);
    const fixes = resolveOverlaps(bodies);
    const after = bodies.map((b) => {
      const f = fixes.get(b.id) ?? { x: 0, y: 0 };
      return { ...b, x: b.x + f.x, y: b.y + f.y };
    });
    const remaining = pairwiseOverlap(after);
    expect(before).toBeGreaterThan(0);
    expect(remaining).toBeLessThan(before);
    // Middle body is squeezed equally from both sides and stays put.
    expect(fixes.has('b')).toBe(false);
    expect(fixes.get('a')!.x).toBeCloseTo(-10, 6);
    expect(fixes.get('c')!.x).toBeCloseTo(10, 6);
  });

  it('respects maxPush per body', () => {
    const bodies = [body('a', 0, 0, true), body('b', 4, 0, true)];
    const fixes = resolveOverlaps(bodies);
    expect(mag(fixes.get('a')!)).toBeCloseTo(10, 6);
    expect(mag(fixes.get('b')!)).toBeCloseTo(10, 6);

    const capped = resolveOverlaps(bodies, { maxPush: 3 });
    expect(mag(capped.get('a')!)).toBeCloseTo(3, 6);
    expect(mag(capped.get('b')!)).toBeCloseTo(3, 6);

    const zero = resolveOverlaps(bodies, { maxPush: 0 });
    expect(zero.size).toBe(0);
  });

  it('honors a custom spacing and per-body radius override', () => {
    const a = body('a', 0, 0, true);
    const b = body('b', 60, 0, true);
    expect(resolveOverlaps([a, b], { spacing: 80 }).get('a')!.x).toBeCloseTo(-10, 6);
    expect(resolveOverlaps([a, b]).size).toBe(0);

    const wide = resolveOverlaps([body('a', 0, 0, true, 80), body('b', 70, 0, true, 80)]);
    expect(wide.has('a')).toBe(true);
    expect(wide.has('b')).toBe(true);
  });
});

describe('walkerSteering', () => {
  it('returns idle for stationary self, empty others, far, behind or off-lane bodies', () => {
    const self = walker('a', 0, 0, 1, 0);
    expect(walkerSteering(self, [])).toEqual(IDLE);
    expect(walkerSteering(walker('a', 0, 0, 1, 0, false), [walker('b', 20, 0, 1, 0)])).toEqual(IDLE);
    expect(walkerSteering(self, [walker('far', 500, 0, -1, 0)])).toEqual(IDLE);
    expect(walkerSteering(self, [walker('behind', -40, 0, 1, 0)])).toEqual(IDLE);
    expect(walkerSteering(self, [walker('behind-still', -40, 0, 0, 0, false)])).toEqual(IDLE);
    // Opposite direction but a parallel lane 100 px to the side: no swerve.
    expect(walkerSteering(self, [walker('lane', 120, 100, -1, 0)])).toEqual(IDLE);
    // Stationary body well outside the lane ahead.
    expect(walkerSteering(self, [{ id: 'nap', x: 100, y: 200, moving: false }])).toEqual(IDLE);
    // Ignores itself, and missing heading alone never triggers steering.
    expect(walkerSteering(self, [self])).toEqual(IDLE);
    expect(walkerSteering(walker('h', 0, 0, 0, 0), [walker('o', 10, 0, 1, 0)])).toEqual(IDLE);
  });

  it('head-on walkers swerve to their own right and the lower-id walker yields', () => {
    const alpha = walker('alpha', 0, 0, 1, 0);
    const beta = walker('beta', 30, 0, -1, 0);
    const sa = walkerSteering(alpha, [beta]);
    const sb = walkerSteering(beta, [alpha]);
    // Facing east, right-hand side is +y; facing west it is -y.
    expect(sa.steerX).toBeCloseTo(0, 6);
    expect(sa.steerY).toBeGreaterThan(0.5);
    expect(sb.steerX).toBeCloseTo(0, 6);
    expect(sb.steerY).toBeLessThan(-0.5);
    // Beta (larger id) yields; alpha keeps moving at passing speed.
    expect(sb.speed).toBeLessThan(0.3);
    expect(sb.speed).toBeGreaterThanOrEqual(YIELD_SPEED - 1e-9);
    expect(sa.speed).toBeGreaterThanOrEqual(PASS_SPEED - 1e-6);
    expect(sa.speed).toBeLessThan(0.9);
    expect(sb.speed).toBeLessThan(sa.speed);

    // Yield clears once they have passed each other.
    const passedA = walker('alpha', 80, 0, 1, 0);
    const passedB = walker('beta', 0, 0, -1, 0);
    expect(walkerSteering(passedA, [passedB])).toEqual(IDLE);
    expect(walkerSteering(passedB, [passedA])).toEqual(IDLE);
  });

  it('priority follows id, not argument order or which side each starts on', () => {
    const leftAlpha = walker('alpha', 0, 0, 1, 0);
    const rightBeta = walker('beta', 30, 0, -1, 0);
    const leftBeta = walker('beta', 0, 0, 1, 0);
    const rightAlpha = walker('alpha', 30, 0, -1, 0);
    const alphaLeft = walkerSteering(leftAlpha, [rightBeta]);
    const alphaRight = walkerSteering(rightAlpha, [leftBeta]);
    const betaRight = walkerSteering(rightBeta, [leftAlpha]);
    const betaLeft = walkerSteering(leftBeta, [rightAlpha]);
    expect(alphaLeft.speed).toBeCloseTo(alphaRight.speed, 6);
    expect(betaRight.speed).toBeCloseTo(betaLeft.speed, 6);
    expect(alphaLeft.speed).toBeGreaterThan(betaRight.speed);

    // Order of `others` does not change the result.
    const self = walker('alpha', 0, 0, 1, 0);
    const oncoming = walker('zeta', 50, 0, -1, 0);
    const still = { id: 'mike', x: 70, y: 14, moving: false };
    const first = walkerSteering(self, [oncoming, still]);
    const second = walkerSteering(self, [still, oncoming]);
    expect(first.speed).toBeCloseTo(second.speed, 9);
    expect(first.steerX).toBeCloseTo(second.steerX, 9);
    expect(first.steerY).toBeCloseTo(second.steerY, 9);
    expect(Math.hypot(first.steerX, first.steerY)).toBeGreaterThan(0);
  });

  it('same-direction follower slows with the gap; leader is unaffected', () => {
    const leader = walker('leader', 30, 0, 1, 0);
    const follower = walker('follower', 0, 0, 1, 0);
    const sf = walkerSteering(follower, [leader]);
    const sl = walkerSteering(leader, [follower]);
    expect(sl).toEqual(IDLE);
    expect(sf.speed).toBeLessThan(0.7);
    expect(sf.speed).toBeGreaterThanOrEqual(FOLLOW_MIN_SPEED - 1e-9);
    expect(sf.steerY).toBeGreaterThan(0);

    // Wider gap -> less slowdown; comfortable gap (>= spacing) -> idle.
    const mid = walkerSteering(walker('follower', 0, 0, 1, 0), [walker('leader', 42, 0, 1, 0)]);
    expect(mid.speed).toBeGreaterThan(sf.speed);
    expect(mid.speed).toBeLessThan(1);
    expect(walkerSteering(walker('follower', 0, 0, 1, 0), [walker('leader', 60, 0, 1, 0)])).toEqual(IDLE);

    // Leader sitting slightly to the right makes the follower side-step left.
    const right = walkerSteering(walker('follower', 0, 0, 1, 0), [walker('leader', 30, 10, 1, 0)]);
    expect(right.steerY).toBeLessThan(0);
  });

  it('a stationary body ahead is side-stepped with a floor on slowdown', () => {
    const self = walker('a', 0, 0, 1, 0);
    const st = walkerSteering(self, [{ id: 'nap', x: 40, y: 0, moving: false }]);
    expect(st.speed).toBeGreaterThanOrEqual(BLOCK_MIN_SPEED - 1e-9);
    expect(st.speed).toBeLessThan(0.8);
    expect(st.steerX).toBeCloseTo(0, 6);
    expect(st.steerY).toBeGreaterThan(0); // dead ahead -> default right-hand side

    const right = walkerSteering(self, [{ id: 'nap', x: 40, y: 12, moving: false }]);
    expect(right.steerY).toBeLessThan(0); // sits on the right -> go left
    expect(right.speed).toBeGreaterThanOrEqual(BLOCK_MIN_SPEED - 1e-9);
  });

  it('avoiding a crossing walker: yielder gives way strongly, leader goes straight', () => {
    // Perpendicular paths meeting at (150, 0): alpha east from 0, beta south from (150, -150).
    const alpha = walker('alpha', 120, 0, 1, 0);
    const beta = walker('beta', 150, -30, 0, 1);
    const sa = walkerSteering(alpha, [beta]);
    const sb = walkerSteering(beta, [alpha]);
    expect(sa.speed).toBeCloseTo(1, 6);
    expect(sa.steerX).toBeCloseTo(0, 6);
    expect(sa.steerY).toBeCloseTo(0, 6);
    expect(sb.speed).toBeLessThan(0.7);
    expect(sb.speed).toBeGreaterThanOrEqual(YIELD_SPEED - 1e-9);
    expect(sb.steerX).toBeLessThan(0); // facing south, right-hand side is -x
  });

  it('coincident bodies separate deterministically and stay finite', () => {
    const a = walker('alpha', 50, 50, 1, 0);
    const b = walker('beta', 50, 50, -1, 0);
    const sa = walkerSteering(a, [b]);
    const sb = walkerSteering(b, [a]);
    expect(Number.isFinite(sa.speed + sa.steerX + sa.steerY)).toBe(true);
    expect(Number.isFinite(sb.speed + sb.steerX + sb.steerY)).toBe(true);
    expect(Math.hypot(sa.steerX, sa.steerY)).toBeGreaterThan(0);
    expect(sa.steerX).toBeCloseTo(-sb.steerX, 6);
    expect(sa.steerY).toBeCloseTo(-sb.steerY, 6);
    expect(sa.speed).toBeGreaterThan(sb.speed);
    expect(walkerSteering(a, [b])).toEqual(sa);

    const still = walkerSteering(a, [{ id: 'rest', x: 50, y: 50, moving: false }]);
    expect(Number.isFinite(still.speed + still.steerX + still.steerY)).toBe(true);
    expect(still.speed).toBeGreaterThanOrEqual(BLOCK_MIN_SPEED - 1e-9);

    const nan = walkerSteering(walker('x', 0, 0, 1, 0), [
      { id: 'n', x: Number.NaN, y: 0, moving: true, hx: 1, hy: 0 },
    ]);
    expect(nan).toEqual(IDLE);
  });

  it('clamps packed crowds, scales steering by strength and never returns NaN', () => {
    const self = walker('self', 500, 500, 1, 0);
    const ring: CrowdBody[] = [];
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      ring.push(
        walker(`n${i}`, 500 + Math.cos(ang) * 20, 500 + Math.sin(ang) * 20, -Math.cos(ang), -Math.sin(ang)),
      );
    }
    const packed = walkerSteering(self, ring);
    expect(Number.isFinite(packed.steerX) && Number.isFinite(packed.steerY)).toBe(true);
    expect(Math.hypot(packed.steerX, packed.steerY)).toBeLessThanOrEqual(MAX_STEER + 1e-9);
    expect(packed.speed).toBeGreaterThanOrEqual(MIN_SPEED_SCALE - 1e-9);
    expect(packed.speed).toBeLessThanOrEqual(1);

    const oncoming = walker('o', 50, 0, -1, 0);
    const base = walkerSteering(walker('alpha', 0, 0, 1, 0), [oncoming]);
    const half = walkerSteering(walker('alpha', 0, 0, 1, 0), [oncoming], { strength: 0.5 });
    expect(half.steerY).toBeCloseTo(base.steerY * 0.5, 6);
    expect(half.speed).toBeCloseTo(base.speed, 6);
  });
});

describe('head-on walk simulation', () => {
  const DT = 1 / 60;
  const SPEED = 380;
  const LATERAL = 110; // keep in sync with world.ts CROWD_LATERAL_SPEED

  function simulate(corridor?: number) {
    const mk = (id: string, x: number, tx: number) => ({
      id,
      x,
      y: 0,
      tx,
      ty: 0,
      speedScale: 1,
      steerX: 0,
      steerY: 0,
      mdx: tx >= x ? 1 : -1,
      mdy: 0,
      moving: true,
      reached: -1,
      maxY: 0,
      minY: 0,
      flips: 0,
      lastSign: 0,
    });
    const a = mk('alpha', 0, 300);
    const b = mk('beta', 300, 0);
    const steerK = 1 - Math.exp(-DT * 12);
    const speedK = 1 - Math.exp(-DT * 9);
    let minDist = Infinity;
    let crossed = false;
    for (let f = 0; f < 300; f++) {
      for (const w of [a, b]) {
        if (!w.moving) continue;
        const dx = w.tx - w.x;
        const dy = w.ty - w.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01) {
          w.mdx = dx / dist;
          w.mdy = dy / dist;
        }
        const remaining = SPEED * w.speedScale * DT;
        if (dist <= remaining || dist < 0.5) {
          w.x = w.tx;
          w.y = w.ty;
          w.moving = false;
          w.reached = f;
          w.speedScale = 1;
          w.steerX = 0;
          w.steerY = 0;
        } else {
          w.x += w.mdx * remaining;
          w.y += w.mdy * remaining;
        }
      }
      const bodies: CrowdBody[] = [a, b].map((w) => ({
        id: w.id,
        x: w.x,
        y: w.y,
        moving: w.moving,
        hx: w.moving ? w.mdx : 0,
        hy: w.moving ? w.mdy : 0,
      }));
      const orders = [
        a.moving ? walkerSteering(bodies[0], bodies, { spacing: STEER_SPACING }) : null,
        b.moving ? walkerSteering(bodies[1], bodies, { spacing: STEER_SPACING }) : null,
      ];
      for (let i = 0; i < 2; i++) {
        const w = i === 0 ? a : b;
        const st = orders[i];
        if (!st) {
          w.speedScale = 1;
          w.steerX = 0;
          w.steerY = 0;
          continue;
        }
        w.speedScale += (st.speed - w.speedScale) * speedK;
        w.steerX += (st.steerX - w.steerX) * steerK;
        w.steerY += (st.steerY - w.steerY) * steerK;
        w.x += w.steerX * LATERAL * DT;
        let ny = w.y + w.steerY * LATERAL * DT;
        if (corridor !== undefined) ny = Math.max(-corridor, Math.min(corridor, ny));
        w.y = ny;
        w.maxY = Math.max(w.maxY, w.y);
        w.minY = Math.min(w.minY, w.y);
        const sign = Math.abs(w.steerY) > 0.02 ? Math.sign(w.steerY) : 0;
        if (sign !== 0) {
          if (w.lastSign !== 0 && sign !== w.lastSign) w.flips++;
          w.lastSign = sign;
        }
      }
      minDist = Math.min(minDist, Math.hypot(a.x - b.x, a.y - b.y));
      if (a.x > b.x + 10) crossed = true;
    }
    return { a, b, minDist, crossed };
  }

  it('two walkers pass each other smoothly without deadlock or oscillation', () => {
    const r = simulate();
    expect(r.a.reached).toBeGreaterThanOrEqual(0);
    expect(r.b.reached).toBeGreaterThanOrEqual(0);
    expect(r.crossed).toBe(true);
    expect(r.minDist).toBeGreaterThan(20);
    expect(r.a.maxY).toBeGreaterThan(5);
    expect(r.b.minY).toBeLessThan(-5);
    expect(r.a.flips).toBeLessThanOrEqual(2);
    expect(r.b.flips).toBeLessThanOrEqual(2);
    expect(r.a.x).toBeCloseTo(300, 6);
    expect(r.a.y).toBeCloseTo(0, 6);
    expect(r.b.x).toBeCloseTo(0, 6);
    expect(r.b.y).toBeCloseTo(0, 6);
  });

  it('still passes in a narrow corridor where side-stepping is clamped', () => {
    const r = simulate(12);
    expect(r.a.reached).toBeGreaterThanOrEqual(0);
    expect(r.b.reached).toBeGreaterThanOrEqual(0);
    expect(r.crossed).toBe(true);
    expect(r.a.maxY).toBeLessThanOrEqual(12 + 1e-6);
    expect(r.b.minY).toBeGreaterThanOrEqual(-12 - 1e-6);
    expect(r.minDist).toBeGreaterThan(15);
    expect(r.a.flips).toBeLessThanOrEqual(2);
    expect(r.b.flips).toBeLessThanOrEqual(2);
  });
});

describe('pickFreeSlot', () => {
  it('returns offsets[0] when nothing is occupied', () => {
    const offsets = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
    ];
    expect(pickFreeSlot({ x: 100, y: 100 }, offsets, [])).toEqual({ x: 0, y: 0 });
    expect(pickFreeSlot({ x: 100, y: 100 }, [{ x: 15, y: -5 }], [])).toEqual({
      x: 15,
      y: -5,
    });
  });

  it('skips occupied slots and returns the first free candidate in order', () => {
    const anchor = { x: 100, y: 100 };
    const offsets = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 60, y: 0 },
      { x: 0, y: 60 },
    ];
    const occupied = [{ x: 100, y: 100 }];
    // Offset 0 is on the occupied point; offset 30 is 30 < 40 away;
    // offset 60 is free and comes before the other free offset (0, 60).
    expect(pickFreeSlot(anchor, offsets, occupied)).toEqual({ x: 60, y: 0 });
  });

  it('uses squared distance and treats exactly minDist as free', () => {
    const anchor = { x: 0, y: 0 };
    const occupied = [{ x: 0, y: 0 }];
    expect(pickFreeSlot(anchor, [{ x: 39.9, y: 0 }, { x: 40, y: 0 }], occupied, 40)).toEqual({
      x: 40,
      y: 0,
    });
    // Default minDist is 40.
    expect(pickFreeSlot(anchor, [{ x: 30, y: 0 }, { x: 50, y: 0 }], occupied)).toEqual({
      x: 50,
      y: 0,
    });
  });

  it('returns the largest-clearance candidate when all slots are occupied', () => {
    const anchor = { x: 0, y: 0 };
    const occupied = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    const offsets = [
      { x: 10, y: 0 }, // clearance 10
      { x: 50, y: 0 }, // clearance 50
      { x: 20, y: 0 }, // clearance 20
    ];
    expect(pickFreeSlot(anchor, offsets, occupied, 200)).toEqual({ x: 50, y: 0 });

    // 2D clearance uses the nearest occupied point.
    const offsets2d = [
      { x: 10, y: 0 },
      { x: 0, y: 45 },
      { x: 40, y: 40 },
    ];
    const occ2d = [
      { x: 0, y: 0 },
      { x: 0, y: 100 },
    ];
    // clearances: (10,0) -> 10; (0,45) -> 45; (40,40) -> sqrt(1600+1600)=56.57
    expect(pickFreeSlot(anchor, offsets2d, occ2d, 500)).toEqual({ x: 40, y: 40 });
  });

  it('returns {0,0} for an empty offsets list even when occupied is non-empty', () => {
    expect(pickFreeSlot({ x: 5, y: 5 }, [], [{ x: 5, y: 5 }])).toEqual({ x: 0, y: 0 });
    expect(pickFreeSlot({ x: 5, y: 5 }, [], [])).toEqual({ x: 0, y: 0 });
  });
});
