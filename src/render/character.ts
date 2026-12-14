import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fabricTextures, hairTextures, skinTexture, type FabricKind } from './textures';
import { WEAPONS } from '../content/weapons';

/**
 * Procedural person built from smooth lathed and sculpted parts: a shaped head with eyes,
 * brows, nose, lips and ears, hair or a hat, a jacket with collar, zip and pockets, belted
 * trousers, boots and five-fingered hands. Clothing uses woven-fabric detail and normal maps
 * with a wet sheen. Animated in code (walk, aim, crouch, swing, flinch, fall) on a simple
 * joint hierarchy. No third-party models.
 */
export interface Outfit {
  skin: string;
  top: string;
  bottom: string;
  shoes: string;
  hair: string;
  /** Baseball cap or knit beanie in this colour. */
  hat?: string;
  hatStyle?: 'cap' | 'beanie';
  hairStyle?: 'short' | 'bun' | 'buzz';
  topKind?: FabricKind;
  /** A long coat over the hips instead of a waist-length jacket. */
  coat?: boolean;
  stubble?: boolean;
  /** Shirt or scarf showing at the collar. */
  inner?: string;
}

export const OUTFITS: Record<string, Outfit> = {
  eli: { skin: '#b07c5e', top: '#4a5240', bottom: '#2a3140', shoes: '#2a1d14', hair: '#1a130e', topKind: 'canvas', stubble: true, inner: '#8a8578' },
  ruth: { skin: '#6a4430', top: '#7a3b2e', bottom: '#2e2a33', shoes: '#211c18', hair: '#d4cec6', hairStyle: 'bun', topKind: 'wool', coat: true, inner: '#c9b48a' },
  crewA: { skin: '#c99878', top: '#1f2126', bottom: '#2f3b4f', shoes: '#141414', hair: '#2a1d12', hat: '#24262a', hatStyle: 'cap', topKind: 'leather', stubble: true, inner: '#3a3a3a' },
  crewB: { skin: '#8a5a3e', top: '#4f2a2a', bottom: '#2a2a2a', shoes: '#151515', hair: '#0f0c0a', hairStyle: 'buzz', topKind: 'knit', coat: true },
  crewC: { skin: '#d6a888', top: '#2b3d2b', bottom: '#3a332a', shoes: '#1a1510', hair: '#3b2a1c', hat: '#5a4a2a', hatStyle: 'beanie', topKind: 'canvas', stubble: true, inner: '#6a5a40' },
  // People out on Kettle Row: winter coats and work clothes, nobody dressed alike.
  hal: { skin: '#d8b090', top: '#5a4a3a', bottom: '#3a3630', shoes: '#2a1d14', hair: '#c8c2b8', topKind: 'knit', inner: '#8a7a5a' },
  marta: { skin: '#e4bca0', top: '#3a3248', bottom: '#2a2a30', shoes: '#1a1510', hair: '#9a9088', hairStyle: 'bun', topKind: 'wool', coat: true, inner: '#d8d0c0' },
  della: { skin: '#7a4e36', top: '#6a2a52', bottom: '#22252c', shoes: '#141414', hair: '#140e0a', hat: '#2a2a2e', hatStyle: 'beanie', topKind: 'leather', inner: '#e0b040' },
  // Kestrel Security: navy work jackets with a pale shoulder stripe read from a distance.
  copA: { skin: '#c99878', top: '#1b2436', bottom: '#1b2436', shoes: '#0c0c0c', hair: '#2a1d12', hat: '#141a28', hatStyle: 'cap', topKind: 'leather', inner: '#8fa3c0' },
  copB: { skin: '#6a4430', top: '#1b2436', bottom: '#1b2436', shoes: '#0c0c0c', hair: '#0c0a08', hairStyle: 'buzz', hat: '#141a28', hatStyle: 'cap', topKind: 'wool', coat: true, inner: '#8fa3c0' },
  kestrelA: { skin: '#d4a484', top: '#1c2a44', bottom: '#1c2230', shoes: '#101010', hair: '#2a1d12', hat: '#1c2a44', hatStyle: 'cap', topKind: 'canvas', inner: '#9aa8b8' },
  kestrelB: { skin: '#6a4430', top: '#1c2a44', bottom: '#1c2230', shoes: '#101010', hair: '#0c0a08', hairStyle: 'buzz', topKind: 'canvas', coat: true, inner: '#9aa8b8' },
  civA: { skin: '#e0b496', top: '#6b5a44', bottom: '#2c2c30', shoes: '#2a1d14', hair: '#7a4a28', hairStyle: 'bun', topKind: 'wool', coat: true, inner: '#9a2a2a' },
  civB: { skin: '#5a3a2a', top: '#23304a', bottom: '#3a3530', shoes: '#151515', hair: '#0c0a08', hairStyle: 'buzz', topKind: 'leather', stubble: true, inner: '#c8c2b4' },
  civC: { skin: '#c48c6a', top: '#8a6a2e', bottom: '#30343c', shoes: '#3a2a1c', hair: '#2a1d12', hat: '#3a4a5a', hatStyle: 'beanie', topKind: 'canvas', inner: '#4a4a4a' },
  civD: { skin: '#f0c8a8', top: '#3a3a3e', bottom: '#4a3a30', shoes: '#1a1510', hair: '#b8b0a4', topKind: 'wool', coat: true, inner: '#5a6a4a' },
  civE: { skin: '#9a6a4a', top: '#5a2a3a', bottom: '#22252c', shoes: '#141414', hair: '#1a120c', hairStyle: 'bun', topKind: 'knit', inner: '#d8c8a0' },
  civF: { skin: '#b88a6a', top: '#2a4038', bottom: '#2a2a2e', shoes: '#241a12', hair: '#4a3020', hat: '#7a2a24', hatStyle: 'cap', topKind: 'canvas', stubble: true, inner: '#8a8578' },
};

