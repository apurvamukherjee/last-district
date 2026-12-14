import { render, h } from 'preact';
import type { GameEvent } from './core/events';
import { FixedStepLoop, STEP } from './core/loop';
import { FIRST_NIGHT } from './content/firstNight';
import { getDistrictWorld } from './sim/world';
import { weapon } from './content/weapons';
import { initRapier, RapierPhysicsWorld } from './physics/rapierWorld';
import { Audio } from './audio/audio';
import { Input } from './input/input';
import { View } from './render/view';
import { IdbSaveStore, MemorySaveStore, type SaveStore } from './save/SaveStore';
import { Game, PLAYER_ID } from './sim/game';
import type { Snapshot } from './sim/types';
import { App, type UiActions } from './ui/App';
import {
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
  const g = new Game(getDistrictWorld(), FIRST_NIGHT, new RapierPhysicsWorld(), {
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
  applySettings(s: Settings) {
    settings.value = s;
    saveSettings(s);
    input.settings = { sensitivity: s.sensitivity, invertY: s.invertY };
    audio.setVolume(s.volume);
    view.setQuality(s.quality);
  },
};

input.onPause = () => {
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
  view.render(alpha, dt);
  const p = game.player;
  audio.setListener(view.camera.position, p.aimYaw);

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
  const step = g.mission.step;
  let marker = null;
  if (step?.marker && !g.mission.done) {
    const m = step.marker;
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
  const moving = p.speed > 0.5;
  const spreadDeg = w && w.kind === 'gun' ? (p.aiming ? w.spreadAim : w.spreadHip) + (moving ? w.spreadMoving : 0) + p.bloom : 0;
  hud.value = {
    health: p.health,
    stamina: p.stamina,
    weapon: p.current,
    mag: p.current ? (p.mag[p.current] ?? 0) : 0,
    reserve: w?.ammoType ? (p.reserve[w.ammoType] ?? 0) : 0,
    reloading: p.reloadTimer > 0,
    medkits: p.medkits,
    healing: p.healLeft > 0,
    objective: g.objective,
    prompt: g.interactPrompt(),
    spread: (spreadDeg * Math.PI) / 180 / Math.tan(((view.camera.fov / 2) * Math.PI) / 180) * (canvas.clientHeight / 2) + 3,
    aiming: p.aiming,
    marker,
    lowHealth: p.health < 25,
    combat: g.enemies.some((e) => e.state === 'combat'),
    clock: g.clock.label,
    weather: g.clock.weather.kind === 'clear' ? 'dry' : g.clock.weather.kind,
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
