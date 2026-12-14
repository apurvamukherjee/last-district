import type { PropDef } from './schemas';

/** Collision boxes per prop kind in local space (length along local X). Rendering builds its own detail around these. */
export interface LocalBox {
  c: [number, number, number];
  h: [number, number, number];
}

export const PROP_BOXES: Record<PropDef['kind'], LocalBox[]> = {
  sedan: [
    { c: [0, 0.55, 0], h: [2.3, 0.42, 0.9] },
    { c: [-0.25, 1.12, 0], h: [1.15, 0.3, 0.8] },
  ],
  van: [{ c: [0, 1.15, 0], h: [2.6, 1.05, 1.0] }],
  bus: [{ c: [0, 1.6, 0], h: [5.5, 1.5, 1.25] }],
  dumpster: [{ c: [0, 0.65, 0], h: [0.95, 0.65, 0.55] }],
  stall: [{ c: [0, 0.5, 0], h: [1.2, 0.5, 0.6] }],
  crates: [{ c: [0, 0.65, 0], h: [0.8, 0.65, 0.8] }],
  counter: [{ c: [0, 0.52, 0], h: [2.0, 0.52, 0.4] }],
  washer: [{ c: [0, 0.5, 0], h: [0.35, 0.5, 0.35] }],
  phonebooth: [{ c: [0, 1.15, 0], h: [0.5, 1.15, 0.5] }],
  newsbox: [{ c: [0, 0.5, 0], h: [0.25, 0.5, 0.22] }],
  hydrant: [{ c: [0, 0.4, 0], h: [0.17, 0.4, 0.17] }],
  barrier: [{ c: [0, 0.55, 0], h: [1.2, 0.55, 0.25] }],
  pillar: [{ c: [0, 2.3, 0], h: [0.22, 2.3, 0.22] }],
  shelf: [{ c: [0, 1.0, 0], h: [1.2, 1.0, 0.25] }],
  cot: [{ c: [0, 0.22, 0], h: [0.95, 0.22, 0.38] }],
  generator: [{ c: [0, 0.55, 0], h: [0.8, 0.55, 0.5] }],
  // The gate across the top of the stairs: a grille the player can't pass until it's cut.
  metrogate: [{ c: [0, 1.3, 0], h: [2.2, 1.3, 0.12] }],
  board: [{ c: [0, 1.0, 0], h: [0.9, 1.0, 0.12] }],
  cabinet: [{ c: [0, 0.65, 0], h: [0.4, 0.65, 0.2] }],
  radiodesk: [{ c: [0, 0.45, 0], h: [0.9, 0.45, 0.4] }],
  firebarrel: [{ c: [0, 0.45, 0], h: [0.3, 0.45, 0.3] }],
  lantern: [{ c: [0, 0.15, 0], h: [0.1, 0.15, 0.1] }],
  cablereel: [{ c: [0, 0.7, 0], h: [0.75, 0.7, 0.6] }],
  metrocar: [{ c: [0, 1.75, 0], h: [8.1, 1.75, 1.45] }],
  metroentrance: [
    { c: [-2.3, 0.55, 0], h: [0.06, 0.55, 2.2] },
    { c: [2.3, 0.55, 0], h: [0.06, 0.55, 2.2] },
    { c: [0, 0.55, -2.2], h: [2.3, 0.55, 0.06] },
  ],
  worklamp: [{ c: [0, 0.9, 0], h: [0.25, 0.9, 0.25] }],
};

/** World-space footprint corners of a prop's first box, used to place cover points. */
export function propFootprint(p: PropDef): { cx: number; cz: number; hx: number; hz: number; rot: number; height: number } {
  const boxes = PROP_BOXES[p.kind];
  let hx = 0;
  let hz = 0;
  let top = 0;
  for (const b of boxes) {
    hx = Math.max(hx, Math.abs(b.c[0]) + b.h[0]);
    hz = Math.max(hz, Math.abs(b.c[2]) + b.h[2]);
    top = Math.max(top, b.c[1] + b.h[1]);
  }
  return { cx: p.pos.x, cz: p.pos.z, hx, hz, rot: p.rotY, height: top };
}
