import * as THREE from 'three/webgpu';
import { angleDelta, lerpV } from '../core/math';
import type { RoadGraph } from '../sim/roads';
import type { SpikeStrip } from '../sim/police';
import { CAR_MODELS, type CarModelId, type Livery, type Vehicle } from '../sim/vehicles';
import { MeshBatcher, placed } from './geometry';
import { propMaterial } from './props';
import { shared } from './shared';
import { stencilTexture } from './textures';
import { coneTexture } from './world';

/**
 * Drivable cars, traffic lights and spike strips. Each car is built once from extruded side
 * profiles per model, with its own brake-light and siren materials so they can change per car.
 * Car meshes are built nose along +X like the parked props, then turned to the simulation's +Z.
 */

interface Profile {
  /** Half the overall length. */
  L: number;
  wheelX: number;
  width: number;
  body: [number, number][];
  glass: [number, number][];
  roof: [number, number][];
  /** Height of the bonnet front and of the boot, for lights and bumpers. */
  front: number;
  rear: number;
  /** Where the windscreen meets the roof, for the light bar. */
  roofX: number;
  roofY: number;
}

const arch = (s: THREE.Shape, x: number) => s.absarc(x, 0.33, 0.43, Math.PI, 0, true);

const PROFILES: Record<CarModelId, Profile> = {
  sedan: {
    L: 2.3,
    wheelX: 1.45,
    width: 1.7,
    body: [[2.3, 0.56], [2.27, 0.82], [1.1, 0.9], [0.95, 0.93], [-1.6, 0.95], [-1.72, 0.94], [-2.26, 0.9], [-2.3, 0.6]],
    glass: [[0.98, 0.92], [0.22, 1.4], [-1.12, 1.41], [-1.68, 0.94]],
    roof: [[0.26, 1.37], [0.2, 1.44], [-1.1, 1.45], [-1.16, 1.38]],
    front: 0.68,
    rear: 0.74,
    roofX: -0.45,
    roofY: 1.45,
  },
  wagon: {
    L: 2.42,
    wheelX: 1.5,
    width: 1.74,
    body: [[2.42, 0.56], [2.39, 0.84], [1.15, 0.92], [1.0, 0.95], [-2.3, 0.97], [-2.4, 0.92], [-2.42, 0.6]],
    glass: [[1.02, 0.94], [0.26, 1.46], [-2.22, 1.48], [-2.36, 0.98]],
    roof: [[0.3, 1.43], [0.24, 1.5], [-2.2, 1.52], [-2.3, 1.44]],
    front: 0.7,
    rear: 0.8,
    roofX: -0.9,
    roofY: 1.52,
  },
  pickup: {
    L: 2.58,
    wheelX: 1.62,
    width: 1.86,
    body: [[2.58, 0.62], [2.55, 0.98], [1.0, 1.06], [0.85, 1.1], [-2.5, 1.1], [-2.58, 1.04], [-2.58, 0.6]],
    glass: [[0.9, 1.08], [0.5, 1.62], [-0.38, 1.63], [-0.44, 1.1]],
    roof: [[0.52, 1.6], [0.48, 1.68], [-0.4, 1.69], [-0.44, 1.6]],
    front: 0.82,
    rear: 0.86,
    roofX: 0.05,
    roofY: 1.69,
  },
  coupe: {
    L: 2.22,
    wheelX: 1.38,
    width: 1.66,
    body: [[2.22, 0.5], [2.2, 0.72], [0.9, 0.82], [0.75, 0.85], [-1.7, 0.88], [-2.18, 0.84], [-2.22, 0.56]],
    glass: [[0.78, 0.84], [-0.05, 1.24], [-0.85, 1.25], [-1.75, 0.87]],
    roof: [[-0.02, 1.21], [-0.06, 1.28], [-0.82, 1.29], [-0.9, 1.22]],
    front: 0.6,
    rear: 0.7,
    roofX: -0.45,
    roofY: 1.29,
  },
};

const geoCache = new Map<string, THREE.BufferGeometry>();

function extruded(key: string, depth: number, bevel: number, draw: (s: THREE.Shape) => void): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    const s = new THREE.Shape();
    draw(s);
    g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 });
    g.translate(0, 0, -depth / 2);
    geoCache.set(key, g);
  }
  return g;
}

