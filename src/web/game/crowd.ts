/**
 * Pure crowd math for agent-agent collision avoidance and free-slot selection
 * (no Pixi, no DOM). World units are map pixels (1920x1080); bodies are feet
 * positions with a personal-space radius.
 */

export interface CrowdBody {
  id: string;
  x: number;
  y: number;
  /** true while walking; false when standing/working/resting */
  moving: boolean;
  /** optional override for personal-space distance in world px */
  radius?: number;
  /** optional unit travel heading while walking (0,0 or omitted when still) */
  hx?: number;
  hy?: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface AvoidOptions {
  /** target distance between two agents' feet (default 44) */
  spacing?: number;
  /** strength multiplier (default 1) */
  strength?: number;
}

export interface SteerOptions {
  /** target distance between two walkers' feet (default STEER_SPACING) */
  spacing?: number;
  /** steering strength multiplier (default 1) */
  strength?: number;
}

/** Desired walker correction for one frame: speed scale plus lateral steer. */
export interface WalkerSteer {
  /** speed multiplier in [MIN_SPEED_SCALE, 1] (never stalls) */
  speed: number;
  /** lateral steering vector in world space, magnitude 0..1 */
  steerX: number;
  steerY: number;
}

export const DEFAULT_SPACING = 44;
/** Feet spacing walkers steer to keep (world px). */
export const STEER_SPACING = 46;
/** Feet spacing used to separate stationary overlaps (world px). */
export const OVERLAP_SPACING = 48;
/** Max avoidance vector magnitude per call (world px). */
export const MAX_AVOID = 24;
/** Default per-body displacement cap for resolveOverlaps (world px). */
export const DEFAULT_MAX_PUSH = 10;
/** Yielded walker's slowest speed multiplier (never stops completely). */
export const YIELD_SPEED = 0.2;
/** Non-yielding walker's speed while passing a head-on walker. */
export const PASS_SPEED = 0.78;
/** Walker's slowest speed closing on a slower leader in the same lane. */
export const FOLLOW_MIN_SPEED = 0.25;
/** Walker's slowest speed stepping around a stationary body. */
export const BLOCK_MIN_SPEED = 0.45;
/** Absolute speed-scale floor as a deadlock guard. */
export const MIN_SPEED_SCALE = 0.15;
/** Max magnitude of a walker's lateral steer vector. */
export const MAX_STEER = 1;

const NOTICE_FACTOR = 1.6;
const FULL_FACTOR = 0.55;
const STATIONARY_FACTOR = 0.35;
const OVERLAP_GAIN = 20;
const EARLY_GAIN = 10;
const MOVE_YIELD = 0.7;
const STAND_YIELD = 0.3;
const EPS = 1e-6;

// Walker steering tuning.
const STEER_NOTICE_FACTOR = 5.5;
const STEER_FULL_FACTOR = 0.5;
const HEADON_DOT = -0.25;
const SAME_DOT = 0.3;
const COINCIDENT_DIST = 0.5;
const FOLLOW_STEER = 0.45;
const BLOCK_STEER = 0.9;
const LANE_LO = 0.8;
const LANE_HI = 1.6;
const MISS_LO = 0.75;
const MISS_HI = 1.5;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  if (e1 === e0) return x >= e1 ? 1 : 0;
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** FNV-1a 32-bit hash of a string. */
function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministic unit direction from a toward b for coincident points, seeded
 * by the pair of ids (so both bodies get opposite pushes and separate).
 */
function pairDirection(a: CrowdBody, b: CrowdBody): Vec2 {
  const [lo, hi] = a.id <= b.id ? [a.id, b.id] : [b.id, a.id];
  const h = hashString(`${lo}\u0000${hi}`);
  const angle = (h / 0x100000000) * Math.PI * 2;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  return a.id <= b.id ? { x: dx, y: dy } : { x: -dx, y: -dy };
}

/** Personal-space distance for a pair; body.radius overrides the default. */
function pairSpacing(a: CrowdBody, b: CrowdBody, fallback: number): number {
  return Math.max(0, ((a.radius ?? fallback) + (b.radius ?? fallback)) / 2);
}

/**
 * Steering decision for one walking agent (pure, deterministic, order-independent):
 * - Head-on walkers (opposite headings on a collision course): both bias to
 *   their own right-hand side; the lexicographically larger id yields (slows)
 *   while the other keeps passing speed.
 * - Crossing walkers: only the yielder gives way (swerves right + slows); the
 *   leader keeps its speed and line.
 * - Same-direction follower: slows with the gap and side-steps mildly; leader
 *   is unaffected.
 * - Stationary body ahead: side-steps around it and slows a little, never
 *   below BLOCK_MIN_SPEED so nobody deadlocks behind a resting/working agent.
 * - Clearly behind, off-lane or beyond notice: no effect. Coincident bodies
 *   separate along a deterministic id-seeded direction. Never NaN.
 */
export function walkerSteering(
  self: CrowdBody,
  others: CrowdBody[],
  opts: SteerOptions = {},
): WalkerSteer {
  const idle: WalkerSteer = { speed: 1, steerX: 0, steerY: 0 };
  if (!self.moving) return idle;
  const spacingOpt = opts.spacing ?? STEER_SPACING;
  const strength = opts.strength ?? 1;
  if (!Number.isFinite(strength) || strength <= 0) return idle;

  let shx = self.hx ?? 0;
  let shy = self.hy ?? 0;
  const shMag = Math.hypot(shx, shy);
  const hasHeading = Number.isFinite(shMag) && shMag > EPS;
  if (hasHeading) {
    shx /= shMag;
    shy /= shMag;
  }
  const rx = hasHeading ? -shy : 0;
  const ry = hasHeading ? shx : 0;

  let speed = 1;
  let sx = 0;
  let sy = 0;

  for (const other of others) {
    if (other.id === self.id) continue;
    const spacing = pairSpacing(self, other, spacingOpt);
    if (spacing <= 0) continue;
    const dx = other.x - self.x;
    const dy = other.y - self.y;
    const dist = Math.hypot(dx, dy);
    if (!Number.isFinite(dist)) continue;

    let ohx = 0;
    let ohy = 0;
    let otherMoving = false;
    if (other.moving) {
      const ox = other.hx ?? 0;
      const oy = other.hy ?? 0;
      const om = Math.hypot(ox, oy);
      if (Number.isFinite(om) && om > EPS) {
        ohx = ox / om;
        ohy = oy / om;
        otherMoving = true;
      }
    }

    if (dist < COINCIDENT_DIST) {
      const d = pairDirection(self, other);
      sx += d.x * strength;
      sy += d.y * strength;
      const target = otherMoving
        ? self.id > other.id
          ? YIELD_SPEED
          : PASS_SPEED
        : BLOCK_MIN_SPEED;
      if (target < speed) speed = target;
      continue;
    }
    if (!hasHeading) continue;

    const notice = spacing * STEER_NOTICE_FACTOR;
    if (dist >= notice) continue;
    const relAhead = dx * shx + dy * shy;
    // + when the other body sits on this walker's right-hand side.
    const relRight = dx * rx + dy * ry;
    const distGate = 1 - smoothstep(spacing * STEER_FULL_FACTOR, notice, dist);
    const laneGate = 1 - smoothstep(spacing * LANE_LO, spacing * LANE_HI, Math.abs(relRight));

    if (otherMoving) {
      const dot = shx * ohx + shy * ohy;
      if (dot > SAME_DOT) {
        // Follower behind a same-direction leader.
        const aheadF = smoothstep(-spacing * 0.25, spacing * 0.45, relAhead);
        if (aheadF <= 0 || laneGate <= 0) continue;
        const closeW = 1 - smoothstep(spacing * 0.45, spacing, dist);
        if (closeW <= 0) continue;
        const baseW = distGate * aheadF * laneGate;
        const side = relRight > 0 ? -1 : 1;
        const mag = baseW * closeW * FOLLOW_STEER * strength;
        sx += rx * side * mag;
        sy += ry * side * mag;
        const target = 1 - (1 - FOLLOW_MIN_SPEED) * baseW * closeW;
        if (target < speed) speed = target;
        continue;
      }
      // Head-on (both swerve) or crossing (only the yielder gives way); near
      // same-direction headings fade out smoothly into the follower branch.
      const giveWay = 1 - smoothstep(0.1, SAME_DOT, dot);
      const headOn = 1 - smoothstep(-0.6, HEADON_DOT, dot);
      if (giveWay <= 0 && headOn <= 0) continue;
      // Closest approach predicted from unit headings (equal-speed assumption).
      const ux = ohx - shx;
      const uy = ohy - shy;
      const u2 = ux * ux + uy * uy;
      if (u2 <= EPS) continue;
      const tClose = -(dx * ux + dy * uy) / u2;
      if (tClose <= 0) continue;
      const miss = Math.hypot(dx + ux * tClose, dy + uy * tClose);
      const courseGate = 1 - smoothstep(spacing * MISS_LO, spacing * MISS_HI, miss);
      if (courseGate <= 0) continue;
      const closingF = smoothstep(0, spacing * 0.25, tClose);
      const baseW = distGate * courseGate * closingF;
      if (baseW <= 0) continue;
      // Only clearly opposite headings make the non-yielder swerve/slow too;
      // in a crossing the leader keeps going straight and the yielder gives way.
      const yields = self.id > other.id;
      const mag = baseW * (yields ? giveWay : headOn) * strength;
      // Both walkers swerve to their own right so they pass cleanly.
      sx += rx * mag;
      sy += ry * mag;
      const target = yields
        ? 1 - (1 - YIELD_SPEED) * baseW * giveWay
        : 1 - (1 - PASS_SPEED) * baseW * headOn;
      if (target < speed) speed = target;
      continue;
    }

    // Stationary (or headingless) body ahead: go around it, keep moving.
    const aheadF = smoothstep(-spacing * 0.25, spacing * 0.45, relAhead);
    if (aheadF <= 0 || laneGate <= 0) continue;
    const baseW = distGate * aheadF * laneGate;
    if (baseW <= 0) continue;
    const side = relRight > 0 ? -1 : 1;
    const mag = baseW * BLOCK_STEER * strength;
    sx += rx * side * mag;
    sy += ry * side * mag;
    const target = 1 - (1 - BLOCK_MIN_SPEED) * baseW;
    if (target < speed) speed = target;
  }

  if (!Number.isFinite(speed)) speed = 1;
  speed = clamp(speed, MIN_SPEED_SCALE, 1);
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) return { speed, steerX: 0, steerY: 0 };
  const mag = Math.hypot(sx, sy);
  if (mag > MAX_STEER) {
    const k = MAX_STEER / mag;
    sx *= k;
    sy *= k;
  }
  return { speed, steerX: sx, steerY: sy };
}

