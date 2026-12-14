import { buildDistrict, type District, type Segment } from '../content/district';
import { angleOf, IDENTITY, rectToWorld, toWorld, type Placement } from '../content/placement';
import type { CarDef, LevelDef, LootSpotDef, PropDef, RectDef } from '../content/schemas';
import type { Vec3 } from '../core/math';
import { levelBoxes, sidewalkRects, SIDEWALK_HEIGHT, type WorldBox } from './levelPhysics';

/**
 * The whole playable world in world coordinates: every street of the district flattened into one
 * level, plus its collision boxes. The simulation only ever sees this; streets and their local
 * frames are a concern of content and rendering.
 */
export interface GameWorld {
  level: LevelDef;
  boxes: WorldBox[];
  ground: GroundMap;
  segments: Segment[];
}

/** Places one street's content into the world. */
export function placeLevel(level: LevelDef, at: Placement): LevelDef {
  const turn = angleOf(at);
  const pt = (v: Vec3) => toWorld(at, v);
  return {
    ...level,
    bounds: rectToWorld(at, level.bounds),
    playerStart: pt(level.playerStart),
    playerStartYaw: level.playerStartYaw + turn,
    buildings: level.buildings.map((b) => ({ ...b, ...rectToWorld(at, b) })),
    walls: level.walls.map((w) => ({ ...w, ...rectToWorld(at, w) })),
    props: level.props.map((p) => ({ ...p, pos: pt(p.pos), rotY: p.rotY + turn })),
    lamps: level.lamps.map((l) => ({ ...l, pos: pt(l.pos), head: pt({ x: l.pos.x, y: l.pos.y + 5.9, z: l.pos.z - l.facing * 1.8 }) })),
    interactables: level.interactables.map((i) => ({ ...i, pos: pt(i.pos) })),
    pickups: level.pickups.map((p) => ({ ...p, pos: pt(p.pos) })),
    spawns: level.spawns.map((s) => ({ ...s, pos: pt(s.pos), patrol: s.patrol.map(pt) })),
    npcs: level.npcs.map((n) => ({ ...n, pos: pt(n.pos), yaw: n.yaw + turn })),
    nav: level.nav.map(pt),
    zones: level.zones.map((z) => rectToWorld(at, z)),
    lanes: level.lanes.map((r) => rectToWorld(at, r)),
    canopies: level.canopies.map((r) => rectToWorld(at, r)),
    piles: level.piles.map(pt),
    lights: level.lights.map((l) => ({ ...l, pos: pt(l.pos), area: l.area ? rectToWorld(at, l.area) : undefined })),
    loot: level.loot.map((l) => ({ ...l, pos: pt(l.pos) })),
    stores: level.stores.map((s) => ({ ...s, pos: pt(s.pos) })),
    cars: level.cars.map((c) => ({ ...c, pos: pt(c.pos), yaw: c.yaw + turn })),
  };
}

function placeBox(b: WorldBox, at: Placement): WorldBox {
  return { center: toWorld(at, b.center), half: { ...b.half }, rotY: b.rotY + angleOf(at) };
}

/** Flattens segments into one world. The first segment's start is the player's. */
export function flatten(segments: Segment[], groundRect: RectDef): GameWorld {
  const placed = segments.map((s) => placeLevel(s.level, s.at));
  const first = placed[0]!;
  const level: LevelDef = {
    ...first,
    id: 'district',
    name: 'Kettle Row',
    bounds: groundRect,
    buildings: placed.flatMap((l) => l.buildings),
    walls: placed.flatMap((l) => l.walls),
    props: placed.flatMap((l) => l.props),
    lamps: placed.flatMap((l) => l.lamps),
    interactables: placed.flatMap((l) => l.interactables),
    pickups: placed.flatMap((l) => l.pickups),
    spawns: placed.flatMap((l) => l.spawns),
    npcs: placed.flatMap((l) => l.npcs),
    nav: placed.flatMap((l) => l.nav),
    zones: placed.flatMap((l) => l.zones),
    lanes: placed.flatMap((l) => l.lanes),
    canopies: placed.flatMap((l) => l.canopies),
    piles: placed.flatMap((l) => l.piles),
    lights: placed.flatMap((l) => l.lights),
    loot: placed.flatMap((l) => [...l.loot, ...propLoot(l.props)]),
    stores: placed.flatMap((l) => l.stores),
    cars: placed.flatMap((l) => l.cars),
  };
  // Some of the cars parked along the kerbs can be taken; they become cars instead of props.
  const drivable = new Set(level.props.filter(isDrivableProp).map((p) => p.id));
  level.cars.push(...level.props.filter((p) => drivable.has(p.id)).map(propToCar));
  level.props = level.props.filter((p) => !drivable.has(p.id));
  level.loot = level.loot.filter((l) => !drivable.has(l.id.replace(/^loot:/, '')));
  const boxes: WorldBox[] = [
    {
      center: { x: (groundRect.x0 + groundRect.x1) / 2, y: -0.5, z: (groundRect.z0 + groundRect.z1) / 2 },
      half: { x: (groundRect.x1 - groundRect.x0) / 2, y: 0.5, z: (groundRect.z1 - groundRect.z0) / 2 },
      rotY: 0,
    },
  ];
  const walks: RectDef[] = [];
  for (const s of segments) {
    for (const b of levelBoxes(s.level)) boxes.push(placeBox(b, s.at));
    for (const r of sidewalkRects(s.level)) walks.push(rectToWorld(s.at, r));
  }
  return { level, boxes, ground: new GroundMap(walks), segments };
}

