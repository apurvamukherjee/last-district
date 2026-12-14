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
  const wheel = () => new THREE.TorusGeometry(0.25, 0.085, 10, 24).scale(1, 1, 1.35);
  const rim = () => {
    // Dished steel wheel with a hub cap and five lug holes.
    const g = new THREE.CylinderGeometry(0.2, 0.18, 0.06, 20).rotateX(Math.PI / 2);
    return g;
  };
  const paint = `paint:${p.color ?? '#5b6470'}`;

  switch (p.kind) {
    case 'sedan': {
      // A boxy early-90s saloon: bevelled body with wheel arches, glasshouse, pillars and roof.
      part(paint, sedanBody(), 0, 0, 0);
      part('glass', sedanGlass(), 0, 0, 0);
      part(paint, sedanRoof(), 0, 0, 0);
      for (const z of [0.76, -0.76]) {
        part(paint, box(0.09, 0.48, 0.05), -0.42, 1.18, z, 0, 0, 0.05);
        // Door seams, handles and mirrors.
        part('trim', box(0.012, 0.5, 0.012), 0.55, 0.66, z * 1.19);
        part('trim', box(0.012, 0.5, 0.012), -0.45, 0.66, z * 1.19);
        part('chrome', box(0.12, 0.025, 0.02), 0.35, 0.8, z * 1.195);
        part('chrome', box(0.12, 0.025, 0.02), -0.65, 0.8, z * 1.195);
        part(paint, box(0.14, 0.09, 0.07), 0.92, 1.0, z * 1.22);
        part('glass', box(0.01, 0.07, 0.06), 0.85, 1.0, z * 1.22);
        // Rubbing strip along the doors.
        part('trim', box(3.6, 0.06, 0.02), 0, 0.6, z * 1.195);
      }
      // Bumpers, grille, lights, plates.
      part('trim', box(0.16, 0.2, 1.86), 2.3, 0.42, 0);
      part('trim', box(0.16, 0.2, 1.86), -2.3, 0.44, 0);
      part('grille', box(0.04, 0.18, 0.9), 2.37, 0.66, 0);
      for (const z of [0.62, -0.62]) {
        part('headlight', box(0.05, 0.15, 0.34), 2.36, 0.68, z);
        part('chrome', box(0.04, 0.17, 0.36), 2.355, 0.68, z);
        part('taillight', box(0.05, 0.14, 0.4), -2.36, 0.74, z);
      }
      part('plate', box(0.02, 0.12, 0.34), 2.39, 0.42, 0);
      part('plate', box(0.02, 0.12, 0.34), -2.39, 0.6, 0);
      for (const [x, z] of [[1.45, 0.8], [1.45, -0.8], [-1.45, 0.8], [-1.45, -0.8]] as const) {
        part('tyre', wheel(), x, 0.33, z);
        part('rim', rim(), x, 0.33, z * 1.1);
      }
      break;
    }
    case 'van': {
      part(paint, box(5.2, 1.9, 2.0), 0, 1.25, 0);
      part('glass', box(0.06, 0.7, 1.8), 2.6, 1.6, 0);
      part('glass', box(0.8, 0.6, 2.02), 2.05, 1.65, 0);
      part('chrome', box(5.24, 0.18, 2.04), 0, 0.42, 0);
      for (const [x, z] of [[1.7, 0.92], [1.7, -0.92], [-1.7, 0.92], [-1.7, -0.92]] as const) part('tyre', wheel(), x, 0.33, z);
      if (p.id.includes('kestrel')) {
        part('van-logo', new THREE.PlaneGeometry(2.6, 0.6), -0.4, 1.5, 1.012);
        part('van-logo', new THREE.PlaneGeometry(2.6, 0.6), -0.4, 1.5, -1.012, Math.PI);
      }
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
    case 'cot': {
      // Folding army cot with a blanket and a rolled pillow.
      part('metal', box(1.9, 0.04, 0.04), 0, 0.4, 0.36);
      part('metal', box(1.9, 0.04, 0.04), 0, 0.4, -0.36);
      for (const x of [-0.85, 0.85]) {
        part('metal', box(0.04, 0.4, 0.04), x, 0.2, 0.36, 0, 0.35);
        part('metal', box(0.04, 0.4, 0.04), x, 0.2, -0.36, 0, -0.35);
      }
      part('paint:#4a5236', box(1.88, 0.03, 0.72), 0, 0.42, 0);
      part('blanket', box(1.3, 0.07, 0.74), 0.25, 0.47, 0, 0, 0, 0.02);
      part('appliance', new THREE.CylinderGeometry(0.12, 0.12, 0.6, 12).rotateX(Math.PI / 2), -0.72, 0.52, 0);
      break;
    }
    case 'generator': {
      // Portable petrol generator on a tube frame.
      part('paint:#b8761e', box(1.2, 0.6, 0.7), 0, 0.55, 0);
      part('metal', box(0.5, 0.35, 0.5), 0.3, 1.0, 0);
      part('grille', box(0.02, 0.4, 0.5), -0.61, 0.55, 0);
      for (const z of [-0.38, 0.38]) {
        part('metal', box(1.5, 0.05, 0.05), 0, 0.2, z);
        part('metal', box(1.5, 0.05, 0.05), 0, 1.05, z);
        for (const x of [-0.75, 0.75]) part('metal', box(0.05, 0.9, 0.05), x, 0.62, z);
      }
      part('tyre', new THREE.CylinderGeometry(0.06, 0.06, 0.3, 10), -0.3, 1.22, 0);
      break;
    }
    case 'metrogate': {
      // Folding steel grille across the stair head, chained and padlocked, with a station sign above.
      for (let i = 0; i <= 22; i++) part('metal', box(0.03, 2.4, 0.03), -2.2 + i * 0.2, 1.2, 0);
      for (const y of [0.15, 1.2, 2.35]) part('metal', box(4.4, 0.06, 0.05), 0, y, 0);
      for (let i = 0; i < 11; i++) part('metal', box(0.42, 0.03, 0.03), -2.0 + i * 0.4, 0.8, 0, 0, 0, i % 2 ? 0.7 : -0.7);
      part('chrome', box(0.08, 0.6, 0.06), 0, 1.0, 0.06);
      part('metal', box(0.12, 0.14, 0.06), 0, 0.66, 0.09);
      part('metal', box(0.12, 1.1, 0.12), -2.4, 1.3, 0);
      part('metal', box(0.12, 1.1, 0.12), 2.4, 1.3, 0);
      part('paint:#1e3d63', box(3.2, 0.5, 0.08), 0, 3.05, 0);
      part('metrosign', box(3.0, 0.38, 0.02), 0, 3.05, 0.05);
      break;
    }
    case 'board': {
      // A duty board on legs: cork face, a clipboard and pinned sheets.
      part('wood', box(1.8, 1.1, 0.06), 0, 1.4, 0);
      part('cork', box(1.7, 1.0, 0.02), 0, 1.4, 0.04);
      for (const [x, y] of [[-0.5, 1.6], [0.1, 1.55], [0.55, 1.25], [-0.25, 1.2]] as const) part('plate', box(0.28, 0.36, 0.01), x, y, 0.055, 0, 0, (x * 7) % 0.1);
      for (const x of [-0.8, 0.8]) part('metal', box(0.05, 1.0, 0.05), x, 0.45, 0);
      break;
    }
    case 'cabinet': {
      // Street power cabinet: green steel box on a plinth with a hinged door.
      part('concrete', box(0.9, 0.12, 0.5), 0, 0.06, 0);
      part('paint:#2f4a35', box(0.8, 1.15, 0.4), 0, 0.7, 0);
      part('paint:#2f4a35', box(0.86, 0.06, 0.46), 0, 1.3, 0);
      part('trim', box(0.36, 1.0, 0.01), -0.18, 0.7, 0.205);
      part('trim', box(0.36, 1.0, 0.01), 0.18, 0.7, 0.205);
      part('chrome', box(0.03, 0.12, 0.03), 0.02, 0.75, 0.22);
      part('plate', box(0.22, 0.14, 0.01), -0.18, 1.0, 0.212);
      break;
    }
    case 'radiodesk': {
      // A table holding a short-wave set, a microphone and a car battery.
      part('wood', box(1.8, 0.05, 0.8), 0, 0.85, 0);
      for (const x of [-0.82, 0.82]) for (const z of [-0.34, 0.34]) part('wood', box(0.05, 0.85, 0.05), x, 0.42, z);
      part('paint:#3a3a32', box(0.7, 0.32, 0.4), -0.3, 1.04, 0);
      part('grille', box(0.6, 0.18, 0.01), -0.3, 1.04, 0.205);
      part('headlight', box(0.08, 0.05, 0.01), -0.05, 1.12, 0.205);
      part('chrome', box(0.03, 0.3, 0.03), 0.35, 1.02, 0.1);
      part('metal', box(0.09, 0.12, 0.09), 0.35, 1.2, 0.1);
      part('paint:#1b1c1e', box(0.35, 0.22, 0.2), 0.62, 0.99, -0.1);
      part('chrome', box(0.02, 1.4, 0.02), 0.82, 1.55, -0.34);
      break;
    }
    case 'firebarrel': {
      // An oil drum burning scrap wood, ringed with vent holes, the flames licking over the rim.
      part('paint:#5a3420', new THREE.CylinderGeometry(0.29, 0.29, 0.88, 18, 1, true), 0, 0.44, 0);
      for (const y of [0.18, 0.5, 0.86]) part('metal', new THREE.TorusGeometry(0.295, 0.018, 6, 18).rotateX(Math.PI / 2), 0, y, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        part('ember', box(0.07, 0.07, 0.02), Math.sin(a) * 0.29, 0.3, Math.cos(a) * 0.29, a);
      }
      part('ember', new THREE.CylinderGeometry(0.26, 0.26, 0.04, 16), 0, 0.84, 0);
      for (const [x, z, h, r] of [[0, 0, 0.55, 0.16], [0.09, -0.06, 0.38, 0.1], [-0.1, 0.05, 0.42, 0.11], [0.02, 0.11, 0.3, 0.08]] as const)
        part('flame', new THREE.ConeGeometry(r, h, 7), x, 0.86 + h / 2, z, x * 9);
      break;
    }
    case 'lantern': {
      // Paraffin storm lantern: tin base, glass chimney and a wire bail.
      part('metal', new THREE.CylinderGeometry(0.09, 0.1, 0.08, 12), 0, 0.04, 0);
      part('flame', new THREE.CylinderGeometry(0.06, 0.07, 0.16, 12), 0, 0.16, 0);
      part('metal', new THREE.CylinderGeometry(0.04, 0.08, 0.06, 12), 0, 0.27, 0);
      part('metal', new THREE.TorusGeometry(0.08, 0.006, 4, 12, Math.PI), 0, 0.3, 0);
      break;
    }
    case 'worklamp': {
      // A builder's halogen lamp on a tripod, aimed down at the floor.
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        part('metal', box(0.03, 0.95, 0.03), Math.sin(a) * 0.2, 0.44, Math.cos(a) * 0.2, 0, Math.cos(a) * 0.4, -Math.sin(a) * 0.4);
      }
      part('metal', box(0.04, 1.0, 0.04), 0, 1.3, 0);
      part('paint:#c9a227', box(0.32, 0.24, 0.14), 0, 1.86, 0.04, 0, 0.5);
      part('lampface', box(0.26, 0.18, 0.01), 0, 1.83, 0.115, 0, 0.5);
      break;
    }
    case 'cablereel': {
      // A wooden cable drum on its side, wound with black armoured cable, Kestrel's tag on the flange.
      for (const z of [-0.55, 0.55]) part('wood', new THREE.CylinderGeometry(0.72, 0.72, 0.06, 24).rotateX(Math.PI / 2), 0, 0.72, z);
      part('tyre', new THREE.CylinderGeometry(0.55, 0.55, 1.04, 24).rotateX(Math.PI / 2), 0, 0.72, 0);
      for (let i = 0; i < 6; i++) part('tyre', new THREE.TorusGeometry(0.56, 0.035, 6, 24), 0, 0.72, -0.45 + i * 0.18);
      part('metal', new THREE.CylinderGeometry(0.1, 0.1, 1.2, 10).rotateX(Math.PI / 2), 0, 0.72, 0);
      part('paint:#1d3c6e', box(0.3, 0.16, 0.01), 0.2, 0.95, 0.59);
      part('tyre', new THREE.CylinderGeometry(0.035, 0.035, 1.4, 6).rotateZ(Math.PI / 2 - 0.2), 0.9, 0.2, 0.2);
      break;
    }
    case 'metrocar': {
      // A dead Line 2 car, 16 m of ribbed stainless steel with a red stripe and dark windows.
      part('chrome', box(16, 2.5, 2.8), 0, 1.75, 0);
      part('paint:#8a1c1c', box(16.02, 0.22, 2.82), 0, 1.15, 0);
      part('glass', box(15.2, 0.85, 2.84), 0, 2.15, 0);
      part('trim', box(16.04, 0.42, 2.6), 0, 0.42, 0);
      for (const z of [1.41, -1.41]) {
        for (const x of [-5.4, -1.8, 1.8, 5.4]) part('trim', box(1.3, 2.0, 0.02), x, 1.6, z);
        for (let x = -7.6; x <= 7.6; x += 0.4) part('metal', box(0.03, 0.55, 0.02), x, 0.82, z * 1.002);
      }
      for (const x of [8.01, -8.01]) part('glass', box(0.02, 0.8, 1.6), x, 2.15, 0);
      part('metal', box(15.6, 0.12, 2.4), 0, 3.05, 0);
      for (const x of [-5.6, 5.6]) for (const z of [-0.72, 0.72]) part('tyre', new THREE.CylinderGeometry(0.4, 0.4, 0.14, 14).rotateX(Math.PI / 2), x, 0.4, z);
      break;
    }
    case 'metroentrance': {
      // An open stair head: railings on three sides, a lit station sign on posts, steps into the dark.
      part('concrete', box(4.6, 0.2, 4.4), 0, 0.1, 0);
      part('grille', box(4.0, 0.02, 4.0), 0, 0.205, 0);
      for (let i = 0; i < 6; i++) part('concrete', box(4.0, 0.03, 0.12), 0, 0.22, 1.7 - i * 0.62);
      for (const x of [-2.3, 2.3]) {
        part('metal', box(0.06, 0.06, 4.4), x, 1.1, 0);
        for (let z = -2.1; z <= 2.1; z += 0.7) part('metal', box(0.05, 1.1, 0.05), x, 0.55, z);
        part('metal', box(0.12, 3.2, 0.12), x, 1.6, 2.1);
      }
      part('metal', box(4.66, 0.06, 0.06), 0, 1.1, -2.2);
      for (let x = -2.1; x <= 2.1; x += 0.7) part('metal', box(0.05, 1.1, 0.05), x, 0.55, -2.2);
      part('paint:#1e3d63', box(4.0, 0.6, 0.1), 0, 3.0, 2.1);
      part('metrosign', box(3.8, 0.46, 0.02), 0, 3.0, 2.04);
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

const sedanParts = new Map<string, THREE.BufferGeometry>();

function extrude(key: string, shape: THREE.Shape, depth: number, bevel: number): THREE.BufferGeometry {
  let g = sedanParts.get(key);
  if (!g) {
    g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 });
    g.translate(0, 0, -depth / 2);
    sedanParts.set(key, g);
  }
  return g;
}

