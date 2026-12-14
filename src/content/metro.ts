import type { LevelInput } from './schemas';

/**
 * Line 2 of the Calder metro: Mercer station under Kettle Row, Halvorsen station under the
 * Heights, and the tunnel between them where Kestrel runs its new cable. Authored straight in
 * world coordinates (placed at the origin), 40 m below the street.
 */
export const METRO_Y = -40;
/** Anything below this is underground: no sky, no rain, no traffic or crowds. */
export const UNDERGROUND_Y = -10;

const Y = METRO_Y;
const p = (x: number, y: number, z: number) => ({ x, y: Y + y, z });

/** Layout shared with the renderer for rails, cable runs and station boards. */
export const METRO = {
  tracks: [116.5, 123.5],
  trackZ: [36, 354] as [number, number],
  /** The Kestrel cable, clipped to the tunnel's west wall. */
  cable: { x: 113.15, y: Y + 2.2, z0: 38, z1: 300 },
  stations: [
    { id: 'mercer', name: 'MERCER', x0: 98, x1: 130, z0: 36, z1: 104, powered: false },
    { id: 'halvorsen', name: 'HALVORSEN', x0: 98, x1: 130, z0: 286, z1: 354, powered: true },
  ],
  tunnel: { x0: 113, x1: 127, z0: 104, z1: 286 },
  platformEdge: 113,
};

type Wall = LevelInput['walls'][number];
const walls: Wall[] = [];
const wall = (id: string, x0: number, x1: number, z0: number, z1: number, y0: number, h: number, style: Wall['style']) =>
  walls.push({ id: `metro-${id}`, x0, x1, z0, z1, y0: Y + y0, h, style });

// Stations: floor, ceiling, tiled walls, a column row along the platform edge and a stair up.
const HALL = 6.5;
for (const s of METRO.stations) {
  const { x0, x1, z0, z1, id } = s;
  wall(`${id}-floor`, x0, x1, z0, z1, -0.6, 0.6, 'concrete');
  wall(`${id}-ceiling`, x0, x1, z0, z1, HALL, 0.6, 'concrete');
  wall(`${id}-w`, x0 - 0.6, x0, z0, z1, 0, HALL, 'tile');
  wall(`${id}-e`, x1, x1 + 0.6, z0, z1, 0, HALL, 'tile');
  const south = id === 'mercer';
  // The far end is closed; the end toward the tunnel is open across the track bed.
  if (south) {
    wall(`${id}-end`, x0 - 0.6, x1 + 0.6, z0 - 0.6, z0, 0, HALL, 'tile');
    wall(`${id}-mouth-w`, x0 - 0.6, METRO.tunnel.x0, z1, z1 + 0.6, 0, HALL, 'tile');
    wall(`${id}-mouth-e`, METRO.tunnel.x1, x1 + 0.6, z1, z1 + 0.6, 0, HALL, 'tile');
  } else {
    wall(`${id}-end`, x0 - 0.6, x1 + 0.6, z1, z1 + 0.6, 0, HALL, 'tile');
    wall(`${id}-mouth-w`, x0 - 0.6, METRO.tunnel.x0, z0 - 0.6, z0, 0, HALL, 'tile');
    wall(`${id}-mouth-e`, METRO.tunnel.x1, x1 + 0.6, z0 - 0.6, z0, 0, HALL, 'tile');
  }
  // Mouth lintel down to tunnel height.
  const mz = south ? z1 : z0 - 0.6;
  wall(`${id}-lintel`, METRO.tunnel.x0, METRO.tunnel.x1, mz, mz + 0.6, 5.5, HALL - 5.5, 'tile');
  for (let z = z0 + 10; z < z1 - 6; z += 10) wall(`${id}-col${z}`, 112.7, 113.3, z - 0.3, z + 0.3, 0, HALL, 'tile');
  // Stairs up to the street at the closed end, rising toward the end wall.
  for (let k = 0; k < 15; k++) {
    const a = south ? z0 + (14 - k) * 0.4 : z1 - (15 - k) * 0.4;
    wall(`${id}-step${k}`, 99, 105, a, a + 0.4, 0, 0.33 * (k + 1), 'concrete');
  }
}

