import { distXZ, type Vec3 } from '../core/math';
import { damageEnemy } from './enemies';
import type { Game } from './game';
import { PLAYER_HALF_HEIGHT, PLAYER_ID, PLAYER_RADIUS } from './game';
import type { Actions } from './types';
import { CAR_MODELS, damageVehicle, doorPoint, drive, inFootprint, settleMove, type Vehicle } from './vehicles';

/** How close the player has to be to a door to get in. */
export const ENTER_RANGE = 2.4;
/** Cars only let you out below this speed (m/s). */
const EXIT_SPEED = 3;
/** Speed above which a car knocks people down. */
const HIT_SPEED = 2.6;

export type EnterKind = 'drive' | 'steal' | 'carjack' | 'locked';

/** What getting into a car means: your own, someone's parked car, or pulling a driver out. */
export function enterKind(v: Vehicle): EnterKind {
  if (v.role === 'owned' || v.taken) return 'drive';
  if (v.driver === 'ai') return Math.abs(v.speed) < 4 && v.role === 'traffic' ? 'carjack' : 'locked';
  return 'steal';
}

/** The car the player could get into from where they stand, if any. */
export function vehicleNear(game: Game): Vehicle | null {
  const p = game.player.pos;
  let best: Vehicle | null = null;
  let bestD = ENTER_RANGE;
  for (const v of game.vehicles.values()) {
    if (v.driver === 'player' || Math.abs(v.pos.y - p.y) > 1.6) continue;
    if (enterKind(v) === 'locked') continue;
    const d = Math.min(distXZ(p, { ...doorPoint(v, -1), y: 0 }), distXZ(p, { ...doorPoint(v, 1), y: 0 }));
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

export function enterVehicle(game: Game, v: Vehicle): void {
  const p = game.player;
  const kind = enterKind(v);
  if (kind === 'locked') return;
  if (kind === 'carjack') {
    const door = doorPoint(v, -1);
    game.crowd.addBystander({ x: door.x, y: v.pos.y, z: door.z }, true);
    game.police.crime('carjack', v.pos);
  } else if (kind === 'steal') {
    game.police.crime(v.livery === 'police' ? 'carjack' : 'theft', v.pos);
  }
  if (v.role !== 'owned') v.taken = true;
  v.driver = 'player';
  v.speed = kind === 'carjack' ? 0 : v.speed;
  game.physics.removeCharacter(PLAYER_ID);
  p.vehicle = v.id;
  p.crouching = false;
  p.aiming = false;
  p.blocking = false;
  p.velX = p.velZ = p.velY = 0;
  p.pos = { ...v.pos };
  p.prevPos = { ...v.pos };
  game.events.emit({ type: 'vehicle', id: v.id, entered: true, kind });
}

/** Gets out by the driver's door, or the other one if that side is blocked. Returns false if neither is clear. */
export function exitVehicle(game: Game, force = false): boolean {
  const p = game.player;
  const v = p.vehicle ? game.vehicles.get(p.vehicle) : undefined;
  if (!v) {
    p.vehicle = null;
    return false;
  }
  if (!force && Math.abs(v.speed) > EXIT_SPEED) return false;
  let out: Vec3 | null = null;
  for (const side of [-1, 1] as const) {
    const d = doorPoint(v, side);
    const y = game.world.ground.heightAt(d.x, d.z);
    const from = { x: v.pos.x, y: v.pos.y + 1, z: v.pos.z };
    const to = { x: d.x, y: y + 1, z: d.z };
    const l = Math.hypot(to.x - from.x, to.z - from.z);
    const dir = { x: (to.x - from.x) / l, y: 0, z: (to.z - from.z) / l };
    const hit = game.physics.castRay(from, dir, l + PLAYER_RADIUS, { ignore: v.id });
    if (hit) continue;
    if ([...game.vehicles.values()].some((o) => o !== v && inFootprint(o, d, PLAYER_RADIUS))) continue;
    out = { x: d.x, y, z: d.z };
    break;
  }
  if (!out && !force) {
    game.notice('No room to get out.');
    return false;
  }
  out ??= { x: v.pos.x, y: v.pos.y + 1.6, z: v.pos.z };
  v.driver = null;
  v.horn = false;
  if (v.role === 'traffic') v.role = 'parked';
  p.vehicle = null;
  p.pos = out;
  p.prevPos = { ...out };
  p.yaw = v.yaw;
  game.physics.addCharacter(PLAYER_ID, out, PLAYER_RADIUS, PLAYER_HALF_HEIGHT);
  game.events.emit({ type: 'vehicle', id: v.id, entered: false, kind: 'drive' });
  return true;
}

/** One step behind the wheel. */
export function updateDriving(game: Game, dt: number, a: Actions): void {
  const p = game.player;
  const v = game.vehicles.get(p.vehicle!);
  if (!v) {
    p.vehicle = null;
    game.physics.addCharacter(PLAYER_ID, p.pos, PLAYER_RADIUS, PLAYER_HALF_HEIGHT);
    return;
  }
  if (a.vehiclePressed && exitVehicle(game)) return;
  v.prevPos = { ...v.pos };
  v.prevYaw = v.yaw;
  v.sinceCrash += dt;
  const grip = (1 - game.clock.weather.rain * 0.2) * (v.tyresBlown ? 0.55 : 1);
  const move = drive(v, { throttle: a.throttle, steer: a.moveX, handbrake: a.handbrake }, dt, grip);
  const res = game.physics.moveVehicle(v.id, move, v.yaw);
  const impact = settleMove(v, move, res.made, res.normal, dt);
  v.pos = { x: res.position.x, y: game.world.ground.heightAt(res.position.x, res.position.z), z: res.position.z };
  if (v.horn !== a.horn) {
    v.horn = a.horn;
    if (a.horn) game.events.emit({ type: 'horn', at: { ...v.pos } });
  }
  if (impact > 4) {
    game.events.emit({ type: 'crash', at: { ...v.pos }, speed: impact });
    // A hard crash shakes the driver up.
    if (impact > 11) game.damageCharacter(PLAYER_ID, (impact - 11) * 2.2, v.pos, { x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z }, 'crash');
    if (res.other) game.carHitCar(v, res.other, impact);
  }
  runOver(game, v, dt);
  p.pos = { ...v.pos };
  p.yaw = v.yaw;
  p.speed = Math.abs(v.speed);
  p.velX = p.velZ = p.velY = 0;
  p.grounded = true;
  p.sprinting = false;
}

/** People in the car's path go down. Each person can only be hit once a second. */
export function runOver(game: Game, car: Vehicle, dt: number): void {
  void dt;
  const speed = Math.abs(car.speed);
  if (speed < HIT_SPEED) return;
  const pad = 0.4;
  const byPlayer = car.driver === 'player';
  for (const e of game.enemies) {
    if (e.state === 'dead' || Math.abs(e.pos.y - car.pos.y) > 1.6) continue;
    if (!inFootprint(car, e.pos, pad) || !game.canHit(e.id)) continue;
    damageEnemy(game, e, speed * 7, car.pos, false);
    e.stagger = Math.max(e.stagger, 1.2);
    car.speed *= 0.8;
    game.events.emit({ type: 'impact', at: { x: e.pos.x, y: e.pos.y + 1, z: e.pos.z }, normal: { x: 0, y: 1, z: 0 }, surface: 'flesh' });
    if (byPlayer) game.hurtByPlayer(e);
  }
  for (const ped of game.crowd.peds) {
    if (ped.state === 'down' || !inFootprint(car, ped.pos, pad) || !game.canHit(ped.id)) continue;
    game.crowd.knockDown(ped, car.yaw);
    car.speed *= 0.85;
    game.events.emit({ type: 'impact', at: { x: ped.pos.x, y: ped.pos.y + 1, z: ped.pos.z }, normal: { x: 0, y: 1, z: 0 }, surface: 'flesh' });
    if (byPlayer) game.police.crime('hitPedestrian', ped.pos);
    game.crowd.scare(ped.pos, 25);
  }
  const p = game.player;
  if (!byPlayer && !p.vehicle && p.alive && Math.abs(p.pos.y - car.pos.y) < 1.6 && inFootprint(car, p.pos, pad) && game.canHit(PLAYER_ID)) {
    game.damageCharacter(PLAYER_ID, speed * 3.5, car.pos, { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z }, car.id);
    car.speed *= 0.6;
  }
}

/** Damage a car passes on to the driver when shot through the bodywork. */
export function shotThroughCar(v: Vehicle, damage: number): number {
  damageVehicle(v, damage * 0.35 * CAR_MODELS[v.model].fragility);
  return v.driver === 'player' ? damage * 0.3 : 0;
}
