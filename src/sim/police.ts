import { angleDelta, clamp, distXZ, norm, sub, type Vec3 } from '../core/math';
import { districtAt } from '../content/district';
import { createEnemy } from './enemies';
import type { Game } from './game';
import { PLAYER_ID } from './game';
import { JUNCTION_HALF, type Point2, type RoadGraph } from './roads';
import { drive, forward, makeVehicle, rightOfYaw, settleMove, type Vehicle } from './vehicles';

/**
 * Calder PD. A crime only counts if someone sees it: an officer, a driver, or someone on the
 * sidewalk, who then takes a few seconds to get to a phone (longer in the blacked-out streets).
 * Wanted levels follow the design doc: 1 sends one patrol car and ends once you're out of the
 * search circle for a while; 2 sends two or three cars that chase and stops once you break line
 * of sight long enough; 3 adds roadblocks and spike strips and only ends in the metro or the
 * safe-house garage, unseen. Level 4 belongs to Chapter 3.
 */

export type CrimeKind =
  | 'theft'
  | 'carjack'
  | 'gunfire'
  | 'hitPedestrian'
  | 'assaultOfficer'
  | 'killOfficer';

const CRIME_LEVEL: Record<CrimeKind, number> = {
  theft: 1,
  carjack: 2,
  gunfire: 2,
  hitPedestrian: 2,
  assaultOfficer: 2,
  killOfficer: 3,
};

export const CRIME_TEXT: Record<CrimeKind, string> = {
  theft: 'car theft',
  carjack: 'carjacking',
  gunfire: 'shots fired',
  hitPedestrian: 'hit and run',
  assaultOfficer: 'assaulting an officer',
  killOfficer: 'officer down',
};

/** Search circle radius and how long you must stay unseen outside it, per level. */
const SEARCH = [
  { radius: 0, calm: 0 },
  { radius: 70, calm: 20 },
  { radius: 120, calm: 35 },
  { radius: 160, calm: Infinity },
];
const UNITS = [0, 1, 3, 4];
const WITNESS_RANGE = 30;
const OFFICER_SIGHT = 45;

interface Report {
  kind: CrimeKind;
  at: Vec3;
  timer: number;
  /** Ped id of the caller; the call is lost if they are run down first. */
  caller: string | null;
}

export interface PoliceUnit {
  car: Vehicle;
  /** Officer enemy ids while they are out of the car. */
  officers: string[];
  mode: 'chase' | 'deployed' | 'roadblock' | 'leave';
  route: Point2[];
  routeTimer: number;
  stuck: number;
  reverse: number;
  deployTimer: number;
}

export interface SpikeStrip {
  id: string;
  x: number;
  z: number;
  /** Strip runs across the road along this direction. */
  yaw: number;
  half: number;
}

export class Police {
  level = 0;
  lastSeen: Vec3 | null = null;
  /** Seconds since any officer or police car saw the player. */
  unseen = 0;
  units: PoliceUnit[] = [];
  spikes: SpikeStrip[] = [];
  reports: Report[] = [];
  private dispatch = 0;
  private roadblockTimer = 0;
  private next = 0;
  private seeTimer = 0;
  /** Whether the police can see the player right now (for the HUD's flashing stars). */
  seen = false;

  constructor(private readonly game: Game, private readonly roads: RoadGraph) {}

  /** Search circle for the map: where they last saw you and how far they're looking. */
  searchArea(): { x: number; z: number; r: number } | null {
    if (!this.level || !this.lastSeen || this.seen) return null;
    return { x: this.lastSeen.x, z: this.lastSeen.z, r: SEARCH[this.level]!.radius };
  }

  /** Something illegal just happened at `at`. Officers who see it act at once; anyone else phones it in. */
  crime(kind: CrimeKind, at: Vec3): void {
    const g = this.game;
    if (this.officerSees(at)) {
      this.raise(kind, at, true);
      return;
    }
    const caller = g.witnessFor(at, WITNESS_RANGE);
    if (!caller) return;
    if (this.reports.some((r) => r.kind === kind && distXZ(r.at, at) < 20)) return;
    const dark = !districtAt(at.x, at.z).powered;
    this.reports.push({ kind, at: { ...at }, timer: dark ? 9 : 5, caller: caller.ped });
    if (caller.ped || caller.driver) g.events.emit({ type: 'witness', at: { ...caller.at }, kind });
  }

