import { angleDelta, copy, distXZ, mulberry32, type Vec3 } from '../core/math';
import type { RectDef } from '../content/schemas';
import { SIDEWALK_HEIGHT, type WorldBox } from './levelPhysics';

/** People out on the sidewalks. They walk up and down a stretch of pavement and scatter at gunfire. */
export interface Pedestrian {
  id: string;
  outfit: string;
  pos: Vec3;
  prevPos: Vec3;
  yaw: number;
  prevYaw: number;
  speed: number;
  /** The sidewalk they keep to, and which way along it they walk (+1 or -1). */
  walk: RectDef;
  dir: 1 | -1;
  /** Offset across the sidewalk, so two people on one stretch don't overlap. */
  lane: number;
  pace: number;
  state: 'walk' | 'pause' | 'flee' | 'down';
  timer: number;
}

export const PED_OUTFITS = ['civA', 'civB', 'civC', 'civD', 'civE', 'civF'] as const;
/** Spawned out of sight in this ring around the player, and removed past DESPAWN. */
const SPAWN_MIN = 34;
const SPAWN_MAX = 70;
const DESPAWN = 90;
const MAX_PEDS = 14;
const FLEE_SPEED = 5.2;
const NEAR_PLAYER = 1.1;

export interface CrowdConditions {
  /** 0 night .. 1 day. */
  daylight: number;
  /** 0..1. */
  rain: number;
}

/** How many people are about: busy by day, a few at night, fewer still in a downpour. */
export function crowdTarget(c: CrowdConditions): number {
  const base = 3 + c.daylight * (MAX_PEDS - 3);
  return Math.round(base * (1 - c.rain * 0.45));
}

export class Crowd {
  peds: Pedestrian[] = [];
  private rand: () => number;
  private walks: RectDef[];
  private next = 0;

  private blockers: Blockers;

  constructor(sidewalks: RectDef[], boxes: WorldBox[], seed = 77) {
    this.rand = mulberry32(seed);
    this.blockers = new Blockers(boxes);
    // Only stretches long enough to walk along.
    this.walks = sidewalks.filter((r) => Math.max(r.x1 - r.x0, r.z1 - r.z0) >= 14);
  }

  update(dt: number, player: Vec3, c: CrowdConditions): void {
    for (const p of this.peds) {
      p.prevPos = copy(p.pos);
      p.prevYaw = p.yaw;
    }
    this.peds = this.peds.filter((p) => distXZ(p.pos, player) < DESPAWN);
    const want = crowdTarget(c);
    // Add at most one a step so arrivals spread out.
    if (this.peds.length < want) this.spawn(player);
    for (const p of this.peds) this.step(p, dt, player);
  }

  /** Gunfire: everyone within earshot runs away from it. */
  scare(at: Vec3, radius: number): void {
    for (const p of this.peds) {
      if (p.state === 'down' || distXZ(p.pos, at) > radius) continue;
      const along = alongX(p.walk) ? p.pos.x - at.x : p.pos.z - at.z;
      p.dir = along >= 0 ? 1 : -1;
      p.state = 'flee';
      p.timer = 6 + this.rand() * 3;
    }
  }

