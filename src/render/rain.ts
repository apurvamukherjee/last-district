import * as THREE from 'three/webgpu';
import type { GroundMap } from '../sim/world';
import { ringTexture, softDotTexture, streakTexture } from './textures';
import type { Glow, Puddle, Shelter } from './world';

/**
 * Rain in four parts, all drawn additively so they pick up the colour of nearby lights:
 * falling streaks that face the camera, drips that run off awnings and roof edges, splash
 * crowns where drops hit hard ground, and expanding rings on the ground and in puddles.
 * Everything wraps around the camera, and nothing falls under a roof or canopy.
 */
export class Rain {
  readonly mesh = new THREE.Group();
  private readonly streaks: QuadBatch;
  private readonly drips: QuadBatch;
  private readonly crowns: QuadBatch;
  private readonly rings: THREE.InstancedMesh;

  private readonly box = { x: 44, y: 24, z: 44 };
  private readonly drops: Float32Array;
  private readonly count: number;
  private readonly fall = 17;
  private wind = new THREE.Vector2(1.2, 0.35);
  private time = 0;

  private shelters: Shelter[] = [];
  private puddles: Puddle[] = [];
  private glows: Glow[] = [];
  private nearGlows: Glow[] = [];
  private nearShelters: Shelter[] = [];

