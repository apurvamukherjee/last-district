import * as THREE from 'three/webgpu';
import type { BuildingDef, LampDef, LevelDef } from '../content/schemas';
import { mulberry32 } from '../core/math';
import { interiorWalls, SIDEWALK_HEIGHT } from '../sim/levelPhysics';
import { addDressing } from './dressing';
import { MeshBatcher, placed, worldBox } from './geometry';
import { addProp, propMaterial } from './props';
import {
  asphaltTextures,
  facadeTextures,
  puddleTexture,
  roomAtlas,
  sidewalkNormal,
  sidewalkTexture,
  signTexture,
  stencilTexture,
  tileTexture,
  wallNormal,
  wallTexture,
  type WindowRect,
} from './textures';

export interface LampVisual {
  def: LampDef;
  light: THREE.SpotLight | null;
  bulb: THREE.Mesh;
  cone: THREE.Mesh;
  head: THREE.Vector3;
  /** 0..1 current brightness. */
  level: number;
}

/** A bright source whose reflection is smeared across the wet road. */
export interface Glow {
  pos: THREE.Vector3;
  color: THREE.Color;
  /** Current strength 0..1. */
  level: number;
  size: number;
}

/** A place where rain does not reach the ground (roof, canopy, awning). */
export interface Shelter {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Height of the roof or drip edge. */
  y: number;
  /** Edges along which water drips, as [x0, z0, x1, z1] segments at height y. */
  drips: [number, number, number, number][];
}

export interface Puddle {
  x: number;
  z: number;
  y: number;
  r: number;
}

export interface WorldVisual {
  root: THREE.Group;
  lamps: LampVisual[];
  /** Lights and emissive parts that come on when power is restored. */
  restorables: { mat: THREE.MeshStandardMaterial; on: number }[];
  signLights: THREE.PointLight[];
  interiorLight: THREE.PointLight;
  glows: Glow[];
  shelters: Shelter[];
  puddles: Puddle[];
}

const BULB_ON = new THREE.Color('#ffcf8a');
/** Peak lamp intensity in candela; with physical falloff this gives a clear pool under each head. */
export const LAMP_CANDELA = 260;
/** Depth of the rooms behind the street facades. */
const ROOM_DEPTH = 1.6;

function coneTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // alphaMap reads the green channel, so the fade is drawn in grey. Brighter at the core and
  // fading toward the edges and the ground, so the cone reads as lit rain rather than a solid.
  const img = ctx.createImageData(64, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const v = y / 127;
      const u = Math.sin((x / 63) * Math.PI);
      const a = Math.pow(1 - v, 1.4) * (0.35 + 0.65 * u * u) * 235;
      const i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = a;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

function fenceTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#8a8d90';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(64, 64);
  ctx.moveTo(64, 0);
  ctx.lineTo(0, 64);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function wallMaterial(style: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: wallTexture(style),
    normalMap: wallNormal(style),
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.78,
    metalness: 0,
  });
}

