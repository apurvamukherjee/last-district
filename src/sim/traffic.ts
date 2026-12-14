import { angleDelta, distXZ, type Vec3 } from '../core/math';
import { districtAt } from '../content/district';
import type { Game } from './game';
import { JUNCTION_HALF, LANE_OFFSET, rightOf, type Point2, type RoadGraph } from './roads';
import { CAR_MODELS, forward, makeVehicle, rightOfYaw, type CarModelId, type Livery, type Vehicle } from './vehicles';

/**
 * Cars driving the road graph on their own: they keep to their lane, stop at red lights, give
 * way at the dark junctions of Kettle Row, keep their distance, stop for people in the road,
 * honk at anyone who stays there, and floor it away from gunfire. They are placed along their
 * lane each step rather than driven through physics, but they still have a body there, so the
 * player's car and bullets hit them.
 */

interface Stop {
  /** Index of the lane point where the car waits, and the junction it waits for. */
  at: number;
  node: number;
  axis: 'x' | 'z';
}

export interface TrafficDriver {
  car: Vehicle;
  pts: Point2[];
  /** Distance travelled along pts from pts[0]. */
  s: number;
  /** Lengths from pts[0] to each point. */
  acc: number[];
  stops: Stop[];
  /** Junction the car is heading for and the one it came from. */
  to: number;
  from: number;
  cruise: number;
  waited: number;
  blocked: number;
  honkCooldown: number;
  flee: number;
}

const SPAWN_MIN = 70;
const SPAWN_MAX = 140;
const DESPAWN = 160;
const MAX_CARS = 16;
const PAINT = ['#5b1d24', '#1f4e5a', '#b8a888', '#1d2a4d', '#6b6f72', '#d8d2c0', '#3c4a2a', '#7a2a16', '#2b2b30', '#80331c', '#4a3b2a', '#8a8f94', '#24432f', '#6a5a2a'];
const MODELS: CarModelId[] = ['sedan', 'sedan', 'wagon', 'pickup', 'coupe', 'sedan', 'wagon'];

/** How many cars are about: fewer at night and far fewer in the blacked-out streets. */
export function trafficTarget(daylight: number, powered: boolean): number {
  const base = 6 + daylight * 8;
  return Math.min(MAX_CARS, Math.round(base * (powered ? 1 : 0.45)));
}

export class Traffic {
  drivers: TrafficDriver[] = [];
  private next = 0;

  constructor(private readonly game: Game, private readonly roads: RoadGraph) {}

  update(dt: number): void {
    const g = this.game;
    const player = g.player.pos;
    for (const d of [...this.drivers]) {
      if (d.car.driver !== 'ai') {
        // Taken by the player, or abandoned after a crash: no longer traffic.
        this.drivers.splice(this.drivers.indexOf(d), 1);
        continue;
      }
      if (distXZ(d.car.pos, player) > DESPAWN && !g.isWatched(d.car.pos)) {
        this.remove(d);
        continue;
      }
      this.drive(d, dt);
    }
    if (player.y > -10 && this.drivers.length < trafficTarget(g.clock.daylight, districtAt(player.x, player.z).powered)) this.spawn();
  }

  /** Gunfire: drivers nearby speed off, ignoring the lights for a while. */
  scare(at: Vec3, radius: number): void {
    for (const d of this.drivers) if (distXZ(d.car.pos, at) < radius) d.flee = 10;
  }

  private remove(d: TrafficDriver): void {
    this.drivers.splice(this.drivers.indexOf(d), 1);
    this.game.removeVehicle(d.car.id);
  }

  private spawn(): void {
    const g = this.game;
    const r = this.roads;
    const player = g.player.pos;
    const look = forward(g.player.aimYaw);
    if (!r.edges.length) return;
    for (let tries = 0; tries < 10; tries++) {
      const e = Math.floor(g.ambientRand() * r.edges.length);
      const edge = r.edges[e]!;
      const forwardDir = g.ambientRand() < 0.5;
      const from = forwardDir ? edge.a : edge.b;
      const to = forwardDir ? edge.b : edge.a;
      const leg = this.leg(from, to);
      const t = 0.15 + g.ambientRand() * 0.6;
      const p = lerp2(leg[0]!, leg[1]!, t);
      const d = Math.hypot(p.x - player.x, p.z - player.z);
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue;
      // Not in plain view, so nobody sees a car appear.
      const inView = ((p.x - player.x) * look.x + (p.z - player.z) * look.z) / d > 0.55 && d < 110;
      if (inView) continue;
      if ([...g.vehicles.values()].some((v) => distXZ(v.pos, { x: p.x, y: 0, z: p.z }) < 14)) continue;
      const model = MODELS[Math.floor(g.ambientRand() * MODELS.length)]!;
      const taxi = model === 'sedan' && g.ambientRand() < 0.22;
      const livery: Livery = taxi ? 'taxi' : 'plain';
      const dir = { x: leg[1]!.x - leg[0]!.x, z: leg[1]!.z - leg[0]!.z };
      const yaw = Math.atan2(dir.x, dir.z);
      const car = makeVehicle(`car-${this.next++}`, model, { x: p.x, y: 0, z: p.z }, yaw, {
        livery,
        color: taxi ? '#e8b923' : PAINT[Math.floor(g.ambientRand() * PAINT.length)]!,
        role: 'traffic',
        driver: 'ai',
      });
      g.addVehicle(car);
      const driver: TrafficDriver = {
        car,
        pts: [p, leg[1]!],
        acc: [],
        s: 0,
        stops: [{ at: 1, node: to, axis: r.edges[e]!.axis }],
        to,
        from,
        cruise: (districtAt(p.x, p.z).powered ? 11 : 9) + g.ambientRand() * 2.5,
        waited: 0,
        blocked: 0,
        honkCooldown: 0,
        flee: 0,
      };
      this.extend(driver);
      car.speed = driver.cruise * 0.8;
      this.drivers.push(driver);
      return;
    }
  }

