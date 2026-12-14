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
  /** Number key that selects it: 1 handguns, 2 long guns, 3 melee. */
  slot: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  /** Shot pellets per trigger pull; damage is per pellet. */
  pellets: z.number().int().positive().default(1),
  /** Loads one round per reloadTime instead of a whole magazine, and can be cut short to fire. */
  perRound: z.boolean().default(false),
  /** Melee: share of the hit that gets through a block. */
  blockLeak: z.number().min(0).max(1).default(0.3),
  /** How the character holds it. */
  hold: z.enum(['pistol', 'long', 'blade', 'club']).default('pistol'),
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
  /** Striped canvas awning over the shopfront, by colour scheme. */
  awning: z.enum(['a', 'b', 'c', 'd']).optional(),
  /** Share of upper windows lit at night. */
  lit: z.number().min(0).max(1).optional(),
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
    'cot',
    'generator',
    'metrogate',
    'board',
    'radiodesk',
    'cabinet',
    'firebarrel',
    'lantern',
    'worklamp',
    'cablereel',
    'metrocar',
    'metroentrance',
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
  /** 'on' from the start, 'dead' for good, 'restored' once its power flag is set, 'flicker' until then. */
  state: z.enum(['on', 'dead', 'restored', 'flicker']),
  /** Flag that powers a 'restored' or 'flicker' lamp. */
  flag: z.string().default('lightsRestored'),
  /** World position of the lamp head, filled in when the street is placed in the district. */
  head: vec3.optional(),
});
export type LampDef = z.infer<typeof LampSchema>;

export const InteractableSchema = z.object({
  id: z.string(),
  pos: vec3,
  radius: z.number().positive(),
  prompt: z.string(),
  /** Seconds the key must be held; 0 means a tap. */
  hold: z.number().nonnegative().default(0),
  /** Only there once this flag is set, and gone once `hideIf` is. */
  showIf: z.string().optional(),
  hideIf: z.string().optional(),
  /** Always usable (when shown), not only as a mission target: a bed to sleep in. */
  use: z.enum(['sleep', 'travel']).optional(),
  /** For 'travel': where it takes the player, in world coordinates (not moved with the street). */
  to: vec3.optional(),
  toYaw: z.number().optional(),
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
  /** What they carry; a melee weapon makes them rush in instead of taking cover. */
  weapon: z.string().default('revolver_npc'),
  /** Points they walk between, slowly, until alerted. */
  patrol: z.array(vec3).default([]),
});

/** Something the player can search: its contents come from a loot table and refill after two days. */
export const LootSpotSchema = z.object({
  id: z.string(),
  pos: vec3,
  table: z.string(),
  /** What the prompt calls it, e.g. "the dumpster". */
  label: z.string(),
  radius: z.number().positive().default(2),
});
export type LootSpotDef = z.infer<typeof LootSpotSchema>;

/** A counter or window where a shop from items.ts buys and sells. */
export const StoreSchema = z.object({
  id: z.string(),
  shop: z.string(),
  pos: vec3,
  radius: z.number().positive().default(2.2),
});
export type StoreDef = z.infer<typeof StoreSchema>;

const Rect = z.object({ x0: z.number(), x1: z.number(), z0: z.number(), z1: z.number() });

/** A drivable car placed in a level. `yaw` follows the simulation: facing (sin yaw, cos yaw). */
export const CarSchema = z.object({
  id: z.string(),
  model: z.enum(['sedan', 'wagon', 'pickup', 'coupe']),
  pos: vec3,
  yaw: z.number(),
  color: z.string(),
  /** The player's own: getting in is no crime and it starts in the garage. */
  owned: z.boolean().default(false),
});
export type CarDef = z.infer<typeof CarSchema>;
export type RectDef = z.infer<typeof Rect>;

export const LightSchema = z.object({
  id: z.string(),
  pos: vec3,
  color: z.string(),
  intensity: z.number().positive(),
  range: z.number().positive(),
  /** On only once this flag is set; always on when absent. */
  flag: z.string().optional(),
  /** Fire and paraffin light that wavers. */
  flicker: z.boolean().default(false),
  /** Area the light makes visible to enemies. */
  area: Rect.optional(),
});
export type LightDef = z.infer<typeof LightSchema>;

