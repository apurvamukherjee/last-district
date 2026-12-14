import { clamp, type Vec3 } from '../core/math';

/**
 * Cars: four models plus the taxi and police paint jobs, and an arcade driving model in the
 * spirit of the design doc: strong grip, a handbrake that kicks the tail out, 80% grip in the
 * wet, smoke under a quarter health and a dead engine at zero. Positions are the ground point
 * under the middle of the car; the car's length runs along its local +Z, so yaw 0 faces +Z.
 */

export type CarModelId = 'sedan' | 'wagon' | 'pickup' | 'coupe';
export type Livery = 'plain' | 'taxi' | 'police';

export interface CarModel {
  id: CarModelId;
  /** Shown on the HUD when you get in. */
  name: string;
  /** Collision box half extents: width, body height, length. */
  half: Vec3;
  wheelbase: number;
  accel: number;
  top: number;
  /** Damage taken per unit of crash energy. */
  fragility: number;
}

export const CAR_MODELS: Record<CarModelId, CarModel> = {
  sedan: { id: 'sedan', name: 'Ardent Royale', half: { x: 0.9, y: 0.55, z: 2.35 }, wheelbase: 2.8, accel: 6.8, top: 34, fragility: 1 },
  wagon: { id: 'wagon', name: 'Calder Ranger wagon', half: { x: 0.92, y: 0.62, z: 2.45 }, wheelbase: 2.9, accel: 5.6, top: 31, fragility: 0.9 },
  pickup: { id: 'pickup', name: 'Brennan 150 pickup', half: { x: 0.98, y: 0.7, z: 2.6 }, wheelbase: 3.2, accel: 6.0, top: 32, fragility: 0.7 },
  coupe: { id: 'coupe', name: 'Vesper GT coupe', half: { x: 0.88, y: 0.5, z: 2.2 }, wheelbase: 2.6, accel: 8.4, top: 42, fragility: 1.2 },
};

/** Police cruisers are tuned up so they can keep with anything the player steals. */
export const POLICE_TUNE = { accel: 8.6, top: 40 };

export type VehicleRole = 'traffic' | 'police' | 'owned' | 'parked';

export interface Vehicle {
  id: string;
  model: CarModelId;
  livery: Livery;
  color: string;
  role: VehicleRole;
  pos: Vec3;
  prevPos: Vec3;
  yaw: number;
  prevYaw: number;
  /** Along the car's nose, m/s; negative in reverse. */
  speed: number;
  /** Sideways slide, m/s, positive to the car's right. */
  slip: number;
  /** Smoothed steering, -1 left to 1 right. */
  steer: number;
  health: number;
  driver: 'player' | 'ai' | null;
  siren: boolean;
  braking: boolean;
  horn: boolean;
  /** Seconds since the last hard crash, for the sound and the HUD. */
  sinceCrash: number;
  /** Taken by the player once already, so getting back in is no new crime. */
  taken?: boolean;
  /** Run over a spike strip: half the top speed and little grip. */
  tyresBlown?: boolean;
}

export interface DriveInput {
  /** -1 brake / reverse .. 1 full throttle. */
  throttle: number;
  /** -1 left .. 1 right. */
  steer: number;
  handbrake: boolean;
}

export const forward = (yaw: number) => ({ x: Math.sin(yaw), z: Math.cos(yaw) });
/** The game's "right" of a facing, matching the camera: (-fwd.z, fwd.x). */
export const rightOfYaw = (yaw: number) => ({ x: -Math.cos(yaw), z: Math.sin(yaw) });

export function makeVehicle(id: string, model: CarModelId, pos: Vec3, yaw: number, opts: Partial<Vehicle> = {}): Vehicle {
  return {
    id,
    model,
    livery: 'plain',
    color: '#5b1d24',
    role: 'traffic',
    pos: { ...pos },
    prevPos: { ...pos },
    yaw,
    prevYaw: yaw,
    speed: 0,
    slip: 0,
    steer: 0,
    health: 100,
    driver: null,
    siren: false,
    braking: false,
    horn: false,
    sinceCrash: 99,
    ...opts,
  };
}

export function stats(v: Vehicle): { accel: number; top: number } {
  const m = CAR_MODELS[v.model];
  const s = v.livery === 'police' ? POLICE_TUNE : { accel: m.accel, top: m.top };
  return v.tyresBlown ? { accel: s.accel * 0.6, top: s.top * 0.5 } : s;
}

export function engineDead(v: Vehicle): boolean {
  return v.health <= 0;
}

/**
 * Advances speed, slide and heading for one step and returns the move to ask physics for.
 * `grip` is 1 dry and 0.8 in the rain.
 */
