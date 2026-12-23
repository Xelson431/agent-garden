/**
 * Pure rig math for the sprite puppet system (no Pixi, no DOM).
 *
 * Each role sprite is passed through a regular grid mesh. Every vertex is
 * bound (with smooth weights) to a small bone hierarchy derived from
 * normalized landmarks:
 *
 *   pelvis ─┬─ torso ─┬─ head
 *           │         ├─ armL   (viewer-left arm)
 *           │         └─ armR   (viewer-right arm)
 *           ├─ legL  / legR      (split-legged sprites)
 *           └─ legs              (robed / skirted sprites, one lower bone)
 *
 * Poses are applied as 2D affine transforms around each bone's joint; the
 * weighted blend of the bone matrices moves every mesh vertex. Because the
 * texture stays whole, limbs stretch smoothly instead of showing seams.
 */

export const BONE = {
  pelvis: 0,
  torso: 1,
  head: 2,
  armL: 3,
  armR: 4,
  legL: 5,
  legR: 6,
  legs: 7,
} as const;

export const BONE_COUNT = 8;
export const BONE_PARENT: readonly number[] = [-1, 0, 1, 1, 1, 0, 0, 0];
/** Values per bone pose: rotation, dx, dy, sx, sy. */
export const POSE_STRIDE = 5;
/** Max bone influences per vertex. */
export const MAX_INFLUENCES = 4;

export interface RigArmSpec {
  /** Polyline from shoulder through elbow to hand (normalized 0..1). */
  points: Array<[number, number]>;
  /** Capsule radius in sprite-height units. */
  radius: number;
}

export interface RigSpec {
  /** Normalized skeleton landmarks (0..1 in sprite bounds). */
  bones: {
    pelvis: [number, number];
    torso: [number, number];
    neck: [number, number];
    shoulderL: [number, number];
    shoulderR: [number, number];
    hipL: [number, number];
    hipR: [number, number];
  };
  /** Head region (hat/hair included), normalized; clamped to sprite edges. */
  head: { x0: number; x1: number; y0: number; y1: number; feather?: number };
  armL?: RigArmSpec;
  armR?: RigArmSpec;
  /** Waist/lower-body split, normalized. `split: false` → single `legs` bone. */
  legs: { y: number; blend?: number; split: boolean; splitX?: number; splitW?: number };
  /** Grid cells; vertices = (cols + 1) * (rows + 1). Defaults [18, 30]. */
  grid?: [number, number];
}

export interface BuiltRig {
  width: number;
  height: number;
  cols: number;
  rows: number;
  vertexCount: number;
  /** Rest vertex positions in sprite-local px: x centered, y=0 at feet. */
  rest: Float32Array;
  indices: Uint32Array;
  boneIdx: Uint8Array;
  weights: Float32Array;
  /** Bone joint pivots in sprite-local px (x centered, y=0 at feet). */
  pivots: Float32Array;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth(e0: number, e1: number, x: number): number {
  if (e1 === e0) return x >= e1 ? 1 : 0;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? clamp01(((px - ax) * vx + (py - ay) * vy) / len2) : 0;
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  return Math.hypot(px - cx, py - cy);
}

function capsuleMask(
  px: number,
  py: number,
  arm: RigArmSpec,
  width: number,
  height: number,
  featherPx: number,
): number {
  const pts = arm.points;
  if (pts.length === 0) return 0;
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = segDist(
      px,
      py,
      pts[i][0] * width,
      pts[i][1] * height,
      pts[i + 1][0] * width,
      pts[i + 1][1] * height,
    );
    if (d < best) best = d;
  }
  if (pts.length === 1) {
    best = Math.hypot(px - pts[0][0] * width, py - pts[0][1] * height);
  }
  const r = arm.radius * height;
  return 1 - smooth(r - featherPx, r + featherPx, best);
}

function rectMask1D(v: number, lo: number, hi: number, f: number, limit: number): number {
  let a = 1;
  if (lo > 0) a *= smooth(lo - f, lo + f, v);
  if (hi < limit) a *= 1 - smooth(hi - f, hi + f, v);
  return a;
}