  private raise(kind: CrimeKind, at: Vec3, seen: boolean): void {
    const g = this.game;
    const before = this.level;
    this.level = Math.max(this.level, CRIME_LEVEL[kind]);
    // Keeping a fight going with the police makes it worse.
    if (kind === 'assaultOfficer' && before === 2) this.heat += 1;
    if (this.heat >= 3) this.level = 3;
    this.lastSeen = seen ? { ...g.player.pos } : { ...at };
    this.unseen = seen ? 0 : this.unseen;
    if (this.level > before) {
      if (before === 0) this.dispatch = districtAt(at.x, at.z).powered ? 5 : 13;
      g.events.emit({ type: 'wanted', level: this.level, crime: CRIME_TEXT[kind] });
    }
  }

  private heat = 0;

  /** Clears the wanted level, as when the player dies or loads a save. */
  reset(): void {
    for (const u of [...this.units]) this.removeUnit(u);
    this.spikes = [];
    this.reports = [];
    this.level = 0;
    this.heat = 0;
    this.lastSeen = null;
    this.unseen = 0;
  }

  update(dt: number): void {
    const g = this.game;
    for (const r of [...this.reports]) {
      r.timer -= dt;
      const stillThere = !r.caller || g.crowd.peds.some((p) => p.id === r.caller && p.state !== 'down');
      if (!stillThere) this.reports.splice(this.reports.indexOf(r), 1);
      else if (r.timer <= 0) {
        this.reports.splice(this.reports.indexOf(r), 1);
        this.raise(r.kind, r.at, false);
      }
    }
    this.seeTimer -= dt;
    if (this.seeTimer <= 0) {
      this.seeTimer = 0.25;
      this.seen = this.level > 0 && this.officerSees(g.player.pos, true);
    }
    if (this.level > 0) {
      if (this.seen) {
        this.lastSeen = { ...g.player.pos };
        this.unseen = 0;
      } else this.unseen += dt;
      this.tryLose();
    }
    if (this.level > 0) this.dispatchUnits(dt);
    for (const u of [...this.units]) this.updateUnit(u, dt);
    this.checkSpikes();
  }

  private tryLose(): void {
    const g = this.game;
    const p = g.player.pos;
    const s = SEARCH[this.level]!;
    const inHiding = p.y < -20 || g.isInZone('garage');
    const outside = !this.lastSeen || distXZ(p, this.lastSeen) > s.radius;
    if ((inHiding && this.unseen > 6) || (outside && this.unseen > s.calm)) {
      this.level = 0;
      this.heat = 0;
      this.lastSeen = null;
      this.reports = [];
      for (const u of this.units) this.sendAway(u);
      this.spikes = [];
      g.events.emit({ type: 'wanted', level: 0, crime: '' });
    }
  }

