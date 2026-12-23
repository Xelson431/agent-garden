import { describe, expect, it } from 'vitest';
import { ROLE_IDS } from '../src/shared/roles';
import { ROLE_RIGS } from '../src/web/game/rigs';
import {
  BONE,
  BONE_COUNT,
  MAX_INFLUENCES,
  buildRig,
  composeBoneMatrices,
  resetPoses,
  setBonePose,
  skinVertices,
  type RigSpec,
} from '../src/web/game/rigMath';

const testSpec: RigSpec = {
  bones: {
    pelvis: [0.5, 0.6],
    torso: [0.5, 0.6],
    neck: [0.5, 0.35],
    shoulderL: [0.3, 0.42],
    shoulderR: [0.7, 0.42],
    hipL: [0.4, 0.68],
    hipR: [0.6, 0.68],
  },
  head: { x0: 0.3, x1: 0.7, y0: 0.05, y1: 0.35, feather: 0.02 },
  armL: { points: [[0.3, 0.42], [0.2, 0.5], [0.25, 0.58]], radius: 0.06 },
  armR: { points: [[0.7, 0.42], [0.8, 0.5], [0.75, 0.58]], radius: 0.06 },
  legs: { y: 0.68, blend: 0.02, split: true, splitX: 0.5, splitW: 0.03 },
  grid: [16, 24],
};

function vertexWeights(rig: ReturnType<typeof buildRig>, v: number): Map<number, number> {
  const m = new Map<number, number>();
  for (let k = 0; k < MAX_INFLUENCES; k++) {
    const w = rig.weights[v * MAX_INFLUENCES + k];
    if (w > 0) m.set(rig.boneIdx[v * MAX_INFLUENCES + k], w);
  }
  return m;
}

function nearestVertex(rig: ReturnType<typeof buildRig>, nx: number, ny: number): number {
  const tx = (nx - 0.5) * rig.width;
  const ty = (ny - 1) * rig.height;
  let best = 0;
  let bestD = Infinity;
  for (let v = 0; v < rig.vertexCount; v++) {
    const d = (rig.rest[v * 2] - tx) ** 2 + (rig.rest[v * 2 + 1] - ty) ** 2;
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

describe('rig math', () => {
  it('builds valid normalized weights for every role rig', () => {
    for (const role of ROLE_IDS) {
      const spec = ROLE_RIGS[role];
      expect(spec, `missing rig spec for ${role}`).toBeTruthy();
      const rig = buildRig(200, 328, spec);
      expect(rig.vertexCount).toBe((rig.cols + 1) * (rig.rows + 1));
      for (let v = 0; v < rig.vertexCount; v++) {
        let sum = 0;
        for (let k = 0; k < MAX_INFLUENCES; k++) {
          const w = rig.weights[v * MAX_INFLUENCES + k];
          const b = rig.boneIdx[v * MAX_INFLUENCES + k];
          expect(w).toBeGreaterThanOrEqual(0);
          if (w > 0) expect(b).toBeLessThan(BONE_COUNT);
          sum += w;
        }
        expect(sum).toBeCloseTo(1, 5);
      }
    }
  });

  it('binds head, arms, and split legs to their bones', () => {
    const rig = buildRig(200, 328, testSpec);
    const head = vertexWeights(rig, nearestVertex(rig, 0.5, 0.2));
    expect(head.get(BONE.head)).toBeGreaterThan(0.95);

    const armL = vertexWeights(rig, nearestVertex(rig, 0.2, 0.5));
    expect(armL.get(BONE.armL)).toBeGreaterThan(0.9);

    const armR = vertexWeights(rig, nearestVertex(rig, 0.8, 0.5));
    expect(armR.get(BONE.armR)).toBeGreaterThan(0.9);

    const legL = vertexWeights(rig, nearestVertex(rig, 0.35, 0.9));
    expect(legL.get(BONE.legL) ?? 0).toBeGreaterThan(0.9);
    expect(legL.get(BONE.legR) ?? 0).toBe(0);

    const legR = vertexWeights(rig, nearestVertex(rig, 0.65, 0.9));
    expect(legR.get(BONE.legR) ?? 0).toBeGreaterThan(0.9);
  });

  it('rotates the head around the neck pivot and follows parent torso rotation', () => {
    const rig = buildRig(200, 328, testSpec);
    const poses = new Float32Array(BONE_COUNT * 5);
    const mats = new Float32Array(BONE_COUNT * 6);
    const out = new Float32Array(rig.vertexCount * 2);
    const v = nearestVertex(rig, 0.5, 0.2);

    resetPoses(poses);
    composeBoneMatrices(poses, rig.pivots, mats);
    skinVertices(rig, mats, out);
    expect(out[v * 2]).toBeCloseTo(rig.rest[v * 2], 4);
    expect(out[v * 2 + 1]).toBeCloseTo(rig.rest[v * 2 + 1], 4);

    // Head tilt by 0.4 rad: the vertex should rotate about the neck pivot.
    setBonePose(poses, BONE.head, 0.4, 0, 0);
    composeBoneMatrices(poses, rig.pivots, mats);
    skinVertices(rig, mats, out);
    const nx = rig.pivots[BONE.head * 2];
    const ny = rig.pivots[BONE.head * 2 + 1];
    const rxB = rig.rest[v * 2] - nx;
    const ryB = rig.rest[v * 2 + 1] - ny;
    const rxO = out[v * 2] - nx;
    const ryO = out[v * 2 + 1] - ny;
    expect(Math.hypot(rxO, ryO)).toBeCloseTo(Math.hypot(rxB, ryB), 3);
    expect(Math.abs(rxO - rxB)).toBeGreaterThan(0.3);

    // Torso lean carries the head bone with it (hierarchy).
    resetPoses(poses);
    setBonePose(poses, BONE.torso, 0.3, 0, 0);
    composeBoneMatrices(poses, rig.pivots, mats);
    skinVertices(rig, mats, out);
    expect(Math.abs(out[v * 2] - rig.rest[v * 2])).toBeGreaterThan(0.3);
  });

  it('supports single-lower-body rigs and arm capsules', () => {
    const robe: RigSpec = {
      ...testSpec,
      legs: { y: 0.72, blend: 0.03, split: false },
      armR: undefined,
    };
    const rig = buildRig(200, 328, robe);
    const lower = vertexWeights(rig, nearestVertex(rig, 0.5, 0.9));
    expect(lower.get(BONE.legs) ?? 0).toBeGreaterThan(0.9);
    expect(lower.get(BONE.legL) ?? 0).toBe(0);
    expect(lower.get(BONE.legR) ?? 0).toBe(0);
  });
});