// Tunnel between the stations, with a door on the west side into Kestrel's service room.
const T = METRO.tunnel;
wall('tunnel-floor', T.x0, T.x1, T.z0, T.z1, -0.6, 0.6, 'concrete');
wall('tunnel-ceiling', T.x0, T.x1, T.z0, T.z1, 5.5, 0.6, 'concrete');
wall('tunnel-w1', T.x0 - 0.6, T.x0, T.z0, 192, 0, 5.5, 'concrete');
wall('tunnel-w2', T.x0 - 0.6, T.x0, 197, T.z1, 0, 5.5, 'concrete');
wall('tunnel-door-top', T.x0 - 0.6, T.x0, 192, 197, 2.6, 2.9, 'concrete');
wall('tunnel-e', T.x1, T.x1 + 0.6, T.z0, T.z1, 0, 5.5, 'concrete');
// Service room.
wall('room-floor', 101, 112.4, 186, 204, -0.6, 0.6, 'concrete');
wall('room-ceiling', 101, 112.4, 186, 204, 3.6, 0.6, 'concrete');
wall('room-w', 100.4, 101, 186, 204, 0, 3.6, 'tile');
wall('room-n', 100.4, 112.4, 204, 204.6, 0, 3.6, 'tile');
wall('room-s', 100.4, 112.4, 185.4, 186, 0, 3.6, 'tile');

// Kestrel's work lamps along the cable, every 18 m down the tunnel.
const lights: NonNullable<LevelInput['lights']> = [];
const props: LevelInput['props'] = [];
for (let z = 112, i = 0; z < 282; z += 18, i++) {
  props.push({ id: `metro-worklamp-${i}`, kind: 'worklamp', pos: p(113.6, 0, z), rotY: Math.PI / 2 });
  lights.push({ id: `metro-work-${i}`, pos: p(114.2, 2.1, z), color: '#ffcf8a', intensity: 9, range: 15, area: { x0: T.x0, x1: T.x1, z0: z - 8, z1: z + 8 } });
}
// Halvorsen station still has its fluorescents; Mercer only has Kestrel's lamps and the exit lights.
for (let z = 294, i = 0; z < 352; z += 12, i++) {
  lights.push({ id: `halv-tube-${i}`, pos: p(106, 6.1, z), color: '#dfe8ff', intensity: 14, range: 17, area: { x0: 98, x1: 130, z0: z - 6, z1: z + 6 } });
}
lights.push(
  { id: 'mercer-work-a', pos: p(108, 2.0, 52), color: '#ffcf8a', intensity: 10, range: 16, area: { x0: 98, x1: 128, z0: 40, z1: 64 } },
  { id: 'mercer-work-b', pos: p(108, 2.0, 84), color: '#ffcf8a', intensity: 10, range: 16, area: { x0: 98, x1: 128, z0: 70, z1: 100 } },
  { id: 'mercer-exit', pos: p(102, 5.5, 39), color: '#9cffc0', intensity: 4, range: 9 },
  { id: 'room-gen', pos: p(106, 2.6, 195), color: '#ffd9a0', intensity: 12, range: 13, area: { x0: 101, x1: 113, z0: 186, z1: 204 } },
);
props.push(
  { id: 'mercer-worklamp-a', kind: 'worklamp', pos: p(108, 0, 52) },
  { id: 'mercer-worklamp-b', kind: 'worklamp', pos: p(108, 0, 84) },
  // Kestrel's cable drums and crates on the Mercer platform, waiting to be run down the tunnel.
  { id: 'mercer-reel-a', kind: 'cablereel', pos: p(104, 0, 60), cover: true },
  { id: 'mercer-reel-b', kind: 'cablereel', pos: p(104, 0, 64.5), cover: true },
  { id: 'mercer-crates-a', kind: 'crates', pos: p(108.5, 0, 70), cover: true },
  { id: 'mercer-crates-b', kind: 'crates', pos: p(103, 0, 78), cover: true },
  { id: 'mercer-barrier', kind: 'barrier', pos: p(110, 0, 92), rotY: Math.PI / 2, cover: true },
  { id: 'tunnel-reel-a', kind: 'cablereel', pos: p(115.2, 0, 150), cover: true },
  { id: 'tunnel-reel-b', kind: 'cablereel', pos: p(125, 0, 236), cover: true },
  { id: 'tunnel-crates', kind: 'crates', pos: p(125.5, 0, 172), cover: true },
  // The service room: their camp and the generator feeding the work lamps.
  { id: 'room-generator', kind: 'generator', pos: p(103, 0, 190) },
  { id: 'room-cot', kind: 'cot', pos: p(103, 0, 201), rotY: 0 },
  { id: 'room-board', kind: 'board', pos: p(108, 0, 203.6), rotY: Math.PI },
  { id: 'room-cabinet', kind: 'cabinet', pos: p(101.6, 0, 196), rotY: -Math.PI / 2 },
  { id: 'room-crates', kind: 'crates', pos: p(110.5, 0, 188), cover: true },
  { id: 'room-desk', kind: 'radiodesk', pos: p(106.5, 0, 187), rotY: 0 },
  // A dead two-car train in Halvorsen station.
  { id: 'halv-car-a', kind: 'metrocar', pos: p(123.5, 0, 302), rotY: Math.PI / 2, cover: true },
  { id: 'halv-car-b', kind: 'metrocar', pos: p(123.5, 0, 318.6), rotY: Math.PI / 2, cover: true },
  { id: 'halv-bench-a', kind: 'counter', pos: p(102, 0, 310), rotY: Math.PI / 2 },
  { id: 'halv-phone', kind: 'phonebooth', pos: p(99, 0, 322), rotY: -Math.PI / 2 },
);

