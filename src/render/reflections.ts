import * as THREE from 'three/webgpu';
import type { GroundMap } from '../sim/world';
import { reflectionTexture } from './textures';
import type { Glow } from './world';

/**
 * The long smeared reflections that lights throw across a wet street at night. A true mirror
 * pass would cost a second render of the scene; instead each light gets one soft streak on
 * the ground that starts under it and runs toward the camera, which is what the eye expects.
 */
/** Most streaks drawn at once; only lights within 60 m of the camera get one. */
const CAPACITY = 160;

export class WetReflections {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly glows: Glow[],
    private readonly ground: GroundMap,
  ) {
    // Bright end at local z = 0 (under the light), tail running to +z.
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.42);
    const mat = new THREE.MeshBasicMaterial({
      map: reflectionTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, CAPACITY);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(0, 0, 0));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  update(camera: THREE.Camera): void {
    const cam = camera.position;
    let n = 0;
    for (const g of this.glows) {
      if (g.level < 0.02) continue;
      if (n === CAPACITY) break;
      const ground = this.ground.heightAt(g.pos.x, g.pos.z);
      const dx = cam.x - g.pos.x;
      const dz = cam.z - g.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 60) continue;
      const h = g.pos.y - ground;
      // A reflection stretches further the lower the eye sits and the higher the light is.
      const len = Math.min(dist * 0.95, 1.5 + h * 2.4 * (2.2 / Math.max(0.8, cam.y - ground)));
      if (len < 0.4) continue;
      this.p.set(g.pos.x, ground + 0.012, g.pos.z);
      this.q.setFromAxisAngle(this.up, Math.atan2(dx, dz));
      this.s.set(0.55 + g.size * 0.6, 1, len);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(n, this.m);
      // Fainter when seen from far off or from above.
      const k = g.level * 0.55 * Math.min(1, 14 / (dist + 4)) * Math.min(1, 3 / Math.max(1, cam.y - ground));
      this.c.copy(g.color).multiplyScalar(k);
      this.mesh.setColorAt(n, this.c);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
