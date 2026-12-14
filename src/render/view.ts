import * as THREE from 'three/webgpu';
import { pass, screenUV, smoothstep, float, uniform, mix, vec3, vec4, luminance, hash, time, screenCoordinate, texture, equirectUV } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { angleDelta, dirFromYawPitch, lerpV, type Vec3 } from '../core/math';
import type { GameEvent } from '../core/events';
import { Layer } from '../physics/PhysicsWorld';
import { PLAYER_ID, shoulderPivot, type Game } from '../sim/game';
import { CharacterMaterials, CharacterVisual, OUTFITS } from './character';
import { PED_OUTFITS } from '../sim/pedestrians';
import { WEAPONS } from '../content/weapons';
import { WINDUP } from '../sim/enemies';
import type { Enemy } from '../sim/types';
import { Effects } from './effects';
import { Rain } from './rain';
import { WetReflections } from './reflections';
import { daySkyTexture, skyTexture } from './textures';
import { City } from './city';
import { buildDistrict } from '../content/district';
import { UNDERGROUND_Y } from '../content/metro';
import { VehicleVisuals } from './vehicles';

export type Quality = 'low' | 'medium' | 'high';

const NIGHT_HEMI_SKY = new THREE.Color('#5d74a6');
const DAY_HEMI_SKY = new THREE.Color('#b8c2cc');
const NIGHT_HEMI_GROUND = new THREE.Color('#2a1f16');
const DAY_HEMI_GROUND = new THREE.Color('#4a463e');
const MOON = new THREE.Color('#8aa3d6');
const SUN = new THREE.Color('#f2e6d0');
const NIGHT_FOG = new THREE.Color('#131926');
const UNDER_FOG = new THREE.Color('#0a0b0d');
const UNDER_HEMI_SKY = new THREE.Color('#9a9c9e');
const UNDER_HEMI_GROUND = new THREE.Color('#3a342c');
const DAY_FOG = new THREE.Color('#9aa0a6');

const ARM = 2.7;
const ARM_AIM = 1.45;
const FOV = 62;
const FOV_AIM = 46;

/**
 * Presentation: reads the simulation every frame and draws it. Holds no game state of its own
 * beyond visual smoothing.
 */
