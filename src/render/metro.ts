import * as THREE from 'three/webgpu';
import { METRO, METRO_Y } from '../content/metro';
import type { LevelDef } from '../content/schemas';
import { MeshBatcher, placed } from './geometry';
import { propMaterial } from './props';
import { shared } from './shared';
import { stencilTexture } from './textures';
import type { Glow } from './world';

/**
 * Dressing for the metro: track bed, rails and sleepers, the platform's polished floor and
 * edge line, ceiling fixtures (lit in Halvorsen, dead in Mercer), station name boards, exit signs,
 * Kestrel's cable along the tunnel wall and the standing water where the drains backed up.
 */
export function metroDecor(level: LevelDef, _glows: Glow[], own: THREE.Material[]): THREE.Group {
  const Y = METRO_Y;
  const root = new THREE.Group();
  root.name = 'metro-decor';
  const b = new MeshBatcher();
  const [z0, z1] = METRO.trackZ;
  const len = z1 - z0;
  const zMid = (z0 + z1) / 2;

  // Track bed and the two tracks.
  b.add('ballast', new THREE.BoxGeometry(METRO.tunnel.x1 - METRO.tunnel.x0, 0.04, len), placed((METRO.tunnel.x0 + METRO.tunnel.x1) / 2, Y + 0.02, zMid));
  for (const tx of METRO.tracks) {
    for (const s of [-0.72, 0.72]) {
      b.add('rail', new THREE.BoxGeometry(0.07, 0.14, len), placed(tx + s, Y + 0.17, zMid));
      b.add('railfoot', new THREE.BoxGeometry(0.15, 0.03, len), placed(tx + s, Y + 0.115, zMid));
    }
    // Third rail under its yellow cover on the outer side.
    b.add('paint:#b39222', new THREE.BoxGeometry(0.18, 0.06, len), placed(tx + 1.25, Y + 0.32, zMid));
    b.add('metal', new THREE.BoxGeometry(0.08, 0.22, len), placed(tx + 1.25, Y + 0.16, zMid));
    for (let z = z0 + 0.3; z < z1; z += 0.65) b.add('sleeper', new THREE.BoxGeometry(2.4, 0.1, 0.24), placed(tx, Y + 0.08, z));
  }

  for (const st of METRO.stations) {
    const zc = (st.z0 + st.z1) / 2;
    const zl = st.z1 - st.z0;
    // Polished platform floor and the yellow edge line.
    b.add('terrazzo', new THREE.BoxGeometry(METRO.platformEdge - st.x0, 0.02, zl), placed((st.x0 + METRO.platformEdge) / 2, Y + 0.01, zc));
    b.add('edge', new THREE.BoxGeometry(0.32, 0.025, zl), placed(METRO.platformEdge - 0.62, Y + 0.02, zc));
    b.add('concrete', new THREE.BoxGeometry(0.3, 0.06, zl), placed(METRO.platformEdge - 0.15, Y + 0.03, zc));
    // Two rows of ceiling fixtures: lit where the power is on.
    for (const x of [106, 121]) {
      for (let z = st.z0 + 6; z < st.z1 - 2; z += 6) {
        b.add('metal', new THREE.BoxGeometry(0.34, 0.1, 2.5), placed(x, Y + 6.42, z));
        b.add(st.powered ? 'tube' : 'deadtube', new THREE.BoxGeometry(0.2, 0.06, 2.3), placed(x, Y + 6.34, z));
      }
    }
  }
  // The tunnel's own fittings: a conduit and small caged lamps, long dead, along the east wall.
  b.add('metal', new THREE.CylinderGeometry(0.05, 0.05, METRO.tunnel.z1 - METRO.tunnel.z0, 8).rotateX(Math.PI / 2), placed(METRO.tunnel.x1 - 0.12, Y + 3.6, (METRO.tunnel.z0 + METRO.tunnel.z1) / 2));
  for (let z = METRO.tunnel.z0 + 8; z < METRO.tunnel.z1; z += 16) {
    b.add('metal', new THREE.BoxGeometry(0.2, 0.3, 0.3), placed(METRO.tunnel.x1 - 0.12, Y + 3.3, z));
    b.add('deadtube', new THREE.SphereGeometry(0.1, 8, 6), placed(METRO.tunnel.x1 - 0.2, Y + 3.25, z));
  }
  // Kestrel's cable: clipped along the west wall, then down into the service room to the generator.
  const c = METRO.cable;
  b.add('cable', new THREE.CylinderGeometry(0.05, 0.05, c.z1 - c.z0, 8).rotateX(Math.PI / 2), placed(c.x, c.y, (c.z0 + c.z1) / 2));
  for (let z = c.z0 + 1.5; z < c.z1; z += 3) b.add('metal', new THREE.BoxGeometry(0.1, 0.12, 0.05), placed(c.x - 0.05, c.y, z));
  const drop = new THREE.CatmullRomCurve3([
    new THREE.Vector3(c.x, c.y, 194.5),
    new THREE.Vector3(111.5, c.y - 0.3, 194.6),
    new THREE.Vector3(106, Y + 0.25, 192.5),
    new THREE.Vector3(103.8, Y + 0.6, 190),
  ]);
  b.add('cable', new THREE.TubeGeometry(drop, 24, 0.05, 6));
  // Kestrel's work lamps hang off the cable: short leads down to each tripod.
  for (const l of level.lights) {
    if (!l.id.startsWith('metro-work-')) continue;
    b.add('cable', new THREE.CylinderGeometry(0.02, 0.02, c.y - (Y + 1.9), 5), placed(c.x + 0.2, (c.y + Y + 1.9) / 2, l.pos.z));
  }
  const group = b.build((key) => shared(`metro:${key}`, () => metroMaterial(key)), { cast: false });
  root.add(group);

  // Standing water across the flooded stretch.
  for (const lane of level.lanes) {
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(lane.x1 - lane.x0, lane.z1 - lane.z0).rotateX(-Math.PI / 2),
      shared('metro:water', () => new THREE.MeshPhysicalMaterial({ color: '#0b1114', roughness: 0.04, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.88 })),
    );
    water.position.set((lane.x0 + lane.x1) / 2, Y + 0.18, (lane.z0 + lane.z1) / 2);
    water.receiveShadow = true;
    root.add(water);
  }

  // Station name boards on both walls, and exit signs over the stairs.
  for (const st of METRO.stations) {
    const mat = new THREE.MeshStandardMaterial({ map: stencilTexture(st.name, '#f2f0e8', '#1e3d63'), roughness: 0.4, emissive: '#ffffff', emissiveIntensity: st.powered ? 0.35 : 0.05 });
    mat.emissiveMap = mat.map;
    own.push(mat);
    for (let z = st.z0 + 14; z < st.z1 - 8; z += 20) {
      for (const [x, rot] of [[st.x0 + 0.03, Math.PI / 2], [st.x1 - 0.03, -Math.PI / 2]] as const) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), mat);
        m.position.set(x, Y + 2.7, z);
        m.rotation.y = rot;
        root.add(m);
      }
    }
    const exitMat = new THREE.MeshStandardMaterial({ map: stencilTexture('EXIT TO STREET', '#eaffea', '#1d6a3a'), emissive: '#ffffff', emissiveIntensity: 1.2 });
    exitMat.emissiveMap = exitMat.map;
    own.push(exitMat);
    const south = st.id === 'mercer';
    const exit = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), exitMat);
    exit.position.set(102, Y + 5.7, south ? st.z0 + 0.05 : st.z1 - 0.05);
    exit.rotation.y = south ? 0 : Math.PI;
    root.add(exit);
  }
  return root;
}

