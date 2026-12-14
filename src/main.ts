import { render, h } from 'preact';
import type { GameEvent } from './core/events';
import type { Vec3 } from './core/math';
import { FixedStepLoop, STEP } from './core/loop';
import { CHAPTER_1 } from './content/chapter1';
import { getDistrictWorld } from './sim/world';
import { weapon } from './content/weapons';
import { CARRY_LIMIT, item, SHOPS } from './content/items';
import { buyPrice, carriedWeight, sellPrice } from './sim/inventory';
import { initRapier, RapierPhysicsWorld } from './physics/rapierWorld';
import { Audio } from './audio/audio';
import { Input } from './input/input';
import { View } from './render/view';
import { IdbSaveStore, MemorySaveStore, type SaveStore } from './save/SaveStore';
import { Game, PLAYER_ID } from './sim/game';
import type { Snapshot } from './sim/types';
import { App, type UiActions } from './ui/App';
import { StreetMap, type MapPoint, type MapView } from './ui/map';
import { CAR_MODELS } from './sim/vehicles';
import { UNDERGROUND_Y } from './content/metro';
import { buildDistrict } from './content/district';
import {
  bag,
  debug,
  debugOn,
  DIFFICULTY,
  errorText,
  hasSave,
  hitMarker,
  hud,
  locked,
  panel,
  results,
  saveSettings,
  screen,
  settings,
  subtitles,
  toast,
  type BagRow,
  type Settings,
} from './ui/state';
import './ui/styles.css';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui')!;

let game: Game | null = null;
let store: SaveStore;
const view = new View(canvas);
const input = new Input(canvas);
const audio = new Audio();
const loop = new FixedStepLoop();
let lineId = 0;
let hitId = 0;

function newGame(): Game {
  const g = new Game(getDistrictWorld(), CHAPTER_1, new RapierPhysicsWorld(), {
    difficulty: DIFFICULTY[settings.value.difficulty],
    onCheckpoint: (s) => {
      void store.write('checkpoint', s).then(() => (hasSave.value = true));
    },
  });
  g.events.on(onGameEvent);
  view.attach(g);
  return g;
}

function onGameEvent(e: GameEvent): void {
  audio.event(e, PLAYER_ID);
  switch (e.type) {
    case 'dialogue':
      queueLines(e.speaker, e.lines);
      break;
    case 'checkpoint':
      showToast('CHECKPOINT');
      break;
    case 'damage':
      if (e.target !== PLAYER_ID) {
        const dead = game?.enemies.find((x) => x.id === e.target)?.health === 0;
        hitMarker.value = { id: ++hitId, head: e.headshot, kill: dead };
      }
      break;
    case 'pickup':
      showToast(e.item === 'medkit' ? 'MEDKIT +1' : `9MM +${e.amount}`);
      break;
    case 'found': {
      const parts = e.items.map((f) => `${item(f.id).name}${f.n > 1 ? ` ×${f.n}` : ''}`);
      if (e.cash) parts.push(`$${e.cash}`);
      let text = parts.length ? `Found ${parts.join(', ')}` : `Nothing in ${e.where}`;
      if (e.leftBehind) text += ' · bag full, left some behind';
      showToast(text);
      break;
    }
    case 'used':
      showToast(item(e.item).name);
      break;
    case 'bleeding':
      showToast(e.on ? "You're bleeding. Bandage it (G) or use a medkit (H)" : 'Bleeding stopped');
      break;
    case 'notice':
      showToast(e.text);
      break;
    case 'missionPassed':
      showToast(`MISSION COMPLETE · ${e.title}`);
      break;
    case 'jobStarted':
      showToast(`NEW JOB · ${e.title}`);
      break;
    case 'jobDone':
      showToast(`JOB DONE · ${e.title}`);
      break;
    case 'slept':
      showToast(`You slept until ${e.until}. Saved.`);
      break;
    case 'shop':
      openBag(e.shop);
      break;
    case 'playerDied':
      setTimeout(() => {
        if (game && game.status === 'dead') {
          screen.value = 'dead';
          input.enabled = false;
          input.unlock();
        }
      }, 1400);
      break;
    case 'missionComplete':
      setTimeout(() => {
        if (!game) return;
        const s = game.stats;
        results.value = {
          time: game.time,
          accuracy: s.shotsFired ? s.shotsHit / s.shotsFired : 0,
          headshots: s.headshots,
          damage: s.damageTaken,
          kills: s.kills,
        };
        void store.clear().then(() => (hasSave.value = false));
        screen.value = 'complete';
        input.enabled = false;
        input.unlock();
      }, 3500);
      break;
  }
}

