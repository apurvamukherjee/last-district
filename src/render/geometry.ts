import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * A box whose UVs are in world units divided by `tile` metres, so one tiling texture
 * keeps the same scale on walls of any size.
 */
export function worldBox(w: number, h: number, d: number, tile = 4): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z; four vertices each.
  const dims: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = dims[f]!;
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * su) / tile, (uv.getY(i) * sv) / tile);
    }
  }
  return g;
}

/** Collects geometries per material key, then merges each set into one mesh. */
export class MeshBatcher {
  private sets = new Map<string, THREE.BufferGeometry[]>();

  add(key: string, geo: THREE.BufferGeometry, matrix?: THREE.Matrix4): void {
    // Always a copy: callers share cached geometry between props, and the matrix is applied in place.
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g = g.applyMatrix4(matrix);
    // mergeGeometries needs matching attribute sets.
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((g.getAttribute('position').count) * 2), 2));
    }
    const list = this.sets.get(key) ?? [];
    list.push(g);
    this.sets.set(key, list);
  }

  build(materials: (key: string) => THREE.Material, opts: { cast?: boolean; receive?: boolean } = {}): THREE.Group {
    const group = new THREE.Group();
    for (const [key, list] of this.sets) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, materials(key));
      mesh.castShadow = opts.cast ?? true;
      mesh.receiveShadow = opts.receive ?? true;
      mesh.name = key;
      group.add(mesh);
      for (const g of list) g.dispose();
    }
    this.sets.clear();
    return group;
  }
}

export function placed(x: number, y: number, z: number, rotY = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z);
}
