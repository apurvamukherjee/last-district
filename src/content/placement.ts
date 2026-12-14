import type { Vec3 } from '../core/math';

/**
 * Where a street's local frame sits in the district. Every street is authored with the road
 * along local X and buildings facing ±Z; `rot` turns it a quarter turn at a time about Y, using
 * the same convention as three.js rotation.y (x' = x cos + z sin, z' = -x sin + z cos).
 */
export interface Placement {
  x: number;
  z: number;
  rot: 0 | 1 | 2 | 3;
}

export const IDENTITY: Placement = { x: 0, z: 0, rot: 0 };

const COS = [1, 0, -1, 0] as const;
const SIN = [0, 1, 0, -1] as const;

export function angleOf(at: Placement): number {
  return (at.rot * Math.PI) / 2;
}

export function toWorld(at: Placement, p: Vec3): Vec3 {
  const c = COS[at.rot];
  const s = SIN[at.rot];
  return { x: at.x + p.x * c + p.z * s, y: p.y, z: at.z - p.x * s + p.z * c };
}

/** World axis-aligned bounds of a local rectangle (a quarter turn keeps it axis aligned). */
export function rectToWorld<R extends { x0: number; x1: number; z0: number; z1: number }>(at: Placement, r: R): R {
  const a = toWorld(at, { x: r.x0, y: 0, z: r.z0 });
  const b = toWorld(at, { x: r.x1, y: 0, z: r.z1 });
  return { ...r, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
}

/** Local position of a world point, the inverse of toWorld. */
export function toLocal(at: Placement, p: Vec3): Vec3 {
  const c = COS[at.rot];
  const s = SIN[at.rot];
  const dx = p.x - at.x;
  const dz = p.z - at.z;
  return { x: dx * c - dz * s, y: p.y, z: dx * s + dz * c };
}
