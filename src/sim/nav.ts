import { distXZ, type Vec3 } from '../core/math';
import { Layer, type PhysicsWorld } from '../physics/PhysicsWorld';

const LINK_RANGE = 11;

/**
 * A small waypoint graph. Points are hand-placed in level data; links are found at load time
 * by checking that a capsule-wide corridor between two points is clear of level geometry.
 */
export class NavGraph {
  readonly nodes: Vec3[];
  readonly links: number[][];
  /** Node indices by grid cell of LINK_RANGE metres, so lookups stay local in a big district. */
  private grid = new Map<number, number[]>();

  constructor(nodes: Vec3[], links: number[][]) {
    this.nodes = nodes;
    this.links = links;
    nodes.forEach((n, i) => {
      const k = cellKey(Math.floor(n.x / LINK_RANGE), Math.floor(n.z / LINK_RANGE));
      const list = this.grid.get(k) ?? [];
      list.push(i);
      this.grid.set(k, list);
    });
  }

  static build(points: Vec3[], physics: PhysicsWorld): NavGraph {
    const links: number[][] = points.map(() => []);
    const graph = new NavGraph(points, links);
    for (let i = 0; i < points.length; i++) {
      for (const j of graph.near(points[i]!, 1)) {
        if (j <= i) continue;
        const a = points[i]!;
        const b = points[j]!;
        const d = distXZ(a, b);
        if (d > LINK_RANGE || d < 0.3) continue;
        if (corridorClear(physics, a, b)) {
          links[i]!.push(j);
          links[j]!.push(i);
        }
      }
    }
    return graph;
  }

  /** Nodes in the cells within `ring` cells of a position. */
  near(pos: Vec3, ring: number): number[] {
    const cx = Math.floor(pos.x / LINK_RANGE);
    const cz = Math.floor(pos.z / LINK_RANGE);
    const out: number[] = [];
    for (let x = cx - ring; x <= cx + ring; x++) for (let z = cz - ring; z <= cz + ring; z++) out.push(...(this.grid.get(cellKey(x, z)) ?? []));
    return out;
  }

  /** Nearest node with a clear straight line from the position. */
  nearestReachable(pos: Vec3, physics: PhysicsWorld): number {
    let pool = this.near(pos, 1);
    if (pool.length < 4) pool = this.near(pos, 3);
    if (!pool.length) pool = this.nodes.map((_, i) => i);
    const order = pool.map((i) => ({ i, d: distXZ(this.nodes[i]!, pos) })).sort((a, b) => a.d - b.d);
    for (const { i, d } of order.slice(0, 8)) {
      if (d < 0.5 || corridorClear(physics, pos, this.nodes[i]!)) return i;
    }
    return order[0]!.i;
  }

  /** A* over the graph; returns node indices from start to goal, or null. */
  path(start: number, goal: number): number[] | null {
    if (start === goal) return [start];
    const g = new Map<number, number>([[start, 0]]);
    const came = new Map<number, number>();
    const open = new Set<number>([start]);
    const f = new Map<number, number>([[start, distXZ(this.nodes[start]!, this.nodes[goal]!)]]);
    while (open.size) {
      let cur = -1;
      let best = Infinity;
      for (const n of open) {
        const v = f.get(n) ?? Infinity;
        if (v < best) {
          best = v;
          cur = n;
        }
      }
      if (cur === goal) {
        const out = [cur];
        while (came.has(cur)) {
          cur = came.get(cur)!;
          out.push(cur);
        }
        return out.reverse();
      }
      open.delete(cur);
      for (const nb of this.links[cur]!) {
        const tentative = (g.get(cur) ?? Infinity) + distXZ(this.nodes[cur]!, this.nodes[nb]!);
        if (tentative < (g.get(nb) ?? Infinity)) {
          came.set(nb, cur);
          g.set(nb, tentative);
          f.set(nb, tentative + distXZ(this.nodes[nb]!, this.nodes[goal]!));
          open.add(nb);
        }
      }
    }
    return null;
  }

  /** World-space waypoints from one position to another, ending exactly at the goal. */
  route(from: Vec3, to: Vec3, physics: PhysicsWorld): Vec3[] {
    if (corridorClear(physics, from, to)) return [to];
    const s = this.nearestReachable(from, physics);
    const e = this.nearestReachable(to, physics);
    const ids = this.path(s, e);
    if (!ids) return [to];
    const pts = ids.map((i) => this.nodes[i]!);
    // Skip leading nodes we can already cut past.
    while (pts.length > 1 && corridorClear(physics, from, pts[1]!)) pts.shift();
    pts.push(to);
    return pts;
  }
}

function cellKey(cx: number, cz: number): number {
  return (cx + 4096) * 8192 + (cz + 4096);
}

export function corridorClear(physics: PhysicsWorld, a: Vec3, b: Vec3, halfWidth = 0.4): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return true;
  const dir = { x: dx / d, y: 0, z: dz / d };
  const side = { x: -dir.z * halfWidth, z: dir.x * halfWidth };
  const baseY = Math.max(a.y, b.y);
  for (const h of [0.45, 1.3]) {
    for (const s of [-1, 0, 1]) {
      const o = { x: a.x + side.x * s, y: baseY + h, z: a.z + side.z * s };
      if (physics.castRay(o, dir, d, { layers: Layer.World })) return false;
    }
  }
  return true;
}
