import * as THREE from 'three/webgpu';
import type { LevelDef } from '../content/schemas';
import { mulberry32 } from '../core/math';
import { SIDEWALK_HEIGHT } from '../sim/levelPhysics';
import { MeshBatcher } from './geometry';
import { litterAtlas, manholeTexture, posterAtlas, wallNormal } from './textures';
import type { Shelter } from './world';

/**
 * Street dressing that makes the block feel lived in: litter and trash bags, posters,
 * fire escapes, drainpipes, overhead wires, manholes, drains, parking meters, trash cans and
 * shop awnings. Purely visual: none of it collides, so it sits where it can't block paths.
 */
export function addDressing(level: LevelDef, shelters: Shelter[], seed = 2024): THREE.Group {
  const root = new THREE.Group();
  root.name = 'dressing';
  const rand = mulberry32(seed);
  // Streets run along local x; dressing stays clear of the junction mouths.
  const half = level.span / 2;
  const scale = level.span / 156;
  const along = (margin: number) => -(half - margin) + rand() * 2 * (half - margin);
  const batch = new MeshBatcher();
  const put = (key: string, geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));
    batch.add(key, geo, m);
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

  const blocked = (x: number, z: number) =>
    level.props.some((p) => Math.abs(p.pos.x - x) < 2.6 && Math.abs(p.pos.z - z) < 1.4) || level.lamps.some((l) => Math.abs(l.pos.x - x) < 0.6 && Math.abs(l.pos.z - z) < 0.6);

  // ---- litter: wet newspapers and flyers, cans, cigarette packs -------------------------
  for (let i = 0; i < 140 * scale; i++) {
    const gutter = rand() < 0.55;
    const x = along(10);
    const side = rand() < 0.5 ? 1 : -1;
    const z = gutter ? side * (4.55 + rand() * 0.35) : side * (5.3 + rand() * 2.6);
    const y = gutter ? 0.012 : SIDEWALK_HEIGHT + 0.006;
    const geo = new THREE.PlaneGeometry(0.34 + rand() * 0.2, 0.42 + rand() * 0.2, 2, 2).rotateX(-Math.PI / 2);
    // Pick one of four sheets in the atlas and crumple the corners a little.
    const sheet = Math.floor(rand() * 4);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setX(k, (sheet + uv.getX(k)) / 4);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) pos.setY(k, pos.getY(k) + (k % 3 === 0 ? rand() * 0.03 : 0));
    geo.computeVertexNormals();
    put('paper', geo, x, y, z, 0, rand() * Math.PI * 2);
  }
  // Same sheets plastered to the back lanes.
  for (const lane of level.lanes) {
    const n = Math.round(((lane.x1 - lane.x0) * (lane.z1 - lane.z0)) / 20);
    for (let i = 0; i < n; i++) {
      const geo = new THREE.PlaneGeometry(0.4, 0.5).rotateX(-Math.PI / 2);
      const sheet = Math.floor(rand() * 4);
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (sheet + uv.getX(k)) / 4);
      put('paper', geo, lane.x0 + 0.5 + rand() * (lane.x1 - lane.x0 - 1), 0.012, lane.z0 + 0.5 + rand() * (lane.z1 - lane.z0 - 1), 0, rand() * 6.28);
    }
  }
  for (let i = 0; i < 40 * scale; i++) {
    const x = along(10);
    const z = (rand() < 0.5 ? 1 : -1) * (4.5 + rand() * 0.5);
    put(rand() < 0.5 ? 'can-red' : 'can-silver', new THREE.CylinderGeometry(0.033, 0.033, 0.12, 10), x, 0.035, z, Math.PI / 2, rand() * 6.28, 0);
  }

  // ---- trash bags piled by the curb and in the lane -----------------------------------
  const bag = (x: number, y: number, z: number, s: number) => {
    const geo = new THREE.IcosahedronGeometry(0.32, 2);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, k);
      const n = 1 + (Math.sin(v.x * 17 + s * 9) * Math.cos(v.z * 13) * 0.12 + (rand() - 0.5) * 0.04);
      v.multiplyScalar(n);
      v.y *= v.y < 0 ? 0.55 : 0.85;
      // A tied neck on top.
      if (v.y > 0.25) v.x *= 0.5;
      p.setXYZ(k, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    put(rand() < 0.75 ? 'bag-black' : 'bag-green', geo, x, y + 0.16 * s, z, 0, rand() * 6.28, (rand() - 0.5) * 0.4, s);
  };
  for (const { x: px, y: py, z: pz } of level.piles) {
    const n = 3 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) bag(px + (rand() - 0.5) * 1.6, py + (k > 3 ? 0.3 : 0), pz + (rand() - 0.5) * 0.5, 0.8 + rand() * 0.5);
    // A soggy cardboard box beside each pile.
    put('cardboard', box(0.5, 0.35, 0.4), px + 1.1, py + 0.17, pz, 0, rand(), 0.06);
  }

  // ---- street furniture: parking meters, trash cans, a bench ---------------------------
  for (let x = -half + 14; x < half - 14; x += 6.5) {
    for (const side of [1, -1]) {
      const z = side * 5.45;
      if (blocked(x, z) || rand() < 0.3) continue;
      put('meter-post', new THREE.CylinderGeometry(0.035, 0.04, 1.1, 8), x, SIDEWALK_HEIGHT + 0.55, z);
      put('meter-head', box(0.16, 0.26, 0.12), x, SIDEWALK_HEIGHT + 1.22, z);
      put('meter-glass', box(0.1, 0.08, 0.125), x, SIDEWALK_HEIGHT + 1.28, z);
    }
  }
  const bins: [number, number][] = [];
  for (let x = -half + 23, k = 0; x < half - 20; x += 22 + rand() * 10, k++) {
    const z = k % 2 ? -5.6 : 5.6;
    if (!blocked(x, z)) bins.push([x, z]);
  }
  for (const [x, z] of bins) {
    put('bin', new THREE.CylinderGeometry(0.28, 0.25, 0.9, 16, 1, true), x, SIDEWALK_HEIGHT + 0.45, z);
    put('bin', new THREE.CylinderGeometry(0.3, 0.3, 0.06, 16), x, SIDEWALK_HEIGHT + 0.93, z);
    put('bin-inside', new THREE.CircleGeometry(0.26, 16).rotateX(-Math.PI / 2), x, SIDEWALK_HEIGHT + 0.6, z);
  }

  // ---- manholes and storm drains ------------------------------------------------------
  const holes: [number, number][] = [];
  for (let x = -half + 30; x < half - 20; x += 26 + rand() * 10) holes.push([x, (rand() - 0.5) * 4.4]);
  for (const lane of level.lanes) if (lane.x1 - lane.x0 > 8) holes.push([(lane.x0 + lane.x1) / 2, (lane.z0 + lane.z1) / 2]);
  for (const [x, z] of holes) {
    put('manhole', new THREE.CircleGeometry(0.42, 24).rotateX(-Math.PI / 2), x, 0.007, z);
  }
  for (let x = -half + 18; x < half - 14; x += 18) {
    for (const side of [1, -1]) put('grate', box(0.9, 0.02, 0.35), x + side * 3, 0.006, side * 4.78);
  }

  // ---- posters pasted on walls and pillars --------------------------------------------
  const poster = (x: number, y: number, z: number, ry: number, k: number, s = 1) => {
    const geo = new THREE.PlaneGeometry(0.62 * s, 0.93 * s);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (k + uv.getX(i)) / 4);
    put('poster', geo, x, y, z, 0, ry, (rand() - 0.5) * 0.06);
  };
  for (const b of level.buildings) {
    if (b.interior) continue;
    const zFace = b.faces === 1 ? b.z0 - 0.045 : b.z1 + 0.045;
    const ry = b.faces === 1 ? Math.PI : 0;
    for (let x = b.x0 + 2.2; x < b.x1 - 1.5; x += 4.2) {
      if (rand() < 0.45) continue;
      const n = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < n; k++) poster(x + k * 0.66 - 0.66, 1.6 + rand() * 0.15, zFace, ry, Math.floor(rand() * 4));
    }
  }
  for (const p of level.props) {
    if (p.kind !== 'pillar') continue;
    poster(p.pos.x, 1.7, p.pos.z + 0.235, 0, Math.floor(rand() * 4), 0.6);
  }
  for (const lane of level.lanes) {
    if (lane.x1 - lane.x0 < 8) continue;
    const far = lane.z1 > 0 ? lane.z1 - 0.03 : lane.z0 + 0.03;
    for (let x = lane.x0 + 6; x < lane.x1 - 4; x += 5 + rand() * 6) poster(x, 1.6, far, lane.z1 > 0 ? Math.PI : 0, Math.floor(rand() * 4));
  }

  // ---- drainpipes down each building, with a shoe at the bottom ------------------------
  for (const b of level.buildings) {
    const zFace = b.faces === 1 ? b.z0 - 0.12 : b.z1 + 0.12;
    for (const x of [b.x0 + 0.35, b.x1 - 0.35]) {
      put('pipe', new THREE.CylinderGeometry(0.055, 0.055, b.h - 0.3, 8), x, (b.h - 0.3) / 2 + 0.3, zFace);
      put('pipe', new THREE.CylinderGeometry(0.075, 0.075, 0.12, 8), x, b.h - 1.2, zFace);
      put('pipe', new THREE.CylinderGeometry(0.055, 0.07, 0.35, 8), x, 0.2, zFace + (b.faces === 1 ? -0.1 : 0.1), b.faces === 1 ? -0.6 : 0.6);
    }
  }

  // ---- fire escapes on the tall residential blocks -------------------------------------
  for (const b of level.buildings) {
    if (!['apartments', 'tenement', 'eastblock', 'westblock'].includes(b.id) && (b.h < 12 || b.sign || b.interior)) continue;
    const dir = b.faces === 1 ? -1 : 1;
    const zFace = b.faces === 1 ? b.z0 : b.z1;
    const width = b.x1 - b.x0;
    const bays = Math.max(1, Math.floor(width / 3));
    const bayW = width / bays;
    // Pick two bay columns away from the building edges (facade x is mirrored on north faces).
    for (const bay of [1, bays - 3]) {
      if (bay < 1 || bay >= bays - 1) continue;
      const local = (bay + 1) * bayW;
      const cx = b.faces === 1 ? b.x1 - local : b.x0 + local;
      for (let f = 0; ; f++) {
        const y = 4.2 + 0.9 + f * 3.2 - 0.05;
        if (y + 1.75 > b.h - 0.6) break;
        const zc = zFace + dir * 0.6;
        put('escape', box(2.8, 0.05, 1.0), cx, y, zc);
        // Railing: top rail, mid rail and balusters.
        for (const ry of [0.95, 0.5]) {
          put('escape', box(2.8, 0.035, 0.035), cx, y + ry, zFace + dir * 1.08);
          for (const sx of [-1.4, 1.4]) put('escape', box(0.035, 0.035, 1.0), cx + sx, y + ry, zc);
        }
        for (let bx = -1.35; bx <= 1.36; bx += 0.15) put('escape', box(0.016, 0.95, 0.016), cx + bx, y + 0.47, zFace + dir * 1.08);
        // Stair down to the platform below, except on the lowest floor which gets a drop ladder.
        if (f > 0) {
          const len = Math.hypot(3.2, 2.0);
          const ang = Math.atan2(3.2, 2.0);
          put('escape', box(0.6, 0.04, len), cx - 0.2, y - 1.6, zc, -ang * dir, Math.PI / 2, 0);
        } else {
          put('escape', box(0.04, 2.6, 0.04), cx + 0.9, y - 1.3, zFace + dir * 1.02);
          put('escape', box(0.04, 2.6, 0.04), cx + 1.3, y - 1.3, zFace + dir * 1.02);
          for (let ly = y - 2.5; ly < y; ly += 0.3) put('escape', box(0.4, 0.025, 0.025), cx + 1.1, ly, zFace + dir * 1.02);
        }
        // Brackets into the wall.
        for (const sx of [-1.2, 1.2]) put('escape', box(0.05, 0.05, 1.0), cx + sx, y - 0.35, zc, Math.PI / 5 * dir);
      }
    }
  }

  // ---- awnings over the diner and hardware store, which shed water off their edge ------
  for (const b of level.buildings) {
    if (!b.awning) continue;
    const color = `awning-${b.awning}`;
    const dir = b.faces === 1 ? -1 : 1;
    const zFace = b.faces === 1 ? b.z0 : b.z1;
    const w = b.x1 - b.x0 - 1.2;
    const depth = 1.5;
    const geo = new THREE.PlaneGeometry(w, Math.hypot(depth, 0.5), 1, 1);
    // Sloped canvas plus a hanging valance.
    put(color, geo, (b.x0 + b.x1) / 2, 4.05, zFace + (dir * depth) / 2, -Math.PI / 2 + Math.atan2(0.5, depth) * 1 * (dir > 0 ? 1 : -1) + (dir > 0 ? 0 : Math.PI), 0, 0);
    put(color, new THREE.PlaneGeometry(w, 0.28), (b.x0 + b.x1) / 2, 3.67, zFace + dir * depth, 0, dir > 0 ? 0 : Math.PI);
    for (const x of [b.x0 + 0.7, b.x1 - 0.7]) put('escape', box(0.03, 0.03, depth), x, 3.95, zFace + (dir * depth) / 2, Math.atan2(0.5, depth) * dir);
    const edge = zFace + dir * depth;
    shelters.push({
      x0: b.x0 + 0.6,
      x1: b.x1 - 0.6,
      z0: Math.min(zFace, edge),
      z1: Math.max(zFace, edge),
      y: 3.8,
      drips: [[b.x0 + 0.6, edge, b.x1 - 0.6, edge]],
    });
  }

  // ---- overhead wires sagging across the street and the lane ---------------------------
  const wire = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    put('wire', new THREE.TubeGeometry(curve, 24, 0.012, 4), 0, 0, 0);
  };
  for (let x = -half + 14; x < half - 14; x += 11 + rand() * 7) {
    const y = 7.5 + rand() * 1.5;
    wire(new THREE.Vector3(x, y, -8.1), new THREE.Vector3(x + (rand() - 0.5) * 6, y + (rand() - 0.5), 7.9), 0.8 + rand() * 0.6);
    if (rand() < 0.5) wire(new THREE.Vector3(x + 0.3, y + 0.4, -8.1), new THREE.Vector3(x + 2 + (rand() - 0.5) * 6, y + 0.2, 7.9), 1 + rand() * 0.5);
  }
  for (const lane of level.lanes) {
    if (lane.x1 - lane.x0 < 8) continue;
    for (let x = lane.x0 + 2; x < lane.x1 - 2; x += 9 + rand() * 6) wire(new THREE.Vector3(x, 6.5, lane.z0 + 0.1), new THREE.Vector3(x + 1, 6.2, lane.z1 - 0.1), 0.6);
  }

  const posters = (atlas.posters ??= posterAtlas());
  const litter = (atlas.litter ??= litterAtlas());
  const manhole = (atlas.manhole ??= manholeTexture());
  root.add(
    batch.build((key) => dressingMaterial(key, posters, litter, manhole)),
  );
  return root;
}