/**
 * Steering vector to add to a moving agent's desired motion so it swerves around
 * other agents and slows down when directly blocked. Symmetric: both agents
 * compute their own vector. Zero-ish for far agents. Deterministic.
 */
export function avoidanceVector(self: CrowdBody, others: CrowdBody[], opts: AvoidOptions = {}): Vec2 {
  const spacingOpt = opts.spacing ?? DEFAULT_SPACING;
  const strength = opts.strength ?? 1;
  const selfFactor = self.moving ? 1 : STATIONARY_FACTOR;
  let fx = 0;
  let fy = 0;

  for (const other of others) {
    if (other.id === self.id) continue;
    const spacing = pairSpacing(self, other, spacingOpt);
    if (spacing <= 0) continue;
    const notice = spacing * NOTICE_FACTOR;
    const rawDx = other.x - self.x;
    const rawDy = other.y - self.y;
    const dist = Math.hypot(rawDx, rawDy);
    if (!Number.isFinite(dist) || dist >= notice) continue;

    // Unit vector from self toward other.
    let ux: number;
    let uy: number;
    if (dist < EPS) {
      const d = pairDirection(self, other);
      ux = d.x;
      uy = d.y;
    } else {
      ux = rawDx / dist;
      uy = rawDy / dist;
    }

    const w = 1 - smoothstep(spacing * FULL_FACTOR, notice, dist);
    const overlap = clamp((spacing - dist) / spacing, 0, 1);
    const mag = strength * (OVERLAP_GAIN * overlap + EARLY_GAIN * w) * selfFactor;
    // Push away from the other.
    fx -= ux * mag;
    fy -= uy * mag;
  }

  const total = Math.hypot(fx, fy);
  if (!Number.isFinite(total)) return { x: 0, y: 0 };
  if (total > MAX_AVOID) {
    const s = MAX_AVOID / total;
    fx *= s;
    fy *= s;
  }
  return { x: fx, y: fy };
}

