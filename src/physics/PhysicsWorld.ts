import type { Vec3 } from '../core/math';

/** What a ray or movement can hit. */
export const enum Layer {
  World = 1,
  Character = 2,
  Vehicle = 4,
}

export interface RayHit {
  point: Vec3;
  normal: Vec3;
  distance: number;
  /** Id of the character or vehicle that was hit, or null for level geometry. */
  owner: string | null;
}

export interface MoveResult {
  position: Vec3;
  grounded: boolean;
}

export interface VehicleMove {
  position: Vec3;
  /** Share of the asked-for movement that was made, 0 when driving straight into a wall. */
  made: number;
  /** Normal of what stopped it, when something did. */
  normal: Vec3 | null;
  /** Id of the vehicle it ran into, when it was one. */
  other: string | null;
}

export interface RayOptions {
  /** Character id whose own collider is ignored. */
  ignore?: string;
  /** Layers the ray can hit; defaults to everything. */
  layers?: number;
}

/**
 * The only surface game code uses to reach physics. Only physics/ knows Rapier,
 * so tests run the same game code headless and a swap stays local.
 */
export interface PhysicsWorld {
  addStaticBox(center: Vec3, halfExtents: Vec3, rotationY?: number): void;
  addCharacter(id: string, position: Vec3, radius: number, halfHeight: number): void;
  removeCharacter(id: string): void;
  hasCharacter(id: string): boolean;
  /** Moves a capsule by a desired delta, sliding along walls and stepping up curbs. */
  moveCharacter(id: string, delta: Vec3): MoveResult;
  /** Teleports a capsule; position is the capsule's feet. */
  setCharacterPosition(id: string, position: Vec3): void;
  /** Resizes the capsule height (crouching) keeping the feet in place. */
  setCharacterHalfHeight(id: string, halfHeight: number): void;
  /** A car body: a box whose underside clears the kerbs. Position is the point on the ground under its middle. */
  addVehicle(id: string, position: Vec3, yaw: number, halfExtents: Vec3): void;
  removeVehicle(id: string): void;
  /** Turns a car to yaw, then moves it by delta as far as walls and other cars allow. People don't stop it. */
  moveVehicle(id: string, delta: Vec3, yaw: number): VehicleMove;
  /** Puts a car somewhere without sweeping (traffic on its lane, a car taken out of the garage). */
  setVehiclePose(id: string, position: Vec3, yaw: number): void;
  castRay(origin: Vec3, dir: Vec3, maxDistance: number, opts?: RayOptions): RayHit | null;
  step(dt: number): void;
}
