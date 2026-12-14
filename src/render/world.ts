import * as THREE from 'three/webgpu';
import type { BuildingDef, LampDef, LevelDef } from '../content/schemas';
import { interiorWalls, SIDEWALK_HEIGHT } from '../sim/levelPhysics';
import { MeshBatcher, placed, worldBox } from './geometry';
import { addProp, propMaterial } from './props';
import { asphaltTextures, facadeTextures, signTexture, sidewalkTexture, stencilTexture, tileTexture, wallTexture } from './textures';

export interface LampVisual {
  def: LampDef;
  light: THREE.SpotLight | null;
  bulb: THREE.Mesh;
  cone: THREE.Mesh;
  /** 0..1 current brightness. */
  level: number;
}

export interface WorldVisual {
  root: THREE.Group;
  lamps: LampVisual[];
  /** Lights and emissive parts that come on when power is restored. */
  restorables: { mat: THREE.MeshStandardMaterial; on: number }[];
  signLights: THREE.PointLight[];
  interiorLight: THREE.PointLight;
}

const BULB_ON = new THREE.Color('#ffcf8a');

function coneTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  // alphaMap reads the green channel, so the fade is drawn in grey.
  g.addColorStop(0, 'rgb(235,235,235)');
  g.addColorStop(1, 'rgb(0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

function fenceTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#8a8d90';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(64, 64);
  ctx.moveTo(64, 0);
  ctx.lineTo(0, 64);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function wallMaterial(style: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: wallTexture(style), roughness: 0.92, metalness: 0 });
}