export function buildWorld(level: LevelDef): WorldVisual {
  const root = new THREE.Group();
  root.name = 'world';
  const restorables: WorldVisual['restorables'] = [];
  const glows: Glow[] = [];
  const shelters: Shelter[] = [];
  const puddles: Puddle[] = [];

  // ---- ground ---------------------------------------------------------
  const asphalt = asphaltTextures();
  for (const t of [asphalt.map, asphalt.rough, asphalt.normal]) t.repeat.set(30, 20);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 160).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: asphalt.map,
      roughnessMap: asphalt.rough,
      normalMap: asphalt.normal,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 1,
      metalness: 0,
      color: '#8c8c90',
    }),
  );
  road.receiveShadow = true;
  root.add(road);

  // Lane markings: worn paint, glossy where wet.
  const lineMat = new THREE.MeshStandardMaterial({ color: '#a8913f', roughness: 0.35 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: '#9a9890', roughness: 0.4 });
  const lines = new MeshBatcher();
  const rnd = mulberry32(5);
  for (const z of [0.09, -0.09]) for (let x = -76; x < 76; x += 6) lines.add('line', new THREE.PlaneGeometry(3 - rnd() * 0.4, 0.12).rotateX(-Math.PI / 2), placed(x, 0.006, z));
  // Parking bay ticks along both curbs and a crosswalk at the east end.
  for (let x = -70; x < 70; x += 6.5) for (const z of [3.9, -3.9]) lines.add('edge', new THREE.PlaneGeometry(0.1, 1.2).rotateX(-Math.PI / 2), placed(x, 0.006, z));
  for (let z = -4.4; z <= 4.4; z += 0.9) lines.add('edge', new THREE.PlaneGeometry(2.4, 0.45).rotateX(-Math.PI / 2), placed(61, 0.006, z));
  root.add(lines.build((k) => (k === 'line' ? lineMat : edgeMat), { cast: false }));

  const walk = sidewalkTexture();
  const walkMat = new THREE.MeshStandardMaterial({ map: walk, normalMap: sidewalkNormal(), roughness: 0.55, color: '#b0aca4' });
  const walkBatch = new MeshBatcher();
  for (const z of [6.5, -6.5]) walkBatch.add('walk', worldBox(156, SIDEWALK_HEIGHT, 3), placed(0, SIDEWALK_HEIGHT / 2, z));
  root.add(walkBatch.build(() => walkMat, { cast: false }));
  const curbMat = new THREE.MeshStandardMaterial({ color: '#8a8780', roughness: 0.5, normalMap: wallNormal('concrete') });
  const curbs = new MeshBatcher();
  for (const z of [5.04, -5.04]) curbs.add('curb', worldBox(156, SIDEWALK_HEIGHT + 0.01, 0.16, 1), placed(0, SIDEWALK_HEIGHT / 2, z));
  root.add(curbs.build(() => curbMat, { cast: false }));
  // Gutters: a darker, wetter strip along each curb.
  const gutterMat = new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.08, transparent: true, opacity: 0.7, depthWrite: false });
  for (const z of [4.8, -4.8]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(156, 0.36).rotateX(-Math.PI / 2), gutterMat);
    g.position.set(0, 0.004, z);
    g.renderOrder = 1;
    root.add(g);
  }

  // Standing water: irregular puddles with a near-mirror surface.
  const puddleMats = [11, 23, 37].map(
    (seed) =>
      new THREE.MeshStandardMaterial({
        color: '#07080a',
        roughness: 0.03,
        metalness: 0.15,
        alphaMap: puddleTexture(seed),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
  );
  const pr = mulberry32(808);
  const addPuddle = (x: number, y: number, z: number, r: number, i: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2 * (0.6 + pr() * 0.4)).rotateX(-Math.PI / 2), puddleMats[i % 3]!);
    m.rotation.y = pr() * Math.PI;
    m.position.set(x, y, z);
    m.renderOrder = 2;
    m.receiveShadow = true;
    root.add(m);
    puddles.push({ x, z, y, r: r * 0.7 });
  };
  for (let i = 0; i < 46; i++) {
    const onWalk = pr() < 0.25;
    const x = -66 + pr() * 132;
    const z = onWalk ? (pr() < 0.5 ? 1 : -1) * (5.6 + pr() * 2.2) : (pr() - 0.5) * 9.4;
    addPuddle(x, onWalk ? SIDEWALK_HEIGHT + 0.004 : 0.008, z, onWalk ? 0.6 + pr() * 1.0 : 1.2 + pr() * 2.4, i);
  }
  for (let i = 0; i < 12; i++) addPuddle(-42 + pr() * 72, 0.008, 23 + pr() * 6, 0.8 + pr() * 1.6, i);

  // ---- buildings --------------------------------------------------------
  const walls = new MeshBatcher();
  const floors = new MeshBatcher();
  const windowParts = new MeshBatcher();
  for (const b of level.buildings) {
    const bottom = b.interior ? b.interior.floorHeight + 0.3 : b.y0;
    // The street face is a separate plane with window openings; the masonry box starts
    // ROOM_DEPTH behind it, and the rooms seen through the windows fill the gap.
    const z0 = b.faces === 1 ? b.z0 + ROOM_DEPTH : b.z0;
    const z1 = b.faces === 1 ? b.z1 : b.z1 - ROOM_DEPTH;
    const zs = b.faces === 1 ? b.z0 + ROOM_DEPTH / 2 : b.z1 - ROOM_DEPTH / 2;
    if (b.interior) {
      for (const w of interiorWalls(b)) {
        walls.add(b.style, worldBox(w.half.x * 2, w.half.y * 2, w.half.z * 2), placed(w.center.x, w.center.y, w.center.z));
      }
      floors.add(
        b.id === 'laundromat' ? 'tile-a' : 'tile-b',
        new THREE.PlaneGeometry(b.x1 - b.x0 - 0.6, Math.abs(b.z1 - b.z0) - 0.6).rotateX(-Math.PI / 2),
        placed((b.x0 + b.x1) / 2, 0.012, (b.z0 + b.z1) / 2),
      );
      // The shop's ceiling slab spans the full depth.
      walls.add(b.style, worldBox(b.x1 - b.x0, 0.3, b.z1 - b.z0), placed((b.x0 + b.x1) / 2, bottom - 0.15, (b.z0 + b.z1) / 2));
      shelters.push({ x0: b.x0, x1: b.x1, z0: Math.min(b.z0, b.z1), z1: Math.max(b.z0, b.z1), y: b.interior.floorHeight, drips: [] });
    }
    walls.add(b.style, worldBox(b.x1 - b.x0, b.h - bottom, z1 - z0), placed((b.x0 + b.x1) / 2, (bottom + b.h) / 2, (z0 + z1) / 2));
    // End walls and roof close the gap behind the facade.
    for (const x of [b.x0 + 0.15, b.x1 - 0.15]) walls.add(b.style, worldBox(0.3, b.h - bottom, ROOM_DEPTH), placed(x, (bottom + b.h) / 2, zs));
    walls.add('concrete', worldBox(b.x1 - b.x0, 0.3, ROOM_DEPTH), placed((b.x0 + b.x1) / 2, b.h - 0.15, zs));
    shelters.push({ x0: b.x0, x1: b.x1, z0: Math.min(b.z0, b.z1), z1: Math.max(b.z0, b.z1), y: b.h, drips: [] });
    root.add(facade(b, restorables, windowParts));
  }
  for (const w of level.walls) {
    if (w.style === 'invisible') continue;
    walls.add(w.style === 'fence' ? 'fence' : w.style, worldBox(w.x1 - w.x0, w.h, w.z1 - w.z0), placed((w.x0 + w.x1) / 2, w.y0 + w.h / 2, (w.z0 + w.z1) / 2));
    shelters.push({ x0: w.x0, x1: w.x1, z0: w.z0, z1: w.z1, y: w.y0 + w.h, drips: [] });
  }
  // Covered market canopy over the south lot, with a gutter lip that drips along its edges.
  walls.add('concrete', worldBox(28, 0.3, 14), placed(-36, 4.75, -15));
  walls.add('concrete', worldBox(28, 0.25, 0.12), placed(-36, 4.55, -8.06));
  shelters.push({ x0: -50, x1: -22, z0: -22, z1: -8, y: 4.45, drips: [[-50, -8, -22, -8], [-50, -8, -50, -22], [-22, -8, -22, -22]] });
  // Roof parapets and cornices break up the skyline.
  for (const b of level.buildings) {
    const z = b.faces === 1 ? b.z0 + 0.15 : b.z1 - 0.15;
    walls.add('concrete', worldBox(b.x1 - b.x0, 0.6, 0.3), placed((b.x0 + b.x1) / 2, b.h + 0.3, z));
    walls.add('concrete', worldBox(b.x1 - b.x0 + 0.2, 0.2, 0.5), placed((b.x0 + b.x1) / 2, b.h - 0.1, b.faces === 1 ? b.z0 - 0.15 : b.z1 + 0.15));
  }
  const fenceMap = fenceTexture();
  root.add(
    walls.build((key) =>
      key === 'fence'
        ? new THREE.MeshStandardMaterial({ map: fenceMap, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 })
        : wallMaterial(key),
    ),
  );
  root.add(
    floors.build(
      (key) =>
        new THREE.MeshStandardMaterial({
          map: key === 'tile-a' ? tileTexture('#d8d4c8', '#3c5f66') : tileTexture('#5a4632', '#4a3a2a'),
          roughness: 0.3,
        }),
      { cast: false },
    ),
  );
  const rooms = roomAtlas();
  root.add(windowParts.build((key) => windowMaterial(key, rooms), { cast: false }));

  // ---- props ------------------------------------------------------------
  const props = new MeshBatcher();
  for (const p of level.props) addProp(props, p);
  const vanLogo = stencilTexture('KESTREL ELECTRIC', '#1d3c6e', '#d9dcd8');
  root.add(props.build((key) => propMaterial(key, { vanLogo })));
  for (const p of level.props) {
    if (p.kind === 'stall') shelters.push({ x0: p.pos.x - 1.3, x1: p.pos.x + 1.3, z0: p.pos.z - 0.65, z1: p.pos.z + 0.85, y: 2.0, drips: [] });
  }

  // ---- street dressing: litter, posters, fire escapes, wires, drains ------
  root.add(addDressing(level, shelters));

  // ---- street lamps -------------------------------------------------------
  const lampBatch = new MeshBatcher();
  const lampMat = new THREE.MeshStandardMaterial({ color: '#2a2d30', roughness: 0.45, metalness: 0.8 });
  const lamps: LampVisual[] = [];
  const coneTex = coneTexture();
  for (const l of level.lamps) {
    const arm = 1.8 * l.facing;
    // Pole on a plinth, curved arm, cobra-head housing.
    lampBatch.add('pole', new THREE.CylinderGeometry(0.2, 0.24, 0.5, 12), placed(l.pos.x, l.pos.y + 0.25, l.pos.z));
    lampBatch.add('pole', new THREE.CylinderGeometry(0.07, 0.12, 5.6, 12), placed(l.pos.x, l.pos.y + 2.8, l.pos.z));
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 5.5, 0), new THREE.Vector3(0, 6.35, 0), new THREE.Vector3(0, 6.05, -arm));
    lampBatch.add('pole', new THREE.TubeGeometry(curve, 12, 0.05, 6), placed(l.pos.x, l.pos.y, l.pos.z));
    const housing = new THREE.SphereGeometry(0.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.9, 0.42, 1.5);
    lampBatch.add('pole', housing, placed(l.pos.x, l.pos.y + 5.95, l.pos.z - arm));
    const head = new THREE.Vector3(l.pos.x, l.pos.y + 5.9, l.pos.z - arm);
    const bulbMat = new THREE.MeshStandardMaterial({ color: '#222', emissive: BULB_ON, emissiveIntensity: 0 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.85, 0.25, 1.4), bulbMat);
    bulb.position.copy(head);
    root.add(bulb);
    const coneMat = new THREE.MeshBasicMaterial({
      color: '#ffcf8a',
      alphaMap: coneTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 3.4, 5.7, 24, 1, true), coneMat);
    cone.position.set(head.x, head.y - 2.85, head.z);
    cone.renderOrder = 10;
    root.add(cone);
    let light: THREE.SpotLight | null = null;
    if (l.state !== 'dead') {
      light = new THREE.SpotLight('#ffbe72', 0, 34, 1.05, 0.75, 2);
      light.position.copy(head);
      light.target.position.set(head.x, 0, head.z - arm * 0.6);
      root.add(light, light.target);
    }
    lamps.push({ def: l, light, bulb, cone, head, level: 0 });
    glows.push({ pos: head.clone(), color: new THREE.Color('#ffb860'), level: 0, size: 1 });
  }
  root.add(lampBatch.build(() => lampMat));

  // ---- sign glow lights (a fixed set so the light count never changes) -----
  const signLights: THREE.PointLight[] = [];
  for (const b of level.buildings) {
    if (!b.sign) continue;
    const pl = new THREE.PointLight(b.signColor ?? '#fff', 40, 18, 2);
    const z = b.faces === 1 ? b.z0 - 1.2 : b.z1 + 1.2;
    pl.position.set((b.x0 + b.x1) / 2, signHeight(b) - 0.3, z);
    root.add(pl);
    signLights.push(pl);
    glows.push({
      pos: new THREE.Vector3(pl.position.x, signHeight(b), b.faces === 1 ? b.z0 - 0.1 : b.z1 + 0.1),
      color: new THREE.Color(b.signColor ?? '#fff'),
      level: 1,
      size: 1.6,
    });
  }
  // Laundromat ceiling light, dark until the breaker is thrown.
  const interiorLight = new THREE.PointLight('#e8f4ff', 0, 16, 1.4);
  interiorLight.position.set(-38, 3.6, 15);
  root.add(interiorLight);

  return { root, lamps, restorables, signLights, interiorLight, glows, shelters, puddles };
}

