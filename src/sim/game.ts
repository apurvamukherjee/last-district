import { Crowd } from './pedestrians';
import { EventQueue } from '../core/events';
import {
  angleDelta,
  clamp,
  copy,
  dirFromYawPitch,
  dist,
  distXZ,
  jitterDir,
  mulberry32,
  norm,
  sub,
  type Vec3,
} from '../core/math';
import type { LevelDef, MissionAction, MissionDef } from '../content/schemas';
import { singleMission, type CampaignDef } from '../content/chapter1';
import { weapon } from '../content/weapons';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { buildCoverPoints, type CoverPoint } from './cover';
import { createEnemy, damageEnemy, updateEnemy } from './enemies';
import { buildPhysics } from './levelPhysics';
import { lightLevel } from './lighting';
import { MissionRunner, type MissionHost } from './mission';
import { NavGraph } from './nav';
import type { GameWorld } from './world';
import { WorldClock } from './clock';
import { SHOPS } from '../content/items';
import {
  addItem,
  HUNGER_RATE,
  removeItem,
  THIRST_RATE,
  bestToUse,
  buy,
  LOOT_REFILL_MINUTES,
  opensWound,
  rollLoot,
  sell,
  shopOpen,
  tickNeeds,
  useItem,
  type TradeResult,
} from './inventory';
import {
  JUMP_COST,
  MAX_HEALTH,
  MAX_STAMINA,
  MEDKIT_HEAL,
  MEDKIT_TIME,
  applyDamage,
  falloff,
  hitZoneMultiplier,
  spendStamina,
  tickStamina,
} from './survival';
import type { Actions, Enemy, GameStatus, InteractKind, PlayerState, SavedVehicle, Snapshot, Stats } from './types';
import { RoadGraph, type Point2 } from './roads';
import { Traffic } from './traffic';
import { Police } from './police';
import { enterKind, enterVehicle, runOver, shotThroughCar, updateDriving, vehicleNear } from './driving';
import { CAR_MODELS, damageVehicle, makeVehicle, type CarModelId, type Livery, type Vehicle } from './vehicles';
import { Layer } from '../physics/PhysicsWorld';
import { UNDERGROUND_Y } from '../content/metro';

export const PLAYER_ID = 'player';
export const PLAYER_RADIUS = 0.32;
export const PLAYER_HALF_HEIGHT = 0.55;
export const PLAYER_CROUCH_HALF_HEIGHT = 0.26;
const GRAVITY = 22;
const JUMP_SPEED = 6.4;
const SPEED = { crouch: 1.9, aim: 2.3, jog: 4.3, sprint: 6.8 };
const DODGE = { time: 0.36, speed: 8.4, cost: 18, safe: 0.28 };
/** Stamina a blocked swing costs; at zero the guard breaks. */
const BLOCK_COST = 16;
const ACCEL = 18;
const PICKUP_RADIUS = 1.4;
/** Seconds to search a container. */
const SEARCH_TIME = 1.1;
/** Health a night's sleep gives back. */
const SLEEP_HEAL = 40;

type Shown = { showIf?: string; hideIf?: string };

/** What the player has on them at the start of the story. */
const START_PACK = { items: { water: 1, candy: 1 }, cash: 14, hunger: 72, thirst: 64 };

export interface GameOptions {
  seed?: number;
  /** Scales enemy accuracy and damage; 1 is normal. */
  difficulty?: number;
  /** Called when a checkpoint snapshot is taken, so it can be written to storage. */
  onCheckpoint?: (s: Snapshot) => void;
}

/** Point the third-person camera orbits and aims from: above and to the right of the player. */
export function shoulderPivot(p: Pick<PlayerState, 'pos' | 'aimYaw' | 'crouching' | 'aiming'>, shoulder = 1): Vec3 {
  const right = { x: -Math.cos(p.aimYaw), z: Math.sin(p.aimYaw) };
  const side = (p.aiming ? 0.62 : 0.5) * shoulder;
  return {
    x: p.pos.x + right.x * side,
    y: p.pos.y + (p.crouching ? 1.15 : 1.62),
    z: p.pos.z + right.z * side,
  };
}

/**
 * The simulation. Owns all game state and advances at a fixed 60 Hz; rendering, audio and UI only read it.
 */
export class Game implements MissionHost {
  readonly events = new EventQueue();
  /** The main mission being played; replaced by the next one when it finishes. */
  mission: MissionRunner;
  readonly campaign: CampaignDef;
  mainIndex = 0;
  /** Side jobs under way, by job id, and the ones finished. */
  sides = new Map<string, MissionRunner>();
  sidesDone = new Set<string>();
  readonly nav: NavGraph;
  readonly cover: CoverPoint[];
  readonly rand: () => number;
  readonly difficulty: number;
  player: PlayerState;
  enemies: Enemy[] = [];
  flags = new Set<string>();
  taken = new Set<string>();
  /** Game minute (clock total) each loot spot was last searched. */
  searched = new Map<string, number>();
  stats: Stats = { shotsFired: 0, shotsHit: 0, headshots: 0, damageTaken: 0, kills: 0 };
  status: GameStatus = 'playing';
  /** The chapter is finished and the city stays open: no main mission runs. */
  roaming = false;
  time = 0;
  objective = '';
  lastCheckpoint: Snapshot | null = null;
  private onCheckpoint?: (s: Snapshot) => void;

  readonly level: LevelDef;
  readonly clock: WorldClock;
  readonly crowd: Crowd;
  /** Every car in the world by id: parked, in traffic, police, and the player's. */
  vehicles = new Map<string, Vehicle>();
  readonly roads: RoadGraph;
  readonly traffic: Traffic;
  readonly police: Police;
  /** Random numbers for traffic and police, kept apart so they don't shift story outcomes. */
  readonly ambientRand: () => number;
  /** When each character or person was last hit by a car, so one pass is one hit. */
  private carHits = new Map<string, number>();

  constructor(
    readonly world: GameWorld,
    story: CampaignDef | MissionDef,
    readonly physics: PhysicsWorld,
    opts: GameOptions = {},
  ) {
    this.rand = mulberry32(opts.seed ?? 1994);
    this.ambientRand = mulberry32((opts.seed ?? 1994) + 31);
    this.clock = new WorldClock(opts.seed ?? 1994);
    this.difficulty = opts.difficulty ?? 1;
    this.onCheckpoint = opts.onCheckpoint;
    this.level = world.level;
    const level = world.level;
    buildPhysics(world.boxes, physics);
    // Static colliders enter the query structures on the first step.
    physics.step(1 / 60);
    this.nav = NavGraph.build(level.nav, physics);
    this.cover = buildCoverPoints(level, physics);
    this.player = this.freshPlayer();
    this.crowd = new Crowd(world.ground.rects, world.boxes, (opts.seed ?? 1994) + 7);
    physics.addCharacter(PLAYER_ID, this.player.pos, PLAYER_RADIUS, PLAYER_HALF_HEIGHT);
    this.campaign = 'main' in story ? story : singleMission(story);
    this.mission = new MissionRunner(this.campaign.main[0]!, this);
    this.roads = world.segments.length > 1 ? RoadGraph.fromDistrict() : new RoadGraph();
    this.traffic = new Traffic(this, this.roads);
    this.police = new Police(this, this.roads);
    this.spawnLevelCars();
  }

  // ---- cars -------------------------------------------------------------