  /** Whether an officer on foot or in a car can see the point (eye to chest, nothing in the way). */
  officerSees(at: Vec3, player = false): boolean {
    const g = this.game;
    const target = { x: at.x, y: at.y + 1.2, z: at.z };
    const dark = player && g.lightAt(at) < 0.35;
    const range = OFFICER_SIGHT * (dark ? 0.6 : 1);
    const eyes: { pos: Vec3; ignore?: string }[] = [];
    for (const e of g.enemies) if (e.group === 'police' && e.state !== 'dead') eyes.push({ pos: { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, ignore: e.id });
    for (const u of this.units) if (!u.officers.length) eyes.push({ pos: { x: u.car.pos.x, y: u.car.pos.y + 1.95, z: u.car.pos.z } });
    for (const eye of eyes) {
      const d = distXZ(eye.pos, target);
      if (d > range) continue;
      const dir = norm(sub(target, eye.pos));
      const l = Math.hypot(target.x - eye.pos.x, target.y - eye.pos.y, target.z - eye.pos.z);
      const hit = g.physics.castRay(eye.pos, dir, l + 0.3, { ignore: eye.ignore });
      if (!hit) return true;
      if (player && (hit.owner === PLAYER_ID || (g.player.vehicle && hit.owner === g.player.vehicle))) return true;
      if (!player && hit.distance > l - 1) return true;
    }
    return false;
  }

  // ---- units ------------------------------------------------------------

  private dispatchUnits(dt: number): void {
    this.dispatch -= dt;
    const chasing = this.units.filter((u) => u.mode !== 'leave' && u.mode !== 'roadblock').length;
    if (this.dispatch <= 0 && chasing < UNITS[this.level]!) {
      this.dispatch = 7;
      this.spawnUnit();
    }
    if (this.level >= 3) {
      this.roadblockTimer -= dt;
      if (this.roadblockTimer <= 0) {
        this.roadblockTimer = 25;
        this.roadblock();
      }
    }
  }

  private spawnUnit(): void {
    const g = this.game;
    const p = g.player.pos;
    if (p.y < -20 || !this.roads.edges.length) return;
    const look = forward(g.player.aimYaw);
    for (let tries = 0; tries < 14; tries++) {
      const e = this.roads.edges[Math.floor(g.ambientRand() * this.roads.edges.length)]!;
      const a = this.roads.nodes[e.a]!;
      const b = this.roads.nodes[e.b]!;
      const t = 0.2 + g.ambientRand() * 0.6;
      const at = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      const d = Math.hypot(at.x - p.x, at.z - p.z);
      if (d < 80 || d > 170) continue;
      if (((at.x - p.x) * look.x + (at.z - p.z) * look.z) / d > 0.6 && d < 120) continue;
      if ([...g.vehicles.values()].some((v) => distXZ(v.pos, { x: at.x, y: 0, z: at.z }) < 10)) continue;
      // Face whichever way along the road leads toward the player.
      const toA = Math.hypot(a.x - p.x, a.z - p.z);
      const toB = Math.hypot(b.x - p.x, b.z - p.z);
      const end = toA < toB ? a : b;
      const yaw = Math.atan2(end.x - at.x, end.z - at.z);
      const car = makeVehicle(`police-${this.next++}`, 'sedan', { x: at.x, y: 0, z: at.z }, yaw, {
        livery: 'police',
        color: '#e8e6df',
        role: 'police',
        driver: 'ai',
        siren: true,
      });
      g.addVehicle(car);
      this.units.push({ car, officers: [], mode: 'chase', route: [], routeTimer: 0, stuck: 0, reverse: 0, deployTimer: 0 });
      return;
    }
  }

  /** Two cruisers across a junction ahead of the player, officers behind them and a strip on the way in. */
  private roadblock(): void {
    const g = this.game;
    const p = g.player.pos;
    if (p.y < -20 || this.units.filter((u) => u.mode === 'roadblock').length >= 2) return;
    const heading = g.player.vehicle ? forward(g.vehicles.get(g.player.vehicle)!.yaw) : forward(g.player.yaw);
    let best = -1;
    let bestScore = -Infinity;
    this.roads.nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d < 60 || d > 170) return;
      if (this.units.some((u) => u.mode === 'roadblock' && Math.hypot(u.car.pos.x - n.x, u.car.pos.z - n.z) < 20)) return;
      const ahead = ((n.x - p.x) * heading.x + (n.z - p.z) * heading.z) / d;
      const score = ahead * 2 - d / 100;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best < 0) return;
    const n = this.roads.nodes[best]!;
    // The arm facing the player gets the strip.
    const fromX = Math.abs(p.x - n.x) > Math.abs(p.z - n.z);
    const sx = Math.sign(p.x - n.x) || 1;
    const sz = Math.sign(p.z - n.z) || 1;
    const armYaw = fromX ? 0 : Math.PI / 2;
    for (const off of [-2.6, 2.6]) {
      const pos = fromX ? { x: n.x + sx * 3, y: 0, z: n.z + off } : { x: n.x + off, y: 0, z: n.z + sz * 3 };
      const car = makeVehicle(`police-${this.next++}`, 'sedan', pos, armYaw + (off > 0 ? 0.35 : -0.35), {
        livery: 'police',
        color: '#e8e6df',
        role: 'police',
        driver: null,
        siren: true,
      });
      g.addVehicle(car);
      const u: PoliceUnit = { car, officers: [], mode: 'roadblock', route: [], routeTimer: 0, stuck: 0, reverse: 0, deployTimer: 0 };
      this.units.push(u);
      this.deploy(u, false);
    }
    const stripAt = fromX ? { x: n.x + sx * (JUNCTION_HALF + 6), z: n.z } : { x: n.x, z: n.z + sz * (JUNCTION_HALF + 6) };
    this.spikes.push({ id: `spikes-${this.next++}`, x: stripAt.x, z: stripAt.z, yaw: fromX ? Math.PI / 2 : 0, half: 4.6 });
  }

  private deploy(u: PoliceUnit, alerted: boolean): void {
    const g = this.game;
    const r = rightOfYaw(u.car.yaw);
    const f = forward(u.car.yaw);
    const sides = [-1, 1];
    u.officers = [];
    for (let i = 0; i < 2; i++) {
      const side = sides[i]!;
      const pos = { x: u.car.pos.x + r.x * side * 1.7 + f.x * (i ? -0.8 : 0.4), y: 0, z: u.car.pos.z + r.z * side * 1.7 + f.z * (i ? -0.8 : 0.4) };
      pos.y = g.world.ground.heightAt(pos.x, pos.z);
      const id = `${u.car.id}-officer${i}`;
      if (g.enemies.some((e) => e.id === id)) continue;
      const e = createEnemy(g, {
        id,
        group: 'police',
        pos,
        role: i ? 'flanker' : 'anchor',
        outfit: i ? 'copB' : 'copA',
        weapon: this.level <= 1 ? 'nightstick_npc' : 'revolver_npc',
        patrol: [],
      });
      if (alerted) {
        e.state = 'combat';
        e.lastKnown = { ...g.player.pos };
        e.reactTimer = 0.8 + g.ambientRand() * 0.6;
      }
      g.enemies.push(e);
      u.officers.push(id);
    }
    u.mode = u.mode === 'roadblock' ? 'roadblock' : 'deployed';
    u.car.speed = 0;
    u.car.driver = null;
  }

  /** Officers back in the car, which drives on. Bodies stay where they fell. */
  private recall(u: PoliceUnit): void {
    const g = this.game;
    for (const id of u.officers) {
      const e = g.enemies.find((x) => x.id === id);
      if (!e || e.state === 'dead') continue;
      g.physics.removeCharacter(id);
      g.enemies.splice(g.enemies.indexOf(e), 1);
    }
    u.officers = [];
    u.car.driver = 'ai';
    u.mode = 'chase';
  }

  private sendAway(u: PoliceUnit): void {
    if (u.officers.length) this.recall(u);
    u.mode = 'leave';
    u.car.siren = false;
  }

  private removeUnit(u: PoliceUnit): void {
    const g = this.game;
    for (const id of u.officers) {
      const e = g.enemies.find((x) => x.id === id);
      if (!e) continue;
      if (e.state !== 'dead') g.physics.removeCharacter(id);
      g.enemies.splice(g.enemies.indexOf(e), 1);
    }
    this.units.splice(this.units.indexOf(u), 1);
    if (g.player.vehicle !== u.car.id) g.removeVehicle(u.car.id);
  }

  private updateUnit(u: PoliceUnit, dt: number): void {
    const g = this.game;
    const car = u.car;
    const p = g.player;
    // The player took the cruiser.
    if (p.vehicle === car.id) {
      this.units.splice(this.units.indexOf(u), 1);
      return;
    }
    const far = distXZ(car.pos, p.pos) > 230;
    if ((u.mode === 'leave' || this.level === 0) && far && !g.isWatched(car.pos)) {
      this.removeUnit(u);
      return;
    }
    if (u.mode === 'roadblock') {
      if (this.level === 0 || (far && !g.isWatched(car.pos))) this.removeUnit(u);
      return;
    }
    const officersLeft = u.officers.filter((id) => g.enemies.some((e) => e.id === id && e.state !== 'dead'));
    if (u.mode === 'deployed') {
      // Get back in and follow when the player drives off.
      const gone = distXZ(p.pos, car.pos) > 55 && !!p.vehicle;
      if (!officersLeft.length && u.officers.length) {
        u.mode = 'leave';
        return;
      }
      if (gone && officersLeft.every((id) => distXZ(g.enemies.find((e) => e.id === id)!.pos, car.pos) < 40)) this.recall(u);
      return;
    }
    if (car.health <= 0) {
      if (u.mode !== 'leave') this.deploy(u, true);
      u.mode = 'leave';
      return;
    }
    // Drive: along the road graph when far, straight at the player when close.
    const target = u.mode === 'leave' ? this.awayPoint(car) : this.seen || !this.lastSeen ? p.pos : this.lastSeen;
    const d = distXZ(car.pos, target);
    u.routeTimer -= dt;
    if (u.routeTimer <= 0) {
      u.routeTimer = 1.2;
      u.route = this.roads.route(car.pos, target);
    }
    let aim: Point2 = target;
    if (d > 40 || !this.roads.onRoad(target, 9)) {
      const next = u.route.find((q, i) => i > 0 && Math.hypot(q.x - car.pos.x, q.z - car.pos.z) > 9);
      if (next) aim = next;
    }
    const want = Math.atan2(aim.x - car.pos.x, aim.z - car.pos.z);
    const turn = angleDelta(car.yaw, want);
    let throttle = clamp(1 - Math.abs(turn) * 0.7, 0.25, 1);
    let steer = clamp(-turn * 2.4, -1, 1);
    const onFoot = !p.vehicle;
    if (u.mode === 'chase' && onFoot && d < 22) throttle = car.speed > 1 ? -1 : 0;
    if (u.mode === 'chase' && !onFoot && d < 14 && Math.abs(car.speed) < 1.5 && Math.abs(g.vehicles.get(p.vehicle!)?.speed ?? 0) < 1.5) {
      u.deployTimer += dt;
    } else u.deployTimer = 0;
    if (u.reverse > 0) {
      u.reverse -= dt;
      throttle = -1;
      steer = -steer;
    } else if (throttle > 0.4 && Math.abs(car.speed) < 0.8) {
      u.stuck += dt;
      if (u.stuck > 1.2) {
        u.stuck = 0;
        u.reverse = 1.1;
      }
    } else u.stuck = 0;
    if (u.mode === 'leave') throttle = Math.min(throttle, 0.6);
    car.prevPos = { ...car.pos };
    car.prevYaw = car.yaw;
    const grip = 1 - g.clock.weather.rain * 0.2;
    const move = drive(car, { throttle, steer, handbrake: false }, dt, grip);
    const res = g.physics.moveVehicle(car.id, move, car.yaw);
    const impact = settleMove(car, move, res.made, res.normal, dt);
    car.pos = { x: res.position.x, y: g.world.ground.heightAt(res.position.x, res.position.z), z: res.position.z };
    if (impact > 4) g.events.emit({ type: 'crash', at: { ...car.pos }, speed: impact });
    if (res.other && res.other === p.vehicle && impact > 3) g.hitPlayerCar(impact * 0.5);
    g.runOver(car, dt);
    if (u.mode === 'chase' && ((onFoot && d < 24 && Math.abs(car.speed) < 1) || u.deployTimer > 2)) this.deploy(u, true);
  }

  private awayPoint(car: Vehicle): Vec3 {
    const p = this.game.player.pos;
    const dx = car.pos.x - p.x;
    const dz = car.pos.z - p.z;
    const l = Math.hypot(dx, dz) || 1;
    return { x: car.pos.x + (dx / l) * 200, y: 0, z: car.pos.z + (dz / l) * 200 };
  }

  private checkSpikes(): void {
    const g = this.game;
    if (!this.spikes.length) return;
    for (const v of g.vehicles.values()) {
      if (v.livery === 'police' || v.tyresBlown || Math.abs(v.speed) < 1) continue;
      for (const s of this.spikes) {
        const dx = v.pos.x - s.x;
        const dz = v.pos.z - s.z;
        const along = { x: Math.sin(s.yaw + Math.PI / 2), z: Math.cos(s.yaw + Math.PI / 2) };
        const across = Math.abs(dx * along.x + dz * along.z);
        const lengthwise = Math.abs(dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw));
        if (across < s.half && lengthwise < 2) {
          v.tyresBlown = true;
          g.events.emit({ type: 'spikes', at: { ...v.pos } });
        }
      }
    }
  }
}
