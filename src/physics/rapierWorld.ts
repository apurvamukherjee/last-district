import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../core/math';
import { Layer, type MoveResult, type PhysicsWorld, type RayHit, type RayOptions } from './PhysicsWorld';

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

export class RapierPhysicsWorld implements PhysicsWorld {
  private world: RAPIER.World;
  private controller: RAPIER.KinematicCharacterController;
  private characters = new Map<string, CharacterEntry>();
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
    this.controller.computeColliderMovement(c.collider, delta, undefined, groups(0xffff, Layer.World | Layer.Character));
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

  castRay(origin: Vec3, dir: Vec3, maxDistance: number, opts: RayOptions = {}): RayHit | null {
    const ray = new RAPIER.Ray(origin, dir);
    const ignore = opts.ignore ? this.characters.get(opts.ignore) : undefined;
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxDistance,
      true,
      undefined,
      groups(0xffff, opts.layers ?? Layer.World | Layer.Character),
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
