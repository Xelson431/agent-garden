/**
 * PixiJS puppet rig: each actor is one textured grid `Mesh` skinned to a small
 * bone hierarchy (see rigMath.ts). Procedural pose presets drive the bones for
 * every in-world state — walking, per-role working, thinking, waiting, napping,
 * cheering and flinching — so the painted sprites move like articulated
 * characters without seams.
 *
 * Inspired by the Rig method of JatCool/AI-Sprite-Animation, adapted to smooth
 * 3/4-view painted sprites in the browser (CPU skinning, no GPU compute).
 */
import { Mesh, MeshGeometry, type Texture } from 'pixi.js';
import type { RoleId, SessionState } from '../../shared/types';
import {
  BONE,
  BONE_COUNT,
  buildRig,
  composeBoneMatrices,
  resetPoses,
  setBonePose,
  skinVertices,
  type BuiltRig,
  type PoseArray,
} from './rigMath';
import { ROLE_RIGS } from './rigs';

/** Pose-offset design basis (world px at the old 128 px character height);
 *  rendered through baseScale = SPRITE_WORLD_H / height, so motion scales with the sprite. */
const WORLD_H = 128;
const SMOOTH_RATE = 16;

export interface RigAnimInput {
  state: SessionState;
  walking: boolean;
  delegator: boolean;
  seed: number;
  now: number;
  dt: number;
  transient: { kind: 'done' | 'failed'; until: number } | null;
}

const builtCache = new Map<string, BuiltRig>();

function getBuiltRig(role: RoleId, width: number, height: number): BuiltRig {
  const key = `${role}:${Math.round(width)}x${Math.round(height)}`;
  let rig = builtCache.get(key);
  if (!rig) {
    const spec = ROLE_RIGS[role] ?? ROLE_RIGS.helper;
    rig = buildRig(width, height, spec);
    builtCache.set(key, rig);
  }
  return rig;
}

function legLengthOf(role: RoleId, height: number): number {
  const spec = ROLE_RIGS[role] ?? ROLE_RIGS.helper;
  // Distance from the hip pivot to the feet at rest (source pixels).
  const hipY = Math.max(spec.bones.hipL[1], spec.bones.hipR[1], spec.legs.y);
  return Math.max(8, (1 - hipY) * height);
}

// ---------------------------------------------------------------------------
//  Presets
// ---------------------------------------------------------------------------

function add(poses: PoseArray, bone: number, rot: number, dx: number, dy: number, sx?: number, sy?: number): void {
  const o = bone * 5;
  poses[o] += rot;
  poses[o + 1] += dx;
  poses[o + 2] += dy;
  if (sx !== undefined) poses[o + 3] *= sx;
  if (sy !== undefined) poses[o + 4] *= sy;
}

/** Gentle standing breath/sway (idle preset — used for delegators off duty). */
function poseIdle(p: PoseArray, t: number, seed: number, px: number): void {
  const br = Math.sin(t * 1.7 + seed);
  add(p, BONE.pelvis, 0, Math.sin(t * 0.5 + seed) * 0.5 * px, br * 0.45 * px);
  add(p, BONE.torso, 0.012 + 0.016 * Math.sin(t * 1.7 + seed - 0.3), 0, 0, 1 + 0.004 * br, 1 + 0.014 * br);
  add(p, BONE.head, 0.02 + 0.022 * Math.sin(t * 0.6 + seed) - 0.02 * br, 0, br * 0.35 * px);
  add(p, BONE.armL, 0.03 + 0.028 * br, 0, 0);
  add(p, BONE.armR, -0.03 - 0.028 * br, 0, 0);
  add(p, BONE.legL, 0.015 * Math.sin(t * 0.5 + seed), 0, 0);
  add(p, BONE.legR, -0.015 * Math.sin(t * 0.5 + seed), 0, 0);
}

