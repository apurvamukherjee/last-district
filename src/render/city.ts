import * as THREE from 'three/webgpu';
import type { BlockBox, Segment } from '../content/district';
import { rectToWorld } from '../content/placement';
import { mulberry32 } from '../core/math';
import { lampOn } from '../sim/lighting';
import type { GameWorld } from '../sim/world';
import { MeshBatcher, placed, worldBox } from './geometry';
import { drawMasonry } from './textures';
import { peekShared } from './shared';
import { asphaltMaterial, buildStreet, LAMP_CANDELA, type Glow, type Puddle, type Shelter, type StreetVisual } from './world';

/** Streets nearer than this (metres from the camera to the street's footprint) are built in full. */
const LOAD_RADIUS = 125;
/** Built streets further than this are thrown away again; the gap stops streets flapping. */
const UNLOAD_RADIUS = 175;
/** Time a frame may spend building streets, in milliseconds. */
const FRAME_BUDGET = 5;
/** The hero street is seen up close for the whole first chapter, so it gets sharper facades. */
const DETAIL_HERO = 40;
const DETAIL = 28;

const LAMP_LIGHTS = 14;
const SIGN_LIGHTS = 6;
const AREA_LIGHTS = 6;

interface Slot {
  seg: Segment;
  index: number;
  rect: { x0: number; x1: number; z0: number; z1: number };
  far: THREE.Object3D;
  visual: StreetVisual | null;
  building: Generator<void, StreetVisual> | null;
}

/**
 * The district as the camera sees it. Streets near the camera are built in full, a few
 * milliseconds a frame so walking never hitches; further ones show as plain lit blocks, and a
 * skyline closes the horizon. A fixed set of real lights is handed to whichever lamps and signs
 * are nearest, because the renderer recompiles every material whenever the light count changes.
 */
export class City {
  readonly root = new THREE.Group();
  /** Shared with the rain and the wet reflections; changed in place as streets load. */
  readonly glows: Glow[] = [];
  readonly shelters: Shelter[] = [];
  readonly puddles: Puddle[] = [];
  private slots: Slot[];
  private lampLights: THREE.SpotLight[] = [];
  private signLights: THREE.PointLight[] = [];
  private areaLights: THREE.PointLight[] = [];
  private restoredLevel = new Map<THREE.MeshStandardMaterial, number>();
  private farMat: THREE.MeshStandardMaterial;