export class View {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.08, 900);
  private pipeline!: THREE.RenderPipeline;
  private bloomOn = uniform(1);
  private hurt = uniform(0);
  private city!: City;
  private vehicles!: VehicleVisuals;
  /** Chase camera while driving: lags behind the car's heading; the mouse orbits it for a moment. */
  private camYaw = 0;
  private orbit = 0;
  private orbitIdle = 0;
  private lastAim = 0;
  private wasDriving = false;
  private underground = false;
  /** Chevrons painted along the GPS route on the road while driving. */
  private gps = makeGpsChevrons();
  private game!: Game;
  private mats = new CharacterMaterials();
  private chars = new Map<string, CharacterVisual>();
  /** Pedestrian figures in use, and spare ones by outfit, built up front so nobody pops in with a stall. */
  private peds = new Map<string, { c: CharacterVisual; outfit: string }>();
  private pedPool = new Map<string, CharacterVisual[]>();
  private effects = new Effects();
  private rain = new Rain();
  private moon = new THREE.DirectionalLight('#8aa3d6', 1.1);
  private hemi = new THREE.HemisphereLight('#5d74a6', '#2a1f16', 1.15);
  private nightSky!: THREE.Texture;
  private daySky!: THREE.Texture;
  private dayU = uniform(0);
  private skyIsDay = false;
  private reflections!: WetReflections;
  /** Soft fill that follows the player so the character never disappears into the dark. */
  private fill = new THREE.PointLight('#a9bcdc', 5, 9, 2);
  private pickups = new Map<string, THREE.Object3D>();
  private markers = new THREE.Group();
  private armLen = ARM;
  private fov = FOV;
  private time = 0;
  private playerHitAt = -99;
  private recoil = 0;
  quality: Quality = 'high';
  /** Smoothed health for the screen-edge damage tint. */
  private hurtLevel = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.7;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  async init(): Promise<void> {
    await this.renderer.init();
    // An overcast city sky lit orange from below: it is the backdrop and what wet and glossy
    // surfaces reflect.
    this.nightSky = skyTexture();
    this.daySky = daySkyTexture();
    // Night and day skies blend smoothly through dawn and dusk.
    this.scene.backgroundNode = mix(texture(this.nightSky, equirectUV()), texture(this.daySky, equirectUV()), this.dayU).mul(0.9);
    this.scene.environment = this.nightSky;
    this.scene.environmentIntensity = 0.7;
    this.scene.fog = new THREE.FogExp2('#131926', 0.012);
    this.scene.add(this.hemi);
    this.moon.position.set(-30, 50, 20);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    const sc = this.moon.shadow.camera;
    sc.left = -32;
    sc.right = 32;
    sc.top = 32;
    sc.bottom = -32;
    sc.near = 1;
    sc.far = 140;
    this.moon.shadow.bias = -0.0008;
    this.moon.shadow.normalBias = 0.03;
    this.scene.add(this.moon, this.moon.target);
    this.scene.add(this.effects.root, this.rain.mesh, this.markers, this.fill, this.gps);

    this.pipeline = new THREE.RenderPipeline(this.renderer);
    const scenePass = pass(this.scene, this.camera);
    const color = scenePass.getTextureNode('output');
    const glow = bloom(color, 0.7, 0.5, 0.75);
    const d = screenUV.sub(0.5).length();
    const vignette = smoothstep(float(0.9), float(0.3), d);
    const lit = color.add(glow.mul(this.bloomOn));
    // Grade: cool, slightly lifted shadows and warm highlights, a touch less saturation, then
    // fine film grain so flat areas don't band.
    const l = luminance(lit.rgb);
    const tinted = lit.rgb.mul(mix(vec3(0.94, 0.98, 1.06), vec3(1.05, 1.0, 0.92), smoothstep(float(0.1), float(0.8), l)));
    const desat = mix(vec3(l), tinted, float(0.95));
    // Per-pixel grain: seed from the pixel's own coordinates and the frame time.
    // Kept small so float precision never drops the x term; the frame shifts the pattern instead.
    const pixel = hash(screenCoordinate.x.add(screenCoordinate.y.mul(4099)));
    const frameShift = hash(time.mul(60).floor().mod(997));
    const grain = pixel.add(frameShift).fract().sub(0.5).mul(0.012);
    const graded = vec4(desat.mul(mix(float(0.62), float(1), vignette)).add(grain), 1);
    const edge = smoothstep(float(0.25), float(0.75), d).mul(this.hurt);
    this.pipeline.outputNode = mix(graded, vec4(0.45, 0.02, 0.02, 1), edge.mul(0.6));
    this.resize();
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 1.5) : q === 'medium' ? 1 : 0.8);
    this.renderer.shadowMap.enabled = q !== 'low';
    this.moon.castShadow = q !== 'low';
    this.bloomOn.value = q === 'low' ? 0 : 1;
    this.rain.setDensity(q === 'high' ? 1 : q === 'medium' ? 0.7 : 0.45);
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Builds the visuals for a game. Rebuilding is needed only for a new level. */
  attach(game: Game): void {
    if (!this.city) {
      const d = game.level.id === 'district' ? buildDistrict() : { cores: [], backdrop: [] };
      this.city = new City(game.world, d);
      this.scene.add(this.city.root);
      this.reflections = new WetReflections(this.city.glows, game.world.ground);
      this.scene.add(this.reflections.mesh);
      this.rain.setWorld(this.city.shelters, this.city.puddles, this.city.glows, game.world.ground);
      this.buildStatic(game);
      this.vehicles = new VehicleVisuals(game.roads);
      this.scene.add(this.vehicles.root);
    }
    this.city.prime(game.player.pos.x, game.player.pos.z);
    if (this.game !== game) {
      this.game = game;
      // A new game brings a new crowd: hand every figure back to the pool.
      for (const v of this.peds.values()) {
        v.c.root.visible = false;
        this.pedPool.get(v.outfit)?.push(v.c);
      }
      this.peds.clear();
      game.events.on((e) => this.onEvent(e));
    }
    this.syncCharacters();
  }

  private buildStatic(game: Game): void {
    for (const o of PED_OUTFITS) {
      const list: CharacterVisual[] = [];
      for (let i = 0; i < 3; i++) {
        const c = new CharacterVisual(OUTFITS[o]!, this.mats);
        c.root.visible = false;
        this.scene.add(c.root);
        list.push(c);
      }
      this.pedPool.set(o, list);
    }
    for (const n of game.level.npcs) {
      const c = new CharacterVisual(OUTFITS[n.outfit] ?? OUTFITS.ruth!, this.mats);
      c.root.position.set(n.pos.x, n.pos.y, n.pos.z);
      c.root.rotation.y = n.yaw;
      this.scene.add(c.root);
      this.chars.set(n.id, c);
    }
    const medMat = new THREE.MeshStandardMaterial({ color: '#d8d8d0', emissive: '#c22', emissiveIntensity: 0.6 });
    const ammoMat = new THREE.MeshStandardMaterial({ color: '#4b5a3a', emissive: '#d8a84a', emissiveIntensity: 0.35 });
    for (const pk of game.level.pickups) {
      const m = new THREE.Mesh(pk.item === 'medkit' ? new THREE.BoxGeometry(0.34, 0.12, 0.24) : new THREE.BoxGeometry(0.22, 0.14, 0.14), pk.item === 'medkit' ? medMat : ammoMat);
      m.position.set(pk.pos.x, pk.pos.y, pk.pos.z);
      m.castShadow = true;
      this.scene.add(m);
      this.pickups.set(pk.id, m);
    }
    // Objects the mission asks the player to use.
    const fuseMat = new THREE.MeshStandardMaterial({ color: '#c9a45a', emissive: '#ffcc66', emissiveIntensity: 0.4, metalness: 0.6, roughness: 0.4 });
    const panelMat = new THREE.MeshStandardMaterial({ color: '#59605a', metalness: 0.5, roughness: 0.6 });
    for (const it of game.level.interactables) {
      if (it.id === 'fuse') {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 10).rotateZ(Math.PI / 2), fuseMat);
        m.position.set(it.pos.x, it.pos.y, it.pos.z);
        m.name = 'fuse';
        this.scene.add(m);
      }
      if (it.id === 'fuelcan') {
        // Red jerry can on the workbench, gone once taken.
        const g = new THREE.Group();
        const can = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.46, 0.16), new THREE.MeshStandardMaterial({ color: '#9a1e18', roughness: 0.45, metalness: 0.3 }));
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.05), panelMat);
        handle.position.y = 0.27;
        g.add(can, handle);
        g.position.set(it.pos.x, it.pos.y - 0.12, it.pos.z);
        g.name = 'fuelcan';
        this.scene.add(g);
      }
      if (it.id === 'ledger') {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.24), new THREE.MeshStandardMaterial({ color: '#3a2a1c', roughness: 0.8 }));
        m.position.set(it.pos.x, it.pos.y - 0.18, it.pos.z);
        m.rotation.y = 0.4;
        m.name = 'ledger';
        this.scene.add(m);
      }
      if (it.id === 'breaker') {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 0.18), panelMat);
        m.position.set(it.pos.x, it.pos.y, it.pos.z + 0.3);
        this.scene.add(m);
      }
    }
  }

  /** Adds and removes character visuals to match the game's enemies. */
  private syncCharacters(): void {
    const g = this.game;
    const ids = new Set<string>([PLAYER_ID, ...g.level.npcs.map((n) => n.id), ...g.enemies.map((e) => e.id)]);
    for (const [id, c] of this.chars) {
      if (!ids.has(id)) {
        this.scene.remove(c.root);
        this.chars.delete(id);
      }
    }
    if (!this.chars.has(PLAYER_ID)) {
      const c = new CharacterVisual(OUTFITS.eli!, this.mats);
      this.scene.add(c.root);
      this.chars.set(PLAYER_ID, c);
    }
    for (const e of g.enemies) {
      if (this.chars.has(e.id)) continue;
      const c = new CharacterVisual(OUTFITS[e.outfit] ?? OUTFITS.crewA!, this.mats);
      this.scene.add(c.root);
      this.chars.set(e.id, c);
    }
  }

  private onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'shot': {
        const c = this.chars.get(e.shooter);
        const from = new THREE.Vector3();
        if (c) c.muzzle.getWorldPosition(from);
        else from.set(e.from.x, e.from.y, e.from.z);
        this.effects.tracer(from, e.to);
        if (e.pellet) break;
        const dir = new THREE.Vector3(e.to.x - from.x, e.to.y - from.y, e.to.z - from.z).normalize();
        this.effects.flash(from, dir);
        if (e.shooter === PLAYER_ID) this.recoil = 1;
        break;
      }
      case 'impact':
        this.effects.impact(e.at, e.normal, e.surface === 'flesh');
        break;
      case 'damage':
        if (e.target === PLAYER_ID) this.playerHitAt = this.time;
        break;
    }
  }

  /** Draws one frame. `alpha` blends between the last two simulation steps. */
  render(alpha: number, dt: number): void {
    const g = this.game;
    this.time += dt;
    this.syncCharacters();
    const p = g.player;

    // Player.
    const pos = lerpV(p.prevPos, p.pos, alpha);
    const pc = this.chars.get(PLAYER_ID)!;
    pc.root.position.set(pos.x, pos.y, pos.z);
    pc.root.rotation.y = p.prevYaw + angleDelta(p.prevYaw, p.yaw) * alpha;
    const weapon = p.current;
    const wdef = weapon ? WEAPONS[weapon] : undefined;
    const melee = wdef?.kind === 'melee';
    this.recoil = Math.max(0, this.recoil - dt * 8);
    pc.update(
      {
        speed: p.speed,
        grounded: p.grounded,
        crouching: p.crouching,
        aiming: !!wdef && !melee && (p.aiming || p.sinceAttack < 0.6),
        aimPitch: p.aimPitch,
        weapon,
        swing: melee && p.swingTimer > 0 ? Math.min(1, 1 - p.swingTimer * wdef.rate) : -1,
        block: p.blocking,
        dodge: p.dodgeTimer > 0 ? 1 - p.dodgeTimer / 0.36 : -1,
        sinceHit: this.time - this.playerHitAt,
        dead: !p.alive,
        sinceDeath: 0,
        recoil: this.recoil,
      },
      dt,
    );

    // Enemies.
    for (const e of g.enemies) {
      const c = this.chars.get(e.id);
      if (!c) continue;
      const ep = lerpV(e.prevPos, e.pos, alpha);
      c.root.position.set(ep.x, ep.y, ep.z);
      c.root.rotation.y = e.prevYaw + angleDelta(e.prevYaw, e.yaw) * alpha;
      const dx = p.pos.x - e.pos.x;
      const dz = p.pos.z - e.pos.z;
      const pitch = Math.atan2(p.pos.y + 1.2 - (e.pos.y + 1.5), Math.hypot(dx, dz));
      c.update(
        {
          speed: e.speed,
          grounded: true,
          crouching: e.crouching,
          aiming: e.state === 'combat' && !e.crouching && e.reloadTimer <= 0 && WEAPONS[e.weapon]?.kind === 'gun',
          aimPitch: pitch,
          weapon: e.weapon,
          swing: enemySwing(e, g.time),
          sinceHit: 0.3 - e.hitTimer,
          dead: e.state === 'dead',
          sinceDeath: g.time - e.diedAt,
          recoil: Math.max(0, 1 - (g.time - e.firedAt) * 8),
        },
        dt,
      );
    }
    this.updatePeds(alpha, dt);
    // People in the story idle, turn toward the player when close, and are only there once their flag says so.
    for (const n of g.level.npcs) {
      const c = this.chars.get(n.id);
      if (!c) continue;
      c.root.visible = g.shown(n);
      if (!c.root.visible) continue;
      const near = Math.hypot(p.pos.x - n.pos.x, p.pos.z - n.pos.z) < 6;
      const want = near ? Math.atan2(p.pos.x - n.pos.x, p.pos.z - n.pos.z) : n.yaw;
      c.root.rotation.y += angleDelta(c.root.rotation.y, want) * Math.min(1, dt * 4);
      c.update({ speed: 0, grounded: true, crouching: false, aiming: false, aimPitch: 0, weapon: null, swing: -1, sinceHit: 9, dead: false, sinceDeath: 0, recoil: 0 }, dt);
    }

    // Pickups bob and spin until taken.
    for (const [id, m] of this.pickups) {
      m.visible = !g.taken.has(id);
      m.rotation.y += dt * 1.2;
    }
    const fuse = this.scene.getObjectByName('fuse');
    if (fuse) fuse.visible = !g.flags.has('hasFuse');
    const fuel = this.scene.getObjectByName('fuelcan');
    if (fuel) fuel.visible = !g.flags.has('tookFuel');
    const ledger = this.scene.getObjectByName('ledger');
    if (ledger) ledger.visible = !g.flags.has('hasLedger');

    this.vehicles.update(g.vehicles.values(), {
      alpha,
      time: g.time,
      daylight: this.underground ? 0 : g.clock.daylight,
      driving: p.vehicle,
      camera: this.camera.position,
      spikes: g.police.spikes,
      smoke: (at, dark) => this.effects.smoke(at, dark),
      dt,
    });
    if (p.vehicle) this.updateDriveCamera(alpha, dt);
    else this.updateCamera(alpha, dt);
    // The driver sits inside the car; the figure is hidden while driving.
    if (p.vehicle) pc.root.visible = false;
    this.city.stream(this.camera.position.x, this.camera.position.z);
    this.applyTimeOfDay(g, dt);
    this.city.update(this.camera.position, this.time, g.flags, dt, this.underground ? 0 : g.clock.daylight);
    this.effects.update(dt);
    this.rain.update(dt, this.camera);
    this.reflections.update(this.camera);

    const targetHurt = p.alive ? Math.max(0, (45 - p.health) / 45) * 0.8 + Math.max(0, 0.6 - (this.time - this.playerHitAt)) : 1;
    this.hurtLevel += (targetHurt - this.hurtLevel) * Math.min(1, dt * 6);
    this.hurt.value = this.hurtLevel;

    this.renderer.info.reset();
    if (this.quality === 'low') this.renderer.render(this.scene, this.camera);
    else this.pipeline.render();
  }

  private updateCamera(alpha: number, dt: number): void {
    const g = this.game;
    const p = g.player;
    this.wasDriving = false;
    const pos = lerpV(p.prevPos, p.pos, alpha);
    const pivot = shoulderPivot({ pos, aimYaw: p.aimYaw, crouching: p.crouching, aiming: p.aiming });
    const fwd = dirFromYawPitch(p.aimYaw, p.aimPitch);
    const wantArm = p.aiming ? ARM_AIM : ARM;
    this.armLen += (wantArm - this.armLen) * Math.min(1, dt * 12);
    const wantFov = p.aiming ? FOV_AIM : p.sprinting ? FOV + 6 : FOV;
    this.fov += (wantFov - this.fov) * Math.min(1, dt * 10);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    const back = { x: -fwd.x, y: -fwd.y, z: -fwd.z };
    const hit = g.physics.castRay(pivot, back, this.armLen + 0.25, { layers: Layer.World });
    const arm = hit ? Math.max(0.25, hit.distance - 0.25) : this.armLen;
    this.camera.position.set(pivot.x + back.x * arm, pivot.y + back.y * arm, pivot.z + back.z * arm);
    this.camera.lookAt(pivot.x + fwd.x * 20, pivot.y + fwd.y * 20, pivot.z + fwd.z * 20);
    // Hide the player's body when the camera is pushed into it.
    this.chars.get(PLAYER_ID)!.root.visible = arm > 0.6;

    this.fill.position.set(pos.x, pos.y + 2.6, pos.z);
    // The key light follows the player; by day it is a weak winter sun swinging east to west.
    const day = this.game?.clock.daylight ?? 0;
    const sunAngle = (((this.game?.clock.minute ?? 0) - 720) / 720) * Math.PI;
    const sx = -22 + day * (Math.sin(sunAngle) * 60 + 22);
    this.moon.position.set(pos.x + sx, 45 - day * 10, pos.z + 16 + day * 14);
    this.moon.target.position.set(pos.x, 0, pos.z);
  }

  private updateDriveCamera(alpha: number, dt: number): void {
    const g = this.game;
    const p = g.player;
    const v = g.vehicles.get(p.vehicle!);
    if (!v) return this.updateCamera(alpha, dt);
    const pos = lerpV(v.prevPos, v.pos, alpha);
    const carYaw = v.prevYaw + angleDelta(v.prevYaw, v.yaw) * alpha;
    if (!this.wasDriving) {
      this.wasDriving = true;
      this.camYaw = carYaw;
      this.orbit = 0;
      this.lastAim = p.aimYaw;
    }
    // Whatever the mouse turned since last frame orbits the camera; it eases back once let go.
    const turned = angleDelta(this.lastAim, p.aimYaw);
    if (Math.abs(turned) > 1e-4) {
      this.orbit = Math.max(-Math.PI, Math.min(Math.PI, this.orbit + turned));
      this.orbitIdle = 0;
    } else this.orbitIdle += dt;
    if (this.orbitIdle > 1.2) this.orbit *= Math.max(0, 1 - dt * 2.5);
    // Follow the heading, not the slide, and don't swing round when reversing.
    if (v.speed > -1) this.camYaw += angleDelta(this.camYaw, carYaw) * Math.min(1, dt * 3.2);
    const yaw = this.camYaw + this.orbit;
    p.aimYaw = yaw;
    this.lastAim = yaw;
    const speed = Math.abs(v.speed);
    const wantFov = FOV + Math.min(14, speed * 0.4);
    this.fov += (wantFov - this.fov) * Math.min(1, dt * 4);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const arm = 6.6 + Math.min(2.2, speed * 0.06);
    const pivot = { x: pos.x, y: pos.y + 1.9, z: pos.z };
    const dir = { x: -f.x, y: 0.3, z: -f.z };
    const n = Math.hypot(dir.x, dir.y, dir.z);
    dir.x /= n;
    dir.y /= n;
    dir.z /= n;
    const hit = g.physics.castRay(pivot, dir, arm + 0.3, { layers: Layer.World });
    const len = hit ? Math.max(1.5, hit.distance - 0.3) : arm;
    this.camera.position.set(pivot.x + dir.x * len, pivot.y + dir.y * len, pivot.z + dir.z * len);
    this.camera.lookAt(pos.x + f.x * 5, pos.y + 1.1, pos.z + f.z * 5);
    this.fill.position.set(pos.x, pos.y + 3, pos.z);
    const day = g.clock.daylight;
    const sunAngle = ((g.clock.minute - 720) / 720) * Math.PI;
    const sx = -22 + day * (Math.sin(sunAngle) * 60 + 22);
    this.moon.position.set(pos.x + sx, 45 - day * 10, pos.z + 16 + day * 14);
    this.moon.target.position.set(pos.x, 0, pos.z);
  }

  /** Sky, ambient light, sun or moon, fog, exposure and rain from the clock and weather. */
  private applyTimeOfDay(g: Game, dt: number): void {
    // Underground: no sky, sun or rain; a dim grey bounce and close, dark fog.
    const under = this.camera.position.y < UNDERGROUND_Y + 4;
    if (under !== this.underground) {
      this.underground = under;
      this.rain.mesh.visible = !under;
      this.reflections.mesh.visible = !under;
    }
    if (under) {
      const fog = this.scene.fog as THREE.FogExp2;
      fog.color.copy(UNDER_FOG);
      fog.density = 0.02;
      this.hemi.color.copy(UNDER_HEMI_SKY);
      this.hemi.groundColor.copy(UNDER_HEMI_GROUND);
      this.hemi.intensity = 0.7;
      this.moon.intensity = 0;
      this.scene.environmentIntensity = 0.25;
      this.renderer.toneMappingExposure += (1.55 - this.renderer.toneMappingExposure) * Math.min(1, dt * 3);
      this.rain.setWeather(0);
      return;
    }
    const day = g.clock.daylight;
    const w = g.clock.weather;
    this.dayU.value = day;
    // The reflected environment switches halfway through dawn or dusk, when either fits.
    if (day > 0.55 !== this.skyIsDay) {
      this.skyIsDay = day > 0.55;
      this.scene.environment = this.skyIsDay ? this.daySky : this.nightSky;
    }
    const k = Math.min(1, dt * 2);
    const lerp = (a: number, b: number) => a + (b - a) * day;
    this.scene.environmentIntensity = lerp(0.7, 0.55);
    this.hemi.color.lerpColors(NIGHT_HEMI_SKY, DAY_HEMI_SKY, day);
    this.hemi.groundColor.lerpColors(NIGHT_HEMI_GROUND, DAY_HEMI_GROUND, day);
    this.hemi.intensity = lerp(1.15, 2.2) * (1 - w.rain * 0.15 * day);
    this.moon.color.lerpColors(MOON, SUN, day);
    this.moon.intensity = lerp(1.1, 2.6) * (1 - w.fog * 0.5 * day) * (1 - w.rain * 0.35 * day);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.lerpColors(NIGHT_FOG, DAY_FOG, day);
    const density = lerp(0.012, 0.007) + w.fog * 0.016;
    fog.density += (density - fog.density) * k;
    const exposure = lerp(1.7, 0.95);
    this.renderer.toneMappingExposure += (exposure - this.renderer.toneMappingExposure) * k;
    this.rain.setWeather(w.rain);
  }

  /** Lays chevrons every 7 m along the next 160 m of the route, pointing the way; none on foot. */
  setRoute(route: { x: number; z: number }[] | null, driving: boolean): void {
    const m = this.gps;
    let n = 0;
    if (route && driving) {
      const dummy = GPS_DUMMY;
      let carry = 4;
      let walked = 0;
      for (let i = 1; i < route.length && n < m.instanceMatrix.count && walked < 160; i++) {
        const a = route[i - 1]!;
        const b = route[i]!;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.01) continue;
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        let t = carry;
        for (; t < len && n < m.instanceMatrix.count; t += 7) {
          dummy.position.set(a.x + ((b.x - a.x) * t) / len, 0.06, a.z + ((b.z - a.z) * t) / len);
          dummy.rotation.set(0, yaw, 0);
          dummy.updateMatrix();
          m.setMatrixAt(n++, dummy.matrix);
        }
        carry = t - len;
        walked += len;
      }
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  }

  /** Screen position (CSS pixels) of a world point, for HUD markers. */
  project(v: Vec3): { x: number; y: number; behind: boolean; dist: number } {
    const p = new THREE.Vector3(v.x, v.y, v.z);
    const dist = p.distanceTo(this.camera.position);
    p.project(this.camera);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, behind: p.z > 1, dist };
  }

  stats(): { drawCalls: number; triangles: number } {
    const r = this.renderer.info.render;
    return { drawCalls: r.drawCalls, triangles: r.triangles };
  }

  private updatePeds(alpha: number, dt: number): void {
    const crowd = this.game.crowd;
    const live = new Set<string>();
    for (const p of crowd.peds) {
      live.add(p.id);
      let c = this.peds.get(p.id)?.c;
      if (!c) {
        c = this.pedPool.get(p.outfit)?.pop();
        if (!c) continue;
        this.peds.set(p.id, { c, outfit: p.outfit });
      }
      const pos = lerpV(p.prevPos, p.pos, alpha);
      c.root.visible = true;
      c.root.position.set(pos.x, pos.y, pos.z);
      c.root.rotation.y = p.prevYaw + angleDelta(p.prevYaw, p.yaw) * alpha;
      const down = p.state === 'down';
      c.update({ speed: p.speed, grounded: true, crouching: false, aiming: false, aimPitch: 0, weapon: null, swing: -1, sinceHit: 9, dead: down, sinceDeath: down ? 40 - p.timer : 0, recoil: 0 }, dt);
    }
    for (const [id, v] of this.peds) {
      if (live.has(id)) continue;
      v.c.root.visible = false;
      this.peds.delete(id);
      this.pedPool.get(v.outfit)?.push(v.c);
    }
  }
}

/** Melee swing progress for an enemy: the wind-up, then the blow for 0.35 s after it lands. */
function enemySwing(e: Enemy, now: number): number {
  if (WEAPONS[e.weapon]?.kind !== 'melee') return -1;
  if (e.windup > 0) return 0.3 * (1 - e.windup / WINDUP);
  const since = now - e.firedAt;
  return since < 0.35 ? 0.3 + 0.7 * (since / 0.35) : -1;
}

const GPS_DUMMY = new THREE.Object3D();

function makeGpsChevrons(): THREE.InstancedMesh {
  // A flat chevron, pointing along +Z, lying on the road.
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.9);
  sh.lineTo(1.1, -0.2);
  sh.lineTo(0.75, -0.55);
  sh.lineTo(0, 0.2);
  sh.lineTo(-0.75, -0.55);
  sh.lineTo(-1.1, -0.2);
  sh.closePath();
  const geo = new THREE.ShapeGeometry(sh);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#c08ae8').multiplyScalar(1.6), transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, 24);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}