/** Marching step cycle: alternating foot lifts, arm counter-swing, torso twist. */
function poseWalk(p: PoseArray, t: number, seed: number, px: number): void {
  const ph = t * 8.4 + seed;
  const s = Math.sin(ph);
  const c2 = Math.cos(ph * 2);
  const lift = 5.0 * px;
  const lL = Math.max(0, s);
  const lR = Math.max(0, -s);
  // Legs lift alternately toward the hip (stretching the cloth smoothly).
  add(p, BONE.legL, 0.07 * lL, 0, -lL * lift);
  add(p, BONE.legR, -0.07 * lR, 0, -lR * lift);
  add(p, BONE.pelvis, 0.016 * s, 0, -Math.abs(Math.sin(ph)) * 1.2 * px + 0.6 * px);
  add(p, BONE.torso, 0.03 + 0.045 * s, 0, 0, 1, 1 + 0.014 * c2);
  add(p, BONE.head, -0.04 * s - 0.022 * c2, 0, Math.sin(ph * 2) * 0.35 * px);
  add(p, BONE.armL, 0.04 + 0.18 * s, 0, 0);
  add(p, BONE.armR, -0.04 + 0.18 * s, 0, 0);
}

/** Curled-up nap: hips settle, knees fold outward, torso and head droop, slow breathing. */
function poseNap(p: PoseArray, t: number, seed: number, px: number, legLen: number): void {
  const br = Math.sin(t * 1.35 + seed);
  // Sit as deep as the visible leg length comfortably allows (~40% compression).
  const drop = Math.min(8.2 * px, Math.max(3 * px, 0.4 * legLen));
  const legSquash = Math.max(0.55, 1 - drop / legLen);
  add(p, BONE.pelvis, 0.02 * br, 0, drop);
  add(p, BONE.legL, 0.14, 0, -0.9 * px, 1.04, legSquash);
  add(p, BONE.legR, -0.14, 0, -0.9 * px, 1.04, legSquash);
  add(p, BONE.torso, 0.2 + 0.02 * br, 0, 0.6 * px, 1, 0.952 + 0.02 * br);
  add(p, BONE.head, 0.22 + 0.028 * br, 0, 2.2 * px);
  add(p, BONE.armL, 0.12 + 0.018 * br, 0, 0.4 * px);
  add(p, BONE.armR, -0.12 - 0.018 * br, 0, 0.4 * px);
}

function poseThinking(p: PoseArray, t: number, seed: number, px: number): void {
  const ph = t * 1.8 + seed;
  add(p, BONE.pelvis, 0, Math.sin(ph * 0.5) * 0.8 * px, Math.sin(ph) * 0.4 * px);
  add(p, BONE.torso, 0.02 + 0.028 * Math.sin(ph * 0.6), 0, 0, 1, 1 + 0.01 * Math.sin(ph));
  add(p, BONE.head, 0.05 + 0.13 * Math.sin(ph * 0.62 + 1.1), 0, Math.sin(ph * 0.9) * 0.5 * px);
  add(p, BONE.armL, -0.05 + 0.04 * Math.sin(ph * 0.8), 0, 0);
  add(p, BONE.armR, 0.08 + 0.03 * Math.sin(ph * 0.7 + 0.8), 0, 0);
}

function poseWaiting(p: PoseArray, t: number, seed: number, px: number): void {
  const ph = t * 7.0 + seed;
  const bounce = Math.abs(Math.sin(ph));
  const tap = Math.max(0, Math.sin(ph * 0.5));
  add(p, BONE.pelvis, 0.01 * Math.sin(ph), Math.sin(ph * 0.5) * 0.35 * px, -bounce * 0.85 * px);
  add(p, BONE.torso, 0.02 + 0.022 * Math.sin(ph), 0, 0, 1, 1 + bounce * 0.014);
  add(p, BONE.head, 0.015 - 0.03 * Math.sin(ph), 0, -bounce * 0.3 * px);
  add(p, BONE.armL, 0.06 + 0.035 * Math.sin(ph * 2), 0, 0);
  add(p, BONE.armR, -0.06 - 0.035 * Math.sin(ph * 2), 0, 0);
  add(p, BONE.legL, 0.03, 0, -tap * 0.8 * px);
  add(p, BONE.legR, -0.01, 0, 0);
}