  /**
   * Someone who wasn't on a sidewalk a moment ago, like a driver pulled out of their car. They
   * take the nearest stretch of pavement and, if `flee`, run.
   */
  addBystander(at: Vec3, flee: boolean): Pedestrian | null {
    let best: RectDef | null = null;
    let bestD = 30;
    for (const r of this.walks) {
      const cx = Math.max(r.x0 + 0.6, Math.min(r.x1 - 0.6, at.x));
      const cz = Math.max(r.z0 + 0.6, Math.min(r.z1 - 0.6, at.z));
      const d = Math.hypot(cx - at.x, cz - at.z);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    if (!best) return null;
    const ax = alongX(best);
    const mid = ax ? (best.z0 + best.z1) / 2 : (best.x0 + best.x1) / 2;
    const dir: 1 | -1 = this.rand() < 0.5 ? 1 : -1;
    const pos = copy(at);
    const ped: Pedestrian = {
      id: `ped-${this.next++}`,
      outfit: PED_OUTFITS[Math.floor(this.rand() * PED_OUTFITS.length)]!,
      pos,
      prevPos: copy(pos),
      yaw: 0,
      prevYaw: 0,
      speed: 0,
      walk: best,
      dir,
      lane: Math.max(-1, Math.min(1, (ax ? at.z : at.x) - mid)),
      pace: 1.3,
      state: flee ? 'flee' : 'walk',
      timer: 9,
    };
    this.peds.push(ped);
    return ped;
  }

  /** Hit by a car: down on the ground for a while, then gone when nobody is looking. */
  knockDown(p: Pedestrian, fromYaw: number): void {
    p.state = 'down';
    p.timer = 40;
    p.speed = 0;
    p.yaw = fromYaw + Math.PI;
    p.pos.x += Math.sin(fromYaw) * 1.4;
    p.pos.z += Math.cos(fromYaw) * 1.4;
  }

  private spawn(player: Vec3): void {
    for (let tries = 0; tries < 12; tries++) {
      const r = this.walks[Math.floor(this.rand() * this.walks.length)];
      if (!r) return;
      const x = r.x0 + this.rand() * (r.x1 - r.x0);
      const z = r.z0 + this.rand() * (r.z1 - r.z0);
      const d = Math.hypot(x - player.x, z - player.z);
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue;
      const ax = alongX(r);
      const width = ax ? r.z1 - r.z0 : r.x1 - r.x0;
      const lane = (this.rand() - 0.5) * Math.max(0, width - 1.2);
      const mid = ax ? (r.z0 + r.z1) / 2 : (r.x0 + r.x1) / 2;
      const pos = ax ? { x, y: SIDEWALK_HEIGHT, z: mid + lane } : { x: mid + lane, y: SIDEWALK_HEIGHT, z };
      if (this.blockers.hit(pos.x, pos.z)) continue;
      const dir: 1 | -1 = this.rand() < 0.5 ? 1 : -1;
      const yaw = ax ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI;
      this.peds.push({
        id: `ped-${this.next++}`,
        outfit: PED_OUTFITS[Math.floor(this.rand() * PED_OUTFITS.length)]!,
        pos,
        prevPos: copy(pos),
        yaw,
        prevYaw: yaw,
        speed: 0,
        walk: r,
        dir,
        lane,
        pace: 1.1 + this.rand() * 0.45,
        state: 'walk',
        timer: 4 + this.rand() * 10,
      });
      return;
    }
  }

  private step(p: Pedestrian, dt: number, player: Vec3): void {
    const ax = alongX(p.walk);
    p.timer -= dt;
    if (p.state === 'down') {
      p.speed = 0;
      return;
    }
    if (p.state === 'pause') {
      p.speed = 0;
      if (p.timer <= 0) {
        p.state = 'walk';
        p.timer = 6 + this.rand() * 12;
      }
      return;
    }
    if (p.state === 'flee' && p.timer <= 0) p.state = 'walk';
    if (p.state === 'walk' && p.timer <= 0) {
      // Stop for a moment now and then, sometimes turning back.
      p.state = 'pause';
      p.timer = 1 + this.rand() * 3;
      if (this.rand() < 0.35) p.dir = p.dir > 0 ? -1 : 1;
      return;
    }
    let speed = p.state === 'flee' ? FLEE_SPEED : p.pace;
    // Step round the player instead of walking through them.
    const dPlayer = distXZ(p.pos, player);
    let side = 0;
    if (dPlayer < NEAR_PLAYER * 2.2) {
      const ahead = ax ? (player.x - p.pos.x) * p.dir : (player.z - p.pos.z) * p.dir;
      if (ahead > 0) {
        const across = ax ? p.pos.z - player.z : p.pos.x - player.x;
        side = (across >= 0 ? 1 : -1) * 1.2;
        if (dPlayer < NEAR_PLAYER) speed *= 0.3;
      }
    }
    const lo = ax ? p.walk.x0 + 0.5 : p.walk.z0 + 0.5;
    const hi = ax ? p.walk.x1 - 0.5 : p.walk.z1 - 0.5;
    const along = (ax ? p.pos.x : p.pos.z) + p.dir * speed * dt;
    if (along <= lo || along >= hi) {
      // End of the stretch: turn round.
      p.dir = p.dir > 0 ? -1 : 1;
      p.speed = 0;
      return;
    }
    const mid = ax ? (p.walk.z0 + p.walk.z1) / 2 : (p.walk.x0 + p.walk.x1) / 2;
    const half = (ax ? p.walk.z1 - p.walk.z0 : p.walk.x1 - p.walk.x0) / 2 - 0.4;
    const crossTarget = Math.max(mid - half, Math.min(mid + half, mid + p.lane + side));
    const cur = ax ? p.pos.z : p.pos.x;
    const cross = cur + (crossTarget - cur) * Math.min(1, dt * 2);
    const before = copy(p.pos);
    const nx = ax ? along : cross;
    const nz = ax ? cross : along;
    if (this.blockers.hit(nx, nz)) {
      // A lamp post, bin or stoop in the way: step to whichever side is clear, or turn back.
      const free = [0.9, -0.9, 1.6, -1.6].find((o) => {
        const c = cur + o;
        if (c < mid - half || c > mid + half) return false;
        return !this.blockers.hit(ax ? along : c, ax ? c : along);
      });
      if (free === undefined) {
        p.dir = p.dir > 0 ? -1 : 1;
        p.speed = 0;
        return;
      }
      p.lane = cur + free - mid;
      if (ax) p.pos.z += Math.sign(free) * Math.min(Math.abs(free), speed * dt * 1.5);
      else p.pos.x += Math.sign(free) * Math.min(Math.abs(free), speed * dt * 1.5);
    } else {
      p.pos.x = nx;
      p.pos.z = nz;
    }
    const dx = p.pos.x - before.x;
    const dz = p.pos.z - before.z;
    p.speed = Math.hypot(dx, dz) / dt;
    if (p.speed > 0.05) p.yaw += angleDelta(p.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
  }
}

function alongX(r: RectDef): boolean {
  return r.x1 - r.x0 >= r.z1 - r.z0;
}

/** Solid things at walking height, widened by a body's radius, looked up through a coarse grid. */
class Blockers {
  private cells = new Map<number, WorldBox[]>();
  private static readonly CELL = 8;
  private static readonly R = 0.35;

  constructor(boxes: WorldBox[]) {
    const C = Blockers.CELL;
    for (const b of boxes) {
      if (b.center.y - b.half.y > 1.5 || b.center.y + b.half.y < 0.3) continue;
      const reach = Math.hypot(b.half.x, b.half.z) + Blockers.R;
      for (let cx = Math.floor((b.center.x - reach) / C); cx <= Math.floor((b.center.x + reach) / C); cx++) {
        for (let cz = Math.floor((b.center.z - reach) / C); cz <= Math.floor((b.center.z + reach) / C); cz++) {
          const k = (cx + 1024) * 2048 + (cz + 1024);
          const list = this.cells.get(k) ?? [];
          list.push(b);
          this.cells.set(k, list);
        }
      }
    }
  }

  hit(x: number, z: number): boolean {
    const C = Blockers.CELL;
    const list = this.cells.get((Math.floor(x / C) + 1024) * 2048 + (Math.floor(z / C) + 1024));
    if (!list) return false;
    const R = Blockers.R;
    for (const b of list) {
      const dx = x - b.center.x;
      const dz = z - b.center.z;
      const c = Math.cos(b.rotY);
      const s = Math.sin(b.rotY);
      // Into the box's own frame (rotation about Y).
      const lx = c * dx - s * dz;
      const lz = s * dx + c * dz;
      if (Math.abs(lx) <= b.half.x + R && Math.abs(lz) <= b.half.z + R) return true;
    }
    return false;
  }
}