  /** The kerbside cars and the player's own car, as the level places them. */
  private spawnLevelCars(saved?: SavedVehicle[]): void {
    const keep = new Set(saved?.map((v) => v.id) ?? []);
    for (const c of this.level.cars) {
      if (this.vehicles.has(c.id) || keep.has(c.id)) continue;
      // With a save, the player's car is wherever the save left it.
      if (c.owned && saved) continue;
      this.addVehicle(makeVehicle(c.id, c.model, c.pos, c.yaw, { color: c.color, role: c.owned ? 'owned' : 'parked' }));
    }
    for (const v of saved ?? []) {
      if (this.vehicles.has(v.id)) continue;
      const def = this.level.cars.find((c) => c.id === v.id);
      const model = (v.model in CAR_MODELS ? v.model : 'sedan') as CarModelId;
      this.addVehicle(
        makeVehicle(v.id, model, v.pos, v.yaw, {
          color: v.color,
          livery: v.livery as Livery,
          role: def?.owned ? 'owned' : 'parked',
          health: v.health,
          taken: !def?.owned,
        }),
      );
    }
  }

  addVehicle(v: Vehicle): void {
    v.pos.y = this.world.ground.heightAt(v.pos.x, v.pos.z);
    this.vehicles.set(v.id, v);
    this.physics.addVehicle(v.id, v.pos, v.yaw, CAR_MODELS[v.model].half);
  }

  removeVehicle(id: string): void {
    if (!this.vehicles.has(id) || this.player.vehicle === id) return;
    this.vehicles.delete(id);
    this.physics.removeVehicle(id);
  }

  /** The car the player is driving. */
  playerCar(): Vehicle | null {
    return this.player.vehicle ? this.vehicles.get(this.player.vehicle) ?? null : null;
  }

  /** Whether a spot is close or in front of the camera, so nothing may pop in or out there. */
  isWatched(pos: Vec3): boolean {
    const p = this.player.pos;
    const d = distXZ(pos, p);
    if (d < 50) return true;
    const f = { x: Math.sin(this.player.aimYaw), z: Math.cos(this.player.aimYaw) };
    return d < 200 && ((pos.x - p.x) * f.x + (pos.z - p.z) * f.z) / d > 0.5;
  }

  /** People standing in the road, whom traffic stops for. */
  peopleOnRoad(): Point2[] {
    const out: Point2[] = [];
    const p = this.player;
    if (!p.vehicle && p.alive) out.push(p.pos);
    for (const e of this.enemies) if (e.state !== 'dead') out.push(e.pos);
    for (const ped of this.crowd.peds) if (ped.state === 'down' || ped.state === 'flee') out.push(ped.pos);
    return out;
  }

  /** Someone who could see a spot and phone it in: a person on the sidewalk or a driver. */
  witnessFor(at: Vec3, range: number): { ped: string | null; driver: boolean; at: Vec3 } | null {
    const target = { x: at.x, y: at.y + 1.1, z: at.z };
    const sees = (eye: Vec3) => {
      const dx = target.x - eye.x;
      const dy = target.y - eye.y;
      const dz = target.z - eye.z;
      const l = Math.hypot(dx, dy, dz);
      if (l < 0.5) return true;
      return !this.physics.castRay(eye, { x: dx / l, y: dy / l, z: dz / l }, l - 0.3, { layers: Layer.World });
    };
    const dark = this.lightAt(at) < 0.35;
    const r = range * (dark ? 0.6 : 1);
    for (const ped of this.crowd.peds) {
      if (ped.state === 'down' || distXZ(ped.pos, at) > r) continue;
      if (sees({ x: ped.pos.x, y: ped.pos.y + 1.6, z: ped.pos.z })) return { ped: ped.id, driver: false, at: ped.pos };
    }
    for (const d of this.traffic.drivers) {
      if (distXZ(d.car.pos, at) > r) continue;
      if (sees({ x: d.car.pos.x, y: d.car.pos.y + 1.9, z: d.car.pos.z })) return { ped: null, driver: true, at: d.car.pos };
    }
    return null;
  }

  /** One hit per person per pass of a car. */
  canHit(id: string): boolean {
    const last = this.carHits.get(id) ?? -99;
    if (this.time - last < 1) return false;
    this.carHits.set(id, this.time);
    return true;
  }

  runOver(car: Vehicle, dt: number): void {
    runOver(this, car, dt);
  }

  /** The player hurt or killed someone; if they were police, that is a crime. */
  hurtByPlayer(e: Enemy): void {
    if (e.group !== 'police') return;
    this.police.crime(e.state === 'dead' ? 'killOfficer' : 'assaultOfficer', e.pos);
  }

  /** The player's car ran into another one at `impact` m/s. */
  carHitCar(car: Vehicle, otherId: string, impact: number): void {
    const other = this.vehicles.get(otherId);
    if (!other) return;
    damageVehicle(other, (impact - 3) * (impact - 3) * 0.5 * CAR_MODELS[other.model].fragility);
    other.sinceCrash = 0;
    if (car.driver !== 'player') return;
    if (other.livery === 'police') this.police.crime('assaultOfficer', other.pos);
    // A hard knock and the other driver gets out and runs.
    const traffic = this.traffic.drivers.find((d) => d.car === other);
    if (traffic && impact > 7) {
      other.driver = null;
      other.role = 'parked';
      other.speed = 0;
      this.crowd.addBystander({ x: other.pos.x, y: other.pos.y, z: other.pos.z }, true);
    }
  }

  /** Something rammed the player's car. */
  hitPlayerCar(amount: number): void {
    const car = this.playerCar();
    if (!car) return;
    damageVehicle(car, amount);
    car.sinceCrash = 0;
    this.events.emit({ type: 'crash', at: { ...car.pos }, speed: amount });
  }

  /** What F does here, for the HUD. */
  vehiclePrompt(): string | null {
    const car = this.playerCar();
    if (car) return Math.abs(car.speed) < 3 ? 'Get out' : null;
    if (!this.player.alive) return null;
    const v = vehicleNear(this);
    if (!v) return null;
    const name = CAR_MODELS[v.model].name;
    const kind = enterKind(v);
    return kind === 'carjack' ? `Pull the driver out of the ${name}` : kind === 'steal' ? `Break into the ${name}` : `Get in the ${name}`;
  }

  /** Cars left far behind are towed; ones in the garage stay. */
  private tidyCars(): void {
    for (const v of [...this.vehicles.values()]) {
      if (v.driver || !v.taken || v.role === 'police') continue;
      if (distXZ(v.pos, this.player.pos) > 260 && !this.inZone('garage', v.pos)) this.removeVehicle(v.id);
    }
  }

  start(): void {
    this.mission.start();
    this.events.flush();
  }

  private freshPlayer(): PlayerState {
    const s = this.level.playerStart;
    return {
      pos: copy(s),
      prevPos: copy(s),
      velX: 0,
      velZ: 0,
      velY: 0,
      yaw: this.level.playerStartYaw,
      prevYaw: this.level.playerStartYaw,
      aimYaw: this.level.playerStartYaw,
      aimPitch: -0.05,
      grounded: true,
      crouching: false,
      sprinting: false,
      aiming: false,
      speed: 0,
      health: MAX_HEALTH,
      stamina: MAX_STAMINA,
      staminaDelay: 0,
      alive: true,
      weapons: [],
      current: null,
      mag: {},
      reserve: {},
      medkits: 0,
      healLeft: 0,
      items: { ...START_PACK.items },
      cash: START_PACK.cash,
      hunger: START_PACK.hunger,
      thirst: START_PACK.thirst,
      bleeding: false,
      fireCooldown: 0,
      reloadTimer: 0,
      bloom: 0,
      sinceAttack: 99,
      swingTimer: 0,
      swingHitDone: true,
      blocking: false,
      dodgeTimer: 0,
      dodgeX: 0,
      dodgeZ: 0,
      interactTarget: null,
      interactKind: null,
      holdProgress: 0,
      stepDistance: 0,
      recoilPitch: 0,
      recoilYaw: 0,
      vehicle: null,
    };
  }

