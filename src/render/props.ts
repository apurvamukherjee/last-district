import * as THREE from 'three/webgpu';
import type { PropDef } from '../content/schemas';
import { MeshBatcher, placed, worldBox } from './geometry';

/**
 * Builds detail meshes for props from simple shapes. Each part goes to a batch keyed by
 * material, so the whole street's props render in a handful of draw calls.
 */
export function addProp(batch: MeshBatcher, p: PropDef): void {
  const base = placed(p.pos.x, p.pos.y, p.pos.z, p.rotY);
  const part = (key: string, geo: THREE.BufferGeometry, x: number, y: number, z: number, rotY = 0, rotX = 0, rotZ = 0) => {
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ)),
      new THREE.Vector3(1, 1, 1),
    );
    batch.add(key, geo, base.clone().multiply(local));
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const wheel = () => new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14).rotateX(Math.PI / 2);
  const paint = `paint:${p.color ?? '#5b6470'}`;

  switch (p.kind) {
    case 'sedan': {
      part(paint, box(4.6, 0.62, 1.8), 0, 0.62, 0);
      part(paint, box(2.2, 0.08, 1.56), -0.25, 1.46, 0);
      part('glass', box(2.3, 0.52, 1.6), -0.25, 1.17, 0);
      part('chrome', box(4.66, 0.14, 1.84), 0, 0.36, 0);
      for (const [x, z] of [[1.45, 0.82], [1.45, -0.82], [-1.45, 0.82], [-1.45, -0.82]] as const) part('tyre', wheel(), x, 0.33, z);
      part('headlight', box(0.05, 0.14, 0.32), 2.31, 0.72, 0.6);
      part('headlight', box(0.05, 0.14, 0.32), 2.31, 0.72, -0.6);
      part('taillight', box(0.05, 0.12, 0.34), -2.31, 0.76, 0.62);
      part('taillight', box(0.05, 0.12, 0.34), -2.31, 0.76, -0.62);
      break;
    }
    case 'van': {
      part(paint, box(5.2, 1.9, 2.0), 0, 1.25, 0);
      part('glass', box(0.06, 0.7, 1.8), 2.6, 1.6, 0);
      part('glass', box(0.8, 0.6, 2.02), 2.05, 1.65, 0);
      part('chrome', box(5.24, 0.18, 2.04), 0, 0.42, 0);
      for (const [x, z] of [[1.7, 0.92], [1.7, -0.92], [-1.7, 0.92], [-1.7, -0.92]] as const) part('tyre', wheel(), x, 0.33, z);
      part('van-logo', new THREE.PlaneGeometry(2.6, 0.6), -0.4, 1.5, 1.012);
      part('van-logo', new THREE.PlaneGeometry(2.6, 0.6), -0.4, 1.5, -1.012, Math.PI);
      break;
    }
    case 'bus': {
      part('paint:#6c6a3a', box(11, 2.9, 2.5), 0, 1.7, 0, 0, 0, 0.0);
      part('glass', box(9.4, 0.8, 2.52), -0.4, 2.3, 0);
      part('chrome', box(11.04, 0.2, 2.54), 0, 0.5, 0);
      for (const [x, z] of [[3.6, 1.12], [3.6, -1.12], [-3.6, 1.12], [-3.6, -1.12]] as const) part('tyre', new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14).rotateX(Math.PI / 2), x, 0.5, z);
      break;
    }
    case 'dumpster': {
      part('paint:#2f4a35', box(1.9, 1.2, 1.1), 0, 0.68, 0);
      part('paint:#22352a', box(1.96, 0.08, 1.16), 0, 1.32, -0.02, 0, 0.12);
      part('tyre', box(1.6, 0.1, 0.9), 0, 0.05, 0);
      break;
    }
    case 'stall': {
      part('wood', box(2.4, 0.9, 1.2), 0, 0.45, 0);
      part('awning', box(2.6, 0.05, 1.5), 0, 2.1, 0.1, 0, -0.18);
      for (const x of [-1.15, 1.15]) part('metal', box(0.06, 2.1, 0.06), x, 1.05, -0.5);
      part('crate', box(0.6, 0.3, 0.4), -0.6, 1.05, 0);
      part('crate', box(0.6, 0.3, 0.4), 0.4, 1.05, 0.1);
      break;
    }
    case 'crates': {
      part('crate', box(0.8, 0.8, 0.8), -0.38, 0.4, -0.38);
      part('crate', box(0.8, 0.8, 0.8), 0.4, 0.4, 0.35, 0.2);
      part('crate', box(0.75, 0.6, 0.75), 0, 1.1, 0, 0.5);
      break;
    }
    case 'counter': {
      part('wood', box(4, 1.0, 0.8), 0, 0.5, 0);
      part('metal', box(4.05, 0.05, 0.85), 0, 1.03, 0);
      break;
    }
    case 'washer': {
      part('appliance', box(0.7, 1.0, 0.7), 0, 0.5, 0);
      part('glass', new THREE.CylinderGeometry(0.22, 0.22, 0.04, 16).rotateX(Math.PI / 2), 0, 0.55, 0.36);
      break;
    }
    case 'phonebooth': {
      part('metal', box(1.0, 0.15, 1.0), 0, 2.25, 0);
      part('glass', box(0.96, 2.0, 0.96), 0, 1.15, 0);
      part('metal', box(1.0, 0.15, 1.0), 0, 0.08, 0);
      break;
    }
    case 'newsbox': {
      part('paint:#2b4f80', box(0.5, 1.0, 0.45), 0, 0.5, 0);
      part('glass', box(0.4, 0.3, 0.02), 0, 0.78, 0.23);
      break;
    }
    case 'hydrant': {
      part('paint:#8a2a1e', new THREE.CylinderGeometry(0.14, 0.17, 0.7, 10), 0, 0.35, 0);
      part('paint:#8a2a1e', new THREE.SphereGeometry(0.15, 10, 6), 0, 0.72, 0);
      part('paint:#8a2a1e', new THREE.CylinderGeometry(0.06, 0.06, 0.4, 8).rotateZ(Math.PI / 2), 0, 0.45, 0);
      break;
    }
    case 'barrier': {
      part('barrier', box(2.4, 0.25, 0.1), 0, 0.85, 0);
      part('barrier', box(2.4, 0.25, 0.1), 0, 0.45, 0);
      for (const x of [-1.0, 1.0]) part('metal', box(0.08, 1.1, 0.5), x, 0.55, 0);
      break;
    }
    case 'pillar': {
      part('metal', worldBox(0.44, 4.6, 0.44), 0, 2.3, 0);
      break;
    }
    case 'shelf': {
      part('metal', box(2.4, 0.05, 0.5), 0, 0.3, 0);
      part('metal', box(2.4, 0.05, 0.5), 0, 1.0, 0);
      part('metal', box(2.4, 0.05, 0.5), 0, 1.7, 0);
      for (const x of [-1.18, 1.18]) part('metal', box(0.05, 2.0, 0.5), x, 1.0, 0);
      part('crate', box(0.5, 0.4, 0.35), -0.6, 1.25, 0);
      part('crate', box(0.4, 0.3, 0.35), 0.5, 0.5, 0);
      part('appliance', box(0.5, 0.4, 0.4), 0.3, 1.95, 0);
      break;
    }
  }
}