export interface CharacterPose {
  speed: number;
  grounded: boolean;
  crouching: boolean;
  aiming: boolean;
  /** Pitch of the aim, radians, positive up. */
  aimPitch: number;
  /** Weapon id from weapons.ts, or null for empty hands. */
  weapon: string | null;
  /** 0..1 progress of a melee swing (0..0.3 is the wind-up), or -1. */
  swing: number;
  /** Guarding with a melee weapon. */
  block?: boolean;
  /** 0..1 through a dodge, or -1. */
  dodge?: number;
  /** Seconds since a hit landed on this character, or a large number. */
  sinceHit: number;
  dead: boolean;
  /** Seconds since death. */
  sinceDeath: number;
  /** Recoil kick 0..1, decays after each shot. */
  recoil: number;
}

type Joint = THREE.Group;
type MatKey = 'skin' | 'top' | 'bottom' | 'shoes' | 'hair' | 'hat' | 'eyeWhite' | 'iris' | 'lips' | 'sole' | 'metal' | 'belt' | 'inner' | 'wood';

/** Collects the parts attached to one joint and merges them into one mesh per material. */
class Parts {
  private geos = new Map<MatKey, THREE.BufferGeometry[]>();
  add(key: MatKey, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    const g = geo.clone().applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    const list = this.geos.get(key) ?? [];
    list.push(g);
    this.geos.set(key, list);
  }
  build(joint: THREE.Object3D, mats: Partial<Record<MatKey, THREE.Material>>): void {
    for (const [key, list] of this.geos) {
      const indexed = list.map((g) => (g.index ? g : indexGeometry(g)));
      const merged = mergeGeometries(indexed, false);
      if (!merged) continue;
      const mat = mats[key];
      if (!mat) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = key !== 'iris' && key !== 'eyeWhite' && key !== 'lips';
      joint.add(mesh);
    }
  }
}

function indexGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** A body of revolution from [radius, y] pairs, squashed front to back by `depth`. */
function lathe(profile: [number, number][], depth = 1, segments = 20): THREE.BufferGeometry {
  // The profile must run upward for the faces and normals to point outward.
  const pts = profile[0]![1] > profile[profile.length - 1]![1] ? [...profile].reverse() : profile;
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  g.scale(1, 1, depth);
  return g;
}

function capsule(r: number, len: number, seg = 10): THREE.BufferGeometry {
  return new THREE.CapsuleGeometry(r, len, 4, seg);
}

/** The skull: a sphere pushed into a head shape with a narrower jaw, chin and flatter face. */
function headGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 32, 24);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Jaw narrows toward the chin.
    if (v.y < 0) {
      const k = -v.y;
      v.x *= 1 - 0.32 * k * k;
      if (v.z < 0) v.z *= 1 - 0.35 * k;
      // Chin pushed forward a little.
      if (v.z > 0.3 && v.y < -0.55) v.z += 0.08 * (-v.y - 0.55);
    }
    // Back of the skull rounder, face flatter, temples slightly in.
    if (v.z > 0.55) v.z = 0.55 + (v.z - 0.55) * 0.75;
    if (v.y > 0.1 && v.y < 0.5 && Math.abs(v.x) > 0.8) v.x *= 0.96;
    // Cheekbones.
    if (v.z > 0.3 && v.y > -0.25 && v.y < 0.1) v.x *= 1.03;
    // Eye sockets: a shallow dent either side of the nose.
    const ex = Math.abs(v.x) - 0.36;
    const ey = v.y - 0.12;
    if (v.z > 0.5) v.z -= 0.06 * Math.exp(-(ex * ex + ey * ey) / 0.012);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Hair as a shell around the skull, cut along a hairline that sits higher at the forehead. */
