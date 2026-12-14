import { AVENUES, districtAt, STREETS } from '../content/district';

/**
 * The drivable road network: a junction at every avenue and street crossing, and a road between
 * each pair of neighbouring junctions. Traffic, police and the GPS route all run on it. Cars keep
 * to the right of the centre line; "right" follows the game's own convention, (-fwd.z, fwd.x).
 */

export interface Point2 {
  x: number;
  z: number;
}

export interface RoadNode {
  id: string;
  x: number;
  z: number;
  /** Working traffic lights; dark junctions are treated as all-way give-way. */
  signal: boolean;
  /** Offset into the light cycle, so neighbouring lights don't all change together. */
  phase: number;
}

export interface RoadEdge {
  a: number;
  b: number;
  len: number;
  axis: 'x' | 'z';
}

/** Lane centre distance from the middle of a road. */
export const LANE_OFFSET = 1.7;
/** Half the size of a junction box; lanes start and end at its edge. */
export const JUNCTION_HALF = 8;
/** Seconds of green each way, then of amber. */
const GREEN = 13;
const AMBER = 3;
export const SIGNAL_CYCLE = (GREEN + AMBER) * 2;

export type SignalLight = 'green' | 'amber' | 'red';

export const rightOf = (dx: number, dz: number): Point2 => ({ x: -dz, z: dx });

export class RoadGraph {
  readonly nodes: RoadNode[] = [];
  readonly edges: RoadEdge[] = [];
  /** Edge indices touching each node. */
  readonly adj: number[][] = [];

  static fromDistrict(): RoadGraph {
    const g = new RoadGraph();
    const index = new Map<string, number>();
    for (const st of STREETS) {
      for (const av of AVENUES) {
        const id = `x-${av.key}-${st.key}`;
        index.set(id, g.nodes.length);
        g.nodes.push({ id, x: av.x, z: st.z, signal: districtAt(av.x, st.z).powered, phase: (g.nodes.length * 7) % SIGNAL_CYCLE });
        g.adj.push([]);
      }
    }
    const link = (a: number, b: number, axis: 'x' | 'z') => {
      const na = g.nodes[a]!;
      const nb = g.nodes[b]!;
      const e = g.edges.length;
      g.edges.push({ a, b, axis, len: Math.hypot(nb.x - na.x, nb.z - na.z) });
      g.adj[a]!.push(e);
      g.adj[b]!.push(e);
    };
    for (const st of STREETS) {
      for (let i = 0; i < AVENUES.length - 1; i++) {
        link(index.get(`x-${AVENUES[i]!.key}-${st.key}`)!, index.get(`x-${AVENUES[i + 1]!.key}-${st.key}`)!, 'x');
      }
    }
    for (const av of AVENUES) {
      for (let j = 0; j < STREETS.length - 1; j++) {
        link(index.get(`x-${av.key}-${STREETS[j]!.key}`)!, index.get(`x-${av.key}-${STREETS[j + 1]!.key}`)!, 'z');
      }
    }
    return g;
  }

  other(e: number, n: number): number {
    const edge = this.edges[e]!;
    return edge.a === n ? edge.b : edge.a;
  }

  edgeBetween(a: number, b: number): number {
    return this.adj[a]!.find((e) => this.other(e, a) === b) ?? -1;
  }

  nodeById(id: string): number {
    return this.nodes.findIndex((n) => n.id === id);
  }

  /** The nearest point on any road's centre line, with how far along the edge it is (0 at a, 1 at b). */
  nearest(p: Point2): { edge: number; t: number; point: Point2; dist: number } {
    let best = { edge: 0, t: 0, point: { x: 0, z: 0 }, dist: Infinity };
    this.edges.forEach((e, i) => {
      const a = this.nodes[e.a]!;
      const b = this.nodes[e.b]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
      const q = { x: a.x + dx * t, z: a.z + dz * t };
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d < best.dist) best = { edge: i, t, point: q, dist: d };
    });
    return best;
  }

  /** Whether a point is on a road (or junction), not on a sidewalk or in a building. */
  onRoad(p: Point2, margin = 5): boolean {
    return this.nearest(p).dist <= margin;
  }

  /**
   * Shortest way by road between two points, as a list of points along centre lines: the start
   * snapped to its road, the junctions on the way, then the end snapped to its road.
   */
  route(from: Point2, to: Point2): Point2[] {
    const s = this.nearest(from);
    const t = this.nearest(to);
    if (s.edge === t.edge) return [s.point, t.point];
    const se = this.edges[s.edge]!;
    const te = this.edges[t.edge]!;
    const dist = new Array<number>(this.nodes.length).fill(Infinity);
    const prev = new Array<number>(this.nodes.length).fill(-1);
    const open = new Set<number>();
    dist[se.a] = se.len * s.t;
    dist[se.b] = se.len * (1 - s.t);
    open.add(se.a);
    open.add(se.b);
    // Twenty junctions: a plain Dijkstra over all of them is cheaper than being clever.
    while (open.size) {
      let cur = -1;
      for (const n of open) if (cur < 0 || dist[n]! < dist[cur]!) cur = n;
      open.delete(cur);
      for (const e of this.adj[cur]!) {
        const n = this.other(e, cur);
        const d = dist[cur]! + this.edges[e]!.len;
        if (d < dist[n]!) {
          dist[n] = d;
          prev[n] = cur;
          open.add(n);
        }
      }
    }
    const viaA = dist[te.a]! + te.len * t.t;
    const viaB = dist[te.b]! + te.len * (1 - t.t);
    const end = viaA <= viaB ? te.a : te.b;
    const path: Point2[] = [t.point];
    for (let n = end; n !== -1; n = prev[n]!) path.push({ x: this.nodes[n]!.x, z: this.nodes[n]!.z });
    path.push(s.point);
    return path.reverse();
  }

  /** Length of a route in metres. */
  static length(path: Point2[]): number {
    let d = 0;
    for (let i = 1; i < path.length; i++) d += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z);
    return d;
  }

  /**
   * Light facing traffic that travels along an axis into a junction. Lights on x-roads and z-roads
   * take turns; a dark junction shows nothing and everyone gives way.
   */
  signal(node: number, axis: 'x' | 'z', time: number): SignalLight | null {
    const n = this.nodes[node]!;
    if (!n.signal) return null;
    const c = (time + n.phase) % SIGNAL_CYCLE;
    const half = GREEN + AMBER;
    const mine = axis === 'x' ? c < half : c >= half;
    if (!mine) return 'red';
    return (c % half) < GREEN ? 'green' : 'amber';
  }
}