export function propMaterial(key: string, extra: { vanLogo?: THREE.Texture }): THREE.Material {
  if (key.startsWith('paint:')) {
    return new THREE.MeshStandardMaterial({ color: key.slice(6), roughness: 0.38, metalness: 0.5 });
  }
  switch (key) {
    case 'glass':
      return new THREE.MeshStandardMaterial({ color: '#0d1218', roughness: 0.08, metalness: 0.9 });
    case 'chrome':
      return new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.25, metalness: 1 });
    case 'tyre':
      return new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.9 });
    case 'headlight':
      return new THREE.MeshStandardMaterial({ color: '#333', emissive: '#ffe9b0', emissiveIntensity: 0.4 });
    case 'taillight':
      return new THREE.MeshStandardMaterial({ color: '#300', emissive: '#a01010', emissiveIntensity: 0.3 });
    case 'wood':
      return new THREE.MeshStandardMaterial({ color: '#4a3524', roughness: 0.85 });
    case 'crate':
      return new THREE.MeshStandardMaterial({ color: '#6b5232', roughness: 0.9 });
    case 'awning':
      return new THREE.MeshStandardMaterial({ color: '#6d2626', roughness: 0.8, side: THREE.DoubleSide });
    case 'metal':
      return new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.55, metalness: 0.7 });
    case 'appliance':
      return new THREE.MeshStandardMaterial({ color: '#c9c7bd', roughness: 0.5, metalness: 0.2 });
    case 'barrier':
      return new THREE.MeshStandardMaterial({ color: '#b8741c', roughness: 0.6 });
    case 'van-logo':
      return new THREE.MeshStandardMaterial({ map: extra.vanLogo ?? null, roughness: 0.5 });
    default:
      return new THREE.MeshStandardMaterial({ color: '#777' });
  }
}