/** Side profile of the lower body, extruded across the car's width, with wheel arches cut in. */
function sedanBody(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-2.26, 0.3);
  s.lineTo(-1.92, 0.3);
  s.absarc(-1.45, 0.33, 0.43, Math.PI, 0, true);
  s.lineTo(1.0, 0.3);
  s.absarc(1.45, 0.33, 0.43, Math.PI, 0, true);
  s.lineTo(2.26, 0.3);
  s.lineTo(2.3, 0.56);
  s.lineTo(2.27, 0.82);
  s.lineTo(1.1, 0.9);
  s.lineTo(0.95, 0.93);
  s.lineTo(-1.6, 0.95);
  s.lineTo(-1.72, 0.94);
  s.lineTo(-2.26, 0.9);
  s.lineTo(-2.3, 0.6);
  s.closePath();
  return extrude('body', s, 1.7, 0.05);
}

/** Windscreen, side windows and back glass as one dark slab sitting on the body. */
function sedanGlass(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.98, 0.92);
  s.lineTo(0.22, 1.4);
  s.lineTo(-1.12, 1.41);
  s.lineTo(-1.68, 0.94);
  s.closePath();
  return extrude('glass', s, 1.46, 0.03);
}

function sedanRoof(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.26, 1.37);
  s.lineTo(0.2, 1.44);
  s.lineTo(-1.1, 1.45);
  s.lineTo(-1.16, 1.38);
  s.closePath();
  return extrude('roof', s, 1.5, 0.03);
}