  /** Lane points for driving the road from one junction to the next, kerb side. */
  private leg(from: number, to: number): Point2[] {
    const a = this.roads.nodes[from]!;
    const b = this.roads.nodes[to]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const dir = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    const rt = rightOf(dir.x, dir.z);
    return [
      { x: a.x + dir.x * JUNCTION_HALF + rt.x * LANE_OFFSET, z: a.z + dir.z * JUNCTION_HALF + rt.z * LANE_OFFSET },
      { x: b.x - dir.x * JUNCTION_HALF + rt.x * LANE_OFFSET, z: b.z - dir.z * JUNCTION_HALF + rt.z * LANE_OFFSET },
    ];
  }

  /** Adds the turn through the junction ahead and the road after it, keeping the path a little ahead. */
  private extend(d: TrafficDriver): void {
    const r = this.roads;
    while (d.pts.length - this.index(d) < 12) {
      const options = r.adj[d.to]!.map((e) => r.other(e, d.to)).filter((n) => n !== d.from);
      const choices = options.length ? options : [d.from];
      // Straight on more often than not.
      const here = r.nodes[d.to]!;
      const came = r.nodes[d.from]!;
      const inDir = { x: Math.sign(here.x - came.x), z: Math.sign(here.z - came.z) };
      const straight = choices.find((n) => {
        const o = r.nodes[n]!;
        return Math.sign(o.x - here.x) === inDir.x && Math.sign(o.z - here.z) === inDir.z;
      });
      const pick = straight !== undefined && this.game.ambientRand() < 0.55 ? straight : choices[Math.floor(this.game.ambientRand() * choices.length)]!;
      const next = this.leg(d.to, pick);
      const end = d.pts[d.pts.length - 1]!;
      const outDir = { x: Math.sign(r.nodes[pick]!.x - here.x), z: Math.sign(r.nodes[pick]!.z - here.z) };
      // Corner control point: where the two lane lines cross.
      const r1 = rightOf(inDir.x, inDir.z);
      const r2 = rightOf(outDir.x, outDir.z);
      const turning = inDir.x !== outDir.x || inDir.z !== outDir.z;
      const ctrl = turning
        ? { x: here.x + (r1.x + r2.x) * LANE_OFFSET, z: here.z + (r1.z + r2.z) * LANE_OFFSET }
        : lerp2(end, next[0]!, 0.5);
      for (let i = 1; i <= 6; i++) d.pts.push(bezier(end, ctrl, next[0]!, i / 6));
      d.pts.push(next[1]!);
      const edge = r.edgeBetween(d.to, pick);
      d.stops.push({ at: d.pts.length - 1, node: pick, axis: r.edges[edge]!.axis });
      d.from = d.to;
      d.to = pick;
    }
    // Drop what's well behind to keep the arrays short.
    const i = this.index(d);
    if (i > 20) {
      const cut = i - 2;
      const gone = this.lengthTo(d, cut);
      d.pts.splice(0, cut);
      d.stops = d.stops.filter((s) => s.at >= cut).map((s) => ({ ...s, at: s.at - cut }));
      d.s -= gone;
      d.acc = [];
    }
    this.measure(d);
  }

  private measure(d: TrafficDriver): void {
    d.acc = [0];
    for (let i = 1; i < d.pts.length; i++) d.acc.push(d.acc[i - 1]! + Math.hypot(d.pts[i]!.x - d.pts[i - 1]!.x, d.pts[i]!.z - d.pts[i - 1]!.z));
  }

  private lengthTo(d: TrafficDriver, i: number): number {
    if (d.acc.length !== d.pts.length) this.measure(d);
    return d.acc[i]!;
  }

