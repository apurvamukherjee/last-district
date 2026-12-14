import { mulberry32 } from '../core/math';
import type { LevelInput } from './schemas';

/**
 * Generates the ordinary streets of the district from a seed: a row of buildings on each side with
 * the odd alley, street lamps (most of them dead in the blackout), parked cars and street furniture.
 * Hand-authored buildings and objects passed in `extra` take their place in the row first.
 */
export interface StreetOptions {
  id: string;
  name: string;
  /** Sidewalk end to sidewalk end. */
  span: number;
  seed: number;
  /** Local x range where buildings may stand; corners of side streets stay clear for the cross street. */
  build?: [number, number];
  /** Share of lamps still working. */
  power: number;
  /** Flag that relights this street's repairable lamps. */
  grid?: string;
  /** Deepest a building may reach back from the sidewalk. */
  maxDepth?: number;
  /** Signs already used elsewhere, so the district never repeats a shop. */
  usedSigns: Set<string>;
  extra?: Place;
  /** Halvorsen Heights: narrow row houses and corner stores instead of shopfronts and warehouses. */
  residential?: boolean;
}

/** Hand-authored content for one street, in its local frame. */
export type Place = Partial<LevelInput> & {
  /** Stretches of a side kept free of generated buildings (plazas, yards). */
  clear?: { side: 1 | -1; x0: number; x1: number }[];
};

const p = (x: number, y: number, z: number) => ({ x, y, z });

const SIGNS: [string, string][] = [
  ['KOVAC DELI', '#ff5a4a'],
  ['PIER LIQUORS', '#6bd2ff'],
  ['ORBIT CUTS', '#ff4fd8'],
  ['CALDER DRUG', '#5aff9c'],
  ['STARLITE LOUNGE', '#ff3d6e'],
  ["BIG SAL'S PIZZA", '#ffb347'],
  ['MERCER JEWELERS', '#9ab8ff'],
  ['PALACE BILLIARDS', '#7cf2ff'],
  ['CHECKS CASHED', '#ffe14a'],
  ['GOLDEN WOK', '#ff6a3d'],
  ['TOP TEN RECORDS', '#c58cff'],
  ['BLUE MOON BAR', '#4a8cff'],
  ['VICTORY GYM', '#ff4a4a'],
  ["ROSA'S BODEGA", '#8cff6b'],
  ['ARCADE 2000', '#ff4fd8'],
  ['1 HR PHOTO', '#ffd24a'],
  ['NIGHT OWL DINER', '#7cf2ff'],
  ['EAGLE TAILORS', '#ffb347'],
  ['LUCKY 8 GROCERY', '#5aff9c'],
  ['CALDER SAVINGS', '#9ab8ff'],
  ['DOLAN FUNERAL HOME', '#c8c8ff'],
  ['TV & RADIO REPAIR', '#ff6a3d'],
  ['NOVAK SHOES', '#ff5a4a'],
  ['SHAMROCK TAVERN', '#5aff9c'],
];

const HOME_SIGNS: [string, string][] = [
  ['HALVORSEN MARKET', '#ffd24a'],
  ['DUFFY CORNER STORE', '#5aff9c'],
  ['SPIN CITY WASH', '#7cf2ff'],
  ['LINDEN VIDEO', '#ff4fd8'],
  ["PAULIE'S SUBS", '#ff6a3d'],
  ['HEIGHTS HARDWARE', '#ffb347'],
  ['ST. AGNES THRIFT', '#c8c8ff'],
  ['ASHBY LIQUORS', '#6bd2ff'],
];

const CAR_COLORS = ['#5b1d24', '#1f4e5a', '#b8a888', '#1d2a4d', '#6b6f72', '#d8d2c0', '#3c4a2a', '#7a2a16', '#2b2b30', '#80331c', '#4a3b2a', '#8a8f94'];
const STYLES = ['brick', 'brick', 'brick', 'redbrick', 'redbrick', 'stone', 'concrete', 'clapboard'] as const;
const HEIGHT: Record<(typeof STYLES)[number], [number, number]> = {
  brick: [9, 15],
  redbrick: [11, 18],
  stone: [10, 14],
  concrete: [8, 16],
  clapboard: [7, 9],
};
const WIDTHS = [10, 12, 14, 16, 18, 20, 24];
/** Row houses: narrow fronts, low roofs, mostly timber with the odd brick terrace and garage. */
const HOME_WIDTHS = [7, 7.5, 8, 8, 9, 10, 12];
const HOME_STYLES = ['clapboard', 'clapboard', 'clapboard', 'redbrick', 'brick', 'garage'] as const;
const AWNINGS = ['a', 'b', 'c', 'd'] as const;
const ALLEY = 5;
const ALLEY_DEPTH = 12;