/** Shows dialogue lines one after another, about 3.5 s each. */
let lineQueue: { speaker: string; text: string }[] = [];
let lineTimer: ReturnType<typeof setTimeout> | null = null;
function queueLines(speaker: string, lines: string[]): void {
  lineQueue.push(...lines.map((text) => ({ speaker, text })));
  if (!lineTimer) nextLine();
}
function nextLine(): void {
  const l = lineQueue.shift();
  if (!l) {
    subtitles.value = [];
    lineTimer = null;
    return;
  }
  subtitles.value = [{ id: ++lineId, ...l }];
  lineTimer = setTimeout(nextLine, Math.max(2600, l.text.length * 65));
}
function clearLines(): void {
  lineQueue = [];
  if (lineTimer) clearTimeout(lineTimer);
  lineTimer = null;
  subtitles.value = [];
}

let toastId = 0;
function showToast(text: string): void {
  toast.value = { id: ++toastId, text };
}

function play(): void {
  panel.value = null;
  screen.value = 'playing';
  input.enabled = true;
  input.clear();
  audio.start();
  input.lock();
  loop.reset();
}

/** Describes an item in a line for the bag and shop lists. */
function itemDetail(id: string): string {
  const d = item(id);
  const parts: string[] = [];
  if (d.food) parts.push(`food ${d.food > 0 ? '+' : ''}${d.food}`);
  if (d.drink) parts.push(`drink ${d.drink > 0 ? '+' : ''}${d.drink}`);
  if (d.stopsBleed) parts.push('stops bleeding');
  if (d.heal) parts.push(`health +${d.heal}`);
  if (d.ammo) parts.push(`${d.ammo.rounds} rounds`);
  if (!parts.length) parts.push(d.kind === 'valuable' ? 'worth selling' : 'parts');
  parts.push(`${d.weight} kg`);
  return parts.join(' · ');
}

let bagShop: string | null = null;