/** Per-role work loop (the "attack"/crafting analog): signature arm & body motion. */
function poseWork(role: RoleId, p: PoseArray, t: number, seed: number, px: number): void {
  const ts = t + seed;
  // shared subtle breathing / weight
  const br = Math.sin(t * 1.6 + seed);
  add(p, BONE.torso, 0.012 * br, 0, 0, 1, 1 + 0.01 * br);
  switch (role) {
    case 'artisan': {
      const hit = 0.5 + 0.5 * Math.sin(ts * 7.2);
      add(p, BONE.armL, 0.05 + 0.24 * hit, 0, 0);
      add(p, BONE.armR, -0.03 - 0.05 * hit, 0, 0);
      add(p, BONE.torso, 0.03 + 0.05 * Math.sin(ts * 7.2 - 0.6), 0, 0.3 * px * hit);
      add(p, BONE.head, -0.02 * hit + 0.015 * Math.sin(ts * 3.6), 0, 0.45 * px * hit);
      add(p, BONE.pelvis, 0, 0, -0.45 * px * Math.abs(Math.sin(ts * 7.2)));
      break;
    }
    case 'gardener': {
      const w = Math.sin(ts * 2.2);
      add(p, BONE.torso, 0.045 + 0.035 * w, 0, 0);
      add(p, BONE.armL, 0.05 + 0.07 * w, 0, 0);
      add(p, BONE.armR, -0.05 + 0.09 * Math.sin(ts * 2.2 + 0.7), 0, 0);
      add(p, BONE.head, 0.065 + 0.035 * w, 0, 0.5 * px);
      add(p, BONE.pelvis, 0, 0.55 * px * w, -0.35 * px * Math.abs(w));
      break;
    }
    case 'helper': {
      const w = Math.sin(ts * 5.2);
      add(p, BONE.armL, 0.12 + 0.22 * w, 0, 0);
      add(p, BONE.armR, -0.04 + 0.06 * Math.sin(ts * 5.2 + 0.9), 0, 0);
      add(p, BONE.torso, 0.025 - 0.032 * w, 0, 0);
      add(p, BONE.head, 0.02 + 0.03 * w, 0, 0);
      add(p, BONE.pelvis, 0, 0, -0.5 * px * Math.abs(w));
      break;
    }
    case 'inspector': {
      const scribble = Math.sin(ts * 13) * 0.5 + Math.sin(ts * 7.3) * 0.5;
      const nod = Math.sin(ts * 2.3);
      add(p, BONE.armR, -0.06 + 0.035 * scribble, 0, 0);
      add(p, BONE.armL, 0.03 + 0.015 * br, 0, 0);
      add(p, BONE.head, 0.075 + 0.035 * nod, 0, 0.35 * px + 0.2 * px * nod);
      add(p, BONE.torso, 0.025 + 0.014 * nod, 0, 0);
      break;
    }
    case 'keeper': {
      const a = Math.sin(ts * 2.6);
      add(p, BONE.armL, 0.06 + 0.14 * a, 0, 0);
      add(p, BONE.armR, -0.06 - 0.14 * a, 0, 0);
      add(p, BONE.torso, 0.03 + 0.028 * a, 0.4 * px * a, 0);
      add(p, BONE.head, 0.02 + 0.05 * Math.sin(ts * 2.6 + 0.5), 0, 0);
      add(p, BONE.pelvis, 0, 0.5 * px * a, -0.35 * px * Math.abs(a));
      break;
    }
    case 'painter': {
      const stroke = Math.sin(ts * 3.4);
      add(p, BONE.armR, -0.1 + 0.22 * stroke, 0, 0);
      add(p, BONE.armL, 0.05 + 0.06 * Math.sin(ts * 3.4 + 1.5), 0, 0);
      add(p, BONE.torso, 0.03 + 0.055 * stroke, 0.35 * px * stroke, 0);
      add(p, BONE.head, 0.03 - 0.03 * stroke, 0, 0);
      add(p, BONE.pelvis, 0, 0.4 * px * stroke, -0.25 * px * Math.abs(stroke));
      break;
    }
    case 'scout': {
      const scan = Math.sin(ts * 1.5);
      add(p, BONE.head, 0.02 + 0.13 * scan, 0, 0.25 * px * Math.sin(ts * 3));
      add(p, BONE.torso, 0.025 + 0.035 * scan, 0, 0);
      add(p, BONE.pelvis, 0, 0.65 * px * scan, 0);
      add(p, BONE.armL, 0.03 + 0.03 * scan, 0, 0);
      add(p, BONE.armR, -0.03 - 0.03 * scan, 0, 0);
      break;
    }
    case 'scribe': {
      const flour = Math.sin(ts * 4.6);
      add(p, BONE.armL, 0.06 + 0.18 * flour + 0.05 * Math.sin(ts * 9.2), 0, 0);
      add(p, BONE.armR, -0.05 + 0.04 * Math.sin(ts * 2.3), 0, 0);
      add(p, BONE.head, 0.05 + 0.03 * Math.sin(ts * 4.6 + 0.4), 0, 0.25 * px);
      add(p, BONE.torso, 0.025 + 0.03 * flour, 0, 0);
      add(p, BONE.pelvis, 0, 0, -0.3 * px * Math.abs(flour));
      break;
    }
    case 'starfarer': {
      const w = Math.sin(ts * 2.2);
      add(p, BONE.armR, -0.14 + 0.13 * w, 0, 0);
      add(p, BONE.armL, 0.05 + 0.045 * Math.sin(ts * 2.2 + 1.3), 0, 0);
      add(p, BONE.torso, 0.03 * Math.sin(ts * 1.1), 0.4 * px * Math.sin(ts * 1.1), 0);
      add(p, BONE.head, -0.035 + 0.035 * w, 0, 0);
      add(p, BONE.pelvis, 0, 0.45 * px * Math.sin(ts * 1.1), -0.25 * px * Math.abs(w));
      break;
    }
    case 'warden': {
      const sway = Math.sin(ts * 2.2);
      const patrol = Math.sin(ts * 1.1);
      add(p, BONE.armL, 0.06 + 0.1 * sway, 0, 0);
      add(p, BONE.armR, -0.03 + 0.04 * Math.sin(ts * 2.2 + 0.7), 0, 0);
      add(p, BONE.torso, 0.02 + 0.025 * patrol, 0, 0);
      add(p, BONE.head, 0.06 * Math.sin(ts * 1.1 + 0.4), 0, 0);
      add(p, BONE.pelvis, 0, 0.7 * px * patrol, -0.25 * px * Math.abs(sway));
      break;
    }
    default: {
      add(p, BONE.armL, 0.05 + 0.08 * Math.sin(ts * 4), 0, 0);
      add(p, BONE.armR, -0.05 + 0.08 * Math.sin(ts * 4 + 1), 0, 0);
      add(p, BONE.torso, 0.02 + 0.03 * Math.sin(ts * 2), 0, 0);
      add(p, BONE.head, 0.04 * Math.sin(ts * 2 + 0.5), 0, 0);
    }
  }
}

