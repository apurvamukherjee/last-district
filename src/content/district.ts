import { mulberry32 } from '../core/math';
import { KETTLE_ROW_INPUT } from './kettleRow';
import { PLACES } from './places';
import { METRO_LEVEL } from './metro';
import { IDENTITY, type Placement } from './placement';
import { LevelSchema, type LevelDef, type LevelInput } from './schemas';
import { generateJunction, generateStreet } from './streets';

/**
 * The playable city: Kettle Row (three east-west streets crossed by four avenues) and, north of
 * it, the row houses of Halvorsen Heights on two more streets the same avenues run on into.
 * Kettle Row's hero block sits in the middle; the rest is generated from seeds, with hand-placed
 * buildings where the story needs them. +Z is north. Each street is authored in its own frame
 * and placed by a quarter turn, so the simulation and the renderer share one description of
 * every block.
 */
export const AVENUES = [
  { x: -214, name: 'Foundry Avenue', key: 'foundry' },
  { x: -86, name: 'Gaslight Avenue', key: 'gaslight' },
  { x: 86, name: 'Mercer Avenue', key: 'mercer' },
  { x: 214, name: 'Quay Avenue', key: 'quay' },
] as const;
export const STREETS = [
  { z: -128, name: 'Tanner Street', key: 'tanner' },
  { z: 0, name: 'Kettle Row', key: 'kettle' },
  { z: 128, name: 'Harrow Street', key: 'harrow' },
  { z: 256, name: 'Linden Street', key: 'linden' },
  { z: 384, name: 'Ashby Street', key: 'ashby' },
] as const;

export type DistrictId = 'kettle' | 'halvorsen';

export interface DistrictInfo {
  id: DistrictId;
  name: string;
  /** Whether the grid still runs here: lamps on, windows lit, signals working. */
  powered: boolean;
  bounds: { x0: number; x1: number; z0: number; z1: number };
}

/** Halvorsen Heights starts halfway up the avenues between Harrow Street and Linden Street. */
export const DISTRICT_LINE_Z = 192;

export const DISTRICTS: DistrictInfo[] = [
  { id: 'kettle', name: 'Kettle Row', powered: false, bounds: { x0: -236, x1: 236, z0: -150, z1: DISTRICT_LINE_Z } },
  { id: 'halvorsen', name: 'Halvorsen Heights', powered: true, bounds: { x0: -236, x1: 236, z0: DISTRICT_LINE_Z, z1: 406 } },
];

/** Which district a point on the street is in. */
export function districtAt(x: number, z: number): DistrictInfo {
  void x;
  return z >= DISTRICT_LINE_Z ? DISTRICTS[1]! : DISTRICTS[0]!;
}

export interface Segment {
  id: string;
  /** Street name shown on the map and minimap. */
  name: string;
  district: DistrictId;
  level: LevelDef;
  at: Placement;
}

/** A plain box in world space, drawn far away and never collided with. */
export interface BlockBox {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  h: number;
}

export interface District {
  segments: Segment[];
  /** Filler that closes the middle of each block behind the street fronts. */
  cores: BlockBox[];
  /** City beyond the barricades, there to fill the skyline. */
  backdrop: BlockBox[];
  bounds: { x0: number; x1: number; z0: number; z1: number };
}

const SPAN_SIDE = 112;
/** Avenue blocks from south to north: the two in Kettle Row keep their old names. */
const AVENUE_PART = ['s', 'n', 'h1', 'h2'] as const;
/** Side streets keep their first and last 26 m clear for the corner buildings of the cross street. */
const SIDE_BUILD: [number, number] = [-30, 30];

let cached: District | null = null;