function hairGeometry(style: 'short' | 'bun' | 'buzz'): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 32, 20);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const lift = style === 'buzz' ? 1.02 : 1.07;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Hairline: around y 0.38 at the front, down to -0.45 at the back, above the ears at the sides.
    const front = Math.max(0, v.z);
    const side = Math.abs(v.x);
    // A natural hairline: higher at the temples than the middle, with a little unevenness.
    const temples = front * Math.max(0, side - 0.15) * 0.35;
    const jag = Math.sin(v.x * 23) * 0.03 + Math.sin(v.z * 17 + 1) * 0.02;
    const line = 0.56 * front + temples + jag - 0.5 * Math.max(0, -v.z) + (side > 0.75 ? 0.25 : 0) * (1 - Math.max(0, -v.z));
    // Blend across the hairline so it reads as hair thinning out, not a hard helmet edge.
    const t = THREE.MathUtils.smoothstep(v.y, line - 0.08, line + 0.08);
    const k = 0.9 + (lift - 0.9) * t;
    // Some volume on top.
    const top = style === 'short' && v.y > 0.5 ? 1 + (v.y - 0.5) * 0.12 : 1;
    p.setXYZ(i, v.x * k, v.y * k * top, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

export class CharacterVisual {
  readonly root = new THREE.Group();
  private hips: Joint;
  private chest: Joint;
  private head: Joint;
  private legs: { hip: Joint; knee: Joint }[] = [];
  private arms: { shoulder: Joint; elbow: Joint; hand: Joint }[] = [];
  /** One model per weapon id, built on first use and parented to the right hand. */
  private held = new Map<string, THREE.Object3D>();
  private shown: string | null = null;
  private mats: CharacterMaterials;
  private phase = 0;
  private fall = 0;
  readonly muzzle = new THREE.Object3D();

  constructor(outfit: Outfit, mats: CharacterMaterials) {
    this.mats = mats;
    const m = mats.for(outfit);

    // ---- hips: pelvis, belt, jacket or coat hem ----
    this.hips = new THREE.Group();
    this.hips.position.y = 0.95;
    this.root.add(this.hips);
    const hp = new Parts();
    hp.add('bottom', lathe([[0.001, -0.1], [0.15, -0.09], [0.175, -0.02], [0.17, 0.08], [0.16, 0.12], [0.001, 0.12]], 0.68));
    hp.add('belt', new THREE.TorusGeometry(0.168, 0.022, 6, 28), 0, 0.085, 0, Math.PI / 2, 0, 0, 1, 0.68, 1);
    hp.add('metal', new THREE.BoxGeometry(0.05, 0.04, 0.012), 0, 0.085, 0.118);
    // Back pockets.
    for (const sx of [-1, 1]) hp.add('bottom', new THREE.BoxGeometry(0.1, 0.11, 0.012), sx * 0.075, -0.01, -0.112, 0.1, 0, 0);
    if (outfit.coat) {
      hp.add('top', lathe([[0.2, -0.34], [0.195, -0.2], [0.185, 0], [0.18, 0.13]], 0.72, 24), 0, 0, 0);
    } else {
      hp.add('top', lathe([[0.185, 0.04], [0.19, 0.1], [0.185, 0.16]], 0.7, 24));
    }
    hp.build(this.hips, m);

    // ---- chest: jacket torso, collar, zip, pockets, shoulders, neck ----
    this.chest = new THREE.Group();
    this.chest.position.y = 0.1;
    this.hips.add(this.chest);
    const cp = new Parts();
    const torso: [number, number][] = [
      [0.001, -0.02], [0.165, -0.02], [0.168, 0.1], [0.185, 0.24], [0.2, 0.36], [0.205, 0.44], [0.19, 0.5], [0.14, 0.56], [0.08, 0.6], [0.001, 0.6],
    ];
    cp.add('top', lathe(torso, 0.64, 28));
    // Deltoids: flattened caps that carry the shoulder line out to the sleeves.
    for (const sx of [-1, 1]) cp.add('top', new THREE.SphereGeometry(1, 18, 12), sx * 0.16, 0.48, -0.005, 0, 0, sx * -0.4, 0.105, 0.05, 0.075);
    // Collar: a flared band standing round the neck, open at the front.
    const collar = new THREE.CylinderGeometry(0.085, 0.11, 0.08, 20, 1, true, Math.PI * 0.12, Math.PI * 1.76);
    cp.add('top', collar, 0, 0.6, 0, 0, Math.PI, 0, 1, 1, 0.9);
    if (outfit.inner) cp.add('inner', lathe([[0.075, 0.52], [0.06, 0.6], [0.058, 0.63]], 0.9, 16), 0, 0, 0.008);
    // Zip or buttons down the front, two chest pockets with flaps.
    cp.add('metal', new THREE.BoxGeometry(0.012, 0.52, 0.01), 0, 0.27, 0.128 + 0.005, -0.06, 0, 0);
    for (const sx of [-1, 1]) {
      cp.add('top', new THREE.BoxGeometry(0.11, 0.12, 0.018), sx * 0.09, 0.33, 0.122, -0.12, sx * 0.25, 0);
      cp.add('top', new THREE.BoxGeometry(0.12, 0.035, 0.03), sx * 0.09, 0.4, 0.127, -0.3, sx * 0.25, 0);
      cp.add('metal', new THREE.SphereGeometry(0.008, 6, 4), sx * 0.09, 0.39, 0.143);
      // Lower slash pockets.
      cp.add('belt', new THREE.BoxGeometry(0.09, 0.012, 0.01), sx * 0.1, 0.12, 0.112, 0, sx * 0.4, sx * 0.3);
    }
    // Neck.
    cp.add('skin', lathe([[0.072, 0.5], [0.06, 0.56], [0.056, 0.62], [0.058, 0.7]], 1.1, 16));
    cp.build(this.chest, m);

    // ---- head: skull, face, ears, hair or hat ----
    this.head = new THREE.Group();
    this.head.position.y = 0.645;
    this.chest.add(this.head);
    const hd = new Parts();
    const hy = 0.13;
    hd.add('skin', headGeometry(), 0, hy, 0, 0, 0, 0, 0.094, 0.118, 0.106);
    // Ears.
    for (const sx of [-1, 1]) {
      hd.add('skin', new THREE.SphereGeometry(1, 12, 10), sx * 0.088, hy + 0.003, -0.01, 0, sx * 0.2, 0, 0.01, 0.028, 0.019);
      hd.add('skin', new THREE.TorusGeometry(0.016, 0.004, 5, 12, Math.PI * 1.4), sx * 0.093, hy + 0.004, -0.01, 0, sx * Math.PI / 2, -Math.PI * 0.2);
    }
    // Nose: bridge, tip and nostril wings.
    hd.add('skin', new THREE.CylinderGeometry(0.006, 0.012, 0.04, 8), 0, hy + 0.002, 0.1, -0.35, 0, 0);
    hd.add('skin', new THREE.SphereGeometry(0.013, 10, 8), 0, hy - 0.021, 0.108, 0, 0, 0, 1, 0.85, 1);
    for (const sx of [-1, 1]) hd.add('skin', new THREE.SphereGeometry(0.009, 8, 6), sx * 0.012, hy - 0.024, 0.1);
    // Brow ridge.
    hd.add('skin', capsule(0.012, 0.07, 8), 0, hy + 0.03, 0.093, 0, 0, Math.PI / 2, 1, 1, 0.8);
    // Eyes: whites, irises and lids.
    for (const sx of [-1, 1]) {
      const ex = sx * 0.032;
      hd.add('eyeWhite', new THREE.SphereGeometry(0.0112, 14, 10), ex, hy + 0.012, 0.086, 0, 0, 0, 1, 0.62, 1);
      hd.add('iris', new THREE.SphereGeometry(0.0062, 12, 8), ex, hy + 0.0118, 0.0952, 0, 0, 0, 1, 1, 0.6);
      // Upper lid: a thin crease just above the eye, not covering it.
      hd.add('skin', capsule(0.003, 0.02, 6), ex, hy + 0.0225, 0.097, 0, 0, Math.PI / 2);
      // Brows.
      hd.add('hair', capsule(0.0045, 0.03, 6), ex + sx * 0.002, hy + 0.033, 0.1, 0, 0, Math.PI / 2 + sx * 0.12, 1, 1, 0.6);
    }
    // Lips.
    hd.add('lips', capsule(0.0065, 0.026, 8), 0, hy - 0.045, 0.096, 0, 0, Math.PI / 2, 1, 1, 0.7);
    hd.add('lips', capsule(0.0075, 0.022, 8), 0, hy - 0.056, 0.094, 0, 0, Math.PI / 2, 1, 1, 0.75);
    // Hair, hat.
    const hairStyle = outfit.hairStyle ?? 'short';
    hd.add('hair', hairGeometry(hairStyle), 0, hy, 0, 0, 0, 0, 0.094, 0.118, 0.106);
    if (hairStyle === 'bun') hd.add('hair', new THREE.SphereGeometry(0.045, 14, 10), 0, hy + 0.07, -0.09);
    if (outfit.hat) {
      if (outfit.hatStyle === 'beanie') {
        hd.add('hat', new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, hy + 0.012, -0.004, -0.12, 0, 0, 0.104, 0.13, 0.116);
        hd.add('hat', new THREE.TorusGeometry(0.1, 0.014, 6, 28), 0, hy + 0.035, 0.0, Math.PI / 2 - 0.12, 0, 0, 1, 1.1, 1);
      } else {
        hd.add('hat', new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), 0, hy + 0.035, -0.005, -0.1, 0, 0, 0.102, 0.1, 0.114);
        hd.add('hat', new THREE.CylinderGeometry(0.1, 0.1, 0.008, 20, 1, false, -Math.PI / 2, Math.PI), 0, hy + 0.04, 0.07, 0.15, 0, 0, 0.85, 1, 0.9);
        hd.add('hat', new THREE.SphereGeometry(0.01, 6, 4), 0, hy + 0.135, 0);
      }
    }
    hd.build(this.head, m);

    for (const side of [-1, 1]) {
      // ---- legs: trousers with knee and cuff, boots with soles and laces ----
      const hip = new THREE.Group();
      hip.position.set(0.095 * side, 0, 0);
      this.hips.add(hip);
      const tp = new Parts();
      tp.add('bottom', lathe([[0.001, 0.04], [0.09, 0.03], [0.088, -0.12], [0.075, -0.32], [0.064, -0.47], [0.001, -0.48]], 0.95, 18));
      tp.build(hip, m);
      const knee = new THREE.Group();
      knee.position.y = -0.46;
      hip.add(knee);
      const kp = new Parts();
      kp.add('bottom', lathe([[0.001, 0.03], [0.064, 0.02], [0.06, -0.12], [0.053, -0.3], [0.058, -0.36], [0.062, -0.38], [0.001, -0.385]], 0.95, 18));
      // Boot: shaft, foot, toe cap, heel and sole, laces.
      kp.add('shoes', lathe([[0.058, -0.32], [0.055, -0.38], [0.058, -0.43], [0.001, -0.43]], 1, 16));
      kp.add('shoes', capsule(0.052, 0.13, 12), 0, -0.44, 0.06, Math.PI / 2, 0, 0, 1, 1, 0.9);
      kp.add('sole', new THREE.BoxGeometry(0.105, 0.03, 0.27), 0, -0.48, 0.055);
      kp.add('sole', new THREE.BoxGeometry(0.1, 0.035, 0.06), 0, -0.47, -0.045);
      for (let i = 0; i < 4; i++) kp.add('belt', new THREE.BoxGeometry(0.05, 0.006, 0.006), 0, -0.36 - i * 0.025, 0.055 + i * 0.012, -0.5, 0, 0);
      kp.build(knee, m);
      this.legs.push({ hip, knee });

      // ---- arms: sleeves with elbow, cuff, and a hand with palm, fingers and thumb ----
      const shoulder = new THREE.Group();
      shoulder.position.set(0.205 * side, 0.46, 0);
      this.chest.add(shoulder);
      const sp = new Parts();
      sp.add('top', lathe([[0.001, 0.03], [0.045, 0.025], [0.06, -0.02], [0.06, -0.1], [0.054, -0.28], [0.001, -0.31]], 0.92, 16));
      sp.build(shoulder, m);
      const elbow = new THREE.Group();
      elbow.position.y = -0.29;
      shoulder.add(elbow);
      const ep = new Parts();
      ep.add('top', lathe([[0.001, 0.03], [0.058, 0.02], [0.054, -0.12], [0.046, -0.24], [0.05, -0.25], [0.05, -0.27], [0.001, -0.275]], 0.9, 16));
      ep.add('skin', lathe([[0.034, -0.24], [0.03, -0.29]], 0.8, 12));
      ep.build(elbow, m);
      const hand = new THREE.Group();
      hand.position.y = -0.29;
      elbow.add(hand);
      const hpts = new Parts();
      // Palm, slightly cupped, its back facing out to the side.
      hpts.add('skin', new THREE.BoxGeometry(0.03, 0.085, 0.075, 1, 2, 2), 0, -0.035, 0.005);
      hpts.add('skin', new THREE.SphereGeometry(1, 12, 8), 0, -0.035, 0.005, 0, 0, 0, 0.018, 0.045, 0.04);
      // Four fingers curled toward the palm, then the thumb.
      // The palm faces the body (toward -side in x), so fingers curl that way.
      const curl = -side;
      for (let f = 0; f < 4; f++) {
        const z = 0.03 - f * 0.019;
        const len1 = [0.026, 0.03, 0.028, 0.022][f]!;
        const len2 = len1 * 0.85;
        const r = 0.0082 - f * 0.0004;
        const a1 = curl * 0.35;
        const a2 = curl * 1.35;
        const x1 = Math.sin(a1) * (len1 / 2 + r);
        const y1 = -0.08 - Math.cos(a1) * (len1 / 2 + r);
        hpts.add('skin', capsule(r, len1, 6), x1, y1, z, 0, 0, a1);
        const ex = Math.sin(a1) * (len1 + r);
        const ey = -0.08 - Math.cos(a1) * (len1 + r);
        hpts.add('skin', capsule(r * 0.92, len2, 6), ex + Math.sin(a2) * (len2 / 2), ey - Math.cos(a2) * (len2 / 2), z, 0, 0, a2);
      }
      hpts.add('skin', capsule(0.0095, 0.03, 6), curl * 0.012, -0.06, 0.045, -0.7, 0, curl * 0.5);
      hpts.build(hand, m);
      this.arms.push({ shoulder, elbow, hand });
    }

  }

  /** Shows the model for a weapon in the right hand and moves the muzzle point onto it. */
  private showWeapon(id: string | null): void {
    if (id === this.shown) return;
    if (this.shown) this.held.get(this.shown)!.visible = false;
    this.shown = id;
    if (!id) return;
    let obj = this.held.get(id);
    if (!obj) {
      obj = weaponModel(id, this.mats);
      this.held.set(id, obj);
      this.arms[0]!.hand.add(obj);
    }
    obj.visible = true;
    const tip = obj.getObjectByName('tip');
    if (tip) {
      this.muzzle.position.copy(tip.position);
      obj.add(this.muzzle);
    }
  }

  /** Poses the joints. dt is the frame time. */
  update(pose: CharacterPose, dt: number): void {
    this.showWeapon(pose.weapon);
    const hold = pose.weapon ? (WEAPONS[pose.weapon]?.hold ?? 'pistol') : null;
    const [armR, armL] = this.arms;
    const [legR, legL] = this.legs;

    if (pose.dead) {
      this.fall = Math.min(1, this.fall + dt * 2.2);
      const f = 1 - (1 - this.fall) * (1 - this.fall);
      this.hips.rotation.x = -f * 1.45;
      this.hips.position.y = 0.95 - f * 0.78;
      for (const l of this.legs) {
        l.hip.rotation.x = f * 0.3;
        l.knee.rotation.x = f * 0.4;
      }
      armR!.shoulder.rotation.set(-f * 2.4, 0, -f * 0.3);
      armL!.shoulder.rotation.set(-f * 2.2, 0, f * 0.3);
      armR!.elbow.rotation.x = 0;
      armL!.elbow.rotation.x = 0;
      return;
    }
    this.fall = 0;
    this.hips.rotation.x = 0;

    const moving = Math.min(1, pose.speed / 4.3);
    const stride = pose.speed > 5.5 ? 1.25 : 1;
    this.phase += pose.speed * dt * 2.0 * (pose.crouching ? 1.3 : 1);
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const crouch = pose.crouching ? 1 : 0;

    this.hips.position.y = 0.95 - crouch * 0.38 + Math.abs(c) * 0.04 * moving + (pose.grounded ? 0 : 0.05);
    this.hips.rotation.y = s * 0.08 * moving;
    this.chest.rotation.x = 0.06 * moving + crouch * 0.25;
    this.chest.rotation.y = -s * 0.12 * moving;

    const swing = 0.55 * moving * stride;
    legR!.hip.rotation.x = -s * swing - crouch * 1.1;
    legL!.hip.rotation.x = s * swing - crouch * 1.1;
    legR!.knee.rotation.x = Math.max(0, c) * 0.9 * moving + crouch * 1.9;
    legL!.knee.rotation.x = Math.max(0, -c) * 0.9 * moving + crouch * 1.9;
    if (!pose.grounded) {
      legR!.hip.rotation.x = -0.5;
      legR!.knee.rotation.x = 0.9;
      legL!.hip.rotation.x = 0.2;
      legL!.knee.rotation.x = 0.4;
    }

    const flinch = pose.sinceHit < 0.25 ? (1 - pose.sinceHit / 0.25) * 0.35 : 0;
    this.chest.rotation.x -= flinch;
    this.head.rotation.x = -pose.aimPitch * 0.4 - flinch * 0.5;

    const gun = hold === 'pistol' || hold === 'long';
    const dodge = pose.dodge !== undefined && pose.dodge >= 0 ? Math.sin(pose.dodge * Math.PI) : 0;
    if (dodge > 0) {
      // Low, quick sidestep: knees bent, body ducked.
      this.hips.position.y -= dodge * 0.22;
      this.chest.rotation.x += dodge * 0.45;
      legR!.knee.rotation.x += dodge * 0.6;
      legL!.knee.rotation.x += dodge * 0.6;
    }
    if (hold === 'long' && pose.aiming) {
      // Shotgun shouldered: right hand on the grip, left hand forward on the pump.
      const pitch = -Math.PI / 2 - pose.aimPitch + pose.recoil * 0.5;
      armR!.shoulder.rotation.set(pitch + 0.25, 0.1, -0.35);
      armR!.elbow.rotation.x = -0.55;
      armL!.shoulder.rotation.set(pitch - 0.05, -0.75, 0);
      armL!.elbow.rotation.x = -0.15;
      this.chest.rotation.y = 0.3;
    } else if (gun && pose.aiming) {
      // Two-handed grip pointing along the aim.
      const pitch = -Math.PI / 2 - pose.aimPitch + pose.recoil * 0.35;
      armR!.shoulder.rotation.set(pitch, 0.25, 0);
      armR!.elbow.rotation.x = 0;
      armL!.shoulder.rotation.set(pitch, -0.55, 0);
      armL!.elbow.rotation.x = -0.25;
      this.chest.rotation.y = 0.18;
    } else if ((hold === 'club' || hold === 'blade') && pose.swing >= 0) {
      const t = pose.swing;
      const wind = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
      if (hold === 'blade') {
        // A short drawn-back stab.
        armR!.shoulder.rotation.set(-1.0 - (1 - wind) * 0.6, 0, -0.2 + wind * 0.4);
        armR!.elbow.rotation.x = -1.6 * wind - 0.1;
        armL!.shoulder.rotation.set(-0.9, 0, 0.4);
        armL!.elbow.rotation.x = -1.3;
        this.chest.rotation.y = 0.35 * wind - 0.35 * (1 - wind);
      } else {
        armR!.shoulder.rotation.set(-1.4 - wind * 0.8, 0, -0.9 + (1 - wind) * 1.4);
        armR!.elbow.rotation.x = -0.6 * wind;
        armL!.shoulder.rotation.set(-1.2 - wind * 0.6, 0, 0.6);
        armL!.elbow.rotation.x = -0.6;
        this.chest.rotation.y = 0.8 * wind - 0.6 * (1 - wind);
      }
    } else if (pose.block && (hold === 'club' || hold === 'blade')) {
      // Guard up, weapon across the body.
      armR!.shoulder.rotation.set(-1.75, 0, -0.55);
      armR!.elbow.rotation.x = -1.25;
      armL!.shoulder.rotation.set(-1.55, 0, 0.65);
      armL!.elbow.rotation.x = -1.35;
      this.chest.rotation.x += 0.12;
      this.head.rotation.x += 0.12;
    } else if (hold === 'long') {
      // Carried low across the body.
      armR!.shoulder.rotation.set(-0.55 + s * 0.1 * moving, 0, -0.25);
      armR!.elbow.rotation.x = -0.9;
      armL!.shoulder.rotation.set(-0.95 - s * 0.1 * moving, -0.5, 0.2);
      armL!.elbow.rotation.x = -1.15;
    } else {
      armR!.shoulder.rotation.set(s * 0.5 * moving + (gun ? -0.25 : 0), 0, -0.08);
      armR!.elbow.rotation.x = -0.25 - (gun ? 0.5 : 0.1) * (1 - moving);
      armL!.shoulder.rotation.set(-s * 0.5 * moving, 0, 0.08);
      armL!.elbow.rotation.x = -0.25;
      if (hold === 'club' || hold === 'blade') {
        armR!.shoulder.rotation.x -= 0.2;
        armR!.elbow.rotation.x = hold === 'blade' ? -0.7 : -1.1;
      }
    }
  }
}

