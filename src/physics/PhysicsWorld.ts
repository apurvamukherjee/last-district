import type { Vec3 } from '../core/math';

/** What a ray or movement can hit. */
export const enum Layer {
  World = 1,
  Character = 2,
}

export interface RayHit {
  point: Vec3;
  normal: Vec3;
  distance: number;
  /** Id of the character that was hit, or null for level geometry. */
  owner: string | null;
}

export interface MoveResult {
  position: Vec3;
  grounded: boolean;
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
  castRay(origin: Vec3, dir: Vec3, maxDistance: number, opts?: RayOptions): RayHit | null;
  step(dt: number): void;
}
