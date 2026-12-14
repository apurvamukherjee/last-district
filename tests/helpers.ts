import { FIRST_NIGHT } from '../src/content/firstNight';
import { CHAPTER_1 } from '../src/content/chapter1';
import { segmentById } from '../src/content/district';
import { toWorld } from '../src/content/placement';
import { getDistrictWorld } from '../src/sim/world';
import { initRapier, RapierPhysicsWorld } from '../src/physics/rapierWorld';
import { Game, type GameOptions } from '../src/sim/game';
import { NO_ACTIONS, type Actions } from '../src/sim/types';

export async function newGame(opts: GameOptions = {}): Promise<Game> {
  await initRapier();
  const g = new Game(getDistrictWorld(), FIRST_NIGHT, new RapierPhysicsWorld(), opts);
  g.start();
  return g;
}

export function run(g: Game, seconds: number, a: Partial<Actions> = {}): void {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) g.step(1 / 60, { ...NO_ACTIONS, ...a });
}

export function teleport(g: Game, x: number, z: number, yaw?: number): void {
  g.player.pos = { x, y: 0.2, z };
  g.physics.setCharacterPosition('player', g.player.pos);
  if (yaw !== undefined) {
    g.player.yaw = yaw;
    g.player.aimYaw = yaw;
  }
  run(g, 0.2);
}

/** Interacts with the current mission target from where it can be reached. */
export function interact(g: Game, id: string, hold = 0): void {
  const it = g.level.interactables.find((i) => i.id === id)!;
  const yaw = Math.atan2(it.pos.x - g.player.pos.x, it.pos.z - g.player.pos.z);
  g.player.aimYaw = yaw;
  if (hold > 0) run(g, hold + 0.2, { interact: true });
  else {
    run(g, 1 / 60, { interact: true, interactPressed: true });
    run(g, 0.1);
  }
}

/** A game playing Chapter 1, as the real game does. */
export async function newChapter(opts: GameOptions = {}): Promise<Game> {
  await initRapier();
  const g = new Game(getDistrictWorld(), CHAPTER_1, new RapierPhysicsWorld(), opts);
  g.start();
  return g;
}

/** World position of a point given in a street segment's own frame. */
export function onSegment(segment: string, x: number, z: number): { x: number; z: number } {
  const s = segmentById(segment)!;
  const w = toWorld(s.at, { x, y: 0, z });
  return { x: w.x, z: w.z };
}

/** Kills every member of an enemy group still standing. */
export function defeat(g: Game, group: string): void {
  for (const e of g.enemies) {
    if (e.group !== group || e.state === 'dead') continue;
    g.damageCharacter(e.id, 500, g.player.pos, { ...e.pos, y: e.pos.y + 1.2 }, 'player');
  }
  run(g, 0.1);
}