/** Build rest mesh, bone weights and pivots for one role texture. */
export function buildRig(width: number, height: number, spec: RigSpec): BuiltRig {
  const cols = Math.max(4, Math.round(spec.grid?.[0] ?? 18));
  const rows = Math.max(4, Math.round(spec.grid?.[1] ?? 30));
  const vc = (cols + 1) * (rows + 1);
  const rest = new Float32Array(vc * 2);
  const boneIdx = new Uint8Array(vc * MAX_INFLUENCES);
  const weights = new Float32Array(vc * MAX_INFLUENCES);
  const pivots = new Float32Array(BONE_COUNT * 2);

  const pxOf = (x: number) => (x - 0.5) * width;
  const pyOf = (y: number) => (y - 1) * height;
  const joints: Array<[number, number]> = [
    spec.bones.pelvis,
    spec.bones.torso,
    spec.bones.neck,
    spec.bones.shoulderL,
    spec.bones.shoulderR,
    spec.bones.hipL,
    spec.bones.hipR,
    spec.bones.pelvis,
  ];
  for (let b = 0; b < BONE_COUNT; b++) {
    pivots[b * 2] = pxOf(joints[b][0]);
    pivots[b * 2 + 1] = pyOf(joints[b][1]);
  }

  const feather = (spec.head.feather ?? 0.03) * height;
  const hx0 = spec.head.x0 * width;
  const hx1 = spec.head.x1 * width;
  const hy0 = spec.head.y0 * height;
  const hy1 = spec.head.y1 * height;
  const waistY = spec.legs.y * height;
  const waistBlend = Math.max(1, (spec.legs.blend ?? 0.035) * height);
  const splitX = (spec.legs.splitX ?? 0.5) * width;
  const splitW = Math.max(1, (spec.legs.splitW ?? 0.05) * width);

  const boneW = new Float32Array(BONE_COUNT);

  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const vi = r * (cols + 1) + c;
      const px = (c / cols) * width;
      const py = (r / rows) * height;
      rest[vi * 2] = pxOf(c / cols);
      rest[vi * 2 + 1] = pyOf(r / rows);

      boneW.fill(0);
      // 1. head
      const mHead =
        rectMask1D(px, hx0, hx1, feather, width) * rectMask1D(py, hy0, hy1, feather, height);
      boneW[BONE.head] = mHead;
      let rem = 1 - mHead;

      // 2. arms
      if (spec.armL) {
        const m = capsuleMask(px, py, spec.armL, width, height, feather * 0.6) * rem;
        boneW[BONE.armL] = m;
        rem -= m;
      }
      if (spec.armR) {
        const m = capsuleMask(px, py, spec.armR, width, height, feather * 0.6) * rem;
        boneW[BONE.armR] = m;
        rem -= m;
      }

      // 3. torso vs lower body
      const mBelow = smooth(waistY - waistBlend, waistY + waistBlend, py);
      boneW[BONE.torso] = rem * (1 - mBelow);
      const lower = rem * mBelow;
      if (spec.legs.split) {
        const t = smooth(splitX - splitW, splitX + splitW, px);
        boneW[BONE.legL] = lower * (1 - t);
        boneW[BONE.legR] = lower * t;
      } else {
        boneW[BONE.legs] = lower;
      }

      // Keep the strongest MAX_INFLUENCES and normalize to sum 1.
      let sum = 0;
      const topIds: number[] = [];
      for (let attempt = 0; attempt < MAX_INFLUENCES; attempt++) {
        let bestId = -1;
        let bestW = 0;
        for (let b = 0; b < BONE_COUNT; b++) {
          if (boneW[b] > bestW && !topIds.includes(b)) {
            bestW = boneW[b];
            bestId = b;
          }
        }
        if (bestId < 0) break;
        topIds.push(bestId);
        sum += bestW;
      }
      if (sum > 0) {
        for (let k = 0; k < topIds.length; k++) {
          boneIdx[vi * MAX_INFLUENCES + k] = topIds[k];
          weights[vi * MAX_INFLUENCES + k] = boneW[topIds[k]] / sum;
        }
      } else {
        // Should not happen (torso catches the remainder); fall back safely.
        boneIdx[vi * MAX_INFLUENCES] = BONE.pelvis;
        weights[vi * MAX_INFLUENCES] = 1;
      }
    }
  }

  const indices = new Uint32Array(cols * rows * 6);
  let ii = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      indices[ii++] = a;
      indices[ii++] = d;
      indices[ii++] = b;
      indices[ii++] = b;
      indices[ii++] = d;
      indices[ii++] = e;
    }
  }

  return { width, height, cols, rows, vertexCount: vc, rest, indices, boneIdx, weights, pivots };
}

