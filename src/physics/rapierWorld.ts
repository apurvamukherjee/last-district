import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../core/math';
import { Layer, type MoveResult, type PhysicsWorld, type RayHit, type RayOptions, type VehicleMove } from './PhysicsWorld';

let ready: Promise<void> | null = null;

/** Loads the Rapier WASM module once. */
export function initRapier(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

const groups = (member: number, filter: number) => ((member & 0xffff) << 16) | (filter & 0xffff);

interface CharacterEntry {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  radius: number;
  halfHeight: number;
}

/** Height of a car body's underside, above the kerbs so cars can mount the sidewalk. */
export const VEHICLE_CLEARANCE = 0.25;

const yawQuat = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

export class RapierPhysicsWorld implements PhysicsWorld {
  private world: RAPIER.World;
  private controller: RAPIER.KinematicCharacterController;
  private carController: RAPIER.KinematicCharacterController;
  private characters = new Map<string, CharacterEntry>();
  private vehicles = new Map<string, { body: RAPIER.RigidBody; collider: RAPIER.Collider; half: Vec3 }>();
  private ownerByCollider = new Map<number, string>();

  /** Call initRapier() before constructing. */
  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.controller = this.world.createCharacterController(0.04);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.enableAutostep(0.35, 0.15, false);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setSlideEnabled(true);
    this.controller.setApplyImpulsesToDynamicBodies(false);
    this.carController = this.world.createCharacterController(0.05);
    this.carController.setUp({ x: 0, y: 1, z: 0 });
    this.carController.setSlideEnabled(true);
    this.carController.setApplyImpulsesToDynamicBodies(false);
  }

  addStaticBox(center: Vec3, h: Vec3, rotationY = 0): void {
    const desc = RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z)
      .setTranslation(center.x, center.y, center.z)
      .setCollisionGroups(groups(Layer.World, 0xffff));
    if (rotationY !== 0) {
      const s = Math.sin(rotationY / 2);
      desc.setRotation({ x: 0, y: s, z: 0, w: Math.cos(rotationY / 2) });
    }
    this.world.createCollider(desc);
  }

  addCharacter(id: string, p: Vec3, radius: number, halfHeight: number): void {
    this.removeCharacter(id);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y + halfHeight + radius, p.z),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius).setCollisionGroups(groups(Layer.Character, 0xffff)),
      body,
    );
    this.characters.set(id, { body, collider, radius, halfHeight });
    this.ownerByCollider.set(collider.handle, id);
  }

  removeCharacter(id: string): void {
    const c = this.characters.get(id);
    if (!c) return;
    this.ownerByCollider.delete(c.collider.handle);
    this.world.removeRigidBody(c.body);
    this.characters.delete(id);
  }

  hasCharacter(id: string): boolean {
    return this.characters.has(id);
  }

  moveCharacter(id: string, delta: Vec3): MoveResult {
    const c = this.must(id);
    this.controller.computeColliderMovement(c.collider, delta, undefined, groups(0xffff, Layer.World | Layer.Character | Layer.Vehicle));
    const m = this.controller.computedMovement();
    const t = c.body.translation();
    const next = { x: t.x + m.x, y: t.y + m.y, z: t.z + m.z };
    c.body.setNextKinematicTranslation(next);
    // The body only moves at world.step(); write the collider now so queries this step see it.
    c.body.setTranslation(next, false);
    return {
      position: { x: next.x, y: next.y - c.halfHeight - c.radius, z: next.z },
      grounded: this.controller.computedGrounded(),
    };
  }

  setCharacterPosition(id: string, p: Vec3): void {
    const c = this.must(id);
    const t = { x: p.x, y: p.y + c.halfHeight + c.radius, z: p.z };
    c.body.setTranslation(t, true);
    c.body.setNextKinematicTranslation(t);
  }

  setCharacterHalfHeight(id: string, halfHeight: number): void {
    const c = this.must(id);
    if (Math.abs(c.halfHeight - halfHeight) < 1e-4) return;
    const t = c.body.translation();
    const feet = t.y - c.halfHeight - c.radius;
    c.collider.setHalfHeight(halfHeight);
    c.halfHeight = halfHeight;
    this.setCharacterPosition(id, { x: t.x, y: feet, z: t.z });
  }

  addVehicle(id: string, p: Vec3, yaw: number, half: Vec3): void {
    this.removeVehicle(id);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(p.x, p.y + VEHICLE_CLEARANCE + half.y, p.z)
        .setRotation(yawQuat(yaw)),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setCollisionGroups(groups(Layer.Vehicle, 0xffff)),
      body,
    );
    this.vehicles.set(id, { body, collider, half: { ...half } });
    this.ownerByCollider.set(collider.handle, id);
  }

  removeVehicle(id: string): void {
    const v = this.vehicles.get(id);
    if (!v) return;
    this.ownerByCollider.delete(v.collider.handle);
    this.world.removeRigidBody(v.body);
    this.vehicles.delete(id);
  }

  moveVehicle(id: string, delta: Vec3, yaw: number): VehicleMove {
    const v = this.vehicles.get(id);
    if (!v) throw new Error(`No vehicle ${id}`);
    const q = yawQuat(yaw);
    v.body.setRotation(q, false);
    v.body.setNextKinematicRotation(q);
    const flat = { x: delta.x, y: 0, z: delta.z };
    this.carController.computeColliderMovement(v.collider, flat, undefined, groups(0xffff, Layer.World | Layer.Vehicle));
    const m = this.carController.computedMovement();
    let normal: Vec3 | null = null;
    let other: string | null = null;
    for (let i = 0; i < this.carController.numComputedCollisions(); i++) {
      const c = this.carController.computedCollision(i);
      if (!c || !c.normal1) continue;
      // Only what pushes back against the travel counts as a crash; floors and kerbs don't.
      if (Math.abs(c.normal1.y) > 0.7) continue;
      normal = { x: c.normal1.x, y: 0, z: c.normal1.z };
      const owner = c.collider ? this.ownerByCollider.get(c.collider.handle) : undefined;
      if (owner && this.vehicles.has(owner)) other = owner;
    }
    const t = v.body.translation();
    const next = { x: t.x + m.x, y: t.y, z: t.z + m.z };
    v.body.setNextKinematicTranslation(next);
    v.body.setTranslation(next, false);
    const want = Math.hypot(flat.x, flat.z);
    return {
      position: { x: next.x, y: next.y - VEHICLE_CLEARANCE - v.half.y, z: next.z },
      made: want > 1e-6 ? Math.min(1, Math.hypot(m.x, m.z) / want) : 1,
      normal,
      other,
    };
  }

  setVehiclePose(id: string, p: Vec3, yaw: number): void {
    const v = this.vehicles.get(id);
    if (!v) return;
    const t = { x: p.x, y: p.y + VEHICLE_CLEARANCE + v.half.y, z: p.z };
    const q = yawQuat(yaw);
    v.body.setTranslation(t, false);
    v.body.setNextKinematicTranslation(t);
    v.body.setRotation(q, false);
    v.body.setNextKinematicRotation(q);
  }

  castRay(origin: Vec3, dir: Vec3, maxDistance: number, opts: RayOptions = {}): RayHit | null {
    const ray = new RAPIER.Ray(origin, dir);
    const ignore = opts.ignore ? (this.characters.get(opts.ignore) ?? this.vehicles.get(opts.ignore)) : undefined;
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxDistance,
      true,
      undefined,
      groups(0xffff, opts.layers ?? Layer.World | Layer.Character | Layer.Vehicle),
      undefined,
      ignore?.body,
    );
    if (!hit) return null;
    const d = hit.timeOfImpact;
    return {
      point: { x: origin.x + dir.x * d, y: origin.y + dir.y * d, z: origin.z + dir.z * d },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
      distance: d,
      owner: this.ownerByCollider.get(hit.collider.handle) ?? null,
    };
  }

  step(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
  }

  private must(id: string): CharacterEntry {
    const c = this.characters.get(id);
    if (!c) throw new Error(`No character ${id}`);
    return c;
  }
}