/**
 * Weapon models, held in the right hand. Guns are built along +z (the barrel) and melee weapons
 * along +y (the handle up), then turned to lie along the forearm. A child named "tip" marks a
 * gun's muzzle.
 */
function weaponModel(id: string, mats: CharacterMaterials): THREE.Object3D {
  const g = new THREE.Group();
  const parts = new Parts();
  const tip = new THREE.Object3D();
  tip.name = 'tip';
  const cyl = (r: number, l: number, seg = 10) => new THREE.CylinderGeometry(r, r, l, seg);
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
  const across = Math.PI / 2;
  switch (id) {
    case 'revolver38':
    case 'revolver_npc': {
      parts.add('metal', cyl(0.0085, 0.12), 0, 0.012, 0.1, across);
      parts.add('metal', box(0.014, 0.008, 0.11), 0, 0.022, 0.1);
      parts.add('metal', cyl(0.021, 0.042, 12), 0, 0.006, 0.02, across);
      parts.add('metal', box(0.026, 0.04, 0.05), 0, 0.004, -0.015);
      parts.add('metal', new THREE.TorusGeometry(0.016, 0.0035, 4, 12, Math.PI), 0, -0.03, 0.02, 0, across, Math.PI);
      parts.add('belt', box(0.028, 0.1, 0.04), 0, -0.06, -0.04, -0.35);
      tip.position.set(0, 0.012, 0.165);
      break;
    }
    case 'shotgun':
    case 'shotgun_npc': {
      const sawn = id === 'shotgun_npc';
      const len = sawn ? 0.38 : 0.62;
      parts.add('metal', cyl(0.012, len), 0, 0.03, len / 2 - 0.05, across);
      parts.add('metal', cyl(0.009, len - 0.08), 0, 0.006, len / 2 - 0.07, across);
      parts.add('metal', box(0.034, 0.05, 0.16), 0, 0.012, -0.02);
      parts.add('wood', box(0.04, 0.04, 0.16), 0, 0.0, sawn ? 0.16 : 0.24);
      parts.add('wood', box(0.034, 0.07, sawn ? 0.1 : 0.3), 0, -0.03, sawn ? -0.14 : -0.24, -0.14);
      parts.add('metal', new THREE.TorusGeometry(0.016, 0.0035, 4, 12, Math.PI), 0, -0.022, 0.0, 0, across, Math.PI);
      tip.position.set(0, 0.03, len - 0.05);
      break;
    }
    case 'pistol9': {
      parts.add('metal', box(0.032, 0.036, 0.19), 0, 0.012, 0.06);
      parts.add('metal', cyl(0.008, 0.02, 8), 0, 0.006, 0.16, across);
      parts.add('metal', box(0.03, 0.035, 0.16), 0, -0.018, 0.05);
      parts.add('belt', box(0.03, 0.11, 0.048), 0, -0.07, -0.005, -0.25);
      parts.add('metal', new THREE.TorusGeometry(0.018, 0.004, 4, 12, Math.PI), 0, -0.035, 0.035, 0, across, Math.PI);
      tip.position.set(0, 0.012, 0.17);
      break;
    }
    case 'knife': {
      parts.add('belt', box(0.022, 0.1, 0.03), 0, 0.02, 0);
      parts.add('metal', box(0.004, 0.11, 0.024), 0, 0.125, 0.002);
      parts.add('metal', new THREE.ConeGeometry(0.012, 0.03, 4), 0, 0.195, 0.002, 0, Math.PI / 4, 0, 0.35, 1, 1);
      break;
    }
    case 'crowbar': {
      parts.add('metal', cyl(0.011, 0.62, 8), 0, 0.27, 0);
      parts.add('metal', new THREE.TorusGeometry(0.035, 0.011, 6, 10, Math.PI * 0.9), 0.035, 0.58, 0, 0, 0, 0);
      parts.add('metal', box(0.03, 0.006, 0.02), -0.008, -0.045, 0, 0, 0, 0.5);
      break;
    }
    case 'nightstick_npc': {
      // Side-handle baton: black polycarbonate with a short grip at right angles.
      parts.add('belt', cyl(0.016, 0.6, 10), 0, 0.26, 0);
      parts.add('belt', cyl(0.014, 0.12, 8), 0.06, 0.06, 0, 0, 0, Math.PI / 2);
      break;
    }
    case 'pipe_npc': {
      parts.add('metal', cyl(0.017, 0.66, 10), 0, 0.27, 0);
      parts.add('belt', cyl(0.02, 0.12, 10), 0, 0.0, 0);
      break;
    }
    default: {
      // Bat.
      const bat = new THREE.Mesh(lathe([[0.001, -0.04], [0.017, -0.035], [0.014, 0], [0.016, 0.25], [0.028, 0.5], [0.034, 0.7], [0.032, 0.77], [0.001, 0.78]], 1, 14), mats.wood);
      bat.castShadow = true;
      g.add(bat);
    }
  }
  parts.build(g, { ...mats.gunParts, wood: mats.wood });
  g.add(tip);
  g.position.set(0, -0.08, 0.02);
  g.rotation.x = Math.PI / 2;
  return g;
}