  /** Index of the next lane point ahead of the car. */
  private index(d: TrafficDriver): number {
    if (d.acc.length !== d.pts.length) this.measure(d);
    let i = 1;
    while (i < d.acc.length - 1 && d.acc[i]! <= d.s) i++;
    return i;
  }

  private drive(d: TrafficDriver, dt: number): void {
    const g = this.game;
    const car = d.car;
    car.prevPos = { ...car.pos };
    car.prevYaw = car.yaw;
    d.flee = Math.max(0, d.flee - dt);
    d.honkCooldown = Math.max(0, d.honkCooldown - dt);
    this.extend(d);
    const cruise = d.flee > 0 ? 16 : d.cruise;
    let target = cruise;

    // Something in the lane ahead: another car, or someone standing in the road.
    const f = forward(car.yaw);
    const rt = rightOfYaw(car.yaw);
    const look = 7 + Math.max(0, car.speed) * 1.6;
    let gap = Infinity;
    let personAhead = false;
    const consider = (x: number, z: number, width: number, person: boolean) => {
      const dx = x - car.pos.x;
      const dz = z - car.pos.z;
      const ahead = dx * f.x + dz * f.z;
      if (ahead <= 0 || ahead > look) return;
      if (Math.abs(dx * rt.x + dz * rt.z) > width) return;
      if (ahead < gap) {
        gap = ahead;
        personAhead = person;
      }
    };
    const half = CAR_MODELS[car.model].half.z;
    for (const v of g.vehicles.values()) if (v !== car) consider(v.pos.x, v.pos.z, 2.1, false);
    for (const p of g.peopleOnRoad()) consider(p.x, p.z, 1.6, true);
    if (gap < Infinity) {
      const room = gap - half - (personAhead ? 2.5 : 4.5);
      target = Math.min(target, Math.max(0, room * 1.4));
      if (personAhead && car.speed < 1 && d.flee <= 0) {
        d.blocked += dt;
        if (d.blocked > 1.6 && d.honkCooldown <= 0) {
          car.horn = true;
          d.honkCooldown = 3 + g.ambientRand() * 2;
          g.events.emit({ type: 'horn', at: { ...car.pos } });
        }
      }
    } else d.blocked = 0;
    if (d.honkCooldown < 2.4) car.horn = false;

    // The junction ahead: lights where the power is on, give way where it isn't.
    const stop = d.stops.find((s) => this.lengthTo(d, s.at) > d.s - 0.5);
    if (stop && d.flee <= 0) {
      const toStop = this.lengthTo(d, stop.at) - d.s;
      const light = this.roads.signal(stop.node, stop.axis, g.time);
      const stopping = Math.sqrt(Math.max(0, 2 * 4.5 * Math.max(0, toStop - 0.5)));
      if (light === 'red' || (light === 'amber' && toStop > (car.speed * car.speed) / 9 + 2)) {
        target = Math.min(target, stopping);
        d.waited = 0;
      } else if (light === null && toStop < 14) {
        // Dark junction: slow right down, stop at the line, go when the box is clear.
        const n = this.roads.nodes[stop.node]!;
        const busy = [...g.vehicles.values()].some((v) => v !== car && Math.hypot(v.pos.x - n.x, v.pos.z - n.z) < JUNCTION_HALF - 1);
        if (toStop < 1.2) d.waited += dt;
        if (d.waited < 0.7 || busy) target = Math.min(target, toStop < 1.2 ? 0 : Math.max(2.5, stopping));
      }
      if (toStop < -0.4) d.waited = 0;
    }

    // Gentle on the pedals, harder on the brakes.
    const dv = target - car.speed;
    car.speed += dv > 0 ? Math.min(dv, 3.2 * dt) : Math.max(dv, -9 * dt);
    car.braking = dv < -0.5;
    car.speed = Math.max(0, car.speed);
    d.s += car.speed * dt;

    // Place the car on its lane, facing along it.
    const i = this.index(d);
    const a = d.pts[i - 1]!;
    const b = d.pts[i]!;
    const segLen = Math.max(1e-3, d.acc[i]! - d.acc[i - 1]!);
    const t = Math.min(1, Math.max(0, (d.s - d.acc[i - 1]!) / segLen));
    const p = lerp2(a, b, t);
    const heading = Math.atan2(b.x - a.x, b.z - a.z);
    car.yaw += angleDelta(car.yaw, heading) * Math.min(1, dt * 6);
    car.steer = Math.max(-1, Math.min(1, -angleDelta(car.prevYaw, car.yaw) / Math.max(dt, 1e-3) / 1.2));
    car.pos = { x: p.x, y: g.world.ground.heightAt(p.x, p.z), z: p.z };
    g.physics.setVehiclePose(car.id, car.pos, car.yaw);
  }
}

function lerp2(a: Point2, b: Point2, t: number): Point2 {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

function bezier(a: Point2, c: Point2, b: Point2, t: number): Point2 {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, z: u * u * a.z + 2 * u * t * c.z + t * t * b.z };
}