function bodyGeo(m: CarModelId): THREE.BufferGeometry {
  const p = PROFILES[m];
  return extruded(`car-body:${m}`, p.width, 0.05, (s) => {
    s.moveTo(-p.L + 0.04, 0.3);
    s.lineTo(-p.wheelX - 0.47, 0.3);
    arch(s, -p.wheelX);
    s.lineTo(p.wheelX - 0.45, 0.3);
    arch(s, p.wheelX);
    s.lineTo(p.L - 0.04, 0.3);
    for (const [x, y] of p.body) s.lineTo(x, y);
    s.closePath();
  });
}

function polyGeo(key: string, pts: [number, number][], depth: number): THREE.BufferGeometry {
  return extruded(key, depth, 0.03, (s) => {
    s.moveTo(pts[0]![0], pts[0]![1]);
    for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
    s.closePath();
  });
}

const PAINT: Record<Livery, string | null> = { plain: null, taxi: '#d9a514', police: '#15171c' };

function material(key: string): THREE.Material {
  return shared(`car:${key}`, () => {
    if (key === 'headlight') return new THREE.MeshStandardMaterial({ color: '#40403a', emissive: '#fff1c8', emissiveIntensity: 0.5 });
    if (key === 'taxisign') return new THREE.MeshStandardMaterial({ color: '#f2e2a0', emissive: '#ffd860', emissiveIntensity: 2.2 });
    if (key === 'police-door') return new THREE.MeshStandardMaterial({ map: stencilTexture('POLICE', '#14161c', '#e6e6e2'), roughness: 0.4 });
    return propMaterial(key, {});
  });
}

interface CarVisual {
  root: THREE.Group;
  /** Leans for roll and dive, in the car's own frame (+Z forward). */
  tilt: THREE.Group;
  body: THREE.Group;
  tail: THREE.MeshStandardMaterial;
  red?: THREE.MeshStandardMaterial;
  blue?: THREE.MeshStandardMaterial;
  cone: THREE.Mesh;
  sig: string;
  smokeAt: number;
}