function metroMaterial(key: string): THREE.Material {
  switch (key) {
    case 'ballast':
      return new THREE.MeshStandardMaterial({ color: '#2b2825', roughness: 1 });
    case 'rail':
      return new THREE.MeshStandardMaterial({ color: '#b9bcc0', roughness: 0.25, metalness: 1 });
    case 'railfoot':
      return new THREE.MeshStandardMaterial({ color: '#3a2c22', roughness: 0.8, metalness: 0.5 });
    case 'sleeper':
      return new THREE.MeshStandardMaterial({ color: '#3b3129', roughness: 0.95 });
    case 'terrazzo':
      return new THREE.MeshStandardMaterial({ color: '#7d776d', roughness: 0.35 });
    case 'edge':
      return new THREE.MeshStandardMaterial({ color: '#c9a227', roughness: 0.6 });
    case 'tube':
      return new THREE.MeshStandardMaterial({ color: '#e8eef8', emissive: '#eaf2ff', emissiveIntensity: 5 });
    case 'deadtube':
      return new THREE.MeshStandardMaterial({ color: '#8a8c88', roughness: 0.4 });
    case 'cable':
      return new THREE.MeshStandardMaterial({ color: '#121212', roughness: 0.6 });
    default:
      return propMaterial(key, {});
  }
}