function poseCheer(p: PoseArray, t: number, px: number): void {
  const w = Math.sin(t * 10);
  add(p, BONE.armL, 0.32 + 0.08 * w, 0, -0.8 * px);
  add(p, BONE.armR, -0.32 - 0.08 * w, 0, -0.8 * px);
  add(p, BONE.torso, 0.03 * Math.sin(t * 8), 0, 0, 1, 1.03);
  add(p, BONE.head, -0.05, 0, -0.4 * px);
  add(p, BONE.pelvis, 0, 0, -0.4 * px * Math.abs(Math.sin(t * 11)));
}

function poseFlinch(p: PoseArray, t: number, px: number, legLen: number): void {
  const squeeze = 0.97;
  add(p, BONE.torso, 0.055, 0, 0.5 * px, 1, 0.965 + 0.01 * Math.sin(t * 20));
  add(p, BONE.head, 0.13 + 0.03 * Math.sin(t * 22), 0, 0.8 * px);
  add(p, BONE.armL, -0.04, 0, 0.35 * px);
  add(p, BONE.armR, 0.04, 0, 0.35 * px);
  add(p, BONE.pelvis, 0, 0, 1.1 * px);
  const legSquash = Math.max(0.7, 1 - (1.1 * px) / legLen);
  add(p, BONE.legL, 0, 0, 0, 1, legSquash);
  add(p, BONE.legR, 0, 0, 0, 1, legSquash);
  void squeeze;
}

// ---------------------------------------------------------------------------
//  RigInstance
// ---------------------------------------------------------------------------

export class RigInstance {
  readonly mesh: Mesh;
  private role: RoleId;
  private rig: BuiltRig;
  private geometry: MeshGeometry;
  private positions: Float32Array;
  private cur: PoseArray = new Float32Array(BONE_COUNT * 5);
  private target: PoseArray = new Float32Array(BONE_COUNT * 5);
  private matrices = new Float32Array(BONE_COUNT * 6);
  private legLen: number;
  private px: number;
  private height: number;
  private dirty = true;