/** About one parked saloon in three, never a wreck or a story prop. */
function isDrivableProp(p: PropDef): boolean {
  return p.kind === 'sedan' && /-car\d+$/.test(p.id) && hash01(`drive:${p.id}`) < 0.32;
}

const PARKED_MODELS: CarDef['model'][] = ['sedan', 'sedan', 'wagon', 'sedan', 'pickup', 'coupe'];

/** A prop's nose points along its local +X; a car's yaw faces (sin yaw, cos yaw). */
function propToCar(p: PropDef): CarDef {
  const model = PARKED_MODELS[Math.floor(hash01(`model:${p.id}`) * PARKED_MODELS.length)]!;
  return { id: p.id, model, pos: { ...p.pos }, yaw: p.rotY + Math.PI / 2, color: p.color ?? '#5b6470', owned: false };
}

const PROP_LOOT: Partial<Record<PropDef['kind'], { table: string; label: string; radius: number; share: number }>> = {
  dumpster: { table: 'trash', label: 'the dumpster', radius: 2.1, share: 1 },
  crates: { table: 'crate', label: 'the crates', radius: 1.9, share: 1 },
  sedan: { table: 'car', label: 'the car', radius: 2.4, share: 0.4 },
  van: { table: 'garage', label: 'the van', radius: 2.6, share: 0.6 },
};

/** Small stable hash, so which cars can be searched never changes between visits. */
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** Search spots for props that would hold something: every dumpster and crate stack, some cars. */
export function propLoot(props: PropDef[]): LootSpotDef[] {
  const out: LootSpotDef[] = [];
  for (const p of props) {
    const rule = PROP_LOOT[p.kind];
    // Mission props (the Kestrel van) are searched through the mission, not as loot.
    if (!rule || p.id.includes('kestrel') || hash01(p.id) >= rule.share) continue;
    out.push({ id: `loot:${p.id}`, pos: { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z }, table: rule.table, label: rule.label, radius: rule.radius });
  }
  return out;
}

let districtWorld: GameWorld | null = null;

/** The full district. Built once; the result is shared and must not be changed. */
export function getDistrictWorld(): GameWorld {
  return (districtWorld ??= flattenDistrict(buildDistrict()));
}

export function flattenDistrict(d: District): GameWorld {
  // Kettle Row's hero block goes first so the player starts there.
  const hero = d.segments.find((s) => s.id === 'kettle-row')!;
  const rest = d.segments.filter((s) => s !== hero);
  return flatten([hero, ...rest], { x0: d.bounds.x0 - 120, x1: d.bounds.x1 + 120, z0: d.bounds.z0 - 120, z1: d.bounds.z1 + 120 });
}

/** One street on its own at the origin, for tests and tools. */
export function worldFromLevel(level: LevelDef): GameWorld {
  const h = level.span / 2 + 40;
  return flatten([{ id: level.id, name: level.name, district: 'kettle', level, at: IDENTITY }], { x0: -h, x1: h, z0: -80, z1: 80 });
}

/**
 * Height of the walking surface at a point: the raised sidewalks, otherwise street level.
 * Looked up through a coarse grid so rain splashes and reflections can ask thousands of times a frame.
 */
export class GroundMap {
  private cells = new Map<number, RectDef[]>();
  private static readonly CELL = 16;

  constructor(readonly rects: RectDef[]) {
    const C = GroundMap.CELL;
    for (const r of rects) {
      for (let cx = Math.floor(r.x0 / C); cx <= Math.floor(r.x1 / C); cx++) {
        for (let cz = Math.floor(r.z0 / C); cz <= Math.floor(r.z1 / C); cz++) {
          const k = GroundMap.key(cx, cz);
          const list = this.cells.get(k) ?? [];
          list.push(r);
          this.cells.set(k, list);
        }
      }
    }
  }

  private static key(cx: number, cz: number): number {
    return (cx + 1024) * 2048 + (cz + 1024);
  }

  heightAt(x: number, z: number): number {
    const list = this.cells.get(GroundMap.key(Math.floor(x / GroundMap.CELL), Math.floor(z / GroundMap.CELL)));
    if (list) for (const r of list) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return SIDEWALK_HEIGHT;
    return 0;
  }
}