export const LevelSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** A street runs along X between two junctions; a junction is the 16 m crossing between streets. */
  kind: z.enum(['street', 'junction', 'underground']).default('street'),
  /** Length of the street between junctions (sidewalk end to sidewalk end). */
  span: z.number().positive().default(156),
  /** Junction arms closed by a barricade: +x, -x, +z, -z. */
  closed: z.array(z.enum(['px', 'nx', 'pz', 'nz'])).default([]),
  bounds: z.object({ x0: z.number(), x1: z.number(), z0: z.number(), z1: z.number() }),
  playerStart: vec3,
  playerStartYaw: z.number(),
  buildings: z.array(BuildingSchema),
  /** Plain solid blocks: walls, fences and the barricades that close the block. */
  walls: z.array(Box.extend({ id: z.string(), style: z.enum(['brick', 'fence', 'concrete', 'tile', 'invisible']) })),
  props: z.array(PropSchema),
  lamps: z.array(LampSchema),
  interactables: z.array(InteractableSchema),
  pickups: z.array(PickupSchema),
  spawns: z.array(SpawnSchema),
  npcs: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      pos: vec3,
      yaw: z.number(),
      outfit: z.string(),
      /** Only there once this flag is set, and gone once `hideIf` is. */
      showIf: z.string().optional(),
      hideIf: z.string().optional(),
    }),
  ),
  /** Hand-placed navigation points; links between them are found at load time with ray checks. */
  nav: z.array(vec3),
  /** Named areas the mission can test the player against. */
  zones: z.array(Rect.extend({ id: z.string() })),
  /** Back lanes and yards, for puddles, litter and wires. */
  lanes: z.array(Rect).default([]),
  /** Roofed areas (market canopy) at height y, drawn as a slab that drips along its open edges. */
  canopies: z.array(Rect.extend({ y: z.number() })).default([]),
  /** Where trash bags pile up; picked at random when empty. */
  piles: z.array(vec3).default([]),
  /** Interior and work lights. */
  lights: z.array(LightSchema).default([]),
  /** Hand-placed searchable spots; dumpsters, crates and some cars get one automatically. */
  loot: z.array(LootSpotSchema).default([]),
  stores: z.array(StoreSchema).default([]),
  /** Cars that can be driven: parked at the kerb, or the player's own in a garage. */
  cars: z.array(CarSchema).default([]),
});
export type LevelDef = z.infer<typeof LevelSchema>;
export type LevelInput = z.input<typeof LevelSchema>;

const Action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('dialogue'), speaker: z.string(), lines: z.array(z.string()) }),
  z.object({ type: z.literal('giveWeapon'), weapon: z.string(), ammo: z.number().int().nonnegative().default(0) }),
  z.object({ type: z.literal('spawnGroup'), group: z.string() }),
  z.object({ type: z.literal('setFlag'), flag: z.string() }),
  z.object({ type: z.literal('giveItem'), item: z.string(), n: z.number().int().positive().default(1) }),
  z.object({ type: z.literal('takeItem'), item: z.string(), n: z.number().int().positive().default(1) }),
  z.object({ type: z.literal('giveCash'), amount: z.number().int().positive() }),
]);
export type MissionAction = z.infer<typeof Action>;

const Condition = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('interact'),
    target: z.string(),
    /** Items the player must carry for the interaction to count, as for a delivery. */
    needs: z.object({ item: z.string(), n: z.number().int().positive().default(1) }).optional(),
  }),
  z.object({ type: z.literal('reach'), zone: z.string() }),
  z.object({ type: z.literal('defeatGroup'), group: z.string() }),
  /** A flag is set; the game sets `did:ate`, `did:bought`, `did:searched` and `did:slept` itself. */
  z.object({ type: z.literal('flag'), flag: z.string() }),
  z.object({ type: z.literal('haveItem'), item: z.string(), n: z.number().int().positive().default(1) }),
  /** The time of day is inside a window of game minutes; `from` after `to` wraps past midnight. */
  z.object({ type: z.literal('time'), from: z.number(), to: z.number() }),
]);
export type MissionCondition = z.infer<typeof Condition>;

export const MissionSchema = z.object({
  id: z.string(),
  title: z.string(),
  briefing: z.string(),
  /** Side jobs: the interactable that offers the job, and the flags needed before it is offered. */
  giver: z.string().optional(),
  requires: z.array(z.string()).default([]),
  /** What the giver says when the job starts. */
  offer: z.object({ speaker: z.string(), lines: z.array(z.string()) }).optional(),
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
