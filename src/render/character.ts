import * as THREE from 'three/webgpu';

/**
 * Procedural low-poly person with a simple joint hierarchy, animated in code
 * (walk cycle, aim, crouch, swing, flinch, fall). No third-party models.
 */
export interface Outfit {
  skin: string;
  top: string;
  bottom: string;
  shoes: string;
  hair: string;
  hat?: string;
}

export const OUTFITS: Record<string, Outfit> = {
  eli: { skin: '#a8765a', top: '#3d4a3a', bottom: '#23272f', shoes: '#1a1612', hair: '#16110d' },
  ruth: { skin: '#5e3a28', top: '#7a3b2e', bottom: '#2e2a33', shoes: '#211c18', hair: '#c9c4bd' },
  crewA: { skin: '#c29070', top: '#1d1f24', bottom: '#2f3b4f', shoes: '#111', hair: '#2a1d12', hat: '#202224' },
  crewB: { skin: '#8a5a3e', top: '#4f2a2a', bottom: '#2a2a2a', shoes: '#111', hair: '#0f0c0a' },
  crewC: { skin: '#d0a080', top: '#2b3d2b', bottom: '#3a332a', shoes: '#151210', hair: '#3b2a1c', hat: '#5a4a2a' },
};

export interface CharacterPose {
  speed: number;
  grounded: boolean;
  crouching: boolean;
  aiming: boolean;
  /** Pitch of the aim, radians, positive up. */
  aimPitch: number;
  weapon: 'pistol9' | 'bat' | 'revolver_npc' | null;
  /** 0..1 progress of a bat swing, or -1. */
  swing: number;
  /** Seconds since a hit landed on this character, or a large number. */
  sinceHit: number;
  dead: boolean;
  /** Seconds since death. */
  sinceDeath: number;
  /** Recoil kick 0..1, decays after each shot. */
  recoil: number;
}

type Joint = THREE.Group;

export class CharacterVisual {
  readonly root = new THREE.Group();
  private hips: Joint;
  private chest: Joint;
  private head: Joint;
  private legs: { hip: Joint; knee: Joint }[] = [];
  private arms: { shoulder: Joint; elbow: Joint; hand: Joint }[] = [];
  private pistol: THREE.Object3D;
  private bat: THREE.Object3D;
  private phase = 0;
  private fall = 0;
  readonly muzzle = new THREE.Object3D();

  constructor(outfit: Outfit, mats: CharacterMaterials) {
    const m = mats.for(outfit);
    const box = (w: number, h: number, d: number, mat: THREE.Material, y = -h / 2) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.y = y;
      mesh.castShadow = true;
      return mesh;
    };
    this.hips = new THREE.Group();
    this.hips.position.y = 0.95;
    this.root.add(this.hips);
    this.hips.add(box(0.36, 0.2, 0.22, m.bottom, 0.02));

    this.chest = new THREE.Group();
    this.chest.position.y = 0.1;
    this.hips.add(this.chest);
    const torso = box(0.44, 0.56, 0.25, m.top, 0.28);
    this.chest.add(torso);
    this.chest.add(box(0.12, 0.08, 0.12, m.skin, 0.6));

    this.head = new THREE.Group();
    this.head.position.y = 0.66;
    this.chest.add(this.head);
    this.head.add(box(0.21, 0.25, 0.23, m.skin, 0.12));
    this.head.add(box(0.23, 0.08, 0.25, m.hair, 0.26));
    if (outfit.hat) {
      const hatMat = mats.plain(outfit.hat);
      this.head.add(box(0.25, 0.08, 0.27, hatMat, 0.3));
      const brim = box(0.24, 0.02, 0.12, hatMat, 0.27);
      brim.position.z = 0.17;
      this.head.add(brim);
    }

    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(0.11 * side, 0, 0);
      this.hips.add(hip);
      hip.add(box(0.15, 0.46, 0.17, m.bottom));
      const knee = new THREE.Group();
      knee.position.y = -0.46;
      hip.add(knee);
      knee.add(box(0.13, 0.44, 0.15, m.bottom));
      const foot = box(0.13, 0.08, 0.26, m.shoes, -0.46);
      foot.position.z = 0.05;
      knee.add(foot);
      this.legs.push({ hip, knee });