export type PoseArray = Float32Array; // BONE_COUNT * POSE_STRIDE

/** Local pose value for a bone: rotation, dx, dy, scaleX, scaleY. */
export function setBonePose(
  poses: PoseArray,
  bone: number,
  rot: number,
  dx: number,
  dy: number,
  sx = 1,
  sy = 1,
): void {
  const o = bone * POSE_STRIDE;
  poses[o] = rot;
  poses[o + 1] = dx;
  poses[o + 2] = dy;
  poses[o + 3] = sx;
  poses[o + 4] = sy;
}

export function resetPoses(poses: PoseArray): void {
  for (let b = 0; b < BONE_COUNT; b++) {
    const o = b * POSE_STRIDE;
    poses[o] = 0;
    poses[o + 1] = 0;
    poses[o + 2] = 0;
    poses[o + 3] = 1;
    poses[o + 4] = 1;
  }
}

/**
 * Compose bone world matrices (6 floats each: a, b, c, d, tx, ty mapping
 * rest → posed: x' = a*x + c*y + tx, y' = b*x + d*y + ty).
 */
export function composeBoneMatrices(poses: PoseArray, pivots: Float32Array, out: Float32Array): void {
  for (let b = 0; b < BONE_COUNT; b++) {
    const o = b * POSE_STRIDE;
    const rot = poses[o];
    const dx = poses[o + 1];
    const dy = poses[o + 2];
    const sx = poses[o + 3];
    const sy = poses[o + 4];
    const qx = pivots[b * 2];
    const qy = pivots[b * 2 + 1];
    const co = Math.cos(rot);
    const si = Math.sin(rot);
    const la = co * sx;
    const lb = si * sx;
    const lc = -si * sy;
    const ld = co * sy;
    const ltx = qx + dx - (la * qx + lc * qy);
    const lty = qy + dy - (lb * qx + ld * qy);
    const p = BONE_PARENT[b];
    const mo = b * 6;
    if (p < 0) {
      out[mo] = la;
      out[mo + 1] = lb;
      out[mo + 2] = lc;
      out[mo + 3] = ld;
      out[mo + 4] = ltx;
      out[mo + 5] = lty;
    } else {
      const po = p * 6;
      const pa = out[po];
      const pb = out[po + 1];
      const pc = out[po + 2];
      const pd = out[po + 3];
      const ptx = out[po + 4];
      const pty = out[po + 5];
      out[mo] = pa * la + pc * lb;
      out[mo + 1] = pb * la + pd * lb;
      out[mo + 2] = pa * lc + pc * ld;
      out[mo + 3] = pb * lc + pd * ld;
      out[mo + 4] = pa * ltx + pc * lty + ptx;
      out[mo + 5] = pb * ltx + pd * lty + pty;
    }
  }
}

/** Linear-blend skin all vertices into `outPositions` (x,y pairs). */
export function skinVertices(rig: BuiltRig, matrices: Float32Array, outPositions: Float32Array): void {
  const { rest, boneIdx, weights, vertexCount } = rig;
  for (let v = 0; v < vertexCount; v++) {
    const x = rest[v * 2];
    const y = rest[v * 2 + 1];
    let ox = 0;
    let oy = 0;
    const wo = v * MAX_INFLUENCES;
    for (let k = 0; k < MAX_INFLUENCES; k++) {
      const w = weights[wo + k];
      if (w === 0) continue;
      const mo = boneIdx[wo + k] * 6;
      ox += w * (matrices[mo] * x + matrices[mo + 2] * y + matrices[mo + 4]);
      oy += w * (matrices[mo + 1] * x + matrices[mo + 3] * y + matrices[mo + 5]);
    }
    outPositions[v * 2] = ox;
    outPositions[v * 2 + 1] = oy;
  }
}
