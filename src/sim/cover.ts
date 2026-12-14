import type { Vec3 } from '../core/math';
import { propFootprint } from '../content/propShapes';
import type { LevelDef } from '../content/schemas';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';

export interface CoverPoint {
  pos: Vec3;
  /** Height of the object giving cover. */
  height: number;
  propId: string;
}

const GAP = 0.75;

/** Cover spots around every prop marked as cover, minus any that end up inside other geometry. */
export function buildCoverPoints(level: LevelDef, physics: PhysicsWorld): CoverPoint[] {
  const out: CoverPoint[] = [];
  for (const prop of level.props) {
    if (!prop.cover) continue;
    const f = propFootprint(prop);
    const c = Math.cos(f.rot);
    const s = Math.sin(f.rot);
    const local: [number, number][] = [
      [f.hx + GAP, 0],
      [-(f.hx + GAP), 0],
      [0, f.hz + GAP],
      [0, -(f.hz + GAP)],
    ];
    if (f.hx > 1.5) local.push([f.hx * 0.55, f.hz + GAP], [-f.hx * 0.55, f.hz + GAP], [f.hx * 0.55, -(f.hz + GAP)], [-f.hx * 0.55, -(f.hz + GAP)]);
    for (const [lx, lz] of local) {
      const pos = { x: f.cx + lx * c + lz * s, y: prop.pos.y, z: f.cz - lx * s + lz * c };
      if (pos.x < level.bounds.x0 || pos.x > level.bounds.x1 || pos.z < level.bounds.z0 || pos.z > level.bounds.z1) continue;
      if (insideSolid(physics, pos)) continue;
      out.push({ pos, height: f.height, propId: prop.id });
    }
  }
  return out;
}

function insideSolid(physics: PhysicsWorld, p: Vec3): boolean {
  for (const h of [0.5, 1.2]) {
    const o = { x: p.x, y: p.y + h, z: p.z };
    for (const d of [
      { x: 1, y: 0, z: 0 },
      { x: -1, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 0, z: -1 },
    ]) {
      const hit = physics.castRay(o, d, 0.35, { layers: Layer.World });
      if (hit) return true;
    }
  }
  return false;
}