export function buildDistrict(): District {
  if (cached) return cached;
  const segments: Segment[] = [];
  const usedSigns = new Set<string>(['SUDS-O-MAT', 'REWIND VIDEO', "MARLOWE'S 24 HR", 'HOTEL ARGYLE', 'DUMONT HARDWARE', "HAL'S PAWN & LOAN"]);
  let seed = 4100;

  // East-west streets between avenue pairs.
  for (const st of STREETS) {
    for (let i = 0; i < AVENUES.length - 1; i++) {
      const a = AVENUES[i]!;
      const b = AVENUES[i + 1]!;
      const cx = (a.x + b.x) / 2;
      const part = i === 0 ? 'w' : i === 1 ? 'c' : 'e';
      const id = `${st.key}-${part}`;
      if (st.key === 'kettle' && part === 'c') {
        segments.push({ id: 'kettle-row', name: st.name, district: 'kettle', level: LevelSchema.parse(KETTLE_ROW_INPUT), at: { x: 0, z: 0, rot: 0 } });
        continue;
      }
      const span = b.x - a.x - 16;
      const district = districtAt(cx, st.z);
      const level = generateStreet({
        id,
        name: st.name,
        span,
        seed: seed++,
        power: district.powered ? 0.82 : 0.12,
        grid: GRIDS[id],
        usedSigns,
        extra: PLACES[id],
        residential: district.id === 'halvorsen',
      });
      segments.push({ id, name: st.name, district: district.id, level: LevelSchema.parse(level), at: { x: cx, z: st.z, rot: 0 } });
    }
  }

  // Avenues between street pairs. Turned a quarter, local +X runs south and local +Z east.
  for (const av of AVENUES) {
    for (let j = 0; j < STREETS.length - 1; j++) {
      const s0 = STREETS[j]!;
      const s1 = STREETS[j + 1]!;
      const id = `${av.key}-${AVENUE_PART[j]}`;
      const corner = cornerWalls(id);
      const extra = PLACES[id] ?? {};
      const zMid = (s0.z + s1.z) / 2;
      // The avenue blocks between Harrow and Linden straddle the district line; they take after Halvorsen.
      const district = districtAt(av.x, zMid + 1);
      const level = generateStreet({
        id,
        name: av.name,
        span: SPAN_SIDE,
        seed: seed++,
        build: SIDE_BUILD,
        power: district.powered ? 0.8 : 0.12,
        grid: GRIDS[id],
        usedSigns,
        extra: { ...extra, walls: [...(extra.walls ?? []), ...corner] },
        residential: district.id === 'halvorsen',
      });
      segments.push({ id, name: av.name, district: district.id, level: LevelSchema.parse(level), at: { x: av.x, z: zMid, rot: 1 } });
    }
  }

  // Junctions, barricaded where an arm leaves the district.
  const xs = AVENUES.map((a) => a.x);
  const zs = STREETS.map((s) => s.z);
  for (const av of AVENUES) {
    for (const st of STREETS) {
      const closed: ('px' | 'nx' | 'pz' | 'nz')[] = [];
      if (av.x === Math.max(...xs)) closed.push('px');
      if (av.x === Math.min(...xs)) closed.push('nx');
      if (st.z === Math.max(...zs)) closed.push('pz');
      if (st.z === Math.min(...zs)) closed.push('nz');
      const id = `x-${av.key}-${st.key}`;
      const district = districtAt(av.x, st.z);
      const level = LevelSchema.parse(generateJunction(id, closed, seed++, district.powered ? 0.9 : 0.3));
      segments.push({ id, name: `${av.name} & ${st.name}`, district: district.id, level, at: { x: av.x, z: st.z, rot: 0 } });
    }
  }

  // The metro runs under Mercer Avenue from Kettle Row to the Heights; authored in world space.
  segments.push({ id: 'metro', name: 'Metro Line 2', district: 'kettle', level: LevelSchema.parse(METRO_LEVEL), at: IDENTITY });

  cached = { segments, cores: blockCores(), backdrop: backdrop(), bounds: { x0: -236, x1: 236, z0: -150, z1: 406 } };
  return cached;
}

/** Streets whose dead lamps come back when their fuse box is fixed (side job "Dead Air"). */
export const GRIDS: Record<string, string> = {
  'kettle-w': 'grid-kettle-w',
  'gaslight-n': 'grid-gaslight-n',
  'harrow-w': 'grid-harrow-w',
};