function windowMaterial(key: string, rooms: THREE.Texture): THREE.Material {
  switch (key) {
    case 'room-lit':
      return new THREE.MeshStandardMaterial({ map: rooms, emissiveMap: rooms, emissive: '#ffffff', emissiveIntensity: 1.6, roughness: 0.9 });
    case 'room-dark':
      return new THREE.MeshStandardMaterial({ map: rooms, color: '#26272b', emissiveMap: rooms, emissive: '#3a4660', emissiveIntensity: 0.05, roughness: 0.9 });
    case 'roomside-lit':
      return new THREE.MeshStandardMaterial({ color: '#2a1c10', emissive: '#8a5426', emissiveIntensity: 0.5, roughness: 1, side: THREE.DoubleSide });
    case 'roomside-dark':
      return new THREE.MeshStandardMaterial({ color: '#08090b', roughness: 1, side: THREE.DoubleSide });
    case 'glass':
      return new THREE.MeshStandardMaterial({ color: '#1a2028', roughness: 0.04, metalness: 0.9, transparent: true, opacity: 0.32, depthWrite: false });
    case 'frame':
      return new THREE.MeshStandardMaterial({ color: '#2b302c', roughness: 0.55, metalness: 0.1 });
    case 'frame-white':
      return new THREE.MeshStandardMaterial({ color: '#9a978c', roughness: 0.5 });
    case 'sill':
      return new THREE.MeshStandardMaterial({ color: '#7a7368', roughness: 0.6, normalMap: wallNormal('stone') });
    case 'reveal':
      return new THREE.MeshStandardMaterial({ color: '#3a342e', roughness: 0.9, side: THREE.DoubleSide });
    default:
      return new THREE.MeshStandardMaterial({ color: '#8a8a84', roughness: 0.5, metalness: 0.5 });
  }
}

