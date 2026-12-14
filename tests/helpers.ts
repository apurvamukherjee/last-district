import { FIRST_NIGHT } from '../src/content/firstNight';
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
