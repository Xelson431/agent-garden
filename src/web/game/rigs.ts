import type { RoleId } from '../../shared/types';
import type { RigSpec } from './rigMath';

/**
 * Per-role rig landmarks, hand-tuned against assets/sprites/<role>.png
 * (all coordinates normalized 0..1 in trimmed sprite bounds).
 *
 * - `bones`: joint pivots used by the puppet skeleton
 * - `head`: bounding box of head + hat/hair (everything that follows the neck)
 * - `armL` / `armR`: capsule polylines around each arm (and held prop), viewer's
 *   left/right. Omit an arm when it is fused to the torso.
 * - `legs`: waist / skirt line where lower-body motion starts. `split: true`
 *   gives independent left/right legs; `split: false` moves the lower body as
 *   one piece.
 */
export const ROLE_RIGS: Record<RoleId, RigSpec> = {
  artisan: {
    bones: {
      pelvis: [0.55, 0.58],
      torso: [0.55, 0.58],
      neck: [0.55, 0.315],
      shoulderL: [0.33, 0.37],
      shoulderR: [0.79, 0.38],
      hipL: [0.44, 0.68],
      hipR: [0.68, 0.68],
    },
    head: { x0: 0.22, x1: 0.9, y0: 0.03, y1: 0.315, feather: 0.025 },
    armL: { points: [[0.33, 0.37], [0.17, 0.47], [0.33, 0.54]], radius: 0.055 },
    armR: { points: [[0.79, 0.38], [0.91, 0.48], [0.88, 0.56]], radius: 0.06 },
    legs: { y: 0.74, blend: 0.03, split: true, splitX: 0.56, splitW: 0.035 },
    grid: [18, 30],
  },
  gardener: {
    bones: {
      pelvis: [0.55, 0.6],
      torso: [0.55, 0.6],
      neck: [0.55, 0.355],
      shoulderL: [0.35, 0.41],
      shoulderR: [0.74, 0.42],
      hipL: [0.46, 0.865],
      hipR: [0.69, 0.865],
    },
    head: { x0: 0.19, x1: 0.96, y0: 0.05, y1: 0.355, feather: 0.025 },
    armL: { points: [[0.35, 0.41], [0.32, 0.49], [0.48, 0.51]], radius: 0.045 },
    armR: { points: [[0.74, 0.42], [0.82, 0.5], [0.87, 0.58]], radius: 0.05 },
    legs: { y: 0.86, blend: 0.025, split: true, splitX: 0.585, splitW: 0.04 },
    grid: [18, 30],
  },
  helper: {
    bones: {
      pelvis: [0.52, 0.68],
      torso: [0.52, 0.68],
      neck: [0.49, 0.395],
      shoulderL: [0.31, 0.42],
      shoulderR: [0.73, 0.43],
      hipL: [0.4, 0.79],
      hipR: [0.64, 0.79],
    },
    head: { x0: 0.18, x1: 0.79, y0: 0.03, y1: 0.4, feather: 0.025 },
    armL: { points: [[0.31, 0.42], [0.22, 0.46], [0.28, 0.53]], radius: 0.06 },
    armR: { points: [[0.73, 0.43], [0.83, 0.52], [0.79, 0.63]], radius: 0.06 },
    legs: { y: 0.78, blend: 0.03, split: true, splitX: 0.52, splitW: 0.035 },
    grid: [18, 30],
  },
  inspector: {
    bones: {
      pelvis: [0.5, 0.62],
      torso: [0.5, 0.62],
      neck: [0.52, 0.4],
      shoulderL: [0.27, 0.43],
      shoulderR: [0.76, 0.44],
      hipL: [0.4, 0.76],
      hipR: [0.62, 0.76],
    },
    head: { x0: 0.09, x1: 0.93, y0: 0.05, y1: 0.4, feather: 0.025 },
    armL: { points: [[0.27, 0.43], [0.18, 0.52], [0.33, 0.62]], radius: 0.055 },
    armR: { points: [[0.76, 0.44], [0.83, 0.51], [0.87, 0.49]], radius: 0.06 },
    legs: { y: 0.75, blend: 0.03, split: true, splitX: 0.5, splitW: 0.035 },
    grid: [18, 30],
  },
  keeper: {
    bones: {
      pelvis: [0.55, 0.62],
      torso: [0.55, 0.62],
      neck: [0.58, 0.36],
      shoulderL: [0.43, 0.42],
      shoulderR: [0.72, 0.42],
      hipL: [0.44, 0.69],
      hipR: [0.66, 0.69],
    },
    head: { x0: 0.17, x1: 0.97, y0: 0.05, y1: 0.345, feather: 0.025 },
    armL: { points: [[0.43, 0.42], [0.35, 0.47], [0.27, 0.42]], radius: 0.055 },
    armR: { points: [[0.72, 0.42], [0.78, 0.49], [0.86, 0.46]], radius: 0.06 },
    legs: { y: 0.68, blend: 0.035, split: true, splitX: 0.57, splitW: 0.03 },
    grid: [18, 30],
  },
  painter: {
    bones: {
      pelvis: [0.63, 0.6],
      torso: [0.63, 0.6],
      neck: [0.62, 0.38],
      shoulderL: [0.48, 0.42],
      shoulderR: [0.79, 0.42],
      hipL: [0.56, 0.77],
      hipR: [0.74, 0.77],
    },
    head: { x0: 0.4, x1: 0.93, y0: 0.01, y1: 0.38, feather: 0.025 },
    armL: { points: [[0.48, 0.42], [0.37, 0.47], [0.24, 0.46]], radius: 0.055 },
    armR: { points: [[0.79, 0.42], [0.85, 0.52], [0.83, 0.6]], radius: 0.06 },
    legs: { y: 0.77, blend: 0.025, split: true, splitX: 0.65, splitW: 0.03 },
    grid: [18, 30],
  },
  scout: {
    bones: {
      pelvis: [0.55, 0.62],
      torso: [0.55, 0.62],
      neck: [0.56, 0.38],
      shoulderL: [0.36, 0.43],
      shoulderR: [0.73, 0.44],
      hipL: [0.47, 0.75],
      hipR: [0.66, 0.75],
    },
    head: { x0: 0.26, x1: 0.96, y0: 0.05, y1: 0.38, feather: 0.025 },
    armL: { points: [[0.36, 0.43], [0.23, 0.52], [0.45, 0.56]], radius: 0.05 },
    armR: { points: [[0.73, 0.44], [0.82, 0.53], [0.83, 0.62]], radius: 0.055 },
    legs: { y: 0.74, blend: 0.03, split: true, splitX: 0.56, splitW: 0.03 },
    grid: [18, 30],
  },
  scribe: {
    bones: {
      pelvis: [0.6, 0.6],
      torso: [0.6, 0.6],
      neck: [0.62, 0.4],
      shoulderL: [0.44, 0.44],
      shoulderR: [0.8, 0.45],
      hipL: [0.5, 0.73],
      hipR: [0.7, 0.73],
    },
    head: { x0: 0.33, x1: 0.92, y0: 0.02, y1: 0.395, feather: 0.025 },
    armL: { points: [[0.44, 0.44], [0.37, 0.5], [0.49, 0.51]], radius: 0.055 },
    armR: { points: [[0.8, 0.45], [0.86, 0.52], [0.77, 0.55], [0.74, 0.44]], radius: 0.05 },
    legs: { y: 0.72, blend: 0.03, split: true, splitX: 0.58, splitW: 0.03 },
    grid: [18, 30],
  },
  starfarer: {
    bones: {
      pelvis: [0.5, 0.6],
      torso: [0.5, 0.6],
      neck: [0.5, 0.455],
      shoulderL: [0.35, 0.5],
      shoulderR: [0.68, 0.5],
      hipL: [0.48, 0.81],
      hipR: [0.68, 0.81],
    },
    head: { x0: 0.16, x1: 0.84, y0: 0.02, y1: 0.465, feather: 0.025 },
    armL: { points: [[0.35, 0.5], [0.27, 0.58], [0.34, 0.64]], radius: 0.055 },
    armR: { points: [[0.68, 0.5], [0.76, 0.55], [0.83, 0.47], [0.9, 0.38]], radius: 0.055 },
    legs: { y: 0.8, blend: 0.035, split: true, splitX: 0.56, splitW: 0.03 },
    grid: [18, 30],
  },
  warden: {
    bones: {
      pelvis: [0.52, 0.6],
      torso: [0.52, 0.6],
      neck: [0.55, 0.39],
      shoulderL: [0.38, 0.43],
      shoulderR: [0.75, 0.44],
      hipL: [0.42, 0.71],
      hipR: [0.63, 0.71],
    },
    head: { x0: 0.26, x1: 0.9, y0: 0.02, y1: 0.39, feather: 0.025 },
    armL: { points: [[0.38, 0.43], [0.33, 0.5], [0.25, 0.56], [0.22, 0.64]], radius: 0.06 },
    armR: { points: [[0.75, 0.44], [0.84, 0.52], [0.83, 0.58]], radius: 0.055 },
    legs: { y: 0.7, blend: 0.03, split: true, splitX: 0.54, splitW: 0.035 },
    grid: [18, 30],
  },
};