function signHeight(b: BuildingDef): number {
  return b.interior ? b.interior.floorHeight + 1.2 : Math.min(b.h - 1.5, 5.2);
}

/**
 * Street face of a building: masonry with real window openings, each with a recessed frame,
 * glass that reflects the street, and a room behind it (lit or dark), plus shopfront and sign.
 */
function facade(b: BuildingDef, restorables: WorldVisual['restorables'], parts: MeshBatcher): THREE.Group {
  const g = new THREE.Group();
  const width = b.x1 - b.x0;
  const zFace = b.faces === 1 ? b.z0 - 0.02 : b.z1 + 0.02;
  const rot = b.faces === 1 ? Math.PI : 0;
  const bottom = b.interior ? b.interior.floorHeight + 0.3 : b.y0;
  const height = b.h - bottom;
  const seed = [...b.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const tex = facadeTextures({
    style: b.style,
    width,
    height,
    shopfront: b.interior ? 0 : 4.2,
    seed,
    lit: b.id === 'hotel' ? 0.3 : 0.16,
  });
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    alphaMap: tex.alpha,
    alphaTest: 0.5,
    normalMap: tex.normal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.75,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  plane.position.set((b.x0 + b.x1) / 2, bottom + height / 2, zFace);
  plane.rotation.y = rot;
  plane.receiveShadow = true;
  plane.castShadow = true;
  plane.updateMatrix();
  g.add(plane);
  addWindows(tex.windows, width, height, plane.matrix, parts, seed);

  if (b.interior) {
    // Shop window strip beside the door, with a glow that comes on with the power.
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0c1116', roughness: 0.04, metalness: 0.85, emissive: '#bfe6ff', emissiveIntensity: 0 });
    if (b.id === 'laundromat') restorables.push({ mat: glassMat, on: 0.35 });
    const door = b.interior.doors.find((d) => d.wall === 'front');
    const spans = door ? [[b.x0 + 0.8, door.x0 - 0.6], [door.x1 + 0.6, b.x1 - 0.8]] : [[b.x0 + 0.8, b.x1 - 0.8]];
    for (const [a, c] of spans) {
      if (c! - a! < 1) continue;
      const win = new THREE.Mesh(new THREE.PlaneGeometry(c! - a!, 2.0), glassMat);
      win.position.set((a! + c!) / 2, 1.6, zFace + (b.faces === 1 ? -0.01 : 0.01));
      win.rotation.y = rot;
      g.add(win);
    }
  }

  if (b.sign) {
    const { tex: st, aspect } = signTexture(b.sign, b.signColor ?? '#fff');
    const h = 0.9;
    const w = Math.min(width - 2, h * aspect);
    // A dark backing box, then the neon face slightly in front of it.
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, w / aspect + 0.25, 0.14), new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.4, metalness: 0.6 }));
    back.position.set((b.x0 + b.x1) / 2, signHeight(b), b.faces === 1 ? b.z0 - 0.09 : b.z1 + 0.09);
    back.rotation.y = rot;
    g.add(back);
    const signMat = new THREE.MeshBasicMaterial({ map: st, transparent: true, color: new THREE.Color(3, 3, 3), depthWrite: false });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, w / aspect), signMat);
    sign.position.set((b.x0 + b.x1) / 2, signHeight(b), b.faces === 1 ? b.z0 - 0.17 : b.z1 + 0.17);
    sign.rotation.y = rot;
    g.add(sign);
  }
  return g;
}