export function buildWorld(level: LevelDef): WorldVisual {
  const root = new THREE.Group();
  root.name = 'world';
  const restorables: WorldVisual['restorables'] = [];

  // ---- ground ---------------------------------------------------------
  const asphalt = asphaltTextures();
  asphalt.map.repeat.set(30, 20);
  asphalt.rough.repeat.set(30, 20);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 160).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: asphalt.map, roughnessMap: asphalt.rough, roughness: 1, metalness: 0.05, color: '#9a9a9a' }),
  );
  road.receiveShadow = true;
  root.add(road);

  // Lane markings.
  const lineMat = new THREE.MeshStandardMaterial({ color: '#b39a4a', roughness: 0.7 });
  const lines = new MeshBatcher();
  for (let x = -76; x < 76; x += 6) lines.add('line', new THREE.PlaneGeometry(3, 0.14).rotateX(-Math.PI / 2), placed(x, 0.01, 0));
  root.add(lines.build(() => lineMat, { cast: false }));

  const walk = sidewalkTexture();
  const walkMat = new THREE.MeshStandardMaterial({ map: walk, roughness: 0.85 });
  const walkBatch = new MeshBatcher();
  for (const z of [6.5, -6.5]) walkBatch.add('walk', worldBox(156, SIDEWALK_HEIGHT, 3), placed(0, SIDEWALK_HEIGHT / 2, z));
  root.add(walkBatch.build(() => walkMat, { cast: false }));
  const curbMat = new THREE.MeshStandardMaterial({ color: '#77746e', roughness: 0.8 });
  const curbs = new MeshBatcher();
  for (const z of [5.04, -5.04]) curbs.add('curb', new THREE.BoxGeometry(156, SIDEWALK_HEIGHT + 0.01, 0.1), placed(0, SIDEWALK_HEIGHT / 2, z));
  root.add(curbs.build(() => curbMat, { cast: false }));

  // ---- buildings --------------------------------------------------------
  const walls = new MeshBatcher();
  const floors = new MeshBatcher();
  for (const b of level.buildings) {
    if (b.interior) {
      for (const w of interiorWalls(b)) {
        walls.add(b.style, worldBox(w.half.x * 2, w.half.y * 2, w.half.z * 2), placed(w.center.x, w.center.y, w.center.z));
      }
      const y0 = b.interior.floorHeight + 0.3;
      walls.add(b.style, worldBox(b.x1 - b.x0, b.h - y0, b.z1 - b.z0), placed((b.x0 + b.x1) / 2, (y0 + b.h) / 2, (b.z0 + b.z1) / 2));
      floors.add(
        b.id === 'laundromat' ? 'tile-a' : 'tile-b',
        new THREE.PlaneGeometry(b.x1 - b.x0 - 0.6, Math.abs(b.z1 - b.z0) - 0.6).rotateX(-Math.PI / 2),
        placed((b.x0 + b.x1) / 2, 0.012, (b.z0 + b.z1) / 2),
      );
    } else {
      walls.add(b.style, worldBox(b.x1 - b.x0, b.h - b.y0, b.z1 - b.z0), placed((b.x0 + b.x1) / 2, (b.y0 + b.h) / 2, (b.z0 + b.z1) / 2));
    }
    root.add(facade(b, restorables));
  }
  for (const w of level.walls) {
    if (w.style === 'invisible') continue;
    walls.add(w.style === 'fence' ? 'fence' : w.style, worldBox(w.x1 - w.x0, w.h, w.z1 - w.z0), placed((w.x0 + w.x1) / 2, w.y0 + w.h / 2, (w.z0 + w.z1) / 2));
  }
  // Covered market canopy over the south lot.
  walls.add('concrete', worldBox(28, 0.3, 14), placed(-36, 4.75, -15));
  // Roof parapets break up the skyline.
  for (const b of level.buildings) {
    const z = b.faces === 1 ? b.z0 + 0.15 : b.z1 - 0.15;
    walls.add('concrete', worldBox(b.x1 - b.x0, 0.6, 0.3), placed((b.x0 + b.x1) / 2, b.h + 0.3, z));
  }
  const fenceMap = fenceTexture();
  root.add(
    walls.build((key) =>
      key === 'fence'
        ? new THREE.MeshStandardMaterial({ map: fenceMap, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 })
        : wallMaterial(key),
    ),
  );
  root.add(
    floors.build(
      (key) =>
        new THREE.MeshStandardMaterial({
          map: key === 'tile-a' ? tileTexture('#d8d4c8', '#3c5f66') : tileTexture('#5a4632', '#4a3a2a'),
          roughness: 0.4,
        }),
      { cast: false },
    ),
  );

  // ---- props ------------------------------------------------------------
  const props = new MeshBatcher();
  for (const p of level.props) addProp(props, p);
  const vanLogo = stencilTexture('KESTREL ELECTRIC', '#1d3c6e', '#d9dcd8');
  root.add(props.build((key) => propMaterial(key, { vanLogo })));

  // ---- street lamps -------------------------------------------------------
  const lampBatch = new MeshBatcher();
  const lampMat = new THREE.MeshStandardMaterial({ color: '#2c2f33', roughness: 0.6, metalness: 0.7 });
  const lamps: LampVisual[] = [];
  const coneTex = coneTexture();
  for (const l of level.lamps) {
    const arm = 1.8 * l.facing;
    lampBatch.add('pole', new THREE.CylinderGeometry(0.08, 0.11, 6, 8), placed(l.pos.x, l.pos.y + 3, l.pos.z));
    lampBatch.add('pole', new THREE.BoxGeometry(0.08, 0.08, Math.abs(arm)), placed(l.pos.x, l.pos.y + 6, l.pos.z - arm / 2));
    lampBatch.add('pole', new THREE.BoxGeometry(0.34, 0.16, 0.6), placed(l.pos.x, l.pos.y + 5.95, l.pos.z - arm));
    const head = new THREE.Vector3(l.pos.x, l.pos.y + 5.82, l.pos.z - arm);
    const bulbMat = new THREE.MeshStandardMaterial({ color: '#222', emissive: BULB_ON, emissiveIntensity: 0 });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.5), bulbMat);
    bulb.position.copy(head);
    root.add(bulb);
    const coneMat = new THREE.MeshBasicMaterial({
      color: '#ffcf8a',
      alphaMap: coneTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 3.2, 5.7, 20, 1, true), coneMat);
    cone.position.set(head.x, head.y - 2.85, head.z);
    cone.renderOrder = 10;
    root.add(cone);
    let light: THREE.SpotLight | null = null;
    if (l.state !== 'dead') {
      light = new THREE.SpotLight('#ffc477', 0, 22, 0.95, 0.55, 1.6);
      light.position.copy(head);
      light.target.position.set(head.x, 0, head.z);
      root.add(light, light.target);
    }
    lamps.push({ def: l, light, bulb, cone, level: 0 });
  }
  root.add(lampBatch.build(() => lampMat));

  // ---- sign glow lights (a fixed set so the light count never changes) -----
  const signLights: THREE.PointLight[] = [];
  for (const b of level.buildings) {
    if (!b.sign) continue;
    const pl = new THREE.PointLight(b.signColor ?? '#fff', 6, 14, 1.8);
    const z = b.faces === 1 ? b.z0 - 1.4 : b.z1 + 1.4;
    pl.position.set((b.x0 + b.x1) / 2, signHeight(b) - 0.4, z);
    root.add(pl);
    signLights.push(pl);
  }
  // Laundromat ceiling light, dark until the breaker is thrown.
  const interiorLight = new THREE.PointLight('#e8f4ff', 0, 16, 1.4);
  interiorLight.position.set(-38, 3.6, 15);
  root.add(interiorLight);

  return { root, lamps, restorables, signLights, interiorLight };
}