function buildCar(v: Vehicle, coneMat: THREE.Material): CarVisual {
  const m = v.model;
  const p = PROFILES[m];
  const batch = new MeshBatcher();
  const paint = `paint:${PAINT[v.livery] ?? v.color}`;
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const part = (key: string, geo: THREE.BufferGeometry, x: number, y: number, z: number, rotZ = 0) =>
    batch.add(key, geo, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rotZ)), new THREE.Vector3(1, 1, 1)));
  const half = p.width / 2;
  part(paint, bodyGeo(m), 0, 0, 0);
  part('glass', polyGeo(`car-glass:${m}`, p.glass, p.width - 0.24), 0, 0, 0);
  part(paint, polyGeo(`car-roof:${m}`, p.roof, p.width - 0.2), 0, 0, 0);
  for (const z of [half - 0.09, -half + 0.09]) {
    const s = Math.sign(z);
    part('trim', box(2 * p.L - 0.8, 0.06, 0.02), 0, p.front - 0.08, z + s * 0.1);
    part('chrome', box(0.12, 0.025, 0.02), 0.3, p.front + 0.12, z + s * 0.105);
    part(paint, box(0.14, 0.09, 0.07), p.glass[0]![0] - 0.06, p.glass[0]![1] + 0.08, z + s * 0.14);
  }
  // Bumpers, grille, lights and plates.
  part('trim', box(0.16, 0.2, p.width + 0.14), p.L, 0.42, 0);
  part('trim', box(0.16, 0.2, p.width + 0.14), -p.L, 0.44, 0);
  part('grille', box(0.04, 0.18, 0.9), p.L + 0.07, p.front - 0.02, 0);
  part('plate', box(0.02, 0.12, 0.34), p.L + 0.09, 0.42, 0);
  part('plate', box(0.02, 0.12, 0.34), -p.L - 0.09, 0.62, 0);
  for (const z of [half - 0.25, -half + 0.25]) {
    part('headlight', box(0.05, 0.15, 0.34), p.L + 0.06, p.front, z);
    part('chrome', box(0.04, 0.17, 0.36), p.L + 0.055, p.front, z);
  }
  for (const [x, z] of [[p.wheelX, half - 0.05], [p.wheelX, -half + 0.05], [-p.wheelX, half - 0.05], [-p.wheelX, -half + 0.05]] as const) {
    part('tyre', new THREE.TorusGeometry(0.25, 0.085, 10, 24).scale(1, 1, 1.35), x, 0.33, z);
    part('rim', new THREE.CylinderGeometry(0.2, 0.18, 0.06, 20).rotateX(Math.PI / 2), x, 0.33, z * 1.08);
  }
  if (m === 'pickup') {
    // Open bed: side rails and a darker floor showing behind the cab.
    for (const z of [half - 0.04, -half + 0.04]) part('trim', box(2.0, 0.05, 0.08), -1.5, 1.13, z);
    part('trim', box(2.0, 0.02, p.width - 0.2), -1.5, 1.115, 0);
    part('trim', box(0.06, 0.05, p.width), -2.5, 1.13, 0);
  }
  if (v.livery === 'taxi') {
    part('trim', box(0.5, 0.05, 0.3), p.roofX, p.roofY + 0.03, 0);
    part('taxisign', box(0.42, 0.18, 0.26), p.roofX, p.roofY + 0.15, 0);
    for (const z of [half + 0.005, -half - 0.005]) part('trim', box(2 * p.L - 1.2, 0.1, 0.02), 0, p.front + 0.03, z);
  }
  if (v.livery === 'police') {
    for (const z of [half + 0.01, -half - 0.01]) {
      part('paint:#e6e6e2', box(2.2, 0.36, 0.02), 0.05, p.front - 0.02, z);
    }
    part('police-door', new THREE.PlaneGeometry(1.4, 0.26), 0.05, p.front, half + 0.03);
    part('police-door', new THREE.PlaneGeometry(1.4, 0.26).rotateY(Math.PI), 0.05, p.front, -half - 0.03);
    part('trim', box(0.32, 0.06, 1.3), p.roofX, p.roofY + 0.04, 0);
    part('chrome', box(0.05, 0.02, 1.2), p.roofX + 0.14, p.roofY + 0.08, 0);
  }
  const body = batch.build(material);
  const tail = new THREE.MeshStandardMaterial({ color: '#300', emissive: '#c01010', emissiveIntensity: 0.6 });
  for (const z of [half - 0.25, -half + 0.25]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.4), tail);
    t.position.set(-p.L - 0.07, p.rear, z);
    body.add(t);
  }
  const out: CarVisual = { root: new THREE.Group(), tilt: new THREE.Group(), body, tail, cone: new THREE.Mesh(), sig: signature(v), smokeAt: 0 };
  if (v.livery === 'police') {
    out.red = new THREE.MeshStandardMaterial({ color: '#400', emissive: '#ff1a1a', emissiveIntensity: 0 });
    out.blue = new THREE.MeshStandardMaterial({ color: '#004', emissive: '#2050ff', emissiveIntensity: 0 });
    for (const [mat, z] of [[out.red, 0.33], [out.blue, -0.33]] as const) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.5), mat);
      l.position.set(p.roofX, p.roofY + 0.13, z);
      body.add(l);
    }
  }
  // A soft beam on the road ahead, shown after dark.
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 2.4, 9, 16, 1, true).rotateZ(Math.PI / 2).translate(p.L + 4.4, p.front - 0.2, 0), coneMat);
  cone.renderOrder = 10;
  body.add(cone);
  out.cone = cone;
  // Nose along +X in the model; the simulation drives along +Z.
  body.rotation.y = -Math.PI / 2;
  out.tilt.add(body);
  out.root.add(out.tilt);
  return out;
}

const signature = (v: Vehicle) => `${v.model}:${v.livery}:${v.color}`;

/** One traffic light head on a pole corner: a housing and a lit lens that moves to show the colour. */
interface Head {
  lens: THREE.Mesh;
  y: number;
}

export class VehicleVisuals {
  readonly root = new THREE.Group();
  private cars = new Map<string, CarVisual>();
  private coneMat: THREE.MeshBasicMaterial;
  /** The headlights of the car the player drives: a real light, so the road ahead is readable. */
  private beam = new THREE.SpotLight('#ffe6b8', 0, 45, 0.55, 0.6, 1.6);
  /** Red and blue wash from the nearest police car running its lights. */
  private siren = new THREE.PointLight('#ff2020', 0, 18, 1.6);
  private signals: { node: number; x: Head[]; z: Head[]; xMat: THREE.MeshBasicMaterial; zMat: THREE.MeshBasicMaterial }[] = [];
  private spikes = new Map<string, THREE.Object3D>();
  private spikeGeo: THREE.BufferGeometry | null = null;