/** Window frames, glass, sills and the room behind each opening, in the facade plane's space. */
function addWindows(windows: WindowRect[], width: number, height: number, planeMatrix: THREE.Matrix4, parts: MeshBatcher, seed: number): void {
  const rand = mulberry32(seed + 3);
  const depth = ROOM_DEPTH - 0.15;
  const glassZ = -0.14;
  const frameKey = rand() < 0.5 ? 'frame' : 'frame-white';
  const add = (key: string, geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0)), new THREE.Vector3(1, 1, 1));
    parts.add(key, geo, planeMatrix.clone().multiply(m));
  };
  for (const w of windows) {
    const cx = w.x + w.w / 2 - width / 2;
    const cy = w.y + w.h / 2 - height / 2;
    const lit = w.lit;
    // Room: the back wall shows one of eight rooms from the 4 x 2 atlas.
    const back = new THREE.PlaneGeometry(w.w + 0.5, w.h + 0.4);
    const variant = w.room % 8;
    const col = variant % 4;
    const row = Math.floor(variant / 4);
    const uv = back.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + uv.getX(i)) / 4, (1 - row - 1 + uv.getY(i)) / 2 + 0.5);
    add(lit ? 'room-lit' : 'room-dark', back, cx, cy, -depth);
    const side = lit ? 'roomside-lit' : 'roomside-dark';
    add(side, new THREE.PlaneGeometry(depth, w.h + 0.4), cx - w.w / 2 - 0.25, cy, -depth / 2 - 0.05, Math.PI / 2);
    add(side, new THREE.PlaneGeometry(depth, w.h + 0.4), cx + w.w / 2 + 0.25, cy, -depth / 2 - 0.05, -Math.PI / 2);
    add(side, new THREE.PlaneGeometry(w.w + 0.5, depth), cx, cy + w.h / 2 + 0.2, -depth / 2 - 0.05, 0, Math.PI / 2);
    add(side, new THREE.PlaneGeometry(w.w + 0.5, depth), cx, cy - w.h / 2 - 0.2, -depth / 2 - 0.05, 0, -Math.PI / 2);
    // Reveal: the masonry thickness around the opening.
    add('reveal', new THREE.PlaneGeometry(0.16, w.h), cx - w.w / 2, cy, glassZ / 2, Math.PI / 2);
    add('reveal', new THREE.PlaneGeometry(0.16, w.h), cx + w.w / 2, cy, glassZ / 2, -Math.PI / 2);
    add('reveal', new THREE.PlaneGeometry(w.w, 0.16), cx, cy + w.h / 2, glassZ / 2, 0, Math.PI / 2);
    // Glass and a sash frame with a meeting rail and a glazing bar.
    add('glass', new THREE.PlaneGeometry(w.w, w.h), cx, cy, glassZ);
    const f = 0.05;
    add(frameKey, new THREE.BoxGeometry(w.w, f, 0.06), cx, cy + w.h / 2 - f / 2, glassZ);
    add(frameKey, new THREE.BoxGeometry(w.w, f, 0.06), cx, cy - w.h / 2 + f / 2, glassZ);
    add(frameKey, new THREE.BoxGeometry(f, w.h, 0.06), cx - w.w / 2 + f / 2, cy, glassZ);
    add(frameKey, new THREE.BoxGeometry(f, w.h, 0.06), cx + w.w / 2 - f / 2, cy, glassZ);
    add(frameKey, new THREE.BoxGeometry(w.w, 0.06, 0.1), cx, cy + 0.02, glassZ + 0.02);
    add(frameKey, new THREE.BoxGeometry(0.03, w.h, 0.04), cx, cy, glassZ + 0.01);
    // Projecting sill.
    add('sill', new THREE.BoxGeometry(w.w + 0.2, 0.07, 0.22), cx, cy - w.h / 2 - 0.035, 0.05);
    // Window AC units on some dark windows.
    if (!lit && rand() < 0.14) add('ac', new THREE.BoxGeometry(0.62, 0.42, 0.55), cx, cy - w.h / 2 + 0.25, 0.12);
  }
  void height;
}