  // ---- step -------------------------------------------------------------

  step(dt: number, a: Actions): void {
    const p = this.player;
    p.prevPos = copy(p.pos);
    p.prevYaw = p.yaw;
    for (const e of this.enemies) {
      e.prevPos = copy(e.pos);
      e.prevYaw = e.yaw;
    }
    for (const v of this.vehicles.values()) {
      if (v.driver) continue;
      v.prevPos = copy(v.pos);
      v.prevYaw = v.yaw;
      v.sinceCrash += dt;
      // A car left rolling coasts to a stop.
      if (Math.abs(v.speed) > 0.05 && v.role !== 'police') v.speed *= Math.max(0, 1 - dt * 3);
    }
    if (this.status === 'playing') this.clock.step(dt);
    if (this.status === 'playing') this.updatePlayer(dt, a);
    for (const e of this.enemies) updateEnemy(this, e, dt);
    if (this.status === 'playing') {
      const underground = p.pos.y < UNDERGROUND_Y;
      if (!underground) this.crowd.update(dt, p.pos, { daylight: this.clock.daylight, rain: this.clock.weather.rain });
      this.traffic.update(dt);
      this.police.update(dt);
      if (Math.floor(this.time) !== Math.floor(this.time + dt)) {
        this.tidyCars();
        const crew = this.enemies.filter((e) => e.group === 'metro-crew');
        if (crew.length && crew.every((e) => e.state === 'dead')) this.flags.add('metroCleared');
      }
    }
    if (this.status === 'playing' && !this.roaming) this.mission.update();
    if (this.status === 'playing') for (const r of [...this.sides.values()]) r.update();
    this.refreshObjective();
    this.physics.step(dt);
    this.time += dt;
    this.events.flush();
  }

  private refreshObjective(): void {
    const t = this.mission.objectiveText();
    if (t !== this.objective && !this.mission.done) this.objective = t;
  }

  // ---- player -----------------------------------------------------------

  private updatePlayer(dt: number, a: Actions): void {
    const p = this.player;
    p.sinceAttack += dt;
    p.recoilPitch = 0;
    p.recoilYaw = 0;

    if (p.vehicle) {
      updateDriving(this, dt, a);
      this.updateHealing(dt, { ...a, healPressed: false });
      this.updateNeeds(dt, { ...a, usePressed: false });
      p.interactTarget = null;
      p.interactKind = null;
      return;
    }
    if (a.vehiclePressed && p.alive) {
      const v = vehicleNear(this);
      if (v) {
        enterVehicle(this, v);
        return;
      }
    }

    if (a.crouchPressed) {
      p.crouching = !p.crouching;
      this.physics.setCharacterHalfHeight(PLAYER_ID, p.crouching ? PLAYER_CROUCH_HALF_HEIGHT : PLAYER_HALF_HEIGHT);
    }
    const w = p.current ? weapon(p.current) : null;
    p.aiming = a.aim && !!w && w.kind === 'gun' && (p.reloadTimer <= 0 || w.perRound);
    p.blocking = a.aim && !!w && w.kind === 'melee' && p.swingTimer <= 0 && p.dodgeTimer <= 0 && p.stamina > 0;

    // Movement, relative to the camera.
    const fwd = { x: Math.sin(p.aimYaw), z: Math.cos(p.aimYaw) };
    const right = { x: -Math.cos(p.aimYaw), z: Math.sin(p.aimYaw) };
    let mx = fwd.x * a.moveZ + right.x * a.moveX;
    let mz = fwd.z * a.moveZ + right.z * a.moveX;
    const mlen = Math.hypot(mx, mz);
    if (mlen > 1) {
      mx /= mlen;
      mz /= mlen;
    }
    const moving = mlen > 0.1;
    if (p.crouching && a.sprint && moving) {
      p.crouching = false;
      this.physics.setCharacterHalfHeight(PLAYER_ID, PLAYER_HALF_HEIGHT);
    }
    p.sprinting = a.sprint && moving && a.moveZ > 0.3 && !p.aiming && !p.crouching && p.stamina > 0;
    const top = p.crouching ? SPEED.crouch : p.aiming || p.blocking ? SPEED.aim : p.sprinting ? SPEED.sprint : SPEED.jog;
    const tx = mx * top;
    const tz = mz * top;
    const k = Math.min(1, ACCEL * dt / Math.max(0.5, Math.hypot(tx - p.velX, tz - p.velZ)));
    p.velX += (tx - p.velX) * k;
    p.velZ += (tz - p.velZ) * k;
    tickStamina(p, dt, p.sprinting);

    // Dodge: a quick step in the move direction, or back from the aim when standing still.
    if (a.dodgePressed && p.dodgeTimer <= 0 && p.grounded && p.stamina >= DODGE.cost) {
      spendStamina(p, DODGE.cost);
      const dx = moving ? mx : -fwd.x;
      const dz = moving ? mz : -fwd.z;
      const l = Math.hypot(dx, dz) || 1;
      p.dodgeX = dx / l;
      p.dodgeZ = dz / l;
      p.dodgeTimer = DODGE.time;
      p.blocking = false;
      if (p.crouching) {
        p.crouching = false;
        this.physics.setCharacterHalfHeight(PLAYER_ID, PLAYER_HALF_HEIGHT);
      }
      this.events.emit({ type: 'dodge' });
    }
    if (p.dodgeTimer > 0) {
      p.dodgeTimer = Math.max(0, p.dodgeTimer - dt);
      const v = DODGE.speed * (0.4 + 0.6 * (p.dodgeTimer / DODGE.time));
      p.velX = p.dodgeX * v;
      p.velZ = p.dodgeZ * v;
      p.sprinting = false;
    }

    if (a.jumpPressed && p.grounded && !p.crouching && p.stamina >= JUMP_COST) {
      spendStamina(p, JUMP_COST);
      p.velY = JUMP_SPEED;
      p.grounded = false;
      this.events.emit({ type: 'jump' });
    }
    p.velY -= GRAVITY * dt;
    const res = this.physics.moveCharacter(PLAYER_ID, { x: p.velX * dt, y: p.velY * dt, z: p.velZ * dt });
    const moved = distXZ(res.position, p.pos);
    p.pos = res.position;
    if (res.grounded && p.velY <= 0) {
      p.velY = 0;
      p.grounded = true;
    } else p.grounded = res.grounded;
    p.speed = moved / dt;

    // Facing: toward the aim when fighting, otherwise toward travel.
    const facingAim = p.aiming || p.sinceAttack < 0.8 || p.swingTimer > 0;
    const targetYaw = facingAim ? p.aimYaw : moving ? Math.atan2(mx, mz) : p.yaw;
    p.yaw += angleDelta(p.yaw, targetYaw) * Math.min(1, dt * (facingAim ? 20 : 10));

    // Footsteps, which enemies can hear when sprinting.
    p.stepDistance += moved;
    const stride = p.sprinting ? 1.6 : p.crouching ? 0.9 : 1.25;
    if (p.grounded && p.stepDistance > stride) {
      p.stepDistance = 0;
      this.events.emit({ type: 'footstep', who: PLAYER_ID, at: copy(p.pos), loud: p.sprinting });
    }

    this.updateWeapons(dt, a);
    this.updateHealing(dt, a);
    this.updateNeeds(dt, a);
    if (!p.alive) return;
    this.updateInteraction(dt, a);
    this.updatePickups();
  }