type BuildingIn = NonNullable<LevelInput['buildings']>[number];

export function generateStreet(o: StreetOptions): LevelInput {
  const rand = mulberry32(o.seed);
  const half = o.span / 2;
  const [b0, b1] = o.build ?? [-half, half];
  const maxDepth = o.maxDepth ?? 22;
  const ex = o.extra ?? {};
  const buildings: BuildingIn[] = [...(ex.buildings ?? [])];
  const walls = [...(ex.walls ?? [])];
  const props = [...(ex.props ?? [])];
  const lanes = [...(ex.lanes ?? [])];
  const nav = [...(ex.nav ?? [])];
  let n = 0;

  // ---- buildings, side by side -----------------------------------------------------------
  for (const side of [1, -1] as const) {
    const reserved = [
      ...buildings.filter((b) => b.faces === side).map((b) => [b.x0, b.x1] as [number, number]),
      ...(ex.walls ?? []).filter((w) => Math.sign(w.z0 + w.z1) === side && Math.min(Math.abs(w.z0), Math.abs(w.z1)) < 9).map((w) => [w.x0, w.x1] as [number, number]),
      ...(ex.clear ?? []).filter((c) => c.side === side).map((c) => [c.x0, c.x1] as [number, number]),
    ].sort((a, b) => a[0] - b[0]);
    let x = b0;
    let last: BuildingIn | null = null;
    while (x < b1 - 0.01) {
      const r = reserved.find(([, c]) => c > x + 0.01);
      if (r && r[0] <= x + 0.01) {
        x = r[1];
        last = null;
        continue;
      }
      const limit = Math.min(b1, r ? r[0] : b1);
      const room = limit - x;
      if (room < 7) {
        if (last && Math.abs(last.x1 - x) < 0.01) last.x1 = limit;
        else walls.push({ id: `${o.id}-fill${n++}`, x0: x, x1: limit, z0: side > 0 ? 8 : -9, z1: side > 0 ? 9 : -8, h: 4, style: 'brick' });
        x = limit;
        continue;
      }
      if (rand() < 0.16 && room > 22 && x > b0 + 8) {
        addAlley(x, side);
        x += ALLEY;
        last = null;
        continue;
      }
      if (o.residential) {
        const b = homeFront(x, room, side);
        buildings.push(b);
        last = b;
        x = b.x1;
        continue;
      }
      let w = WIDTHS[Math.floor(rand() * WIDTHS.length)]!;
      if (room - w < 8) w = room;
      const style = STYLES[Math.floor(rand() * STYLES.length)]!;
      const [hl, hh] = HEIGHT[style];
      const h = Math.round((hl + rand() * (hh - hl)) * 2) / 2;
      const depth = Math.min(maxDepth, 14 + Math.round(rand() * 8));
      const b: BuildingIn = {
        id: `${o.id}-b${n++}`,
        x0: x,
        x1: x + w,
        z0: side > 0 ? 8 : -8 - depth,
        z1: side > 0 ? 8 + depth : -8,
        h,
        style,
        faces: side,
        lit: 0.05 + rand() * 0.18,
      };
      const tall = h >= 12 && style !== 'clapboard';
      if (rand() < (tall ? 0.22 : 0.5) && w <= 24) {
        // Walk the list from a seeded start so neighbouring streets get different shops.
        const start = Math.floor(rand() * SIGNS.length);
        for (let k = 0; k < SIGNS.length; k++) {
          const [s, c] = SIGNS[(start + k) % SIGNS.length]!;
          if (o.usedSigns.has(s)) continue;
          o.usedSigns.add(s);
          b.sign = s;
          b.signColor = c;
          break;
        }
      }
      if (!tall && rand() < 0.45) b.awning = AWNINGS[Math.floor(rand() * AWNINGS.length)]!;
      buildings.push(b);
      last = b;
      x += w;
    }
  }

  /** One row house, corner store or garage in Halvorsen Heights; the windows are mostly lit. */
  function homeFront(x: number, room: number, side: 1 | -1): BuildingIn {
    let w = HOME_WIDTHS[Math.floor(rand() * HOME_WIDTHS.length)]!;
    if (room - w < 7) w = room;
    const kind = HOME_STYLES[Math.floor(rand() * HOME_STYLES.length)]!;
    const garage = kind === 'garage' && w <= 10;
    const style = garage ? 'concrete' : kind === 'garage' ? 'clapboard' : kind;
    const h = garage ? 4.5 : style === 'clapboard' ? 7 + Math.round(rand() * 6) / 2 : 8.5 + Math.round(rand() * 5) / 2;
    const depth = garage ? 8 : Math.min(maxDepth, 11 + Math.round(rand() * 5));
    const b: BuildingIn = {
      id: `${o.id}-b${n++}`,
      x0: x,
      x1: x + w,
      z0: side > 0 ? 8 : -8 - depth,
      z1: side > 0 ? 8 + depth : -8,
      h,
      style,
      faces: side,
      lit: garage ? 0 : 0.3 + rand() * 0.28,
    };
    if (!garage && w >= 8 && rand() < 0.1) {
      const start = Math.floor(rand() * HOME_SIGNS.length);
      for (let k = 0; k < HOME_SIGNS.length; k++) {
        const [s, c] = HOME_SIGNS[(start + k) % HOME_SIGNS.length]!;
        if (o.usedSigns.has(s)) continue;
        o.usedSigns.add(s);
        b.sign = s;
        b.signColor = c;
        b.awning = AWNINGS[Math.floor(rand() * AWNINGS.length)]!;
        break;
      }
    }
    return b;
  }

  function addAlley(x: number, side: 1 | -1): void {
    const back = 8 + ALLEY_DEPTH;
    walls.push({ id: `${o.id}-alley${n++}`, x0: x, x1: x + ALLEY, z0: side > 0 ? back : -back - 0.6, z1: side > 0 ? back + 0.6 : -back, h: 6, style: 'brick' });
    props.push({ id: `${o.id}-dump${n++}`, kind: 'dumpster', pos: p(x + 1.4, 0, side * (back - 1.6)), rotY: Math.PI / 2, color: rand() < 0.5 ? '#24432f' : '#2f3b52', cover: true });
    if (rand() < 0.6) props.push({ id: `${o.id}-crate${n++}`, kind: 'crates', pos: p(x + 3.6, 0, side * (back - 3.2)), rotY: rand(), cover: true });
    lanes.push({ x0: x, x1: x + ALLEY, z0: side > 0 ? 8 : -back, z1: side > 0 ? back : -8 });
    nav.push(p(x + ALLEY / 2, 0, side * 9.6), p(x + ALLEY / 2, 0, side * (back - 4.5)));
  }

  // ---- lamps: a row each side, offset so they alternate ------------------------------------
  const lamps = [...(ex.lamps ?? [])];
  const lampX: number[] = [];
  for (const side of [1, -1] as const) {
    for (let x = -half + (side > 0 ? 9 : 18); x < half - 5; x += 18) {
      const r = rand();
      const state = r < o.power ? 'on' : o.grid && r < o.power + 0.45 ? (rand() < 0.4 ? 'flicker' : 'restored') : 'dead';
      lamps.push({ id: `${o.id}-l${n++}`, pos: p(x, 0.15, side * 7.4), facing: side, state, ...(o.grid ? { flag: o.grid } : {}) });
      lampX.push(x);
    }
  }
  const nearLamp = (x: number) => lampX.some((l) => Math.abs(l - x) < 1.6);

  // ---- parked cars and the odd one abandoned across a lane -----------------------------------
  for (const side of [1, -1] as const) {
    for (let x = -half + 7 + rand() * 4; x < half - 7; x += 6.5 + rand() * 7) {
      if (rand() > 0.55) continue;
      const van = rand() < 0.1;
      props.push({
        id: `${o.id}-car${n++}`,
        kind: van ? 'van' : 'sedan',
        pos: p(x, 0, side * (van ? 3.6 : 3.9)),
        rotY: (side > 0 ? 0 : Math.PI) + (rand() - 0.5) * 0.08,
        color: van ? '#c8c4b8' : CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)]!,
        cover: true,
      });
    }
  }
  // Kettle Row's abandoned cars sit nosed into the kerb, clear of the traffic lanes.
  if (!o.residential && rand() < 0.5) {
    const side = rand() < 0.5 ? 1 : -1;
    const x = -half * 0.4 + rand() * half * 0.8;
    const free = !props.some((q) => (q.kind === 'sedan' || q.kind === 'van') && Math.sign(q.pos.z) === side && Math.abs(q.pos.x - x) < 6);
    if (free) props.push({ id: `${o.id}-wreck${n++}`, kind: 'sedan', pos: p(x, 0, side * 3.7), rotY: (side > 0 ? 0 : Math.PI) + 0.14, color: CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)]!, cover: true });
  }

  // ---- street furniture -------------------------------------------------------------------
  for (const side of [1, -1] as const) {
    for (let x = -half + 10; x < half - 10; x += 14 + rand() * 16) {
      if (nearLamp(x)) continue;
      const r = rand();
      if (r < 0.35) props.push({ id: `${o.id}-hyd${n++}`, kind: 'hydrant', pos: p(x, 0.15, side * 5.6) });
      else if (r < 0.5) props.push({ id: `${o.id}-phone${n++}`, kind: 'phonebooth', pos: p(x, 0.15, side * 6.9), rotY: side > 0 ? 0 : Math.PI });
      else if (r < 0.7) props.push({ id: `${o.id}-news${n++}`, kind: 'newsbox', pos: p(x, 0.15, side * 7.2), rotY: side > 0 ? 0 : Math.PI });
    }
  }

  // ---- navigation: down the road and both sidewalks ------------------------------------------
  for (let x = -half + 4; x <= half - 4 + 0.01; x += 8) nav.push(p(x, 0, 0), p(x, 0.15, 6.5), p(x, 0.15, -6.5));

  return {
    id: o.id,
    name: o.name,
    kind: 'street',
    span: o.span,
    bounds: { x0: -half, x1: half, z0: -40, z1: 40 },
    playerStart: p(0, 0.15, 6.5),
    playerStartYaw: 0,
    buildings,
    walls,
    props,
    lamps,
    interactables: ex.interactables ?? [],
    pickups: ex.pickups ?? [],
    spawns: ex.spawns ?? [],
    npcs: ex.npcs ?? [],
    nav,
    zones: [{ id: o.id, x0: -half, x1: half, z0: -8, z1: 8 }, ...(ex.zones ?? [])],
    lanes,
    canopies: ex.canopies ?? [],
    piles: ex.piles ?? [],
    lights: ex.lights ?? [],
    loot: ex.loot ?? [],
    stores: ex.stores ?? [],
    cars: ex.cars ?? [],
  };
}