/** Shares materials between every character with the same colours. */
export class CharacterMaterials {
  private cache = new Map<string, THREE.Material>();
  readonly gunMetal = new THREE.MeshPhysicalMaterial({ color: '#1b1c1e', roughness: 0.3, metalness: 0.9, clearcoat: 0.6 });
  readonly wood = new THREE.MeshPhysicalMaterial({ color: '#9a7448', roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  readonly gunParts: Partial<Record<MatKey, THREE.Material>>;

  constructor() {
    const grip = new THREE.MeshStandardMaterial({ color: '#2a2420', roughness: 0.7 });
    this.gunParts = { metal: this.gunMetal, belt: grip };
  }

  plain(color: string, rough = 0.8): THREE.MeshStandardMaterial {
    const k = `plain:${color}:${rough}`;
    let m = this.cache.get(k) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: rough });
      this.cache.set(k, m);
    }
    return m;
  }

  /** Rain-soaked cloth: woven detail, soft sheen on the fibres and a thin wet coat. */
  private cloth(color: string, kind: FabricKind, wet: number): THREE.Material {
    const k = `cloth:${color}:${kind}:${wet}`;
    let m = this.cache.get(k);
    if (!m) {
      const { map, normal } = fabricTextures(kind);
      m = new THREE.MeshPhysicalMaterial({
        color,
        map,
        normalMap: normal,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughness: kind === 'leather' ? 0.42 : 0.82,
        sheen: kind === 'leather' ? 0 : 0.3,
        sheenRoughness: 0.7,
        sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.15),
        clearcoat: wet,
        clearcoatRoughness: 0.35,
      });
      this.cache.set(k, m);
    }
    return m;
  }

  private skin(color: string, stubble: boolean): THREE.Material {
    const k = `skin:${color}:${stubble}`;
    let m = this.cache.get(k);
    if (!m) {
      m = new THREE.MeshPhysicalMaterial({
        map: skinTexture(color, stubble),
        roughness: 0.5,
        sheen: 0.35,
        sheenColor: new THREE.Color('#ff9a80'),
        sheenRoughness: 0.5,
        // Rain on skin.
        clearcoat: 0.25,
        clearcoatRoughness: 0.4,
      });
      this.cache.set(k, m);
    }
    return m;
  }

  private get(k: string, make: () => THREE.Material): THREE.Material {
    let m = this.cache.get(k);
    if (!m) {
      m = make();
      this.cache.set(k, m);
    }
    return m;
  }

  for(o: Outfit): Record<MatKey, THREE.Material> {
    const lips = new THREE.Color(o.skin).lerp(new THREE.Color('#7a2a2a'), 0.35).multiplyScalar(0.85);
    return {
      skin: this.skin(o.skin, !!o.stubble),
      top: this.cloth(o.top, o.topKind ?? 'canvas', 0.35),
      bottom: this.cloth(o.bottom, 'denim', 0.25),
      inner: this.cloth(o.inner ?? o.top, 'knit', 0.1),
      shoes: this.cloth(o.shoes, 'leather', 0.6),
      hat: this.cloth(o.hat ?? o.hair, o.hatStyle === 'beanie' ? 'knit' : 'canvas', 0.3),
      hair: this.get(`hair:${o.hair}`, () => {
        const { map, normal } = hairTextures();
        return new THREE.MeshPhysicalMaterial({ color: o.hair, map, roughness: 0.7, normalMap: normal, normalScale: new THREE.Vector2(1.2, 1.2), sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color(o.hair).lerp(new THREE.Color('#ffffff'), 0.1), clearcoat: 0.08, clearcoatRoughness: 0.5 });
      }),
      eyeWhite: this.get('eyeWhite', () => new THREE.MeshPhysicalMaterial({ color: '#cdc4b6', roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 })),
      iris: this.get('iris', () => new THREE.MeshPhysicalMaterial({ color: '#1e140e', roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02 })),
      lips: this.get(`lips:${o.skin}`, () => new THREE.MeshPhysicalMaterial({ color: lips, roughness: 0.4, clearcoat: 0.5 })),
      sole: this.get('sole', () => new THREE.MeshStandardMaterial({ color: '#141210', roughness: 0.85 })),
      metal: this.get('metal', () => new THREE.MeshStandardMaterial({ color: '#8a8a86', roughness: 0.3, metalness: 0.9 })),
      belt: this.get('belt', () => new THREE.MeshPhysicalMaterial({ color: '#2a1d14', roughness: 0.45, clearcoat: 0.4 })),
      wood: this.wood,
    };
  }
}