  private updateWeapons(dt: number, a: Actions): void {
    const p = this.player;
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    if (p.weapons.length) {
      if (a.slot1Pressed) this.equipSlot(1);
      if (a.slot2Pressed) this.equipSlot(2);
      if (a.slot3Pressed) this.equipSlot(3);
      if (a.swapPressed) {
        const i = p.current ? p.weapons.indexOf(p.current) : -1;
        this.equip(p.weapons[(i + 1) % p.weapons.length]!);
      }
    }
    if (!p.current) return;
    const w = weapon(p.current);
    if (w.kind === 'melee') {
      this.updateSwing(dt, a, w.id);
      return;
    }
    p.bloom = Math.max(0, p.bloom - w.bloomRecovery * dt);
    if (p.reloadTimer > 0) {
      // A revolver or shotgun loading round by round can stop to fire what it has.
      if (w.perRound && a.firePressed && (p.mag[w.id] ?? 0) > 0) p.reloadTimer = 0;
      else {
        p.reloadTimer -= dt;
        if (p.reloadTimer <= 0) {
          const ammo = w.ammoType!;
          const need = w.magazine - (p.mag[w.id] ?? 0);
          const got = Math.min(w.perRound ? 1 : need, p.reserve[ammo] ?? 0);
          p.mag[w.id] = (p.mag[w.id] ?? 0) + got;
          p.reserve[ammo] = (p.reserve[ammo] ?? 0) - got;
          if (w.perRound && got > 0 && need > 1 && (p.reserve[ammo] ?? 0) > 0) {
            p.reloadTimer = w.reloadTime;
            this.events.emit({ type: 'reload', who: PLAYER_ID, weapon: w.id });
          }
        }
        return;
      }
    }
    const mag = p.mag[w.id] ?? 0;
    const reserve = p.reserve[w.ammoType!] ?? 0;
    if (a.reloadPressed && mag < w.magazine && reserve > 0) {
      this.startReload();
      return;
    }
    if (!(a.firePressed || (a.fire && p.aiming)) || p.fireCooldown > 0) return;
    if (mag <= 0) {
      if (a.firePressed) this.events.emit({ type: 'dryFire' });
      if (reserve > 0) this.startReload();
      return;
    }
    p.mag[w.id] = mag - 1;
    p.fireCooldown = 1 / w.rate;
    p.sinceAttack = 0;
    p.sprinting = false;
    this.firePlayerGun(w.id);
  }

  private startReload(): void {
    const p = this.player;
    const w = weapon(p.current!);
    p.reloadTimer = w.reloadTime;
    this.events.emit({ type: 'reload', who: PLAYER_ID, weapon: w.id });
  }

  private firePlayerGun(id: string): void {
    const p = this.player;
    const w = weapon(id);
    const moving = p.speed > 0.5 ? w.spreadMoving : 0;
    const spreadDeg = (p.aiming ? w.spreadAim : w.spreadHip) + moving + p.bloom + (p.crouching ? -0.2 : 0);
    p.bloom += w.bloomPerShot;
    // Aim at what is under the crosshair, then shoot from the muzzle so cover still works.
    const pivot = shoulderPivot(p);
    const aimDir = dirFromYawPitch(p.aimYaw, p.aimPitch);
    const aimHit = this.physics.castRay(pivot, aimDir, w.range, { ignore: PLAYER_ID });
    const aimPoint = aimHit
      ? aimHit.point
      : { x: pivot.x + aimDir.x * w.range, y: pivot.y + aimDir.y * w.range, z: pivot.z + aimDir.z * w.range };
    const muzzle = this.playerMuzzle();
    const aim = norm(sub(aimPoint, muzzle));
    this.stats.shotsFired++;
    let hit = false;
    for (let i = 0; i < w.pellets; i++) {
      const dir = jitterDir(aim, (Math.max(0.1, spreadDeg) * Math.PI) / 180, this.rand);
      hit = this.resolveShot(PLAYER_ID, muzzle, dir, w.id, i > 0) || hit;
    }
    if (hit) this.stats.shotsHit++;
    p.recoilPitch = w.recoilPitch * (0.8 + this.rand() * 0.4) * (p.crouching ? 0.75 : 1);
    p.recoilYaw = (this.rand() - 0.5) * 2 * w.recoilYaw;
    this.alertByNoise(muzzle, w.pellets > 1 ? 60 : 45);
    this.traffic.scare(muzzle, 60);
    // Shooting it out with a gang that is shooting back isn't what gets the police called;
    // shooting on a quiet street is.
    const gangFight = this.enemies.some((e) => e.group !== 'police' && e.state === 'combat' && distXZ(e.pos, muzzle) < 60);
    if (!gangFight) this.police.crime('gunfire', muzzle);
  }

  playerMuzzle(): Vec3 {
    const p = this.player;
    const f = { x: Math.sin(p.aimYaw), z: Math.cos(p.aimYaw) };
    const r = { x: -Math.cos(p.aimYaw), z: Math.sin(p.aimYaw) };
    return {
      x: p.pos.x + f.x * 0.55 + r.x * 0.2,
      y: p.pos.y + (p.crouching ? 1.0 : 1.42),
      z: p.pos.z + f.z * 0.55 + r.z * 0.2,
    };
  }

  /** Casts a bullet and applies damage. Returns whether it hit a character. */
  resolveShot(shooter: string, from: Vec3, dir: Vec3, weaponId: string, extraPellet = false): boolean {
    const w = weapon(weaponId);
    const hit = this.physics.castRay(from, dir, w.range, { ignore: shooter });
    const to = hit ? hit.point : { x: from.x + dir.x * w.range, y: from.y + dir.y * w.range, z: from.z + dir.z * w.range };
    let hitChar = false;
    const car = hit?.owner ? this.vehicles.get(hit.owner) : undefined;
    if (car && hit) {
      // Bodywork stops most of it; whoever is driving gets the rest.
      const passed = shotThroughCar(car, w.damage);
      if (passed > 0 && car.driver === 'player') hitChar = this.damageCharacter(PLAYER_ID, passed, from, hit.point, shooter);
      if (shooter === PLAYER_ID && car.livery === 'police') this.police.crime('assaultOfficer', car.pos);
      this.events.emit({ type: 'impact', at: hit.point, normal: hit.normal, surface: 'world' });
    } else if (hit?.owner && hit.owner !== shooter) {
      const mult = falloff(hit.distance, w.falloffStart, w.range, w.falloffMin);
      hitChar = this.damageCharacter(hit.owner, w.damage * mult, from, hit.point, shooter);
      this.events.emit({ type: 'impact', at: hit.point, normal: hit.normal, surface: 'flesh' });
    } else if (hit) {
      this.events.emit({ type: 'impact', at: hit.point, normal: hit.normal, surface: 'world' });
    }
    // One report per trigger pull; extra pellets only draw their tracer.
    this.events.emit({ type: 'shot', shooter, from, to, hit: hitChar, weapon: weaponId, pellet: extraPellet });
    if (!extraPellet) this.crowd.scare(from, 45);
    return hitChar;
  }

