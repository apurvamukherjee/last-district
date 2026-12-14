import type { Place } from './streets';

/**
 * Hand-placed buildings, yards and story objects for the generated streets, each in its street's
 * own frame (road along local X, local +Z is the street's left-hand side when facing +X).
 */
const p = (x: number, y: number, z: number) => ({ x, y, z });

export const PLACES: Record<string, Place> = {
  // Gaslight Avenue, south block: Ostrowski's garage, where the generator fuel is kept.
  'gaslight-s': {
    buildings: [
      {
        id: 'garage',
        x0: -14,
        x1: 4,
        z0: 8,
        z1: 24,
        h: 7,
        style: 'concrete',
        faces: 1,
        sign: 'OSTROWSKI AUTO',
        signColor: '#ffb347',
        interior: { floorHeight: 4.5, doors: [{ wall: 'front', x0: -11, x1: -5 }] },
      },
    ],
    props: [
      { id: 'garage-bench', kind: 'counter', pos: p(-11, 0, 21.6), cover: true },
      { id: 'garage-shelf', kind: 'shelf', pos: p(3.4, 0, 18), rotY: Math.PI / 2 },
      { id: 'garage-lamp', kind: 'worklamp', pos: p(-13, 0, 14), rotY: Math.PI / 2 },
    ],
    lights: [{ id: 'garage-lamp', pos: p(-12.6, 2.2, 14), color: '#fff0d6', intensity: 28, range: 16, area: { x0: -14, x1: 4, z0: 8, z1: 24 } }],
    interactables: [{ id: 'fuelcan', pos: p(-11, 1.1, 20.8), radius: 2, prompt: 'take the jerry can', hold: 1 }],
    spawns: [
      { id: 'garage-1', group: 'garage', pos: p(-9, 0, 17), role: 'anchor', outfit: 'crewB', weapon: 'pipe_npc' },
      { id: 'garage-2', group: 'garage', pos: p(1, 0, 21), role: 'anchor', outfit: 'crewA' },
      { id: 'garage-3', group: 'garage', pos: p(-8, 0.15, 6.4), role: 'flanker', outfit: 'crewC', weapon: 'pipe_npc' },
    ],
    nav: [p(-8, 0, 10.5), p(-8, 0, 15), p(-8, 0, 19.5)],
    zones: [{ id: 'garage', x0: -14, x1: 4, z0: 8, z1: 24 }],
    // Ostrowski's old wagon, nosed toward the roller door. The garage is where cars are kept safe.
    cars: [{ id: 'ostrowski-wagon', model: 'wagon', pos: p(-1.5, 0, 16.5), yaw: Math.PI + 0.62, color: '#4a3b2a', owned: true }],
  },

  // Harrow Street: the Kessler Arms, where Tomas rents a ground-floor flat.
  'harrow-c': {
    buildings: [
      {
        id: 'kessler',
        x0: -22,
        x1: 2,
        z0: -26,
        z1: -8,
        h: 15,
        style: 'redbrick',
        faces: -1,
        lit: 0.12,
        interior: { floorHeight: 3.6, doors: [{ wall: 'front', x0: -12, x1: -10.2 }] },
      },
    ],
    props: [
      { id: 'tomas-shelf', kind: 'shelf', pos: p(-21.4, 0, -17), rotY: Math.PI / 2 },
      { id: 'tomas-table', kind: 'counter', pos: p(-6, 0, -20.5), cover: true },
    ],
    nav: [p(-11, 0, -10), p(-11, 0, -15), p(-6, 0, -16), p(-16, 0, -20)],
    zones: [{ id: 'tomas-flat', x0: -22, x1: 2, z0: -26, z1: -8 }],
  },

  // Mercer Avenue: the closed Kettle Row metro entrance in a small plaza.
  'mercer-n': {
    clear: [{ side: 1, x0: -9, x1: 9 }],
    walls: [
      { id: 'plaza-w', x0: -9.4, x1: -9, z0: 8, z1: 24, h: 6, style: 'brick' },
      { id: 'plaza-e', x0: 9, x1: 9.4, z0: 8, z1: 24, h: 6, style: 'brick' },
      { id: 'plaza-back', x0: -9.4, x1: 9.4, z0: 24, z1: 24.6, h: 6, style: 'brick' },
    ],
    props: [
      { id: 'metro-gate', kind: 'metrogate', pos: p(0, 0, 22.6), rotY: Math.PI },
      { id: 'metro-barrel', kind: 'firebarrel', pos: p(-4, 0, 12.5) },
    ],
    lights: [
      { id: 'metro-barrel', pos: p(-4, 1.5, 12.5), color: '#ff9a45', intensity: 22, range: 16, flicker: true, area: { x0: -9, x1: 9, z0: 8, z1: 24 } },
      { id: 'metro-sign', pos: p(0, 3.6, 21.6), color: '#cfe0ff', intensity: 8, range: 9 },
    ],
    interactables: [
      { id: 'metrogate', pos: p(0, 1.2, 21.4), radius: 2.4, prompt: 'cut the padlock', hold: 3 },
      { id: 'metro-down-kettle', pos: p(0, 1.2, 21.2), radius: 2.4, prompt: 'go down to the metro', use: 'travel', to: { x: 103, y: -40, z: 45 }, toYaw: 0, showIf: 'gateOpen' },
    ],
    spawns: [
      { id: 'metro-1', group: 'metro', pos: p(-5, 0, 19), role: 'anchor', outfit: 'crewB', weapon: 'shotgun_npc' },
      { id: 'metro-2', group: 'metro', pos: p(5, 0, 15), role: 'anchor', outfit: 'crewA' },
      { id: 'metro-3', group: 'metro', pos: p(2, 0.15, 5.4), role: 'flanker', outfit: 'crewC', weapon: 'pipe_npc' },
    ],
    lanes: [{ x0: -9, x1: 9, z0: 8, z1: 24 }],
    nav: [p(0, 0, 10), p(-5, 0, 16), p(5, 0, 16)],
    zones: [{ id: 'metro-plaza', x0: -9, x1: 9, z0: 8, z1: 24 }],
  },

  // Mercer Avenue in the Heights: Halvorsen station's entrance, open and still lit.
  'mercer-h2': {
    clear: [{ side: 1, x0: -9, x1: 9 }],
    walls: [
      { id: 'hplaza-w', x0: -9.4, x1: -9, z0: 8, z1: 24, h: 5, style: 'brick' },
      { id: 'hplaza-e', x0: 9, x1: 9.4, z0: 8, z1: 24, h: 5, style: 'brick' },
      { id: 'hplaza-back', x0: -9.4, x1: 9.4, z0: 24, z1: 24.6, h: 5, style: 'brick' },
    ],
    props: [
      { id: 'halv-entrance', kind: 'metroentrance', pos: p(0, 0, 19.4), rotY: Math.PI },
      { id: 'halv-newsbox', kind: 'newsbox', pos: p(-6.5, 0, 10) },
      { id: 'halv-phone-top', kind: 'phonebooth', pos: p(7.6, 0, 13), rotY: -Math.PI / 2 },
    ],
    lights: [{ id: 'halv-entrance', pos: p(0, 3.4, 18), color: '#dfe8ff', intensity: 12, range: 12, area: { x0: -9, x1: 9, z0: 8, z1: 24 } }],
    interactables: [
      { id: 'metro-down-halvorsen', pos: p(0, 1.2, 17.6), radius: 2.6, prompt: 'go down to the metro', use: 'travel', to: { x: 103, y: -40, z: 345 }, toYaw: Math.PI },
    ],
    nav: [p(0, 0, 12), p(-5, 0, 18), p(5, 0, 18)],
    zones: [{ id: 'metro-plaza-h', x0: -9, x1: 9, z0: 8, z1: 24 }],
  },

  // Tanner Street, east: the Kestrel Security depot, fenced and lit by its own generator.
  'tanner-e': {
    clear: [{ side: 1, x0: -36, x1: 20 }],
    buildings: [{ id: 'depot-office', x0: -32, x1: -20, z0: 22, z1: 33, h: 4.5, style: 'concrete', faces: 1, sign: 'KESTREL SECURITY', signColor: '#9ad0ff', lit: 0.6 }],
    walls: [
      { id: 'depot-front-w', x0: -36, x1: -6, z0: 8.3, z1: 8.6, h: 3.2, style: 'fence' },
      { id: 'depot-front-e', x0: 2, x1: 20, z0: 8.3, z1: 8.6, h: 3.2, style: 'fence' },
      { id: 'depot-side-w', x0: -36.3, x1: -36, z0: 8.3, z1: 34, h: 3.2, style: 'fence' },
      { id: 'depot-side-e', x0: 20, x1: 20.3, z0: 8.3, z1: 34, h: 3.2, style: 'fence' },
      { id: 'depot-back', x0: -36.3, x1: 20.3, z0: 34, z1: 34.6, h: 5, style: 'brick' },
    ],
    props: [
      { id: 'duty-board', kind: 'board', pos: p(-26, 0, 20.4), rotY: Math.PI },
      { id: 'kestrel-van-1', kind: 'van', pos: p(-12, 0, 18), rotY: Math.PI / 2, color: '#d9dcd8', cover: true },
      { id: 'kestrel-van-2', kind: 'van', pos: p(-4, 0, 26), rotY: 0.1, color: '#d9dcd8', cover: true },
      { id: 'kestrel-van-3', kind: 'van', pos: p(10, 0, 20), rotY: Math.PI / 2 - 0.05, color: '#d9dcd8', cover: true },
      { id: 'depot-crates-1', kind: 'crates', pos: p(14, 0, 30), cover: true },
      { id: 'depot-crates-2', kind: 'crates', pos: p(-16, 0, 30), rotY: 0.4, cover: true },
      { id: 'depot-dump', kind: 'dumpster', pos: p(2, 0, 32.4), color: '#2f3b52', cover: true },
    ],
    interactables: [{ id: 'dutyboard', pos: p(-26, 1.3, 19.4), radius: 2.1, prompt: 'read the duty board', hold: 2 }],
    spawns: [
      { id: 'depot-1', group: 'depot', pos: p(-28, 0, 14), role: 'anchor', outfit: 'kestrelA', patrol: [p(-28, 0, 14), p(-16, 0, 13)] },
      { id: 'depot-2', group: 'depot', pos: p(6, 0, 14), role: 'anchor', outfit: 'kestrelB', patrol: [p(6, 0, 14), p(16, 0, 26), p(4, 0, 30)] },
      { id: 'depot-3', group: 'depot', pos: p(-14, 0, 28), role: 'flanker', outfit: 'kestrelA', patrol: [p(-14, 0, 28), p(-8, 0, 31), p(-16, 0, 23)] },
    ],
    lanes: [{ x0: -36, x1: 20, z0: 8.6, z1: 34 }],
    lights: [
      { id: 'depot-flood-1', pos: p(-26, 6, 12), color: '#dfe8ff', intensity: 60, range: 30, area: { x0: -36, x1: -8, z0: 8, z1: 34 } },
      { id: 'depot-flood-2', pos: p(10, 6, 30), color: '#dfe8ff', intensity: 60, range: 30, area: { x0: -8, x1: 20, z0: 8, z1: 34 } },
    ],
    nav: [p(-2, 0, 10), p(-2, 0, 15), p(-20, 0, 14), p(-20, 0, 19), p(-28, 0, 16), p(4, 0, 14), p(15, 0, 14), p(15, 0, 25), p(4, 0, 30), p(-10, 0, 30), p(-30, 0, 30)],
    zones: [{ id: 'depot', x0: -36, x1: 20, z0: 8.6, z1: 34 }],
  },

  // Tanner Street: St. Brendan's parish hall, where the soup kitchen runs.
  'tanner-c': {
    buildings: [{ id: 'hall', x0: -10, x1: 14, z0: 8, z1: 26, h: 10, style: 'stone', faces: 1, sign: "ST. BRENDAN'S HALL", signColor: '#ffe9b0', lit: 0.4 }],
    npcs: [{ id: 'marta', name: 'Sister Marta', pos: p(5, 0.15, 6.8), yaw: Math.PI, outfit: 'marta' }],
    interactables: [{ id: 'marta', pos: p(5, 1.3, 6.1), radius: 2.4, prompt: 'Talk to Sister Marta' }],
  },

  // Kettle Row, west: a yard the looters use as a stash.
  'kettle-w': {
    clear: [{ side: -1, x0: 8, x1: 24 }],
    walls: [
      { id: 'yard-w', x0: 7.6, x1: 8, z0: -28, z1: -8, h: 4, style: 'brick' },
      { id: 'yard-e', x0: 24, x1: 24.4, z0: -28, z1: -8, h: 4, style: 'brick' },
      { id: 'yard-back', x0: 7.6, x1: 24.4, z0: -28.6, z1: -28, h: 4, style: 'brick' },
      { id: 'yard-front-w', x0: 8, x1: 13, z0: -8.6, z1: -8.3, h: 2.6, style: 'fence' },
      { id: 'yard-front-e', x0: 17, x1: 24, z0: -8.6, z1: -8.3, h: 2.6, style: 'fence' },
    ],
    props: [
      { id: 'yard-crates-1', kind: 'crates', pos: p(11, 0, -24), cover: true },
      { id: 'yard-crates-2', kind: 'crates', pos: p(20, 0, -18), rotY: 0.7, cover: true },
      { id: 'yard-car', kind: 'sedan', pos: p(16, 0, -14), rotY: 1.4, color: '#2b2b30', cover: true },
      { id: 'fusebox-kw', kind: 'cabinet', pos: p(-25, 0.15, -7.7) },
      { id: 'yard-dump', kind: 'dumpster', pos: p(21, 0, -25.6), color: '#24432f', cover: true },
      { id: 'yard-barrel', kind: 'firebarrel', pos: p(16, 0, -19.5) },
    ],
    lights: [{ id: 'yard-barrel', pos: p(16, 1.5, -19.5), color: '#ff9a45', intensity: 22, range: 16, flicker: true, area: { x0: 8, x1: 24, z0: -28, z1: -8.6 } }],
    npcs: [{ id: 'hal-yard', name: 'Hal Brennan', pos: p(12, 0, -22), yaw: 0, outfit: 'hal', showIf: 'halInYard', hideIf: 'halHome' }],
    interactables: [
      { id: 'hal-yard', pos: p(12, 1.2, -21.3), radius: 2.4, prompt: 'Talk to Hal', showIf: 'halInYard', hideIf: 'halHome' },
      { id: 'fusebox-kw', pos: p(-25, 1.0, -7.0), radius: 1.8, prompt: 'fix the fuse box', hold: 2 },
    ],
    spawns: [
      { id: 'yard-1', group: 'yard', pos: p(14, 0, -15), role: 'anchor', outfit: 'crewA', weapon: 'pipe_npc' },
      { id: 'yard-2', group: 'yard', pos: p(18, 0, -21), role: 'anchor', outfit: 'crewC', weapon: 'pipe_npc' },
    ],
    lanes: [{ x0: 8, x1: 24, z0: -28, z1: -8.6 }],
    nav: [p(15, 0, -10), p(12, 0, -16), p(12, 0, -21), p(18, 0, -23)],
    zones: [{ id: 'yard', x0: 8, x1: 24, z0: -28, z1: -8.6 }],
  },

  // Quay Avenue: the Pier Nine crew's meeting place, a service yard behind a gate.
  'quay-n': {
    clear: [{ side: -1, x0: -6, x1: 14 }],
    walls: [
      { id: 'service-w', x0: -6.4, x1: -6, z0: -26, z1: -8, h: 5, style: 'concrete' },
      { id: 'service-e', x0: 14, x1: 14.4, z0: -26, z1: -8, h: 5, style: 'concrete' },
      { id: 'service-back', x0: -6.4, x1: 14.4, z0: -26.6, z1: -26, h: 5, style: 'concrete' },
      { id: 'service-front-w', x0: -6, x1: 1, z0: -8.6, z1: -8.3, h: 3, style: 'fence' },
      { id: 'service-front-e', x0: 6, x1: 14, z0: -8.6, z1: -8.3, h: 3, style: 'fence' },
    ],
    props: [
      { id: 'service-van', kind: 'van', pos: p(8, 0, -16), rotY: 0.3, color: '#3c4a2a', cover: true },
      { id: 'service-crates', kind: 'crates', pos: p(-2, 0, -20), cover: true },
      { id: 'service-dump', kind: 'dumpster', pos: p(10, 0, -24), color: '#2f3b52', cover: true },
      { id: 'service-crates-2', kind: 'crates', pos: p(0, 0, -13), rotY: 0.5, cover: true },
      { id: 'service-lamp', kind: 'worklamp', pos: p(12.6, 0, -11), rotY: -Math.PI * 0.75 },
    ],
    lights: [{ id: 'service-lamp', pos: p(11.8, 2.2, -12), color: '#fff0d6', intensity: 28, range: 18, area: { x0: -6, x1: 14, z0: -26, z1: -8.6 } }],
    interactables: [{ id: 'ledger', pos: p(-2, 1.2, -18.8), radius: 2, prompt: "Take Hal's ledger" }],
    spawns: [
      { id: 'ledger-1', group: 'ledger', pos: p(2, 0, -14), role: 'anchor', outfit: 'crewA' },
      { id: 'ledger-2', group: 'ledger', pos: p(9, 0, -21), role: 'anchor', outfit: 'crewB' },
      { id: 'ledger-3', group: 'ledger', pos: p(-3, 0, -23.5), role: 'flanker', outfit: 'crewC', weapon: 'pipe_npc' },
    ],
    lanes: [{ x0: -6, x1: 14, z0: -26, z1: -8.6 }],
    nav: [p(3.5, 0, -10), p(3.5, 0, -15), p(-2, 0, -16), p(4, 0, -22), p(11, 0, -12)],
    zones: [{ id: 'service-yard', x0: -6, x1: 14, z0: -26, z1: -8.6 }],
  },

  // Fuse boxes for Della's job: each brings one street's dead lamps back.
  'gaslight-n': {
    props: [{ id: 'fusebox-gn', kind: 'cabinet', pos: p(-25, 0.15, -7.7) }],
    interactables: [{ id: 'fusebox-gn', pos: p(-25, 1.0, -7.0), radius: 1.8, prompt: 'fix the fuse box', hold: 2 }],
  },
  'harrow-w': {
    props: [{ id: 'fusebox-hw', kind: 'cabinet', pos: p(10, 0.15, 7.7), rotY: Math.PI }],
    interactables: [{ id: 'fusebox-hw', pos: p(10, 1.0, 7.0), radius: 1.8, prompt: 'fix the fuse box', hold: 2 }],
  },
};
