import * as THREE from 'three/webgpu';

/**
 * Rain as streaks that wrap around a box following the camera. Positions are moved on the CPU;
 * 5,000 drops is about 120 KB of vertex data per frame, which is cheap.
 */
export class Rain {
  readonly mesh: THREE.LineSegments;
  private drops: Float32Array;
  private readonly count: number;
  private readonly size = { x: 40, y: 22, z: 40 };
  private wind = new THREE.Vector2(0.9, 0.3);

  constructor(count = 5000) {
    this.count = count;
    this.drops = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * this.size.x;
      this.drops[i * 3 + 1] = Math.random() * this.size.y;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * this.size.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 6), 3));
    const mat = new THREE.LineBasicMaterial({ color: '#9fb2c8', transparent: true, opacity: 0.32, depthWrite: false });
    this.mesh = new THREE.LineSegments(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }

  update(dt: number, center: THREE.Vector3): void {
    const fall = 16;
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const { x: sx, y: sy, z: sz } = this.size;
    const len = 0.045;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      let y = this.drops[k + 1]! - fall * dt;
      if (y < 0) y += sy;
      this.drops[k + 1] = y;
      this.drops[k] = this.drops[k]! + this.wind.x * dt;
      this.drops[k + 2] = this.drops[k + 2]! + this.wind.y * dt;
      // Wrap relative to the camera so the rain box follows it.
      const wx = wrap(this.drops[k]! - center.x, sx) + center.x;
      const wz = wrap(this.drops[k + 2]! - center.z, sz) + center.z;
      const wy = y + center.y - sy * 0.35;
      const o = i * 6;
      arr[o] = wx;
      arr[o + 1] = wy;
      arr[o + 2] = wz;
      arr[o + 3] = wx - this.wind.x * len;
      arr[o + 4] = wy + fall * len;
      arr[o + 5] = wz - this.wind.y * len;
    }
    pos.needsUpdate = true;
  }
}

function wrap(v: number, size: number): number {
  const h = size / 2;
  return ((((v + h) % size) + size) % size) - h;
}