  /** Applies a hit to a character by id, using the hit height to pick the body zone. */
  damageCharacter(id: string, base: number, from: Vec3, at: Vec3, attacker: string): boolean {
    if (id === PLAYER_ID) {
      const p = this.player;
      if (!p.alive) return false;
      const { mult } = hitZoneMultiplier(at.y - p.pos.y, p.crouching);
      const amount = base * Math.min(mult, 1.5) * this.difficulty;
      const taken = applyDamage(p, amount);
      this.stats.damageTaken += taken;
      this.events.emit({ type: 'damage', target: PLAYER_ID, amount: taken, from, headshot: false });
      if (!p.bleeding && p.health > 0 && opensWound(taken, this.rand())) {
        p.bleeding = true;
        this.events.emit({ type: 'bleeding', on: true });
      }
      if (p.health <= 0) this.killPlayer();
      return true;
    }
    const e = this.enemies.find((x) => x.id === id);
    if (!e || e.state === 'dead') return false;
    const { mult, head } = hitZoneMultiplier(at.y - e.pos.y, e.crouching);
    if (attacker === PLAYER_ID && head) this.stats.headshots++;
    damageEnemy(this, e, base * mult, from, head);
    if (attacker === PLAYER_ID) this.hurtByPlayer(e);
    return true;
  }

  private updateSwing(dt: number, a: Actions, id: string): void {
    const p = this.player;
    const w = weapon(id);
    if (p.swingTimer > 0) {
      p.swingTimer -= dt;
      const period = 1 / w.rate;
      // The bat connects partway through the swing.
      if (!p.swingHitDone && p.swingTimer < period * 0.55) {
        p.swingHitDone = true;
        this.resolveSwing(w.id);
      }
      return;
    }
    if (!a.firePressed || p.blocking || p.dodgeTimer > 0) return;
    const tired = p.stamina < w.staminaCost;
    spendStamina(p, w.staminaCost);
    p.swingTimer = (1 / w.rate) * (tired ? 1.8 : 1);
    p.swingHitDone = false;
    p.sinceAttack = 0;
    this.events.emit({ type: 'swing', who: PLAYER_ID });
  }

  private resolveSwing(id: string): void {
    const p = this.player;
    const w = weapon(id);
    const f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    for (const e of this.enemies) {
      if (e.state === 'dead') continue;
      const d = distXZ(e.pos, p.pos);
      if (d > w.range + 0.3) continue;
      const to = norm({ x: e.pos.x - p.pos.x, y: 0, z: e.pos.z - p.pos.z });
      if (to.x * f.x + to.z * f.z < 0.5) continue;
      const unaware = e.state === 'idle';
      this.stats.shotsHit++;
      // A knife from behind on someone who hasn't noticed is a takedown.
      const quiet = unaware && w.id === 'knife' ? 10 : unaware ? 2.2 : 1;
      damageEnemy(this, e, w.damage * quiet, p.pos, false);
      this.hurtByPlayer(e);
      if (e.health > 0) e.stagger = Math.max(e.stagger, w.damage >= 40 ? 0.6 : 0.3);
      this.events.emit({ type: 'impact', at: { x: e.pos.x, y: e.pos.y + 1.3, z: e.pos.z }, normal: { x: -to.x, y: 0, z: -to.z }, surface: 'flesh' });
    }
    this.alertByNoise(p.pos, w.id === 'knife' ? 3 : 8);
  }