  private ringPool: { x: number; y: number; z: number; age: number; life: number; size: number; b: number; c: THREE.Color }[] = [];
  private crownPool: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; c: THREE.Color }[] = [];
  private dripPool: { x: number; y: number; z: number; vy: number; ground: number; c: THREE.Color }[] = [];
  private dripCarry = 0;
  private splashCarry = 0;
  private density = 1;
  /** 0..1 from the weather; multiplies the quality density. */
  private weather = 1;

  private tmp = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  private tmpV = new THREE.Vector3();
  private tmpS = new THREE.Vector3();
  private tmpC = new THREE.Color();

  constructor(count = 7000) {
    this.count = count;
    this.drops = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * this.box.x;
      this.drops[i * 3 + 1] = Math.random() * this.box.y;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * this.box.z;
    }
    const streak = streakTexture();
    const dot = softDotTexture();
    this.streaks = new QuadBatch(count, additive(streak));
    this.drips = new QuadBatch(400, additive(streak));
    this.crowns = new QuadBatch(1200, additive(dot));
    this.rings = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), additive(ringTexture(), false), 700);
    this.rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rings.setColorAt(0, new THREE.Color(0, 0, 0));
    this.rings.frustumCulled = false;
    this.rings.count = 0;
    for (const m of [this.streaks.mesh, this.drips.mesh, this.crowns.mesh, this.rings]) {
      m.renderOrder = 20;
      this.mesh.add(m);
    }
  }

  /** Tells the rain where roofs, puddles and lights are. */
  setWorld(shelters: Shelter[], puddles: Puddle[], glows: Glow[], ground: GroundMap): void {
    groundMap = ground;
    this.shelters = shelters;
    this.puddles = puddles;
    this.glows = glows;
  }

  /** 1 for full rain, lower to thin it out on slow machines. */
  setDensity(d: number): void {
    this.density = d;
  }

  setWeather(amount: number): void {
    this.weather = amount;
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    const cam = camera.position;
    this.wind.set(1.2 + 0.7 * Math.sin(this.time * 0.37), 0.35 + 0.3 * Math.sin(this.time * 0.23 + 1));
    this.nearGlows = this.glows.filter((g) => g.level > 0.02 && Math.hypot(g.pos.x - cam.x, g.pos.z - cam.z) < 30);
    this.nearShelters = this.shelters.filter((s) => cam.x > s.x0 - 30 && cam.x < s.x1 + 30 && cam.z > s.z0 - 30 && cam.z < s.z1 + 30);

    this.updateStreaks(dt, cam);
    this.updateSplashes(dt, cam);
    this.updateDrips(dt, cam);
    this.updateRings(dt);
    this.updateCrowns(dt, cam);
  }

  private updateStreaks(dt: number, cam: THREE.Vector3): void {
    const { x: sx, y: sy, z: sz } = this.box;
    const fall = this.fall;
    const vx = this.wind.x;
    const vz = this.wind.y;
    const inv = 1 / Math.hypot(vx, fall, vz);
    const ax = vx * inv;
    const ay = -fall * inv;
    const az = vz * inv;
    const shown = Math.floor(this.count * this.density * this.weather);
    const b = this.streaks;
    b.begin(cam);
    for (let i = 0; i < shown; i++) {
      const k = i * 3;
      let y = this.drops[k + 1]! - fall * dt;
      if (y < 0) y += sy;
      this.drops[k + 1] = y;
      this.drops[k] = this.drops[k]! + vx * dt;
      this.drops[k + 2] = this.drops[k + 2]! + vz * dt;
      const wx = wrap(this.drops[k]! - cam.x, sx) + cam.x;
      const wz = wrap(this.drops[k + 2]! - cam.z, sz) + cam.z;
      const wy = y + cam.y - sy * 0.4;
      if (wy < groundAt(wx, wz) || this.sheltered(wx, wy, wz)) continue;
      const dx = wx - cam.x;
      const dy = wy - cam.y;
      const dz = wz - cam.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 1.2) continue;
      // Keep distant streaks at least a pixel wide but dimmer, so they read as a soft curtain.
      const width = Math.max(0.011, d * 0.0011);
      // Drops right by the lens are a blur, not a line: fade them in over the first few metres.
      const fade = (0.011 / width) * Math.min(1, (22 - d) / 6) * Math.min(1, (d - 1.2) / 3);
      if (fade <= 0) continue;
      const len = 0.26 + (i % 7) * 0.03;
      this.light(wx, wy, wz, this.tmpC);
      const r = (0.1 + this.tmpC.r) * fade;
      const g = (0.115 + this.tmpC.g) * fade;
      const bl = (0.135 + this.tmpC.b) * fade;
      b.axial(wx, wy, wz, ax, ay, az, len, width, r, g, bl);
    }
    b.end();
  }

  /** Spawns drops landing near the camera: crowns on hard ground, rings in puddles. */
  private updateSplashes(dt: number, cam: THREE.Vector3): void {
    this.splashCarry += dt * 900 * this.density * this.weather;
    while (this.splashCarry >= 1) {
      this.splashCarry -= 1;
      const a = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * 15;
      const x = cam.x + Math.cos(a) * rr;
      const z = cam.z + Math.sin(a) * rr;
      const ground = groundAt(x, z);
      if (this.sheltered(x, ground + 0.1, z)) continue;
      const puddle = this.puddleAt(x, z);
      this.splash(x, puddle ? puddle.y + 0.004 : ground + 0.006, z, puddle !== null);
    }
  }

  private splash(x: number, y: number, z: number, inWater: boolean): void {
    const c = new THREE.Color();
    this.light(x, y + 0.3, z, c);
    c.r = (c.r + 0.08) * 0.6;
    c.g = (c.g + 0.09) * 0.6;
    c.b = (c.b + 0.1) * 0.6;
    if (this.ringPool.length < 700 && (inWater || Math.random() < 0.35)) {
      this.ringPool.push({ x, y, z, age: 0, life: inWater ? 0.55 + Math.random() * 0.3 : 0.18, size: inWater ? 0.16 + Math.random() * 0.12 : 0.07, b: inWater ? 0.9 : 0.5, c });
    }
    if (!inWater && this.crownPool.length < 1150) {
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 0.5 + Math.random() * 0.7;
        this.crownPool.push({ x, y: y + 0.01, z, vx: Math.cos(a) * s, vy: 1.1 + Math.random() * 1.2, vz: Math.sin(a) * s, age: 0, c });
      }
    }
  }

  private updateDrips(dt: number, cam: THREE.Vector3): void {
    // Water running off drip edges: a steady trickle of fat drops along each edge near the camera.
    let total = 0;
    const edges: { s: Shelter; e: [number, number, number, number]; len: number }[] = [];
    for (const s of this.nearShelters) {
      for (const e of s.drips) {
        const len = Math.hypot(e[2] - e[0], e[3] - e[1]);
        edges.push({ s, e, len });
        total += len;
      }
    }
    this.dripCarry += dt * total * 2.2 * this.density;
    while (this.dripCarry >= 1 && edges.length) {
      this.dripCarry -= 1;
      let pick = Math.random() * total;
      let edge = edges[0]!;
      for (const ed of edges) {
        pick -= ed.len;
        if (pick <= 0) {
          edge = ed;
          break;
        }
      }
      const t = Math.random();
      const x = edge.e[0] + (edge.e[2] - edge.e[0]) * t;
      const z = edge.e[1] + (edge.e[3] - edge.e[1]) * t;
      if (Math.hypot(x - cam.x, z - cam.z) > 26 || this.dripPool.length >= 380) continue;
      const c = new THREE.Color();
      this.light(x, edge.s.y - 0.5, z, c);
      this.dripPool.push({ x, y: edge.s.y - 0.02, z, vy: -0.4, ground: groundAt(x, z), c });
    }
    this.drips.begin(cam);
    for (let i = this.dripPool.length - 1; i >= 0; i--) {
      const d = this.dripPool[i]!;
      d.vy -= 9.8 * dt;
      d.y += d.vy * dt;
      if (d.y <= d.ground) {
        const p = this.puddleAt(d.x, d.z);
        this.splash(d.x, p ? p.y + 0.004 : d.ground + 0.006, d.z, p !== null);
        this.dripPool.splice(i, 1);
        continue;
      }
      const len = Math.min(0.35, 0.06 + -d.vy * 0.03);
      this.drips.axial(d.x, d.y, d.z, 0, -1, 0, len, 0.02, 0.32 + d.c.r, 0.36 + d.c.g, 0.4 + d.c.b);
    }
    this.drips.end();
  }

  private updateRings(dt: number): void {
    let n = 0;
    for (let i = this.ringPool.length - 1; i >= 0; i--) {
      const r = this.ringPool[i]!;
      r.age += dt;
      if (r.age >= r.life) {
        this.ringPool.splice(i, 1);
        continue;
      }
      const t = r.age / r.life;
      const s = r.size * (0.15 + Math.sqrt(t));
      this.tmpV.set(r.x, r.y, r.z);
      this.tmpS.set(s, s, s);
      this.tmp.compose(this.tmpV, this.tmpQ, this.tmpS);
      this.rings.setMatrixAt(n, this.tmp);
      const f = (1 - t) * (1 - t) * r.b;
      this.tmpC.setRGB(r.c.r * f, r.c.g * f, r.c.b * f);
      this.rings.setColorAt(n, this.tmpC);
      n++;
    }
    this.rings.count = n;
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
  }

  private updateCrowns(dt: number, cam: THREE.Vector3): void {
    this.crowns.begin(cam);
    for (let i = this.crownPool.length - 1; i >= 0; i--) {
      const p = this.crownPool[i]!;
      p.age += dt;
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.age > 0.3) {
        this.crownPool.splice(i, 1);
        continue;
      }
      const f = 1 - p.age / 0.3;
      this.crowns.billboard(p.x, p.y, p.z, 0.022, p.c.r * f, p.c.g * f, p.c.b * f);
    }
    this.crowns.end();
  }

  /** Extra light a drop at this point catches from nearby lamps and signs. */
  private light(x: number, y: number, z: number, out: THREE.Color): void {
    out.setRGB(0, 0, 0);
    for (const g of this.nearGlows) {
      const dx = x - g.pos.x;
      const dy = (y - g.pos.y) * 0.6;
      const dz = z - g.pos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 64) continue;
      const k = (g.level * g.size * 1.6) / (1 + d2 * 0.9);
      out.r += g.color.r * k;
      out.g += g.color.g * k;
      out.b += g.color.b * k;
    }
  }

  private sheltered(x: number, y: number, z: number): boolean {
    for (const s of this.nearShelters) if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && y < s.y) return true;
    return false;
  }

  private puddleAt(x: number, z: number): Puddle | null {
    for (const p of this.puddles) {
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx * dx + dz * dz < p.r * p.r) return p;
    }
    return null;
  }
}