function refreshBag(message = ''): void {
  if (!game) return;
  const p = game.player;
  const rows: BagRow[] = Object.entries(p.items)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => {
      const d = item(id);
      return { id, name: d.name, n, detail: itemDetail(id), price: sellPrice(id), usable: !!(d.food || d.drink || d.heal || d.stopsBleed) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const shop = bagShop ? SHOPS[bagShop] : null;
  bag.value = {
    rows,
    cash: p.cash,
    weight: carriedWeight(p),
    limit: CARRY_LIMIT,
    hunger: p.hunger,
    thirst: p.thirst,
    bleeding: p.bleeding,
    shop: shop
      ? {
          id: shop.id,
          name: shop.name,
          stock: shop.stock.map((id) => ({ id, name: item(id).name, n: 0, detail: itemDetail(id), price: buyPrice(id), usable: false })),
        }
      : null,
    message,
  };
}

let streetMap: StreetMap | null = null;
/** Set by clicking the full map; cleared on arrival or by clicking near it again. */
let waypoint: MapPoint | null = null;
let gps: { route: MapPoint[]; at: number; key: string } | null = null;

/**
 * Road route to the waypoint, or to the objective when it is a drive away. Worked out again
 * twice a second at most; underground there is none.
 */
function gpsRoute(g: Game): MapPoint[] | null {
  const p = g.player.pos;
  if (waypoint && Math.hypot(waypoint.x - p.x, waypoint.z - p.z) < 14) waypoint = null;
  if (p.y < UNDERGROUND_Y) return null;
  const m = g.objectiveMarker();
  const goal = waypoint ?? (m && m.y > UNDERGROUND_Y && Math.hypot(m.x - p.x, m.z - p.z) > 70 ? { x: m.x, z: m.z } : null);
  if (!goal) {
    gps = null;
    return null;
  }
  const key = `${goal.x.toFixed(0)},${goal.z.toFixed(0)}`;
  if (!gps || gps.key !== key || g.time - gps.at > 0.5) gps = { route: g.roads.route(p, goal), at: g.time, key };
  return gps.route;
}

function mapView(g: Game): MapView {
  const m = g.objectiveMarker();
  return {
    route: gpsRoute(g),
    waypoint,
    search: g.police.searchArea(),
    player: g.player.pos,
    yaw: g.player.aimYaw,
    objective: m ? { x: m.x, z: m.z } : null,
    threats: g.enemies.filter((e) => e.state === 'combat').map((e) => e.pos),
    jobs: g.jobs().flatMap((j) => (j.marker ? [j.marker] : [])),
    offers: g.jobOffers().map((o) => o.pos),
  };
}

function openMap(): void {
  if (!game || screen.value !== 'playing') return;
  screen.value = 'map';
  input.enabled = false;
  input.unlock();
  input.clear();
}

function openBag(shop: string | null): void {
  if (!game || screen.value !== 'playing') return;
  bagShop = shop;
  screen.value = 'bag';
  input.enabled = false;
  input.unlock();
  input.clear();
  refreshBag();
}

const TRADE_REASON: Record<string, string> = {
  cash: "You can't afford that.",
  weight: "That won't fit in your bag.",
  closed: 'The counter is closed.',
  'not stocked': "They don't sell that.",
  none: "You don't have that.",
};

function restore(s: Snapshot): void {
  clearLines();
  game!.restore(s);
  view.attach(game!);
}

const actions: UiActions = {
  newGame() {
    clearLines();
    // Reuse the game shown behind the menu if it hasn't started yet.
    if (!game || game.mission.stepIndex !== -1 || game.difficulty !== DIFFICULTY[settings.value.difficulty]) game = newGame();
    game.start();
    play();
  },
  async continueGame() {
    const latest = await store.latest();
    if (!latest) return;
    if (!game) game = newGame();
    restore(latest.snapshot);
    play();
  },
  resume() {
    if (screen.value === 'paused' || screen.value === 'playing') play();
  },
  async restartCheckpoint() {
    if (!game) return;
    const s = game.lastCheckpoint ?? (await store.read('checkpoint'));
    if (s) restore(s);
    play();
  },
  async save() {
    if (!game) return '';
    if (!game.canSaveHere()) return "You can't save during a fight.";
    await store.write('manual', game.snapshot());
    hasSave.value = true;
    return 'Saved.';
  },
  quit() {
    clearLines();
    input.enabled = false;
    input.unlock();
    audio.suspend();
    screen.value = 'menu';
    void store.latest().then((l) => (hasSave.value = !!l));
  },
  useItem(id: string) {
    if (!game) return;
    refreshBag(game.use(id) ? `Used ${item(id).name}.` : "You don't need that right now.");
  },
  buyItem(id: string) {
    if (!game || !bagShop) return;
    const r = game.buy(bagShop, id);
    refreshBag(r.ok ? `Bought ${item(id).name}.` : TRADE_REASON[r.reason]);
  },
  sellItem(id: string) {
    if (!game || !bagShop) return;
    const r = game.sell(bagShop, id);
    refreshBag(r.ok ? `Sold ${item(id).name}.` : TRADE_REASON[r.reason]);
  },
  freeRoam() {
    if (!game || screen.value !== 'complete') return;
    game.freeRoam();
    play();
  },
  closeMap() {
    if (screen.value === 'map') play();
  },
  mapClick(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
    if (!streetMap) return;
    const r = canvas.getBoundingClientRect();
    const pt = streetMap.fromFull(((clientX - r.left) / r.width) * canvas.width, ((clientY - r.top) / r.height) * canvas.height);
    if (!pt) return;
    if (waypoint && Math.hypot(waypoint.x - pt.x, waypoint.z - pt.z) < 15) waypoint = null;
    else waypoint = pt;
    gps = null;
  },
  drawMap(canvas: HTMLCanvasElement, full: boolean) {
    if (!game) return;
    streetMap ??= new StreetMap(game.world, game.level.id === 'district' ? buildDistrict().cores : []);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (full) streetMap.drawFull(ctx, mapView(game));
    else streetMap.drawMini(ctx, mapView(game), 75);
  },
  closeBag() {
    if (screen.value !== 'bag') return;
    bag.value = null;
    bagShop = null;
    play();
  },
  applySettings(s: Settings) {
    settings.value = s;
    saveSettings(s);
    input.settings = { sensitivity: s.sensitivity, invertY: s.invertY };
    audio.setVolume(s.volume);
    view.setQuality(s.quality);
  },
};

input.onBag = () => openBag(null);
input.onMap = openMap;
input.onPause = () => {
  if (screen.value === 'bag' || screen.value === 'map') return;
  if (screen.value !== 'playing') {
    if (screen.value === 'paused') actions.resume();
    return;
  }
  screen.value = 'paused';
  input.enabled = false;
  input.unlock();
  input.clear();
};
input.onDebug = () => (debugOn.value = !debugOn.value);
document.addEventListener('pointerlockchange', () => (locked.value = input.locked));

// ---- frame loop -----------------------------------------------------------

let last = performance.now();
let frames = 0;
let fpsTime = 0;
let hudTick = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!game) return;
  const running = screen.value === 'playing' && input.locked;
  let alpha = 1;
  if (running || screen.value === 'dead' || screen.value === 'complete') {
    if (running) input.updateLook(game, dt);
    alpha = loop.advance(dt, () => game!.step(STEP, input.actions()));
  } else if (screen.value === 'paused' && input.pollPadResume()) {
    actions.resume();
  }
  view.setRoute(gpsRoute(game), !!game.player.vehicle);
  view.render(alpha, dt);
  const p = game.player;
  audio.setListener(view.camera.position, p.aimYaw);
  {
    const car = game.playerCar();
    let siren: { at: Vec3; d: number } | null = null;
    for (const v of game.vehicles.values()) {
      if (!v.siren) continue;
      const d = Math.hypot(v.pos.x - view.camera.position.x, v.pos.z - view.camera.position.z);
      if (!siren || d < siren.d) siren = { at: v.pos, d };
    }
    audio.cars(
      car ? { speed: car.speed, throttle: running ? input.lastThrottle : 0, health: car.health } : null,
      siren && running ? { at: siren.at, t: game.time } : null,
    );
  }

  if (++hudTick % 2 === 0) updateHud(game);
  frames++;
  fpsTime += dt;
  if (fpsTime >= 0.5 && debugOn.value) {
    const s = view.stats();
    debug.value = {
      fps: Math.round(frames / fpsTime),
      ms: (fpsTime / frames) * 1000,
      drawCalls: s.drawCalls,
      triangles: s.triangles,
      pos: `x ${p.pos.x.toFixed(1)}  z ${p.pos.z.toFixed(1)}`,
      backend: backendName(),
    };
  }
  if (fpsTime >= 0.5) {
    frames = 0;
    fpsTime = 0;
  }
}