export function propMaterial(key: string, extra: { vanLogo?: THREE.Texture }): THREE.Material {
  if (key.startsWith('paint:')) {
    // Wet car paint: a clear coat over a slightly metallic base, so it mirrors the sky and lights.
    return new THREE.MeshPhysicalMaterial({ color: key.slice(6), roughness: 0.45, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
  }
  switch (key) {
    case 'glass':
      return new THREE.MeshPhysicalMaterial({ color: '#0b0f14', roughness: 0.04, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.02 });
    case 'trim':
      return new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.6 });
    case 'grille':
      return new THREE.MeshStandardMaterial({ color: '#0e0e10', roughness: 0.5, metalness: 0.5 });
    case 'rim':
      return new THREE.MeshStandardMaterial({ color: '#8a8d92', roughness: 0.3, metalness: 0.95 });
    case 'plate':
      return new THREE.MeshStandardMaterial({ color: '#d8d4c4', roughness: 0.5 });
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
    case 'concrete':
      return new THREE.MeshStandardMaterial({ color: '#6e6c66', roughness: 0.95 });
    case 'blanket':
      return new THREE.MeshStandardMaterial({ color: '#5b4a3c', roughness: 0.95 });
    case 'cork':
      return new THREE.MeshStandardMaterial({ color: '#8a6a43', roughness: 0.95 });
    case 'metrosign':
      // Lit station sign, still on the emergency circuit: pale panel that reads after dark.
      return new THREE.MeshStandardMaterial({ color: '#d9dde2', emissive: '#c8d6ea', emissiveIntensity: 1.4, roughness: 0.4 });
    case 'flame':
      return new THREE.MeshStandardMaterial({ color: '#ffb25a', emissive: '#ff7a1a', emissiveIntensity: 7, roughness: 1, transparent: true, opacity: 0.85 });
    case 'ember':
      return new THREE.MeshStandardMaterial({ color: '#3a1a0a', emissive: '#ff5a10', emissiveIntensity: 3, roughness: 1 });
    case 'lampface':
      return new THREE.MeshStandardMaterial({ color: '#fff6e0', emissive: '#fff2d8', emissiveIntensity: 8, roughness: 0.3 });
    case 'van-logo':
      return new THREE.MeshStandardMaterial({ map: extra.vanLogo ?? null, roughness: 0.5 });
    default:
      return new THREE.MeshStandardMaterial({ color: '#777' });
  }
}