/** Low walls closing the corner gaps of a side street, where the cross street's buildings end. */
function cornerWalls(id: string): NonNullable<LevelInput['walls']> {
  const out: NonNullable<LevelInput['walls']> = [];
  for (const side of [1, -1]) {
    for (const [x0, x1] of [[SIDE_BUILD[1], SPAN_SIDE / 2], [-SPAN_SIDE / 2, SIDE_BUILD[0]]] as const) {
      out.push({ id: `${id}-corner${out.length}`, x0, x1, z0: side > 0 ? 8.2 : -8.6, z1: side > 0 ? 8.6 : -8.2, h: 3.2, style: 'brick' });
    }
  }
  return out;
}

function blockCores(): BlockBox[] {
  const rand = mulberry32(77);
  const out: BlockBox[] = [];
  for (let i = 0; i < AVENUES.length - 1; i++) {
    for (let j = 0; j < STREETS.length - 1; j++) {
      const x0 = AVENUES[i]!.x + 32;
      const x1 = AVENUES[i + 1]!.x - 32;
      const z0 = STREETS[j]!.z + 36;
      const z1 = STREETS[j + 1]!.z - 34;
      // Split into a few roofs of different heights so the block reads as buildings, not a slab.
      const cuts = 2 + Math.floor(rand() * 3);
      for (let k = 0; k < cuts; k++) {
        const a = x0 + ((x1 - x0) * k) / cuts;
        const b = x0 + ((x1 - x0) * (k + 1)) / cuts;
        out.push({ x0: a, x1: b, z0, z1, h: 7 + Math.round(rand() * 6) });
      }
    }
  }
  return out;
}

function backdrop(): BlockBox[] {
  const rand = mulberry32(91);
  const out: BlockBox[] = [];
  const row = (x0: number, x1: number, z0: number, z1: number, along: 'x' | 'z', hMin: number, hMax: number) => {
    let t = along === 'x' ? x0 : z0;
    const end = along === 'x' ? x1 : z1;
    while (t < end) {
      const w = 12 + rand() * 22;
      const gap = rand() < 0.2 ? 6 : 0;
      const h = hMin + rand() * (hMax - hMin);
      if (along === 'x') out.push({ x0: t, x1: Math.min(end, t + w), z0, z1, h });
      else out.push({ x0, x1, z0: t, z1: Math.min(end, t + w), h });
      t += w + gap;
    }
  };
  const north = STREETS[STREETS.length - 1]!.z;
  // Beyond the outer streets, two rows deep on every side; Meridian's towers rise to the north.
  row(-330, 330, north + 38, north + 68, 'x', 14, 30);
  row(-330, 330, north + 76, north + 112, 'x', 24, 56);
  row(-330, 330, -196, -166, 'x', 10, 26);
  row(-330, 330, -240, -204, 'x', 14, 34);
  row(-276, -246, -166, north + 22, 'z', 10, 24);
  row(-320, -284, -166, north + 22, 'z', 14, 32);
  // The docks to the east: long low warehouses beside Kettle Row, houses further up.
  row(246, 290, -166, DISTRICT_LINE_Z, 'z', 7, 12);
  row(298, 340, -166, DISTRICT_LINE_Z, 'z', 6, 10);
  row(246, 276, DISTRICT_LINE_Z + 8, north + 22, 'z', 8, 14);
  row(284, 320, DISTRICT_LINE_Z + 8, north + 22, 'z', 10, 20);
  // Along the barricaded stubs, so the closed roads look like they carry on into the city.
  for (const st of STREETS) {
    for (const sgn of [1, -1]) {
      row(sgn > 0 ? 222 : -244, sgn > 0 ? 244 : -222, st.z + 9, st.z + 30, 'x', 9, 18);
      row(sgn > 0 ? 222 : -244, sgn > 0 ? 244 : -222, st.z - 30, st.z - 9, 'x', 9, 18);
    }
  }
  return out;
}

export function segmentById(id: string): Segment | undefined {
  return buildDistrict().segments.find((s) => s.id === id);
}