  constructor(role: RoleId, texture: Texture) {
    this.role = role;
    const { rig, uvs } = this.prepare(role, texture);
    this.rig = rig;
    this.legLen = legLengthOf(role, rig.height);
    this.px = rig.height / WORLD_H;
    this.height = rig.height;
    this.positions = new Float32Array(rig.vertexCount * 2);
    this.positions.set(rig.rest);
    const indices = rig.indices.slice();
    this.geometry = new MeshGeometry({ positions: this.positions, uvs, indices });
    this.positions = this.geometry.getBuffer('aPosition').data as Float32Array;
    this.mesh = new Mesh({ geometry: this.geometry, texture });
    resetPoses(this.cur);
    resetPoses(this.target);
  }

  private prepare(role: RoleId, texture: Texture): { rig: BuiltRig; uvs: Float32Array } {
    const frame = texture.frame;
    const w = frame?.width ?? texture.width;
    const h = frame?.height ?? texture.height;
    const rig = getBuiltRig(role, w, h);
    const uvs = new Float32Array(rig.vertexCount * 2);
    const srcW = texture.source?.width ?? w;
    const srcH = texture.source?.height ?? h;
    const fx = frame?.x ?? 0;
    const fy = frame?.y ?? 0;
    const cols = rig.cols;
    const rows = rig.rows;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const vi = r * (cols + 1) + c;
        uvs[vi * 2] = (fx + (c / cols) * w) / srcW;
        uvs[vi * 2 + 1] = (fy + (r / rows) * h) / srcH;
      }
    }
    return { rig, uvs };
  }

  setRole(role: RoleId, texture: Texture): void {
    if (role === this.role) return;
    const { rig, uvs } = this.prepare(role, texture);
    this.role = role;
    this.rig = rig;
    this.legLen = legLengthOf(role, rig.height);
    this.px = rig.height / WORLD_H;
    this.height = rig.height;
    this.positions = new Float32Array(rig.vertexCount * 2);
    this.positions.set(rig.rest);
    const geometry = new MeshGeometry({ positions: this.positions, uvs, indices: rig.indices.slice() });
    this.positions = geometry.getBuffer('aPosition').data as Float32Array;
    this.mesh.geometry = geometry;
    this.mesh.texture = texture;
    this.geometry.destroy();
    this.geometry = geometry;
    resetPoses(this.cur);
    this.dirty = true;
  }

  /** Advance procedural animation and skin the mesh. */
  update(input: RigAnimInput): void {
    const { state, walking, delegator, seed, now, dt, transient } = input;
    const t = now / 1000;
    const poses = this.target;
    resetPoses(poses);
    if (transient && now < transient.until) {
      if (transient.kind === 'done') poseCheer(poses, t, this.px);
      else poseFlinch(poses, t, this.px, this.legLen);
    } else if (walking) {
      poseWalk(poses, t, seed, this.px);
    } else {
      switch (state) {
        case 'working':
          poseWork(this.role, poses, t, seed, this.px);
          break;
        case 'thinking':
          poseThinking(poses, t, seed, this.px);
          break;
        case 'waiting':
          poseWaiting(poses, t, seed, this.px);
          break;
        case 'failed':
          poseFlinch(poses, t, this.px, this.legLen);
          break;
        case 'resting':
        case 'done':
          if (delegator) poseIdle(poses, t, seed, this.px);
          else poseNap(poses, t, seed, this.px, this.legLen);
          break;
        default:
          poseIdle(poses, t, seed, this.px);
          break;
      }
    }

    // Exponential smoothing toward the target pose (also blends state changes).
    const k = 1 - Math.exp(-Math.max(0.001, dt) * SMOOTH_RATE);
    const cur = this.cur;
    for (let i = 0; i < cur.length; i++) {
      // Scale channels (index 3,4 mod 5) must stay positive.
      cur[i] += (poses[i] - cur[i]) * k;
    }

    composeBoneMatrices(cur, this.rig.pivots, this.matrices);
    skinVertices(this.rig, this.matrices, this.positions);
    this.geometry.getBuffer('aPosition').update();
    this.dirty = false;
  }

  /** Snapshot of the current bone pose (used by tests / debug). */
  debugPose(): { role: RoleId; height: number; pose: number[]; visibleMesh: boolean } {
    return {
      role: this.role,
      height: this.height,
      pose: Array.from(this.cur),
      visibleMesh: this.mesh.visible,
    };
  }

  destroy(): void {
    this.mesh.destroy();
    this.geometry.destroy();
  }
}