const nav = [
  ...[44, 60, 76, 92].flatMap((z) => [p(106, 0, z), p(120, 0, z)]),
  ...Array.from({ length: 12 }, (_, i) => p(120, 0, 110 + i * 15)),
  p(110, 0, 194.5),
  p(106, 0, 194.5),
  ...[294, 312, 330, 346].flatMap((z) => [p(106, 0, z), p(116, 0, z)]),
];

export const METRO_LEVEL: LevelInput = {
  id: 'metro',
  name: 'Metro Line 2',
  kind: 'underground',
  span: 318,
  bounds: { x0: 96, x1: 132, z0: 34, z1: 356 },
  playerStart: p(103, 0, 46),
  playerStartYaw: 0,
  buildings: [],
  walls,
  props,
  lamps: [],
  interactables: [
    { id: 'metro-up-kettle', pos: p(102, 1.2, 42.4), radius: 2.4, prompt: 'climb up to Mercer Avenue', use: 'travel', to: { x: 102, y: 0, z: 64 }, toYaw: -Math.PI / 2, showIf: 'gateOpen' },
    { id: 'metro-up-halvorsen', pos: p(102, 1.2, 347.6), radius: 2.4, prompt: 'climb up to Halvorsen Heights', use: 'travel', to: { x: 100, y: 0.15, z: 320 }, toYaw: -Math.PI / 2 },
  ],
  pickups: [
    { id: 'metro-med', item: 'medkit', amount: 1, pos: p(104, 0.9, 202) },
    { id: 'metro-ammo', item: 'ammo9', amount: 12, pos: p(109.5, 1.0, 187.2) },
  ],
  spawns: [
    { id: 'metro-crew-1', group: 'metro-crew', pos: p(118, 0, 186), role: 'anchor', outfit: 'kestrelA', patrol: [p(118, 0, 176), p(118, 0, 212)] },
    { id: 'metro-crew-2', group: 'metro-crew', pos: p(108, 0, 196), role: 'anchor', outfit: 'kestrelB', weapon: 'shotgun_npc' },
    { id: 'metro-crew-3', group: 'metro-crew', pos: p(122, 0, 150), role: 'flanker', outfit: 'kestrelA', weapon: 'pipe_npc', patrol: [p(122, 0, 140), p(122, 0, 168)] },
  ],
  npcs: [],
  nav,
  zones: [{ id: 'metro', x0: 98, x1: 130, z0: 36, z1: 354 }],
  // The flooded stretch where the drains backed up.
  lanes: [{ x0: 113.5, x1: 126.5, z0: 220, z1: 250 }],
  lights,
  loot: [
    { id: 'metro-room-cabinet', pos: p(102.4, 1, 196), table: 'office', label: 'the cabinet' },
    { id: 'metro-room-crates', pos: p(110.5, 1, 189.4), table: 'crate', label: 'the crates' },
    { id: 'metro-mercer-crates', pos: p(103, 1, 79.4), table: 'crate', label: 'the crates' },
  ],
};