function backendName(): string {
  const b = (view.renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend;
  return b?.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
}

function updateHud(g: Game): void {
  const p = g.player;
  const w = p.current ? weapon(p.current) : null;
  const m = g.objectiveMarker();
  let marker = null;
  if (m) {
    const pr = view.project(m);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const onScreen = !pr.behind && pr.x > 0 && pr.x < W && pr.y > 0 && pr.y < H;
    let x = pr.x;
    let y = pr.y;
    if (!onScreen) {
      // Pin to the screen edge in the marker's direction.
      if (pr.behind) {
        x = W - x;
        y = H - 20;
      }
      x = Math.min(W - 30, Math.max(30, x));
      y = Math.min(H - 30, Math.max(40, y));
    }
    marker = { x, y, dist: Math.hypot(m.x - p.pos.x, m.z - p.pos.z), onScreen };
  }
  const car = g.playerCar();
  const moving = p.speed > 0.5;
  const spreadDeg = w && w.kind === 'gun' ? (p.aiming ? w.spreadAim : w.spreadHip) + (moving ? w.spreadMoving : 0) + p.bloom : 0;
  hud.value = {
    health: p.health,
    stamina: p.stamina,
    weapon: p.current,
    weaponName: w ? w.name.toUpperCase() : '',
    gun: w?.kind === 'gun',
    blocking: p.blocking,
    mag: p.current ? (p.mag[p.current] ?? 0) : 0,
    reserve: w?.ammoType ? (p.reserve[w.ammoType] ?? 0) : 0,
    reloading: p.reloadTimer > 0,
    medkits: p.medkits,
    healing: p.healLeft > 0,
    mission: g.mission.def.title,
    objective: g.objective,
    jobs: g.jobs().map((j) => ({ title: j.title, objective: j.objective })),
    prompt: g.interactPrompt(),
    spread: (spreadDeg * Math.PI) / 180 / Math.tan(((view.camera.fov / 2) * Math.PI) / 180) * (canvas.clientHeight / 2) + 3,
    aiming: p.aiming,
    marker,
    lowHealth: p.health < 25,
    combat: g.enemies.some((e) => e.state === 'combat'),
    clock: g.clock.label,
    weather: g.clock.weather.kind === 'clear' ? 'dry' : g.clock.weather.kind,
    hunger: p.hunger,
    thirst: p.thirst,
    bleeding: p.bleeding,
    cash: p.cash,
    carPrompt: g.vehiclePrompt(),
    car: car
      ? { kmh: Math.round(Math.abs(car.speed) * 3.6), health: car.health, tyres: !!car.tyresBlown, name: CAR_MODELS[car.model].name }
      : null,
    wanted: g.police.level,
    searching: !!g.police.searchArea(),
  };
}

// ---- boot -----------------------------------------------------------------

/** Plain-language reason when the browser can't draw 3D at all, or null if graphics look fine. */
async function graphicsProblem(): Promise<string | null> {
  let webgpu = false;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    webgpu = !!(gpu && (await gpu.requestAdapter()));
  } catch {
    webgpu = false;
  }
  const webgl2 = !!document.createElement('canvas').getContext('webgl2');
  if (webgpu || webgl2) return null;
  return [
    'This browser has no 3D graphics available (neither WebGPU nor WebGL 2).',
    'Turn on hardware acceleration in the browser settings and reload,',
    'or use a current version of Chrome, Edge, Safari or Firefox.',
  ].join('\n');
}

async function boot(): Promise<void> {
  render(h(App, { actions }), uiRoot);
  try {
    try {
      store = new IdbSaveStore();
      await store.latest();
    } catch {
      store = new MemorySaveStore();
    }
    await initRapier();
    await view.init();
    actions.applySettings(settings.value);
    window.addEventListener('resize', () => view.resize());
    // A game runs behind the main menu so the street shows; it starts for real on New game or Continue.
    game = newGame();
    hasSave.value = !!(await store.latest());
    screen.value = 'menu';
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    errorText.value = (await graphicsProblem()) ?? String((err as Error)?.stack ?? err);
    screen.value = 'error';
  }
}

// ?inspect exposes the view and game on window.__ld, for checking visuals from the console.
if (new URLSearchParams(location.search).has('inspect')) {
  (window as unknown as { __ld: unknown }).__ld = { view, getGame: () => game };
}

void boot();