export function drive(v: Vehicle, input: DriveInput, dt: number, grip: number): Vec3 {
  const { accel, top } = stats(v);
  const dead = engineDead(v);
  v.steer += (clamp(input.steer, -1, 1) - v.steer) * Math.min(1, dt * 7);
  const thr = dead ? 0 : clamp(input.throttle, -1, 1);
  v.braking = false;
  if (thr > 0.05) {
    if (v.speed < -0.5) {
      v.speed = Math.min(0, v.speed + 16 * thr * dt);
      v.braking = true;
    } else {
      // Pull falls off toward top speed, so the last few km/h take a while.
      const room = 1 - Math.max(0, v.speed) / top;
      v.speed += accel * thr * Math.max(0.12, room) * dt;
    }
  } else if (thr < -0.05) {
    if (v.speed > 0.5) {
      v.speed = Math.max(0, v.speed + 16 * thr * dt);
      v.braking = true;
    } else v.speed = Math.max(-7, v.speed + 4.5 * thr * dt);
  } else {
    // Rolling resistance and engine braking.
    const drag = (dead ? 2.6 : 1.4) + Math.abs(v.speed) * 0.02;
    v.speed = Math.sign(v.speed) * Math.max(0, Math.abs(v.speed) - drag * dt);
  }
  if (input.handbrake) {
    v.speed = Math.sign(v.speed) * Math.max(0, Math.abs(v.speed) - 7 * dt);
    v.braking = true;
  }
  v.speed = clamp(v.speed, -8, top);

  // Steering lock narrows with speed so the car stays drivable flat out.
  const m = CAR_MODELS[v.model];
  const lock = 0.6 / (1 + Math.abs(v.speed) / 14);
  const yawRate = (v.speed / m.wheelbase) * Math.tan(v.steer * lock);
  // The handbrake lets the back step out: more rotation, and the slide holds on.
  const kick = input.handbrake && Math.abs(v.speed) > 6 ? 1.7 : 1;
  v.yaw -= yawRate * kick * dt;
  // Turning builds a slide that grip then takes away.
  v.slip += -yawRate * v.speed * 0.06 * (input.handbrake ? 3 : 1) * dt;
  const hold = (input.handbrake ? 1.2 : 9) * grip;
  v.slip *= Math.max(0, 1 - hold * dt);
  // Whatever slide is lost is speed lost to the tyres.
  v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), Math.abs(v.slip) * 0.15 * dt);

  const f = forward(v.yaw);
  const r = rightOfYaw(v.yaw);
  return { x: (f.x * v.speed + r.x * v.slip) * dt, y: 0, z: (f.z * v.speed + r.z * v.slip) * dt };
}

/**
 * Takes what physics allowed and, if the car hit something, bleeds off the speed going into it
 * and works out the damage. Returns the impact speed (m/s into the obstacle), 0 if none.
 */
export function settleMove(v: Vehicle, wanted: Vec3, made: number, normal: Vec3 | null, dt: number): number {
  if (!normal || made > 0.98) return 0;
  const vx = wanted.x / dt;
  const vz = wanted.z / dt;
  const into = -(vx * normal.x + vz * normal.z);
  if (into <= 0) return 0;
  // Remove the speed into the wall with a little bounce, keep the rest as a scrape along it.
  const bounce = into > 6 ? 0.25 : 0.05;
  const nx = vx + normal.x * into * (1 + bounce);
  const nz = vz + normal.z * into * (1 + bounce);
  const f = forward(v.yaw);
  const r = rightOfYaw(v.yaw);
  v.speed = nx * f.x + nz * f.z;
  v.slip = nx * r.x + nz * r.z;
  if (into > 3) {
    const dmg = (into - 3) * (into - 3) * 0.55 * CAR_MODELS[v.model].fragility;
    damageVehicle(v, dmg);
    v.sinceCrash = 0;
  }
  return into;
}

export function damageVehicle(v: Vehicle, amount: number): void {
  v.health = Math.max(0, v.health - amount);
}

/** Whether a ground point is inside the car's footprint, grown by pad metres. */
export function inFootprint(v: Vehicle, p: { x: number; z: number }, pad = 0): boolean {
  const m = CAR_MODELS[v.model];
  const dx = p.x - v.pos.x;
  const dz = p.z - v.pos.z;
  const f = forward(v.yaw);
  const r = rightOfYaw(v.yaw);
  return Math.abs(dx * f.x + dz * f.z) <= m.half.z + pad && Math.abs(dx * r.x + dz * r.z) <= m.half.x + pad;
}

/** The ground point beside the driver's door (left side), where the player gets out. */
export function doorPoint(v: Vehicle, side: 1 | -1 = -1): { x: number; z: number } {
  const m = CAR_MODELS[v.model];
  const r = rightOfYaw(v.yaw);
  const f = forward(v.yaw);
  const out = side * (m.half.x + 0.75);
  return { x: v.pos.x + r.x * out + f.x * 0.3, z: v.pos.z + r.z * out + f.z * 0.3 };
}

export function kmh(v: Vehicle): number {
  return Math.abs(v.speed) * 3.6;
}