      const shoulder = new THREE.Group();
      shoulder.position.set(0.28 * side, 0.52, 0);
      this.chest.add(shoulder);
      shoulder.add(box(0.12, 0.3, 0.13, m.top));
      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      shoulder.add(elbow);
      elbow.add(box(0.1, 0.27, 0.11, m.top));
      const hand = new THREE.Group();
      hand.position.y = -0.29;
      elbow.add(hand);
      hand.add(box(0.09, 0.1, 0.1, m.skin, -0.04));
      this.arms.push({ shoulder, elbow, hand });
    }

    // Weapons ride in the right hand (side +1 is index 1; the character faces +Z so +X is its left).
    const right = this.arms[0]!.hand;
    this.pistol = new THREE.Group();
    const slide = box(0.04, 0.05, 0.2, mats.gunMetal, 0);
    slide.position.z = 0.06;
    this.pistol.add(slide);
    const grip = box(0.035, 0.11, 0.05, mats.gunMetal, -0.06);
    this.pistol.add(grip);
    this.pistol.position.set(0, -0.08, 0.02);
    this.pistol.rotation.x = Math.PI / 2;
    this.muzzle.position.set(0, 0, 0.17);
    this.pistol.add(this.muzzle);
    right.add(this.pistol);

    this.bat = new THREE.Group();
    const batMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.018, 0.82, 8), mats.wood);
    batMesh.position.y = 0.38;
    batMesh.castShadow = true;
    this.bat.add(batMesh);
    this.bat.position.set(0, -0.08, 0.02);
    this.bat.rotation.x = Math.PI / 2;
    right.add(this.bat);
  }

  /** Poses the joints. dt is the frame time. */
  update(pose: CharacterPose, dt: number): void {
    this.pistol.visible = pose.weapon === 'pistol9' || pose.weapon === 'revolver_npc';
    this.bat.visible = pose.weapon === 'bat';
    const [armR, armL] = this.arms;
    const [legR, legL] = this.legs;

    if (pose.dead) {
      this.fall = Math.min(1, this.fall + dt * 2.2);
      const f = 1 - (1 - this.fall) * (1 - this.fall);
      this.hips.rotation.x = -f * 1.45;
      this.hips.position.y = 0.95 - f * 0.78;
      for (const l of this.legs) {
        l.hip.rotation.x = f * 0.3;
        l.knee.rotation.x = f * 0.4;
      }
      armR!.shoulder.rotation.set(-f * 2.4, 0, -f * 0.3);
      armL!.shoulder.rotation.set(-f * 2.2, 0, f * 0.3);
      armR!.elbow.rotation.x = 0;
      armL!.elbow.rotation.x = 0;
      return;
    }
    this.fall = 0;
    this.hips.rotation.x = 0;

    const moving = Math.min(1, pose.speed / 4.3);
    const stride = pose.speed > 5.5 ? 1.25 : 1;
    this.phase += pose.speed * dt * 2.0 * (pose.crouching ? 1.3 : 1);
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const crouch = pose.crouching ? 1 : 0;

    this.hips.position.y = 0.95 - crouch * 0.38 + Math.abs(c) * 0.04 * moving + (pose.grounded ? 0 : 0.05);
    this.hips.rotation.y = s * 0.08 * moving;
    this.chest.rotation.x = 0.06 * moving + crouch * 0.25;
    this.chest.rotation.y = -s * 0.12 * moving;

    const swing = 0.55 * moving * stride;
    legR!.hip.rotation.x = -s * swing - crouch * 1.1;
    legL!.hip.rotation.x = s * swing - crouch * 1.1;
    legR!.knee.rotation.x = Math.max(0, c) * 0.9 * moving + crouch * 1.9;
    legL!.knee.rotation.x = Math.max(0, -c) * 0.9 * moving + crouch * 1.9;
    if (!pose.grounded) {
      legR!.hip.rotation.x = -0.5;
      legR!.knee.rotation.x = 0.9;
      legL!.hip.rotation.x = 0.2;
      legL!.knee.rotation.x = 0.4;
    }

    const flinch = pose.sinceHit < 0.25 ? (1 - pose.sinceHit / 0.25) * 0.35 : 0;
    this.chest.rotation.x -= flinch;
    this.head.rotation.x = -pose.aimPitch * 0.4 - flinch * 0.5;

    const gun = pose.weapon === 'pistol9' || pose.weapon === 'revolver_npc';
    if (gun && pose.aiming) {
      // Two-handed grip pointing along the aim.
      const pitch = -Math.PI / 2 - pose.aimPitch + pose.recoil * 0.35;
      armR!.shoulder.rotation.set(pitch, 0.25, 0);
      armR!.elbow.rotation.x = 0;
      armL!.shoulder.rotation.set(pitch, -0.55, 0);
      armL!.elbow.rotation.x = -0.25;
      this.chest.rotation.y = 0.18;
    } else if (pose.weapon === 'bat' && pose.swing >= 0) {
      const t = pose.swing;
      const wind = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
      armR!.shoulder.rotation.set(-1.4 - wind * 0.8, 0, -0.9 + (1 - wind) * 1.4);
      armR!.elbow.rotation.x = -0.6 * wind;
      armL!.shoulder.rotation.set(-1.2 - wind * 0.6, 0, 0.6);
      armL!.elbow.rotation.x = -0.6;
      this.chest.rotation.y = 0.8 * wind - 0.6 * (1 - wind);
    } else {
      armR!.shoulder.rotation.set(s * 0.5 * moving + (gun ? -0.25 : 0), 0, -0.08);
      armR!.elbow.rotation.x = -0.25 - (gun ? 0.5 : 0.1) * (1 - moving);
      armL!.shoulder.rotation.set(-s * 0.5 * moving, 0, 0.08);
      armL!.elbow.rotation.x = -0.25;
      if (pose.weapon === 'bat') {
        armR!.shoulder.rotation.x -= 0.2;
        armR!.elbow.rotation.x = -1.1;
      }
    }
  }
}

/** Shares materials between every character with the same colours. */
export class CharacterMaterials {
  private cache = new Map<string, THREE.MeshStandardMaterial>();
  readonly gunMetal = new THREE.MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.35, metalness: 0.9 });
  readonly wood = new THREE.MeshStandardMaterial({ color: '#8a6a43', roughness: 0.6 });

  plain(color: string, rough = 0.8): THREE.MeshStandardMaterial {
    const k = `${color}:${rough}`;
    let m = this.cache.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: rough });
      this.cache.set(k, m);
    }
    return m;
  }

  for(o: Outfit) {
    return {
      skin: this.plain(o.skin, 0.6),
      top: this.plain(o.top),
      bottom: this.plain(o.bottom),
      shoes: this.plain(o.shoes, 0.5),
      hair: this.plain(o.hair, 0.9),
    };
  }
}