  constructor(
    readonly world: GameWorld,
    extras: { cores: BlockBox[]; backdrop: BlockBox[] } = { cores: [], backdrop: [] },
  ) {
    this.root.name = 'city';
    const b = world.level.bounds;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0).rotateX(-Math.PI / 2), asphaltMaterial((b.x1 - b.x0) / 8, (b.z1 - b.z0) / 8));
    ground.position.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
    ground.receiveShadow = true;
    this.root.add(ground);

    const farMat = (this.farMat = farFacadeMaterial());
    this.slots = world.segments.map((seg, index) => {
      // The metro is authored in world space and spans its own bounds, not a street's width.
      const local = seg.level.kind === 'underground' ? seg.level.bounds : { x0: -seg.level.span / 2, x1: seg.level.span / 2, z0: -30, z1: 30 };
      const rect = rectToWorld(seg.at, local);
      const far = new MeshBatcher();
      for (const bl of seg.level.buildings) {
        const r = rectToWorld(seg.at, bl);
        addBlock(far, { ...r, h: bl.h });
      }
      const farGroup = far.build(() => farMat, { cast: false });
      this.root.add(farGroup);
      return { seg, index, rect, far: farGroup, visual: null, building: null };
    });

    // Block cores and the city beyond the barricades: never near enough to need detail.
    const blocks = new MeshBatcher();
    for (const c of [...extras.cores, ...extras.backdrop]) addBlock(blocks, c);
    this.root.add(blocks.build(() => farMat, { cast: false }));
    this.root.add(skyline(b));

    for (let i = 0; i < LAMP_LIGHTS; i++) {
      const l = new THREE.SpotLight('#ffbe72', 0, 34, 1.05, 0.75, 2);
      this.lampLights.push(l);
      this.root.add(l, l.target);
    }
    for (let i = 0; i < SIGN_LIGHTS; i++) {
      const l = new THREE.PointLight('#ffffff', 0, 18, 2);
      this.signLights.push(l);
      this.root.add(l);
    }
    for (let i = 0; i < AREA_LIGHTS; i++) {
      const l = new THREE.PointLight('#ffffff', 0, 16, 1.4);
      this.areaLights.push(l);
      this.root.add(l);
    }
  }

  /** Builds every street near a point at once, for the loading screen. */
  prime(x: number, z: number): void {
    for (const s of this.slots) {
      if (dist(s.rect, x, z) > LOAD_RADIUS) continue;
      s.building ??= this.start(s);
      let r = s.building.next();
      while (!r.done) r = s.building.next();
      this.finish(s, r.value);
    }
  }

  /** Streams streets in and out around the camera. */
  stream(x: number, z: number): void {
    for (const s of this.slots) {
      if (s.visual && dist(s.rect, x, z) > UNLOAD_RADIUS) {
        this.drop(s);
      }
    }
    const want = this.slots
      .filter((s) => !s.visual && dist(s.rect, x, z) < LOAD_RADIUS)
      .sort((a, b) => dist(a.rect, x, z) - dist(b.rect, x, z));
    // Keep at most one street in progress so the nearest one finishes first.
    const busy = this.slots.find((s) => s.building);
    const s = busy ?? want[0];
    if (!s) return;
    s.building ??= this.start(s);
    const t0 = performance.now();
    while (performance.now() - t0 < FRAME_BUDGET) {
      const r = s.building.next();
      if (r.done) {
        this.finish(s, r.value);
        break;
      }
    }
  }

  /** Number of streets built in full, for the debug overlay. */
  get loaded(): number {
    return this.slots.filter((s) => s.visual).length;
  }

  private start(s: Slot): Generator<void, StreetVisual> {
    return buildStreet(s.seg.level, s.seg.at, { seed: 900 + s.index * 37, detail: s.seg.id === 'kettle-row' ? DETAIL_HERO : DETAIL });
  }

  private finish(s: Slot, v: StreetVisual): void {
    s.building = null;
    s.visual = v;
    s.far.visible = false;
    this.root.add(v.root);
    this.glows.push(...v.glows);
    this.shelters.push(...v.shelters);
    this.puddles.push(...v.puddles);
  }

  private drop(s: Slot): void {
    const v = s.visual!;
    s.visual = null;
    s.far.visible = true;
    removeAll(this.glows, v.glows);
    removeAll(this.shelters, v.shelters);
    removeAll(this.puddles, v.puddles);
    for (const r of v.restorables) this.restoredLevel.delete(r.mat);
    v.dispose();
  }

  /** Lamp flicker and power, and handing the real lights to the nearest sources. Once per frame. */
  update(cam: THREE.Vector3, time: number, flags: ReadonlySet<string>, dt: number, daylight = 0): void {
    // By day fewer rooms are lit and the lit ones barely show against the daylight.
    this.farMat.emissiveIntensity = 0.55 * (1 - 0.85 * daylight);
    const rooms = peekShared<THREE.MeshStandardMaterial>('window:room-lit');
    if (rooms) rooms.emissiveIntensity = 1.6 * (1 - 0.8 * daylight);
    const lamps = [];
    for (const s of this.slots) {
      const v = s.visual;
      if (!v) continue;
      for (const l of v.lamps) {
        let target = 0;
        if (daylight < 0.5) {
          if (l.def.state === 'flicker' && !flags.has(l.def.flag)) {
            const n = Math.sin(time * 13.1 + l.def.pos.x) * Math.sin(time * 4.7 + l.def.pos.z * 3) + Math.sin(time * 31.7);
            target = n > 0.35 ? 0.9 : n > -0.5 ? 0.25 : 0.02;
          } else target = lampOn(l.def, flags) ? 1 : 0;
        }
        // Restored lamps warm up slowly like sodium bulbs; flicker is instant.
        const rate = l.def.state === 'flicker' && !flags.has(l.def.flag) ? 60 : 1.2;
        l.level += (target - l.level) * Math.min(1, dt * rate);
        (l.bulb.material as THREE.MeshStandardMaterial).emissiveIntensity = 9 * l.level;
        (l.cone.material as THREE.MeshBasicMaterial).opacity = 0.045 * l.level * (1 - daylight);
        l.glow.level = l.level;
        if (l.level > 0.03 && l.def.state !== 'dead') lamps.push(l);
      }
      for (const r of v.restorables) r.mat.emissiveIntensity += ((flags.has(r.flag) ? r.on : 0) - r.mat.emissiveIntensity) * Math.min(1, dt * 1.5);
      for (const a of v.lights) {
        const want = !a.def.flag || flags.has(a.def.flag) ? 1 : 0;
        a.level += (want - a.level) * Math.min(1, dt * 1.5);
      }
    }
    const near = <T extends { pos: THREE.Vector3 } | { head: THREE.Vector3 }>(list: T[], n: number) =>
      list
        .map((x) => ({ x, d: ('head' in x ? x.head : x.pos).distanceToSquared(cam) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, n)
        .map((e) => e.x);

    const lit = near(lamps, LAMP_LIGHTS);
    this.lampLights.forEach((light, i) => {
      const l = lit[i];
      if (!l) {
        light.intensity = 0;
        return;
      }
      light.position.copy(l.head);
      light.target.position.copy(l.target);
      light.intensity = LAMP_CANDELA * l.level;
    });

    const signs = near(
      this.slots.flatMap((s) => s.visual?.signs ?? []),
      SIGN_LIGHTS,
    );
    this.signLights.forEach((light, i) => {
      const s = signs[i];
      light.intensity = s ? 40 * (0.9 + 0.1 * Math.sin(time * (7 + i) + i)) * (1 - daylight * 0.8) : 0;
      if (s) {
        light.position.copy(s.pos);
        light.color.copy(s.color);
      }
    });

    const areas = near(
      this.slots.flatMap((s) => s.visual?.lights.filter((a) => a.level > 0.01) ?? []),
      AREA_LIGHTS,
    );
    this.areaLights.forEach((light, i) => {
      const a = areas[i];
      const waver = a?.def.flicker ? 0.8 + 0.2 * (0.5 + 0.5 * Math.sin(time * 11 + i * 2.1)) * (0.5 + 0.5 * Math.sin(time * 6.7 + i)) : 1;
      light.intensity = a ? a.def.intensity * a.level * waver : 0;
      if (a) {
        light.position.copy(a.pos);
        light.color.set(a.def.color);
        light.distance = a.def.range;
      }
    });
  }
}

function dist(r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number): number {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}

function removeAll<T>(list: T[], gone: T[]): void {
  const set = new Set(gone);
  let w = 0;
  for (const v of list) if (!set.has(v)) list[w++] = v;
  list.length = w;
}

/** A plain block with tiling window bays on its walls and a bare roof. */
function addBlock(batch: MeshBatcher, b: BlockBox): void {
  const geo = worldBox(b.x1 - b.x0, b.h, b.z1 - b.z0, 3.2);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  // Roof and underside sample the texture's solid corner.
  for (let i = 8; i < 16; i++) uv.setXY(i, 0.02, 0.02);
  batch.add('far', geo, placed((b.x0 + b.x1) / 2, b.h / 2, (b.z0 + b.z1) / 2));
}

/**
 * One window bay per world tile (3.2 m), from an 8 x 8 sheet of bays: weathered masonry with a
 * framed, sashed window that is dark, curtained or lit. Seen from a junction or across a block,
 * so it carries the same palette as the near facades without their cost.
 */
function farFacadeMaterial(): THREE.MeshStandardMaterial {
  const size = 1024;
  const cells = 8;
  const cs = size / cells;
  const ppm = cs / 3.2;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const e = document.createElement('canvas');
  e.width = e.height = size;
  const ctx = c.getContext('2d')!;
  const ectx = e.getContext('2d')!;
  const rand = mulberry32(77);
  drawMasonry(ctx, 'brick', 0, 0, size, size, ppm, rand);
  // Soot and damp streaks so no two bays read the same.
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(10,8,6,${0.05 + rand() * 0.12})`;
    ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 10, 20 + rand() * 120);
  }
  ctx.fillStyle = 'rgba(8,10,14,0.45)';
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, size, size);
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      // The top-right bay stays plain masonry for roofs and blank walls.
      if (i === 0 && j === cells - 1) continue;
      const w = 1.15 * ppm;
      const h = 1.75 * ppm;
      const x = i * cs + (cs - w) / 2;
      const y = j * cs + cs * 0.24;
      const roll = rand();
      const lit = roll < 0.11;
      const curtain = !lit && roll < 0.3;
      // Reveal shadow, then glass, sash and sill.
      ctx.fillStyle = '#0b0b0c';
      ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
      if (lit) {
        const warm = rand() < 0.75;
        const g = ctx.createLinearGradient(x, y, x, y + h);
        g.addColorStop(0, warm ? '#c8894a' : '#8ea4c8');
        g.addColorStop(1, warm ? '#6a3e1c' : '#3c4a66');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, h);
        ectx.fillStyle = warm ? '#d08a44' : '#8aa0d0';
        ectx.fillRect(x, y, w, h);
        // A blind half down, or a figure-shaped shadow.
        ctx.fillStyle = 'rgba(30,18,10,0.55)';
        ctx.fillRect(x, y, w, h * (0.2 + rand() * 0.4));
        ectx.fillStyle = 'rgba(0,0,0,0.6)';
        ectx.fillRect(x, y, w, h * 0.3);
      } else {
        const g = ctx.createLinearGradient(x, y, x + w, y + h);
        g.addColorStop(0, '#1c222c');
        g.addColorStop(0.5, '#0d1014');
        g.addColorStop(1, '#161a20');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, h);
        if (curtain) {
          ctx.fillStyle = rand() < 0.5 ? '#2a2420' : '#22262a';
          ctx.fillRect(x + 2, y + 2, w * 0.35, h - 4);
          ctx.fillRect(x + w * 0.65 - 2, y + 2, w * 0.35, h - 4);
        }
      }
      ctx.strokeStyle = rand() < 0.5 ? '#3a3a36' : '#6e6a60';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.5);
      ctx.lineTo(x + w, y + h * 0.5);
      ctx.stroke();
      ctx.fillStyle = '#5c564c';
      ctx.fillRect(x - 4, y + h + 2, w + 8, 5);
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const emissive = new THREE.CanvasTexture(e);
  emissive.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, emissive]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / cells, 1 / cells);
    t.anisotropy = 8;
  }
  return new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.85 });
}

/** Distant towers and rooftops around the district, outside the fog so they frame the sky. */
function skyline(b: { x0: number; x1: number; z0: number; z1: number }): THREE.Object3D {
  const batch = new MeshBatcher();
  const rand = mulberry32(1994);
  const cx = (b.x0 + b.x1) / 2;
  const cz = (b.z0 + b.z1) / 2;
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2 + rand() * 0.03;
    const r = 470 + rand() * 120;
    const w = 18 + rand() * 30;
    const d = 18 + rand() * 30;
    const h = 25 + Math.pow(rand(), 2.2) * 110;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    batch.add('far', worldBox(w, h, d, 3.2), placed(x, h / 2, z, a));
  }
  const mat = farFacadeMaterial();
  mat.fog = false;
  mat.color.set('#5a5e6a');
  mat.emissiveIntensity = 0.4;
  return batch.build(() => mat, { cast: false, receive: false });
}