function signHeight(b: BuildingDef): number {
  return b.interior ? b.interior.floorHeight + 1.2 : Math.min(b.h - 1.5, 5.2);
}

/** Street face of a building: window texture, lit windows, shopfront and sign. */
function facade(b: BuildingDef, restorables: WorldVisual['restorables']): THREE.Group {
  const g = new THREE.Group();
  const width = b.x1 - b.x0;
  const zFace = b.faces === 1 ? b.z0 - 0.02 : b.z1 + 0.02;
  const rot = b.faces === 1 ? Math.PI : 0;
  const bottom = b.interior ? b.interior.floorHeight + 0.3 : b.y0;
  const height = b.h - bottom;
  const seed = [...b.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const tex = facadeTextures({
    style: b.style,
    width,
    height,
    shopfront: b.interior ? 0 : 4.2,
    seed,
    lit: b.id === 'hotel' ? 0.25 : 0.09,
  });
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    emissiveMap: tex.emissive,
    emissive: '#ffffff',
    emissiveIntensity: 1.3,
    roughness: 0.85,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  plane.position.set((b.x0 + b.x1) / 2, bottom + height / 2, zFace);
  plane.rotation.y = rot;
  plane.receiveShadow = true;
  g.add(plane);

  if (b.interior) {
    // Shop window strip beside the door, with a glow that comes on with the power.
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0c1116', roughness: 0.05, metalness: 0.8, emissive: '#bfe6ff', emissiveIntensity: 0 });
    if (b.id === 'laundromat') restorables.push({ mat: glassMat, on: 0.35 });
    const door = b.interior.doors.find((d) => d.wall === 'front');
    const spans = door ? [[b.x0 + 0.8, door.x0 - 0.6], [door.x1 + 0.6, b.x1 - 0.8]] : [[b.x0 + 0.8, b.x1 - 0.8]];
    for (const [a, c] of spans) {
      if (c! - a! < 1) continue;
      const win = new THREE.Mesh(new THREE.PlaneGeometry(c! - a!, 2.0), glassMat);
      win.position.set((a! + c!) / 2, 1.6, zFace + (b.faces === 1 ? -0.01 : 0.01));
      win.rotation.y = rot;
      g.add(win);
    }
  }

  if (b.sign) {
    const { tex: st, aspect } = signTexture(b.sign, b.signColor ?? '#fff');
    const h = 0.9;
    const w = Math.min(width - 2, h * aspect);
    const signMat = new THREE.MeshBasicMaterial({ map: st, transparent: true, color: new THREE.Color(2.2, 2.2, 2.2), depthWrite: false });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, w / aspect), signMat);
    sign.position.set((b.x0 + b.x1) / 2, signHeight(b), b.faces === 1 ? b.z0 - 0.08 : b.z1 + 0.08);
    sign.rotation.y = rot;
    g.add(sign);
  }
  return g;
}

/** Updates lamp brightness for flicker and power state. Call once per frame. */
export function updateLamps(w: WorldVisual, time: number, restored: boolean, dt: number): void {
  for (const l of w.lamps) {
    let target = 0;
    switch (l.def.state) {
      case 'on':
        target = 1;
        break;
      case 'restored':
        target = restored ? 1 : 0;
        break;
      case 'flicker': {
        const n = Math.sin(time * 13.1 + l.def.pos.x) * Math.sin(time * 4.7 + l.def.pos.z * 3) + Math.sin(time * 31.7);
        target = restored ? 1 : n > 0.35 ? 0.9 : n > -0.5 ? 0.2 : 0;
        break;
      }
      case 'dead':
        target = 0;
    }
    // Restored lamps warm up slowly like sodium bulbs; flicker is instant.
    const rate = l.def.state === 'flicker' && !restored ? 60 : 1.2;
    l.level += (target - l.level) * Math.min(1, dt * rate);
    if (l.light) l.light.intensity = 38 * l.level;
    (l.bulb.material as THREE.MeshStandardMaterial).emissiveIntensity = 3.2 * l.level;
    (l.cone.material as THREE.MeshBasicMaterial).opacity = 0.05 * l.level;
  }
  for (const r of w.restorables) r.mat.emissiveIntensity += ((restored ? r.on : 0) - r.mat.emissiveIntensity) * Math.min(1, dt * 1.5);
  const want = restored ? 22 : 0;
  w.interiorLight.intensity += (want - w.interiorLight.intensity) * Math.min(1, dt * 1.5);
}
