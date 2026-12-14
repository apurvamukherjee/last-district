import { z } from 'zod';

const vec3 = z.object({ x: z.number(), y: z.number(), z: z.number() });

export const WeaponSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['gun', 'melee']),
  damage: z.number().positive(),
  /** Shots or swings per second. */
  rate: z.number().positive(),
  range: z.number().positive(),
  /** Distance where damage starts falling off, and the multiplier at max range. */
  falloffStart: z.number().nonnegative(),
  falloffMin: z.number().min(0).max(1),
  magazine: z.number().int().nonnegative(),
  reloadTime: z.number().nonnegative(),
  /** Cone half-angles in degrees. */
  spreadHip: z.number().nonnegative(),
  spreadAim: z.number().nonnegative(),
  spreadMoving: z.number().nonnegative(),
  /** Spread added per shot (degrees) and how fast it recovers (degrees per second). */
  bloomPerShot: z.number().nonnegative(),
  bloomRecovery: z.number().nonnegative(),
  /** Camera kick per shot in degrees. */
  recoilPitch: z.number().nonnegative(),
  recoilYaw: z.number().nonnegative(),
  staminaCost: z.number().nonnegative(),
  ammoType: z.string().nullable(),
});
export type WeaponDef = z.infer<typeof WeaponSchema>;

export const Box = z.object({
  /** Footprint min and max corners on the ground (x, z), and height. */
  x0: z.number(),
  x1: z.number(),
  z0: z.number(),
  z1: z.number(),
  y0: z.number().default(0),
  h: z.number().positive(),
});

export const BuildingSchema = Box.extend({
  id: z.string(),
  style: z.enum(['brick', 'redbrick', 'stone', 'concrete', 'clapboard']),
  /** Which side faces the street: +1 means its street face is at z0 (north side), -1 at z1 (south side). */
  faces: z.union([z.literal(1), z.literal(-1)]),
  sign: z.string().optional(),
  signColor: z.string().optional(),
  /** Hollow ground floor the player can enter; door openings are x ranges on the given wall. */
  interior: z
    .object({
      floorHeight: z.number(),
      doors: z.array(z.object({ wall: z.enum(['front', 'back']), x0: z.number(), x1: z.number() })),
    })
    .optional(),
});
export type BuildingDef = z.infer<typeof BuildingSchema>;

export const PropSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'sedan',
    'van',
    'dumpster',
    'stall',
    'crates',
    'counter',
    'washer',
    'phonebooth',
    'newsbox',
    'hydrant',
    'barrier',
    'bus',
    'pillar',
    'shelf',
  ]),
  pos: vec3,
  rotY: z.number().default(0),
  color: z.string().optional(),
  /** Whether AI may use it as cover. */
  cover: z.boolean().default(false),
});
export type PropDef = z.infer<typeof PropSchema>;

export const LampSchema = z.object({
  id: z.string(),
  pos: vec3,
  /** Which way the arm reaches over the road (+1 north to south, -1 south to north). */
  facing: z.union([z.literal(1), z.literal(-1)]),
  /** 'on' from the start, 'dead' for the whole mission, 'restored' once power is back. */
  state: z.enum(['on', 'dead', 'restored', 'flicker']),
});
export type LampDef = z.infer<typeof LampSchema>;

export const InteractableSchema = z.object({
  id: z.string(),
  pos: vec3,
  radius: z.number().positive(),
  prompt: z.string(),
  /** Seconds the key must be held; 0 means a tap. */
  hold: z.number().nonnegative().default(0),
});

export const PickupSchema = z.object({
  id: z.string(),
  item: z.enum(['medkit', 'ammo9']),
  amount: z.number().int().positive(),
  pos: vec3,
});

export const SpawnSchema = z.object({
  id: z.string(),
  group: z.string(),
  pos: vec3,
  role: z.enum(['anchor', 'flanker']),
  outfit: z.string(),
});

export const LevelSchema = z.object({
  id: z.string(),
  name: z.string(),
  bounds: z.object({ x0: z.number(), x1: z.number(), z0: z.number(), z1: z.number() }),
  playerStart: vec3,
  playerStartYaw: z.number(),
  buildings: z.array(BuildingSchema),
  /** Plain solid blocks: walls, fences and the barricades that close the block. */
  walls: z.array(Box.extend({ id: z.string(), style: z.enum(['brick', 'fence', 'concrete', 'invisible']) })),
  props: z.array(PropSchema),
  lamps: z.array(LampSchema),
  interactables: z.array(InteractableSchema),
  pickups: z.array(PickupSchema),
  spawns: z.array(SpawnSchema),
  npcs: z.array(z.object({ id: z.string(), name: z.string(), pos: vec3, yaw: z.number(), outfit: z.string() })),
  /** Hand-placed navigation points; links between them are found at load time with ray checks. */
  nav: z.array(vec3),
  /** Named areas the mission can test the player against. */
  zones: z.array(z.object({ id: z.string(), x0: z.number(), x1: z.number(), z0: z.number(), z1: z.number() })),
});
export type LevelDef = z.infer<typeof LevelSchema>;
export type LevelInput = z.input<typeof LevelSchema>;

const Action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('dialogue'), speaker: z.string(), lines: z.array(z.string()) }),
  z.object({ type: z.literal('giveWeapon'), weapon: z.string(), ammo: z.number().int().nonnegative().default(0) }),
  z.object({ type: z.literal('spawnGroup'), group: z.string() }),
  z.object({ type: z.literal('setFlag'), flag: z.string() }),
]);
export type MissionAction = z.infer<typeof Action>;

const Condition = z.discriminatedUnion('type', [
  z.object({ type: z.literal('interact'), target: z.string() }),
  z.object({ type: z.literal('reach'), zone: z.string() }),
  z.object({ type: z.literal('defeatGroup'), group: z.string() }),
]);
export type MissionCondition = z.infer<typeof Condition>;

export const MissionSchema = z.object({
  id: z.string(),
  title: z.string(),
  briefing: z.string(),
  steps: z
    .array(
      z.object({
        id: z.string(),
        objective: z.string(),
        /** Saved and restored from when this step starts. */
        checkpoint: z.boolean().default(false),
        /** World position the objective marker points to. */
        marker: vec3.optional(),
        onStart: z.array(Action).default([]),
        complete: Condition,
        onComplete: z.array(Action).default([]),
      }),
    )
    .min(1),
});
export type MissionDef = z.infer<typeof MissionSchema>;
export type MissionInput = z.input<typeof MissionSchema>;