/** Ground height at a point: the raised sidewalks, otherwise street level. */
let groundMap: GroundMap | null = null;

function groundAt(x: number, z: number): number {
  return groundMap ? groundMap.heightAt(x, z) : 0;
}

function additive(map: THREE.Texture, vertexColors = true): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map,
    vertexColors,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
}

/**
 * Quads rebuilt on the CPU each frame: either stretched along a direction and turned to face
 * the camera (streaks), or plain camera-facing billboards (droplets).
 */
class QuadBatch {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private col: Float32Array;
  private n = 0;
  private cam = new THREE.Vector3();

  constructor(readonly capacity: number, material: THREE.Material) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(capacity * 12);
    this.col = new Float32Array(capacity * 12);
    const uv = new Float32Array(capacity * 8);
    const index = new Uint32Array(capacity * 6);
    for (let i = 0; i < capacity; i++) {
      // v=0 at the head (bright end of the streak texture), v=1 at the tail.
      uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
      const o = i * 4;
      index.set([o, o + 1, o + 2, o, o + 2, o + 3], i * 6);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
  }

  begin(cam: THREE.Vector3): void {
    this.n = 0;
    this.cam.copy(cam);
  }

  /** A quad from the head at p back along -a by len, width w, turned to face the camera. */
  axial(px: number, py: number, pz: number, ax: number, ay: number, az: number, len: number, w: number, r: number, g: number, b: number): void {
    if (this.n >= this.capacity) return;
    const vx = px - this.cam.x;
    const vy = py - this.cam.y;
    const vz = pz - this.cam.z;
    let sx = ay * vz - az * vy;
    let sy = az * vx - ax * vz;
    let sz = ax * vy - ay * vx;
    const sl = Math.hypot(sx, sy, sz) || 1;
    const h = w / 2 / sl;
    sx *= h;
    sy *= h;
    sz *= h;
    const tx = px - ax * len;
    const ty = py - ay * len;
    const tz = pz - az * len;
    this.put(px - sx, py - sy, pz - sz, px + sx, py + sy, pz + sz, tx + sx, ty + sy, tz + sz, tx - sx, ty - sy, tz - sz, r, g, b);
  }