/** Updates lamp brightness for flicker and power state. Call once per frame. */
export function updateLamps(w: WorldVisual, time: number, restored: boolean, dt: number): void {
  w.lamps.forEach((l, i) => {
    let target = 0;
    switch (l.def.state) {
      case 'on':
        target = 1;
        break;
      case 'restored':
        target = restored ? 1 : 0;
        break;
      case 'flicker': {
        const n = Math.sin(time * 13.1 + l.def.pos.x) * Math.sin(time * 4.7 + l.def.pos.z * 3) + Math.sin(time * 31.7);
        target = restored ? 1 : n > 0.35 ? 0.9 : n > -0.5 ? 0.25 : 0.02;
        break;
      }
      case 'dead':
        target = 0;
    }
    // Restored lamps warm up slowly like sodium bulbs; flicker is instant.
    const rate = l.def.state === 'flicker' && !restored ? 60 : 1.2;
    l.level += (target - l.level) * Math.min(1, dt * rate);
    if (l.light) l.light.intensity = LAMP_CANDELA * l.level;
    (l.bulb.material as THREE.MeshStandardMaterial).emissiveIntensity = 9 * l.level;
    (l.cone.material as THREE.MeshBasicMaterial).opacity = 0.045 * l.level;
    w.glows[i]!.level = l.level;
  });
  for (const r of w.restorables) r.mat.emissiveIntensity += ((restored ? r.on : 0) - r.mat.emissiveIntensity) * Math.min(1, dt * 1.5);
  const want = restored ? 22 : 0;
  w.interiorLight.intensity += (want - w.interiorLight.intensity) * Math.min(1, dt * 1.5);
}
