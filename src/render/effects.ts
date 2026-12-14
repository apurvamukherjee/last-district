import * as THREE from 'three/webgpu';
import type { Vec3 } from '../core/math';

/** Pooled short-lived effects: tracers, muzzle flashes, impact sparks and dust. */
export class Effects {
  readonly root = new THREE.Group();
  private tracers: { mesh: THREE.Mesh; life: number }[] = [];
  private flashes: { mesh: THREE.Mesh; life: number }[] = [];
  private flashLight = new THREE.PointLight('#ffb35c', 0, 9, 2);
  private flashLife = 0;
  private sparks: THREE.Points;
  private sparkVel: Float32Array;
  private sparkLife: Float32Array;
  private sparkNext = 0;
  private puffs: { mesh: THREE.Mesh; life: number; vel: THREE.Vector3 }[] = [];

  constructor() {
    const tracerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 1.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const tracerGeo = new THREE.BoxGeometry(0.018, 0.018, 1).translate(0, 0, 0.5);
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(tracerGeo, tracerMat.clone());
      mesh.visible = false;
      this.root.add(mesh);
      this.tracers.push({ mesh, life: 0 });
    }
    const flashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4, 1.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const flashGeo = new THREE.OctahedronGeometry(0.09, 0).scale(1, 1, 2.2);
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(flashGeo, flashMat);
      mesh.visible = false;
      this.root.add(mesh);
      this.flashes.push({ mesh, life: 0 });
    }
    this.root.add(this.flashLight);

    const n = 160;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(-999), 3));
    this.sparks = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: new THREE.Color(4, 2.6, 1.2), size: 0.05, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.sparks.frustumCulled = false;
    this.root.add(this.sparks);
    this.sparkVel = new Float32Array(n * 3);
    this.sparkLife = new Float32Array(n);

    const puffGeo = new THREE.IcosahedronGeometry(0.12, 0);
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: '#3a3632', transparent: true, depthWrite: false }));
      mesh.visible = false;
      this.root.add(mesh);
      this.puffs.push({ mesh, life: 0, vel: new THREE.Vector3() });
    }
  }

  tracer(from: THREE.Vector3, to: Vec3): void {
    const t = this.tracers.find((x) => x.life <= 0) ?? this.tracers[0]!;
    const dir = new THREE.Vector3(to.x, to.y, to.z).sub(from);
    const len = dir.length();
    if (len < 0.5) return;
    t.mesh.position.copy(from);
    t.mesh.lookAt(to.x, to.y, to.z);
    t.mesh.scale.set(1, 1, len);
    t.mesh.visible = true;
    t.life = 0.06;
  }

  flash(at: THREE.Vector3, dir: THREE.Vector3): void {
    const f = this.flashes.find((x) => x.life <= 0) ?? this.flashes[0]!;
    f.mesh.position.copy(at).addScaledVector(dir, 0.08);
    f.mesh.lookAt(at.clone().add(dir));
    f.mesh.rotation.z = Math.random() * Math.PI;
    f.mesh.visible = true;
    f.life = 0.05;
    this.flashLight.position.copy(at);
    this.flashLife = 0.06;
  }

  impact(at: Vec3, normal: Vec3, flesh: boolean): void {
    const pos = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const count = flesh ? 0 : 8;
    for (let i = 0; i < count; i++) {
      const k = this.sparkNext;
      this.sparkNext = (this.sparkNext + 1) % this.sparkLife.length;
      pos.setXYZ(k, at.x + normal.x * 0.03, at.y + normal.y * 0.03, at.z + normal.z * 0.03);
      this.sparkVel[k * 3] = normal.x * 3 + (Math.random() - 0.5) * 4;
      this.sparkVel[k * 3 + 1] = normal.y * 3 + Math.random() * 3;
      this.sparkVel[k * 3 + 2] = normal.z * 3 + (Math.random() - 0.5) * 4;
      this.sparkLife[k] = 0.25 + Math.random() * 0.2;
    }
    pos.needsUpdate = true;
    const puffCount = flesh ? 3 : 2;
    for (let i = 0; i < puffCount; i++) {
      const p = this.puffs.find((x) => x.life <= 0) ?? this.puffs[0]!;
      p.mesh.position.set(at.x, at.y, at.z);
      p.vel.set(normal.x + (Math.random() - 0.5), normal.y + Math.random() * 0.6, normal.z + (Math.random() - 0.5)).multiplyScalar(0.8);
      (p.mesh.material as THREE.MeshBasicMaterial).color.set(flesh ? '#5a0d0d' : '#4a4640');
      p.mesh.visible = true;
      p.life = flesh ? 0.5 : 0.7;
      p.mesh.scale.setScalar(flesh ? 0.6 : 1);
    }
  }

  /** A puff of engine smoke from a wrecked car, or dust from a crash. */
  smoke(at: Vec3, dark: boolean): void {
    const p = this.puffs.find((x) => x.life <= 0);
    if (!p) return;
    p.mesh.position.set(at.x + (Math.random() - 0.5) * 0.3, at.y, at.z + (Math.random() - 0.5) * 0.3);
    p.vel.set((Math.random() - 0.5) * 0.4, 0.9 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4);
    (p.mesh.material as THREE.MeshBasicMaterial).color.set(dark ? '#1c1b1a' : '#6a655e');
    p.mesh.visible = true;
    p.life = 1.2;
    p.mesh.scale.setScalar(2.2);
  }

  update(dt: number): void {
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      (t.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, t.life / 0.06);
      if (t.life <= 0) t.mesh.visible = false;
    }
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) f.mesh.visible = false;
    }
    this.flashLife -= dt;
    this.flashLight.intensity = this.flashLife > 0 ? 40 : 0;
    const pos = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
    let any = false;
    for (let k = 0; k < this.sparkLife.length; k++) {
      if (this.sparkLife[k]! <= 0) continue;
      any = true;
      this.sparkLife[k]! -= dt;
      this.sparkVel[k * 3 + 1]! -= 9.8 * dt;
      pos.setXYZ(k, pos.getX(k) + this.sparkVel[k * 3]! * dt, pos.getY(k) + this.sparkVel[k * 3 + 1]! * dt, pos.getZ(k) + this.sparkVel[k * 3 + 2]! * dt);
      if (this.sparkLife[k]! <= 0) pos.setXYZ(k, 0, -999, 0);
    }
    if (any) pos.needsUpdate = true;
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.multiplyScalar(1 + dt * 1.5);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.7, p.life * 1.4);
      if (p.life <= 0) p.mesh.visible = false;
    }
  }
}