/** The crossing between streets, with dead traffic lights, corner lamps and barricades on the edge of the district. */
export function generateJunction(id: string, closed: ('px' | 'nx' | 'pz' | 'nz')[], seed: number, power: number): LevelInput {
  const rand = mulberry32(seed);
  const walls: NonNullable<LevelInput['walls']> = [];
  const props: NonNullable<LevelInput['props']> = [];
  const nav = [p(0, 0, 0), p(6.5, 0.15, 6.5), p(-6.5, 0.15, 6.5), p(6.5, 0.15, -6.5), p(-6.5, 0.15, -6.5)];
  for (const arm of closed) {
    // A chain-link fence across the whole arm with concrete barriers in front of it.
    const along = arm === 'px' || arm === 'nx';
    const sgn = arm === 'px' || arm === 'pz' ? 1 : -1;
    if (along) walls.push({ id: `${id}-fence-${arm}`, x0: sgn > 0 ? 8 : -8.4, x1: sgn > 0 ? 8.4 : -8, z0: -8, z1: 8, h: 3.4, style: 'fence' });
    else walls.push({ id: `${id}-fence-${arm}`, x0: -8, x1: 8, z0: sgn > 0 ? 8 : -8.4, z1: sgn > 0 ? 8.4 : -8, h: 3.4, style: 'fence' });
    for (const t of [-3.6, 0.4, 4.2]) {
      const off = t + (rand() - 0.5) * 0.6;
      props.push({
        id: `${id}-bar-${arm}${props.length}`,
        kind: 'barrier',
        pos: along ? p(sgn * 6.9, 0, off) : p(off, 0, sgn * 6.9),
        rotY: (along ? Math.PI / 2 : 0) + (rand() - 0.5) * 0.25,
        cover: true,
      });
    }
  }
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) nav.push(p(dx * 6, 0, dz * 6));
  const st = () => (rand() < power ? 'on' : 'dead') as 'on' | 'dead';
  return {
    id,
    name: '',
    kind: 'junction',
    span: 16,
    closed,
    bounds: { x0: -8, x1: 8, z0: -8, z1: 8 },
    playerStart: p(0, 0, 0),
    playerStartYaw: 0,
    buildings: [],
    walls,
    props,
    lamps: [
      { id: `${id}-l1`, pos: p(7.2, 0.15, 6.4), facing: 1, state: st() },
      { id: `${id}-l2`, pos: p(-7.2, 0.15, -6.4), facing: -1, state: st() },
    ],
    interactables: [],
    pickups: [],
    spawns: [],
    npcs: [],
    nav,
    zones: [],
  };
}