  /**
   * A melee swing from an enemy reaching the player: slipped by a dodge, mostly stopped by a
   * block facing the attacker, otherwise a full hit.
   */
  meleeHitPlayer(e: Enemy, damage: number): void {
    const p = this.player;
    if (!p.alive) return;
    if (p.dodgeTimer > DODGE.time - DODGE.safe) return;
    const toEnemy = Math.atan2(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
    const facing = Math.abs(angleDelta(p.yaw, toEnemy)) < 1.2;
    let amount = damage;
    if (p.blocking && facing) {
      const w = weapon(p.current!);
      const broke = p.stamina < BLOCK_COST;
      spendStamina(p, BLOCK_COST);
      if (!broke) {
        amount *= w.blockLeak;
        e.stagger = 0.9;
      }
      this.events.emit({ type: 'blocked', who: e.id, broke });
    }
    const chest = { x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z };
    this.damageCharacter(PLAYER_ID, amount / this.difficulty, e.pos, chest, e.id);
  }

  private updateHealing(dt: number, a: Actions): void {
    const p = this.player;
    if (a.healPressed && p.medkits > 0 && (p.health < MAX_HEALTH || p.bleeding) && p.healLeft <= 0) {
      p.medkits--;
      p.healLeft = MEDKIT_HEAL;
      this.events.emit({ type: 'heal', amount: MEDKIT_HEAL });
      if (p.bleeding) {
        p.bleeding = false;
        this.events.emit({ type: 'bleeding', on: false });
      }
    }
    if (p.healLeft > 0) {
      const h = Math.min(p.healLeft, (MEDKIT_HEAL / MEDKIT_TIME) * dt);
      p.healLeft -= h;
      p.health = Math.min(MAX_HEALTH, p.health + h);
    }
  }

  private updateNeeds(dt: number, a: Actions): void {
    const p = this.player;
    const wasStarving = p.hunger <= 0 || p.thirst <= 0;
    tickNeeds(p, dt);
    if (!wasStarving && (p.hunger <= 0 || p.thirst <= 0)) {
      this.events.emit({ type: 'notice', text: p.thirst <= 0 ? 'You need water.' : 'You need to eat.' });
    }
    if (a.usePressed) {
      const id = bestToUse(p, p);
      if (id) this.use(id);
      else this.events.emit({ type: 'notice', text: p.bleeding ? 'No bandages.' : 'Nothing you need right now.' });
    }
    if (p.health <= 0 && p.alive) this.killPlayer();
  }

  /** Eats, drinks or applies an item from the bag. Returns false if it was no use. */
  use(id: string): boolean {
    const p = this.player;
    const wasBleeding = p.bleeding;
    const r = useItem(p, p, id, MAX_HEALTH);
    if (!r.ok) return false;
    if (r.heal) p.healLeft = Math.max(p.healLeft, r.heal);
    if (r.def.food || r.def.drink) this.flags.add('did:ate');
    this.events.emit({ type: 'used', item: id });
    if (wasBleeding && !p.bleeding) this.events.emit({ type: 'bleeding', on: false });
    return true;
  }

  buy(shop: string, id: string): TradeResult {
    const r = buy(this.player, shop, this.flags, id);
    if (r.ok) this.flags.add('did:bought');
    return r;
  }

  sell(shop: string, id: string): TradeResult {
    return sell(this.player, shop, this.flags, id);
  }

  /** Whether a loot spot has something to find again (two game days after it was searched). */
  lootReady(id: string): boolean {
    const at = this.searched.get(id);
    return at === undefined || this.clock.total - at >= LOOT_REFILL_MINUTES;
  }

  /** Whether a conditional character or interactable is there right now. */
  shown(x: Shown): boolean {
    return (!x.showIf || this.flags.has(x.showIf)) && (!x.hideIf || !this.flags.has(x.hideIf));
  }

  private interactable(id: string) {
    return this.level.interactables.find((i) => i.id === id);
  }

  /** Side jobs whose giver would offer them now. */
  jobsOnOffer(): MissionDef[] {
    return this.campaign.sides.filter(
      (d) => d.giver && !this.sides.has(d.id) && !this.sidesDone.has(d.id) && d.requires.every((f) => this.flags.has(f)),
    );
  }

  /**
   * Picks what E acts on: whatever the main mission or a job is waiting on first, then the
   * nearest job offer, bed, shop counter or spot to search that the player is facing.
   */
  private findTarget(): { kind: InteractKind; id: string; hold: number } | null {
    const p = this.player;
    const chest = { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z };
    const wanted: [InteractKind, string | null][] = [
      ['mission', this.mission.currentTarget()],
      ...[...this.sides.values()].map((r) => ['job', r.currentTarget()] as [InteractKind, string | null]),
    ];
    let step: { kind: InteractKind; id: string; hold: number } | null = null;
    let stepDist = Infinity;
    for (const [kind, id] of wanted) {
      const it = id ? this.interactable(id) : undefined;
      if (!it || !this.shown(it)) continue;
      const d = dist(chest, it.pos);
      if (d < it.radius && d < stepDist) {
        stepDist = d;
        step = { kind, id: it.id, hold: it.hold };
      }
    }
    if (step) return step;

    const f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    let best: { kind: InteractKind; id: string; hold: number } | null = null;
    let bestScore = Infinity;
    const consider = (kind: InteractKind, id: string, pos: Vec3, radius: number, hold: number) => {
      const d = dist(chest, pos);
      if (d > radius) return;
      const dx = pos.x - p.pos.x;
      const dz = pos.z - p.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      // Prefer what is in front; something right underfoot always counts.
      const facing = (dx * f.x + dz * f.z) / l;
      if (facing < -0.2 && d > 1.2) return;
      const score = d - facing * 0.6;
      if (score < bestScore) {
        bestScore = score;
        best = { kind, id, hold };
      }
    };
    for (const job of this.jobsOnOffer()) {
      const it = this.interactable(job.giver!);
      if (it && this.shown(it)) consider('giver', it.id, it.pos, it.radius, 0);
    }
    for (const it of this.level.interactables) if (it.use === 'sleep' && this.shown(it)) consider('sleep', it.id, it.pos, it.radius, 0);
    for (const it of this.level.interactables) if (it.use === 'travel' && this.shown(it)) consider('travel', it.id, it.pos, it.radius, 0);
    for (const s of this.level.stores) consider('store', s.id, s.pos, s.radius, 0);
    for (const l of this.level.loot) if (this.lootReady(l.id)) consider('loot', l.id, l.pos, l.radius, SEARCH_TIME);
    return best;
  }

  private updateInteraction(dt: number, a: Actions): void {
    const p = this.player;
    const t = this.findTarget();
    if (!t || t.id !== p.interactTarget) p.holdProgress = 0;
    p.interactTarget = t?.id ?? null;
    p.interactKind = t?.kind ?? null;
    if (!t) return;
    if (t.hold > 0) {
      if (a.interact) {
        p.holdProgress += dt / t.hold;
        if (p.holdProgress >= 1) {
          p.holdProgress = 0;
          this.activate(t.kind, t.id);
        }
      } else p.holdProgress = 0;
    } else if (a.interactPressed) {
      this.activate(t.kind, t.id);
    }
  }

  private activate(kind: InteractKind, id: string): void {
    if (kind === 'mission') this.mission.notifyInteract(id);
    else if (kind === 'job') [...this.sides.values()].find((r) => r.currentTarget() === id)?.notifyInteract(id);
    else if (kind === 'giver') {
      const job = this.jobsOnOffer().find((d) => d.giver === id);
      if (job) this.startJob(job);
    } else if (kind === 'sleep') this.sleep();
    else if (kind === 'travel') this.travel(id);
    else if (kind === 'loot') this.search(id);
    else {
      const store = this.level.stores.find((s) => s.id === id)!;
      if (shopOpen(store.shop, this.flags)) this.events.emit({ type: 'shop', shop: store.shop });
      else this.events.emit({ type: 'notice', text: 'Closed. Nobody answers.' });
    }
  }

  /** Searches a loot spot and takes what fits in the bag. */
  search(id: string): void {
    const spot = this.level.loot.find((l) => l.id === id);
    if (!spot || !this.lootReady(id)) return;
    const p = this.player;
    this.searched.set(id, this.clock.total);
    this.flags.add('did:searched');
    const found = rollLoot(spot.table, this.rand);
    const took: { id: string; n: number }[] = [];
    let leftBehind = 0;
    for (const f of found.items) {
      const n = addItem(p, f.id, f.n);
      if (n > 0) took.push({ id: f.id, n });
      leftBehind += f.n - n;
    }
    p.cash += found.cash;
    this.events.emit({ type: 'found', where: spot.label, items: took, cash: found.cash, leftBehind });
  }

  private updatePickups(): void {
    const p = this.player;
    for (const pk of this.level.pickups) {
      if (this.taken.has(pk.id)) continue;
      if (distXZ(pk.pos, p.pos) > PICKUP_RADIUS || Math.abs(pk.pos.y - (p.pos.y + 0.8)) > 1.4) continue;
      if (pk.item === 'ammo9' && !p.weapons.includes('pistol9')) continue;
      this.taken.add(pk.id);
      if (pk.item === 'medkit') p.medkits += pk.amount;
      else p.reserve['ammo9'] = (p.reserve['ammo9'] ?? 0) + pk.amount;
      this.events.emit({ type: 'pickup', item: pk.item, amount: pk.amount });
    }
  }

  /** Selects the next carried weapon in a slot (1 handguns, 2 long guns, 3 melee). */
  equipSlot(slot: 1 | 2 | 3): void {
    const p = this.player;
    const inSlot = p.weapons.filter((id) => weapon(id).slot === slot);
    if (!inSlot.length) return;
    const i = p.current ? inSlot.indexOf(p.current) : -1;
    this.equip(inSlot[(i + 1) % inSlot.length]!);
  }

  equip(id: string): void {
    const p = this.player;
    if (p.current === id || !p.weapons.includes(id)) return;
    p.current = id;
    p.reloadTimer = 0;
    p.swingTimer = 0;
  }

  private killPlayer(): void {
    const p = this.player;
    p.alive = false;
    p.health = 0;
    this.status = 'dead';
    this.events.emit({ type: 'playerDied' });
  }

  // ---- AI support -------------------------------------------------------

  /** Wakes enemies within earshot of a noise. */
  alertByNoise(at: Vec3, radius: number): void {
    for (const e of this.enemies) {
      if (e.state === 'idle' && distXZ(e.pos, at) < radius) {
        e.state = 'combat';
        e.lastKnown = copy(this.player.pos);
        e.reactTimer = 0.35 + this.rand() * 0.3;
        this.events.emit({ type: 'alert', who: e.id });
      }
    }
  }

  lightAt(pos: Vec3): number {
    // Fog and rain dull the daylight a little.
    const daylight = pos.y < UNDERGROUND_Y ? 0 : this.clock.daylight * (1 - this.clock.weather.fog * 0.3);
    return lightLevel(this.level, this.flags, pos, daylight);
  }

  // ---- mission host -----------------------------------------------------

  runAction(a: MissionAction): void {
    switch (a.type) {
      case 'dialogue':
        this.events.emit({ type: 'dialogue', speaker: a.speaker, lines: a.lines });
        break;
      case 'giveWeapon': {
        const p = this.player;
        const w = weapon(a.weapon);
        if (!p.weapons.includes(w.id)) p.weapons.push(w.id);
        if (w.kind === 'gun') {
          p.mag[w.id] = w.magazine;
          p.reserve[w.ammoType!] = (p.reserve[w.ammoType!] ?? 0) + a.ammo;
        }
        p.current = w.id;
        break;
      }
      case 'spawnGroup':
        for (const s of this.level.spawns.filter((x) => x.group === a.group)) {
          if (this.enemies.some((e) => e.id === s.id)) continue;
          this.enemies.push(createEnemy(this, s));
        }
        break;
      case 'setFlag':
        this.flags.add(a.flag);
        if (a.flag === 'lightsRestored') this.events.emit({ type: 'lights', restored: true });
        break;
      case 'giveItem': {
        // Story items always go in the bag; leaving one behind would leave the mission stuck.
        const p = this.player;
        const fit = addItem(p, a.item, a.n);
        if (fit < a.n) {
          p.items[a.item] = (p.items[a.item] ?? 0) + (a.n - fit);
          this.notice('Your bag is overloaded.');
        }
        this.events.emit({ type: 'found', where: '', items: [{ id: a.item, n: a.n }], cash: 0, leftBehind: 0 });
        break;
      }
      case 'takeItem':
        removeItem(this.player, a.item, a.n);
        break;
      case 'giveCash':
        this.player.cash += a.amount;
        this.notice(`+$${a.amount}`);
        break;
    }
  }

  hasFlag(flag: string): boolean {
    return this.flags.has(flag);
  }

  itemCount(id: string): number {
    return this.player.items[id] ?? 0;
  }

  minuteOfDay(): number {
    return this.clock.minute;
  }

  notice(text: string): void {
    this.events.emit({ type: 'notice', text });
  }

  /** Starts a side job: its giver makes the offer and the first step begins. */
  startJob(def: MissionDef): void {
    if (this.sides.has(def.id) || this.sidesDone.has(def.id)) return;
    if (def.offer) this.runAction({ type: 'dialogue', speaker: def.offer.speaker, lines: def.offer.lines });
    const r = new MissionRunner(def, this.jobHost(def));
    this.sides.set(def.id, r);
    this.events.emit({ type: 'jobStarted', title: def.title });
    r.start();
  }

  /** A side job runs on the same host as the main mission, but takes no checkpoints of its own. */
  private jobHost(def: MissionDef): MissionHost {
    return {
      runAction: (a) => this.runAction(a),
      isInZone: (z) => this.isInZone(z),
      groupRemaining: (g) => this.groupRemaining(g),
      hasFlag: (f) => this.hasFlag(f),
      itemCount: (i) => this.itemCount(i),
      minuteOfDay: () => this.minuteOfDay(),
      notice: (t) => this.notice(t),
      checkpoint: () => {},
      objectiveChanged: () => {},
      complete: () => {
        this.sides.delete(def.id);
        this.sidesDone.add(def.id);
        this.events.emit({ type: 'jobDone', title: def.title });
      },
    };
  }

  /**
   * Sleeps on a bed until morning, or until 21:00 if it is already day. Heals, uses up some
   * food and water, and saves.
   */
  /** Down to the metro or back up to the street: a short walk on the stairs, done as a cut. */
  travel(id: string): void {
    const it = this.interactable(id);
    if (!it?.to) return;
    if (this.enemies.some((e) => e.state === 'combat' && dist(e.pos, this.player.pos) < 15)) {
      this.notice('Not with them this close.');
      return;
    }
    const p = this.player;
    const to = { ...it.to };
    p.pos = to;
    p.prevPos = { ...to };
    p.yaw = p.prevYaw = p.aimYaw = it.toYaw ?? p.yaw;
    p.velX = p.velY = p.velZ = 0;
    this.physics.setCharacterPosition(PLAYER_ID, to);
    const down = to.y < UNDERGROUND_Y;
    // Kestrel keeps three men down there until they are dealt with.
    if (down && !this.flags.has('metroCleared') && !this.enemies.some((e) => e.group === 'metro-crew')) this.runAction({ type: 'spawnGroup', group: 'metro-crew' });
    this.events.emit({ type: 'travel', to: down ? 'metro' : 'street' });
  }

  sleep(): boolean {
    if (this.enemies.some((e) => e.state === 'combat')) {
      this.notice("You can't sleep with them this close.");
      return false;
    }
    const m = this.clock.minute;
    const until = m >= 20 * 60 || m < 6 * 60 ? 7 * 60 : 21 * 60;
    const minutes = (until - m + 1440) % 1440 || 1440;
    const p = this.player;
    this.clock.skip(minutes);
    p.hunger = Math.max(0, p.hunger - HUNGER_RATE * minutes * 0.5);
    p.thirst = Math.max(0, p.thirst - THIRST_RATE * minutes * 0.5);
    p.health = Math.min(MAX_HEALTH, p.health + SLEEP_HEAL);
    p.stamina = MAX_STAMINA;
    this.flags.add('did:slept');
    this.events.emit({ type: 'slept', until: this.clock.label });
    const snap = this.snapshot();
    this.lastCheckpoint = snap;
    this.onCheckpoint?.(snap);
    return true;
  }

  /** Where a mission's current step points: its own marker, or what it waits on. */
  markerFor(r: MissionRunner): Vec3 | null {
    const s = r.step;
    if (r.done || !s) return null;
    if (s.marker) return s.marker;
    const c = s.complete;
    if (c.type === 'interact') {
      const it = this.interactable(c.target);
      return it ? { x: it.pos.x, y: it.pos.y + 0.6, z: it.pos.z } : null;
    }
    if (c.type === 'reach') {
      const z = this.level.zones.find((x) => x.id === c.zone);
      return z ? { x: (z.x0 + z.x1) / 2, y: 1.5, z: (z.z0 + z.z1) / 2 } : null;
    }
    if (c.type === 'defeatGroup') {
      const alive = this.enemies.filter((e) => e.group === c.group && e.state !== 'dead').map((e) => e.pos);
      const pts = alive.length ? alive : this.level.spawns.filter((x) => x.group === c.group).map((x) => x.pos);
      if (!pts.length) return null;
      const n = pts.length;
      return { x: pts.reduce((a, v) => a + v.x, 0) / n, y: 1.6, z: pts.reduce((a, v) => a + v.z, 0) / n };
    }
    return null;
  }

  /** The main objective's marker, for the HUD and the map. */
  objectiveMarker(): Vec3 | null {
    if (this.roaming) return null;
    return this.markerFor(this.mission);
  }

  /** Side jobs under way, for the HUD and the map. */
  jobs(): { id: string; title: string; objective: string; marker: Vec3 | null }[] {
    return [...this.sides.values()].map((r) => ({ id: r.def.id, title: r.def.title, objective: r.objectiveText(), marker: this.markerFor(r) }));
  }

  /** Where people with a job to offer stand. */
  jobOffers(): { title: string; pos: Vec3 }[] {
    const out: { title: string; pos: Vec3 }[] = [];
    for (const d of this.jobsOnOffer()) {
      const it = this.interactable(d.giver!);
      if (it && this.shown(it)) out.push({ title: d.title, pos: it.pos });
    }
    return out;
  }

  isInZone(zone: string): boolean {
    return this.inZone(zone, this.player.pos);
  }

  inZone(zone: string, p: Vec3): boolean {
    const z = this.level.zones.find((x) => x.id === zone);
    return !!z && p.x > z.x0 && p.x < z.x1 && p.z > z.z0 && p.z < z.z1;
  }

  groupRemaining(group: string): { alive: number; total: number } {
    const total = this.level.spawns.filter((s) => s.group === group).length;
    const members = this.enemies.filter((e) => e.group === group);
    const spawned = members.length;
    const alive = members.filter((e) => e.state !== 'dead').length + (total - spawned);
    return { alive: spawned ? alive : total, total };
  }

  checkpoint(stepIndex: number): void {
    const snap = this.snapshot(true, stepIndex);
    this.lastCheckpoint = snap;
    this.onCheckpoint?.(snap);
    if (stepIndex > 0) this.events.emit({ type: 'checkpoint' });
  }

  objectiveChanged(text: string, stepIndex: number): void {
    this.objective = text;
    this.events.emit({ type: 'objective', text, stepIndex });
  }

  complete(): void {
    const done = this.mission.def;
    const next = this.campaign.main[this.mainIndex + 1];
    if (next) {
      this.mainIndex++;
      this.events.emit({ type: 'missionPassed', title: done.title, next: next.title });
      this.mission = new MissionRunner(next, this);
      this.mission.start();
      return;
    }
    this.status = 'complete';
    this.events.emit({ type: 'missionComplete' });
  }

  /** After the last mission: back on the street with the story done and the city open. */
  freeRoam(): void {
    if (this.status !== 'complete') return;
    this.status = 'playing';
    this.enterRoaming();
  }

  private enterRoaming(): void {
    this.roaming = true;
    this.objectiveChanged('Free roam. Side jobs, shops, cars and the metro are all open.', -1);
  }

  // ---- saves ------------------------------------------------------------

  snapshot(pendingOnStart = false, stepIndex = this.mission.stepIndex): Snapshot {
    const p = this.player;
    return {
      version: 3,
      savedAt: Date.now(),
      campaignId: this.campaign.id,
      mainIndex: this.mainIndex,
      missionId: this.mission.def.id,
      stepIndex,
      ...(this.roaming ? { roaming: true } : {}),
      sides: Object.fromEntries([...this.sides].map(([id, r]) => [id, r.stepIndex])),
      sidesDone: [...this.sidesDone],
      pendingOnStart,
      flags: [...this.flags],
      time: this.time,
      clock: this.clock.snapshot(),
      taken: [...this.taken],
      searched: Object.fromEntries(this.searched),
      stats: { ...this.stats },
      player: {
        pos: copy(p.pos),
        yaw: p.yaw,
        health: p.health,
        stamina: p.stamina,
        weapons: [...p.weapons],
        current: p.current,
        mag: { ...p.mag },
        reserve: { ...p.reserve },
        medkits: p.medkits,
        items: { ...p.items },
        cash: p.cash,
        hunger: p.hunger,
        thirst: p.thirst,
        bleeding: p.bleeding,
      },
      enemies: pendingOnStart
        ? []
        : this.enemies.map((e) => ({ id: e.id, pos: copy(e.pos), health: e.state === 'dead' ? 0 : e.health, alerted: e.state !== 'idle' })),
      vehicles: [...this.vehicles.values()]
        .filter((v) => v.role !== 'police' && this.inZone('garage', v.pos) && v.id !== this.player.vehicle)
        .map((v) => ({ id: v.id, model: v.model, livery: v.livery, color: v.color, pos: copy(v.pos), yaw: v.yaw, health: v.health })),
    };
  }

  /** True when no enemy is fighting, so a manual save can keep the exact position. */
  canSaveHere(): boolean {
    return this.status === 'playing' && !this.enemies.some((e) => e.state === 'combat') && !this.player.vehicle && this.police.level === 0;
  }

  restore(s: Snapshot): void {
    const def = this.campaign.main[s.mainIndex];
    if (s.campaignId !== this.campaign.id || def?.id !== s.missionId) throw new Error(`Save is for ${s.campaignId} / ${s.missionId}`);
    for (const e of this.enemies) this.physics.removeCharacter(e.id);
    this.enemies = [];
    if (this.player.vehicle) {
      const v = this.vehicles.get(this.player.vehicle);
      if (v) v.driver = null;
      this.player.vehicle = null;
      this.physics.addCharacter(PLAYER_ID, this.player.pos, PLAYER_RADIUS, PLAYER_HALF_HEIGHT);
    }
    this.police.reset();
    for (const d of [...this.traffic.drivers]) this.removeVehicle(d.car.id);
    this.traffic.drivers = [];
    for (const id of [...this.vehicles.keys()]) this.removeVehicle(id);
    this.spawnLevelCars(s.vehicles);
    this.flags = new Set(s.flags);
    this.taken = new Set(s.taken);
    this.searched = new Map(Object.entries(s.searched ?? {}));
    this.stats = { ...s.stats };
    this.time = s.time;
    if (s.clock) this.clock.restore(s.clock);
    this.status = 'playing';
    const p = this.freshPlayer();
    Object.assign(p, {
      pos: copy(s.player.pos),
      prevPos: copy(s.player.pos),
      yaw: s.player.yaw,
      prevYaw: s.player.yaw,
      aimYaw: s.player.yaw,
      health: s.player.health,
      stamina: s.player.stamina,
      weapons: [...s.player.weapons],
      current: s.player.current,
      mag: { ...s.player.mag },
      reserve: { ...s.player.reserve },
      medkits: s.player.medkits,
      items: { ...(s.player.items ?? START_PACK.items) },
      cash: s.player.cash ?? START_PACK.cash,
      hunger: s.player.hunger ?? START_PACK.hunger,
      thirst: s.player.thirst ?? START_PACK.thirst,
      bleeding: s.player.bleeding ?? false,
    });
    this.player = p;
    this.physics.setCharacterHalfHeight(PLAYER_ID, PLAYER_HALF_HEIGHT);
    this.physics.setCharacterPosition(PLAYER_ID, p.pos);
    for (const se of s.enemies) {
      const spawn = this.level.spawns.find((x) => x.id === se.id);
      if (!spawn) continue;
      const e = createEnemy(this, { ...spawn, pos: se.pos });
      if (se.health <= 0) {
        e.health = 0;
        e.state = 'dead';
        e.diedAt = -10;
        this.physics.removeCharacter(e.id);
      } else {
        e.health = se.health;
        // Saves from before patrols kept only fights; anyone not marked calm comes back fighting.
        if (se.alerted !== false) {
          e.state = 'combat';
          e.lastKnown = copy(p.pos);
          e.reactTimer = 1;
        }
      }
      this.enemies.push(e);
    }
    if (s.pendingOnStart) {
      this.lastCheckpoint = s;
    }
    this.mainIndex = s.mainIndex;
    this.mission = new MissionRunner(def, this);
    this.sidesDone = new Set(s.sidesDone);
    this.sides = new Map();
    for (const [id, stepIndex] of Object.entries(s.sides)) {
      const jd = this.campaign.sides.find((x) => x.id === id);
      if (!jd || !jd.steps[stepIndex]) continue;
      const r = new MissionRunner(jd, this.jobHost(jd));
      r.resume(stepIndex, false);
      // Enemies a job sent in come back: spawning skips anyone the save already holds.
      for (const a of r.step!.onStart) if (a.type === 'spawnGroup') this.runAction(a);
      this.sides.set(id, r);
    }
    this.roaming = false;
    if (s.roaming) this.enterRoaming();
    else this.mission.resume(s.stepIndex, s.pendingOnStart);
    if (this.flags.has('lightsRestored')) this.events.emit({ type: 'lights', restored: true });
    this.events.flush();
  }

  /** Current interactable the HUD should prompt for. */
  interactPrompt(): { text: string; hold: boolean; progress: number } | null {
    const p = this.player;
    const id = p.interactTarget;
    if (!id) return null;
    if (p.interactKind === 'loot') {
      const l = this.level.loot.find((x) => x.id === id)!;
      return { text: `search ${l.label}`, hold: true, progress: p.holdProgress };
    }
    if (p.interactKind === 'store') {
      const st = this.level.stores.find((x) => x.id === id)!;
      return { text: `Trade at ${SHOPS[st.shop]?.name ?? 'the counter'}`, hold: false, progress: 0 };
    }
    const it = this.level.interactables.find((i) => i.id === id)!;
    if (p.interactKind === 'giver') {
      const job = this.jobsOnOffer().find((d) => d.giver === id);
      return { text: job ? `${it.prompt} · job: ${job.title}` : it.prompt, hold: false, progress: 0 };
    }
    return { text: it.prompt, hold: it.hold > 0, progress: p.holdProgress };
  }

  /** Clamp the camera pitch range shared by input and AI-free code. */
  static clampPitch(pitch: number): number {
    return clamp(pitch, -1.2, 1.1);
  }
}