/**
 * Resolve overlaps between bodies that are closer than `spacing`, by pushing
 * them apart along the line between their feet. Walking agents yield more than
 * stationary ones (moving 0.7 / stationary 0.3; same kind split 0.5/0.5).
 * Returns a Map of id -> {dx, dy} correction (world px) to apply to that body's
 * position. Coincident points use a deterministic id-seeded direction, per-body
 * displacement is capped at `maxPush` (default 10), and non-overlapping bodies
 * are omitted. O(n^2), fine for n <= 120.
 */
export function resolveOverlaps(
  bodies: CrowdBody[],
  opts: { spacing?: number; maxPush?: number } = {},
): Map<string, Vec2> {
  const spacingOpt = opts.spacing ?? DEFAULT_SPACING;
  const maxPush = Math.max(0, opts.maxPush ?? DEFAULT_MAX_PUSH);
  const out = new Map<string, Vec2>();
  const n = bodies.length;

  for (let i = 0; i < n; i++) {
    const a = bodies[i];
    for (let j = i + 1; j < n; j++) {
      const b = bodies[j];
      const spacing = pairSpacing(a, b, spacingOpt);
      if (spacing <= 0) continue;
      const rawDx = b.x - a.x;
      const rawDy = b.y - a.y;
      const dist = Math.hypot(rawDx, rawDy);
      if (!Number.isFinite(dist) || dist >= spacing) continue;

      let ux: number;
      let uy: number;
      if (dist < EPS) {
        const d = pairDirection(a, b);
        ux = d.x;
        uy = d.y;
      } else {
        ux = rawDx / dist;
        uy = rawDy / dist;
      }

      const overlap = spacing - dist;
      const aShare = a.moving === b.moving ? 0.5 : a.moving ? MOVE_YIELD : STAND_YIELD;
      const bShare = 1 - aShare;

      const ca = out.get(a.id) ?? { x: 0, y: 0 };
      ca.x -= ux * overlap * aShare;
      ca.y -= uy * overlap * aShare;
      out.set(a.id, ca);

      const cb = out.get(b.id) ?? { x: 0, y: 0 };
      cb.x += ux * overlap * bShare;
      cb.y += uy * overlap * bShare;
      out.set(b.id, cb);
    }
  }

  for (const [id, c] of out) {
    const mag = Math.hypot(c.x, c.y);
    if (!Number.isFinite(mag) || mag === 0) {
      out.delete(id);
      continue;
    }
    if (mag > maxPush) {
      const s = maxPush / mag;
      c.x *= s;
      c.y *= s;
      if (maxPush === 0) out.delete(id);
    }
  }
  return out;
}

/**
 * Pick the best free slot offset from a list of candidate offsets around an
 * anchor. Returns the first offset whose anchor+offset point is at least
 * `minDist` from every occupied point; if all are occupied returns the offset
 * with the largest clearance. Empty offsets list -> {dx: 0, dy: 0}.
 */
export function pickFreeSlot(
  anchor: Vec2,
  offsets: Vec2[],
  occupied: Vec2[],
  minDist = 40,
): Vec2 {
  if (offsets.length === 0) return { x: 0, y: 0 };
  if (occupied.length === 0) return { x: offsets[0].x, y: offsets[0].y };

  const minSq = Math.max(0, minDist) ** 2;
  let best = offsets[0];
  let bestClear = -1;

  for (const off of offsets) {
    const cx = anchor.x + off.x;
    const cy = anchor.y + off.y;
    let clear = Infinity;
    for (const p of occupied) {
      const dx = cx - p.x;
      const dy = cy - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < clear) clear = d2;
    }
    if (clear >= minSq) return { x: off.x, y: off.y };
    if (clear > bestClear) {
      bestClear = clear;
      best = off;
    }
  }
  return { x: best.x, y: best.y };
}
