import type { Vec3 } from '../core/math';
import { PROP_BOXES } from '../content/propShapes';
import type { BuildingDef, LevelDef, RectDef } from '../content/schemas';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export const SIDEWALK_HEIGHT = 0.15;
export const WALL_THICKNESS = 0.3;
export const DOOR_HEIGHT = 2.5;

export interface WorldBox {
  center: Vec3;
  half: Vec3;
  rotY: number;
}

/** Wall segments of a hollow ground floor, with gaps for doors. */
export function interiorWalls(b: BuildingDef): WorldBox[] {
  const it = b.interior;
  if (!it) return [];
  const t = WALL_THICKNESS;
  const fh = it.floorHeight;
  const out: WorldBox[] = [];
  const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) =>
    out.push({
      center: { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 },
      half: { x: (x1 - x0) / 2, y: (y1 - y0) / 2, z: (z1 - z0) / 2 },
      rotY: 0,
    });
  const frontZ = b.faces === 1 ? b.z0 : b.z1;
  const backZ = b.faces === 1 ? b.z1 : b.z0;
  for (const wall of ['front', 'back'] as const) {
    const zEdge = wall === 'front' ? frontZ : backZ;
    const inward = (wall === 'front' ? 1 : -1) * b.faces;
    const z0 = inward > 0 ? zEdge : zEdge - t;
    const z1 = inward > 0 ? zEdge + t : zEdge;
    const doors = it.doors.filter((d) => d.wall === wall).sort((a, c) => a.x0 - c.x0);
    let x = b.x0;
    for (const d of doors) {
      if (d.x0 > x) box(x, d.x0, z0, z1, 0, fh);
      box(d.x0, d.x1, z0, z1, DOOR_HEIGHT, fh);
      x = d.x1;
    }
    if (x < b.x1) box(x, b.x1, z0, z1, 0, fh);
  }
  const zMin = Math.min(b.z0, b.z1);
  const zMax = Math.max(b.z0, b.z1);
  box(b.x0, b.x0 + t, zMin, zMax, 0, fh);
  box(b.x1 - t, b.x1, zMin, zMax, 0, fh);
  box(b.x0, b.x1, zMin, zMax, fh, fh + 0.3);
  return out;
}

/** Raised sidewalks of a street or the four corners of a junction, in the level's own frame. */
export function sidewalkRects(level: LevelDef): RectDef[] {
  if (level.kind === 'underground') return [];
  if (level.kind === 'junction') {
    const out: RectDef[] = [];
    for (const sx of [1, -1]) for (const sz of [1, -1]) out.push({ x0: sx > 0 ? 5 : -8, x1: sx > 0 ? 8 : -5, z0: sz > 0 ? 5 : -8, z1: sz > 0 ? 8 : -5 });
    return out;
  }
  const h = level.span / 2;
  return [
    { x0: -h, x1: h, z0: 5, z1: 8 },
    { x0: -h, x1: h, z0: -8, z1: -5 },
  ];
}

/** Everything solid in the level apart from the ground, as boxes in its own frame. Shared by physics and the debug view. */
export function levelBoxes(level: LevelDef): WorldBox[] {
  const out: WorldBox[] = [];
  const aabb = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
    out.push({
      center: { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 },
      half: { x: (x1 - x0) / 2, y: (y1 - y0) / 2, z: (z1 - z0) / 2 },
      rotY: 0,
    });
  for (const r of sidewalkRects(level)) aabb(r.x0, r.x1, 0, SIDEWALK_HEIGHT, r.z0, r.z1);
  for (const b of level.buildings) {
    if (b.interior) {
      out.push(...interiorWalls(b));
      aabb(b.x0, b.x1, b.interior.floorHeight + 0.3, b.h, b.z0, b.z1);
    } else {
      aabb(b.x0, b.x1, b.y0, b.h, b.z0, b.z1);
    }
  }
  for (const w of level.walls) aabb(w.x0, w.x1, w.y0, w.y0 + w.h, w.z0, w.z1);
  for (const p of level.props) {
    const c = Math.cos(p.rotY);
    const s = Math.sin(p.rotY);
    for (const b of PROP_BOXES[p.kind]) {
      // Three's Y rotation: x' = x cos + z sin, z' = -x sin + z cos.
      out.push({
        center: { x: p.pos.x + b.c[0] * c + b.c[2] * s, y: p.pos.y + b.c[1], z: p.pos.z - b.c[0] * s + b.c[2] * c },
        half: { x: b.h[0], y: b.h[1], z: b.h[2] },
        rotY: p.rotY,
      });
    }
  }
  return out;
}

export function buildPhysics(boxes: WorldBox[], physics: PhysicsWorld): void {
  for (const b of boxes) physics.addStaticBox(b.center, b.half, b.rotY);
}