const materials = new Map<string, THREE.Material>();
const atlas: { posters?: THREE.Texture; litter?: THREE.Texture; manhole?: THREE.Texture } = {};

/** Shared across streets so every street reuses the same compiled materials. */
function dressingMaterial(key: string, posters: THREE.Texture, litter: THREE.Texture, manhole: THREE.Texture): THREE.Material {
  let m = materials.get(key);
  if (!m) materials.set(key, (m = makeMaterial(key, posters, litter, manhole)));
  return m;
}

function makeMaterial(key: string, posters: THREE.Texture, litter: THREE.Texture, manhole: THREE.Texture): THREE.Material {
  {
      switch (key) {
        case 'paper':
          return new THREE.MeshStandardMaterial({ map: litter, roughness: 0.55, side: THREE.DoubleSide });
        case 'can-red':
          return new THREE.MeshStandardMaterial({ color: '#8a1e1a', metalness: 0.8, roughness: 0.3 });
        case 'can-silver':
          return new THREE.MeshStandardMaterial({ color: '#a8acb0', metalness: 0.9, roughness: 0.25 });
        case 'bag-black':
          return new THREE.MeshPhysicalMaterial({ color: '#0b0b0d', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 });
        case 'bag-green':
          return new THREE.MeshPhysicalMaterial({ color: '#1d2a1c', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.2 });
        case 'cardboard':
          return new THREE.MeshStandardMaterial({ color: '#5e4628', roughness: 0.9 });
        case 'meter-post':
          return new THREE.MeshStandardMaterial({ color: '#3a3e44', metalness: 0.7, roughness: 0.45 });
        case 'meter-head':
          return new THREE.MeshStandardMaterial({ color: '#56606a', metalness: 0.75, roughness: 0.35 });
        case 'meter-glass':
          return new THREE.MeshStandardMaterial({ color: '#c8d0b0', emissive: '#304020', emissiveIntensity: 0.4, roughness: 0.1 });
        case 'bin':
          return new THREE.MeshStandardMaterial({ color: '#2c3a32', metalness: 0.6, roughness: 0.5, side: THREE.DoubleSide });
        case 'bin-inside':
          return new THREE.MeshStandardMaterial({ color: '#141210', roughness: 0.9 });
        case 'manhole':
          return new THREE.MeshStandardMaterial({ map: manhole, metalness: 0.6, roughness: 0.4 });
        case 'grate':
          return new THREE.MeshStandardMaterial({ color: '#111', metalness: 0.7, roughness: 0.5 });
        case 'poster':
          return new THREE.MeshStandardMaterial({ map: posters, roughness: 0.45, transparent: true, alphaTest: 0.1 });
        case 'pipe':
          return new THREE.MeshStandardMaterial({ color: '#3c3a36', metalness: 0.6, roughness: 0.5 });
        case 'escape':
          return new THREE.MeshStandardMaterial({ color: '#1a1a1c', metalness: 0.7, roughness: 0.55, normalMap: wallNormal('concrete') });
        case 'awning-a':
          return new THREE.MeshStandardMaterial({ map: stripes('#8a1f22', '#d8cfc0'), roughness: 0.6, side: THREE.DoubleSide });
        case 'awning-b':
          return new THREE.MeshStandardMaterial({ map: stripes('#1f3f2a', '#c8b88a'), roughness: 0.6, side: THREE.DoubleSide });
        case 'awning-c':
          return new THREE.MeshStandardMaterial({ map: stripes('#232a55', '#9aa0c0'), roughness: 0.6, side: THREE.DoubleSide });
        case 'awning-d':
          return new THREE.MeshStandardMaterial({ map: stripes('#5a3a1a', '#d0b890'), roughness: 0.6, side: THREE.DoubleSide });
        case 'wire':
          return new THREE.MeshStandardMaterial({ color: '#0a0a0a', roughness: 0.6 });
        default:
          return new THREE.MeshStandardMaterial({ color: '#555' });
      }
  }
}

function stripes(a: string, b: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = (x / 32) % 2 ? a : b;
    ctx.fillRect(x, 0, 32, 32);
  }
  // Water stains and sag shading.
  const g = ctx.createLinearGradient(0, 0, 0, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.0)');
  g.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  return t;
}