  /** A square facing the camera, centred on p. */
  billboard(px: number, py: number, pz: number, size: number, r: number, g: number, b: number): void {
    if (this.n >= this.capacity) return;
    const vx = px - this.cam.x;
    const vz = pz - this.cam.z;
    const l = Math.hypot(vx, vz) || 1;
    const rx = (-vz / l) * size;
    const rz = (vx / l) * size;
    this.put(px - rx, py - size, pz - rz, px + rx, py - size, pz + rz, px + rx, py + size, pz + rz, px - rx, py + size, pz - rz, r, g, b);
  }

  private put(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    r: number, g: number, b: number,
  ): void {
    const o = this.n * 12;
    const p = this.pos;
    p[o] = x0; p[o + 1] = y0; p[o + 2] = z0;
    p[o + 3] = x1; p[o + 4] = y1; p[o + 5] = z1;
    p[o + 6] = x2; p[o + 7] = y2; p[o + 8] = z2;
    p[o + 9] = x3; p[o + 10] = y3; p[o + 11] = z3;
    const c = this.col;
    for (let k = 0; k < 12; k += 3) {
      c[o + k] = r;
      c[o + k + 1] = g;
      c[o + k + 2] = b;
    }
    this.n++;
  }

  end(): void {
    const geo = this.mesh.geometry;
    geo.getAttribute('position').needsUpdate = true;
    geo.getAttribute('color').needsUpdate = true;
    geo.setDrawRange(0, this.n * 6);
  }
}

function wrap(v: number, size: number): number {
  const h = size / 2;
  return ((((v + h) % size) + size) % size) - h;
}