  constructor(private roads: RoadGraph) {
    this.coneMat = new THREE.MeshBasicMaterial({
      color: '#ffe0a8',
      alphaMap: shared('lamp-cone', coneTexture),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.root.add(this.beam, this.beam.target, this.siren);
    this.buildSignals();
  }

  private buildSignals(): void {
    const batch = new MeshBatcher();
    const lensGeo = new THREE.SphereGeometry(0.11, 10, 8);
    this.roads.nodes.forEach((n, node) => {
      if (!n.signal) return;
      const xMat = new THREE.MeshBasicMaterial({ color: '#ff2a1a' });
      const zMat = new THREE.MeshBasicMaterial({ color: '#ff2a1a' });
      const entry = { node, x: [] as Head[], z: [] as Head[], xMat, zMat };
      for (const sx of [1, -1]) {
        for (const sz of [1, -1]) {
          const px = n.x + sx * 6.7;
          const pz = n.z + sz * 6.7;
          batch.add('metal', new THREE.CylinderGeometry(0.08, 0.1, 4.2, 10), placed(px, 2.25, pz));
          // A head facing along each road, lenses on both faces.
          for (const axis of ['x', 'z'] as const) {
            const hx = px + (axis === 'z' ? -sx * 0.32 : 0);
            const hz = pz + (axis === 'x' ? -sz * 0.32 : 0);
            const geo = axis === 'x' ? new THREE.BoxGeometry(0.28, 0.95, 0.32) : new THREE.BoxGeometry(0.32, 0.95, 0.28);
            batch.add('paint:#2c3a2a', geo, placed(hx, 3.75, hz));
            for (const dy of [0.3, 0, -0.3]) {
              const off = axis === 'x' ? new THREE.Vector3(0.15, 0, 0) : new THREE.Vector3(0, 0, 0.15);
              for (const s of [1, -1]) batch.add('grille', lensGeo, placed(hx + off.x * s, 3.75 + dy, hz + off.z * s));
            }
            const lens = new THREE.Mesh(axis === 'x' ? new THREE.BoxGeometry(0.33, 0.2, 0.2) : new THREE.BoxGeometry(0.2, 0.2, 0.33), axis === 'x' ? xMat : zMat);
            lens.position.set(hx, 3.75, hz);
            this.root.add(lens);
            entry[axis].push({ lens, y: 3.75 });
          }
        }
      }
      this.signals.push(entry);
    });
    this.root.add(batch.build((k) => shared(`car:${k}`, () => propMaterial(k, {}))));
  }

  update(vehicles: Iterable<Vehicle>, opts: { alpha: number; time: number; daylight: number; driving: string | null; camera: THREE.Vector3; spikes: SpikeStrip[]; smoke: (at: THREE.Vector3, dark: boolean) => void; dt: number }): void {
    const { alpha, time, daylight, driving } = opts;
    const dark = 1 - Math.min(1, daylight * 1.6);
    this.coneMat.opacity = 0.05 * dark;
    const headMat = material('headlight') as THREE.MeshStandardMaterial;
    headMat.emissiveIntensity = 0.5 + 5 * dark;
    const live = new Set<string>();
    let nearestSiren: { d: number; pos: THREE.Vector3; red: boolean } | null = null;
    const flash = Math.floor(time * 6) % 2 === 0;
    for (const v of vehicles) {
      live.add(v.id);
      let c = this.cars.get(v.id);
      if (c && c.sig !== signature(v)) {
        this.drop(v.id);
        c = undefined;
      }
      if (!c) {
        c = buildCar(v, this.coneMat);
        this.cars.set(v.id, c);
        this.root.add(c.root);
      }
      const pos = lerpV(v.prevPos, v.pos, alpha);
      c.root.position.set(pos.x, pos.y, pos.z);
      c.root.rotation.y = v.prevYaw + angleDelta(v.prevYaw, v.yaw) * alpha;
      // A little body roll in corners and dive under braking.
      c.tilt.rotation.z = Math.max(-0.05, Math.min(0.05, -(v.slip * 0.012 + v.steer * v.speed * 0.0015)));
      c.tilt.rotation.x += ((v.braking && Math.abs(v.speed) > 1 ? 0.018 : 0) - c.tilt.rotation.x) * Math.min(1, opts.dt * 8);
      const lit = v.health > 0 && (v.driver !== null || v.role === 'police');
      c.tail.emissiveIntensity = !lit ? 0.15 : v.braking ? 6 : 0.6 + 1.6 * dark;
      c.cone.visible = lit && dark > 0.05;
      if (c.red && c.blue) {
        const on = v.siren && v.health > 0;
        c.red.emissiveIntensity = on && flash ? 9 : 0;
        c.blue.emissiveIntensity = on && !flash ? 9 : 0;
        if (on) {
          const d = c.root.position.distanceTo(opts.camera);
          if (!nearestSiren || d < nearestSiren.d) nearestSiren = { d, pos: c.root.position, red: flash };
        }
      }
      if (v.health < 25 && opts.dt > 0) {
        c.smokeAt -= opts.dt;
        if (c.smokeAt <= 0) {
          c.smokeAt = v.health <= 0 ? 0.08 : 0.2;
          const f = { x: Math.sin(v.yaw), z: Math.cos(v.yaw) };
          const L = PROFILES[v.model].L - 0.6;
          opts.smoke(new THREE.Vector3(pos.x + f.x * L, pos.y + 1.0, pos.z + f.z * L), v.health <= 0);
        }
      }
      if (v.id === driving) {
        const f = { x: Math.sin(v.yaw), z: Math.cos(v.yaw) };
        const L = CAR_MODELS[v.model].half.z;
        this.beam.position.set(pos.x + f.x * L, pos.y + 0.8, pos.z + f.z * L);
        this.beam.target.position.set(pos.x + f.x * (L + 16), pos.y, pos.z + f.z * (L + 16));
      }
    }
    for (const id of [...this.cars.keys()]) if (!live.has(id)) this.drop(id);
    this.beam.intensity = driving && this.cars.has(driving) ? 90 * dark : 0;
    if (nearestSiren && nearestSiren.d < 60) {
      this.siren.position.set(nearestSiren.pos.x, nearestSiren.pos.y + 2.2, nearestSiren.pos.z);
      this.siren.color.set(nearestSiren.red ? '#ff2020' : '#2a5cff');
      this.siren.intensity = 30;
    } else this.siren.intensity = 0;

    for (const s of this.signals) {
      for (const axis of ['x', 'z'] as const) {
        const light = this.roads.signal(s.node, axis, time) ?? 'red';
        const mat = axis === 'x' ? s.xMat : s.zMat;
        const [r, gr, b] = light === 'green' ? [0.3, 3, 1.2] : light === 'amber' ? [3, 1.6, 0.2] : [3.2, 0.25, 0.15];
        mat.color.setRGB(r!, gr!, b!);
        const dy = light === 'green' ? -0.3 : light === 'amber' ? 0 : 0.3;
        for (const h of s[axis]) h.lens.position.y = h.y + dy;
      }
    }

    const strips = new Set(opts.spikes.map((s) => s.id));
    for (const [id, m] of this.spikes) {
      if (strips.has(id)) continue;
      this.root.remove(m);
      this.spikes.delete(id);
    }
    for (const s of opts.spikes) {
      if (this.spikes.has(s.id)) continue;
      this.spikeGeo ??= spikeGeometry();
      const m = new THREE.Mesh(this.spikeGeo, material('metal'));
      m.position.set(s.x, 0.02, s.z);
      // The strip lies along (sin(yaw + 90°), cos(yaw + 90°)); the mesh is long along +X.
      m.rotation.y = s.yaw;
      m.scale.x = s.half / 4.6;
      this.root.add(m);
      this.spikes.set(s.id, m);
    }
  }

  private drop(id: string): void {
    const c = this.cars.get(id);
    if (!c) return;
    this.root.remove(c.root);
    c.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o !== c.cone) (o as THREE.Mesh).geometry.dispose();
    });
    c.tail.dispose();
    c.red?.dispose();
    c.blue?.dispose();
    this.cars.delete(id);
  }
}

/** A folding spike strip: a flat chain of plates with teeth, 9.2 m long. */
function spikeGeometry(): THREE.BufferGeometry {
  const b = new MeshBatcher();
  for (let i = 0; i < 23; i++) {
    const x = -4.4 + i * 0.4;
    b.add('k', new THREE.BoxGeometry(0.36, 0.03, 0.26), placed(x, 0.015, 0, i % 2 ? 0.25 : -0.25));
    for (const z of [-0.08, 0.08]) b.add('k', new THREE.ConeGeometry(0.025, 0.09, 5), placed(x + z, 0.07, z));
  }
  const g = b.build(() => new THREE.MeshBasicMaterial());
  return (g.children[0] as THREE.Mesh).geometry;
}
