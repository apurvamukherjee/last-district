import { describe, expect, it } from 'vitest';
import { createEnemy, WINDUP } from '../src/sim/enemies';
import type { Game } from '../src/sim/game';
import { newGame, run, teleport } from './helpers';

function spawn(g: Game, id: string, x: number, z: number, weapon = 'pipe_npc', patrol: { x: number; y: number; z: number }[] = []) {
  const e = createEnemy(g, { id, group: 'test', pos: { x, y: 0.1, z }, role: 'anchor', outfit: 'crewA', weapon, patrol });
  g.enemies.push(e);
  return e;
}

function arm(g: Game, id: string, ammo = 0): void {
  g.runAction({ type: 'giveWeapon', weapon: id, ammo });
}

// An open stretch of Kettle Row's road, clear of parked cars.
const X = -10;
const Z = 0.5;

describe('new weapons', () => {
  it('cycles weapons by slot: handguns on 1, shotgun on 2, melee on 3', async () => {
    const g = await newGame();
    arm(g, 'pistol9', 15);
    arm(g, 'revolver38', 6);
    arm(g, 'shotgun', 5);
    arm(g, 'bat');
    arm(g, 'knife');
    run(g, 1 / 60, { slot1Pressed: true });
    expect(g.player.current).toBe('pistol9');
    run(g, 1 / 60, { slot1Pressed: true });
    expect(g.player.current).toBe('revolver38');
    run(g, 1 / 60, { slot2Pressed: true });
    expect(g.player.current).toBe('shotgun');
    run(g, 1 / 60, { slot3Pressed: true });
    expect(g.player.current).toBe('bat');
    run(g, 1 / 60, { slot3Pressed: true });
    expect(g.player.current).toBe('knife');
  });

  it('fires nine pellets per shotgun shell, with one report', async () => {
    const g = await newGame();
    teleport(g, X, Z, Math.PI / 2);
    arm(g, 'shotgun', 10);
    const shots: boolean[] = [];
    g.events.on((e) => e.type === 'shot' && e.shooter === 'player' && shots.push(!e.pellet));
    run(g, 1 / 60, { firePressed: true, fire: true });
    expect(shots).toHaveLength(9);
    expect(shots.filter(Boolean)).toHaveLength(1);
    expect(g.player.mag.shotgun).toBe(4);
  });

  it('drops a close enemy with one shotgun blast', async () => {
    const g = await newGame();
    teleport(g, X, Z, Math.PI / 2);
    arm(g, 'shotgun', 10);
    const e = spawn(g, 'close', X + 4, Z, 'revolver_npc');
    run(g, 0.05);
    g.player.aimPitch = -0.08;
    run(g, 1 / 60, { firePressed: true, fire: true, aim: true });
    run(g, 0.1);
    expect(e.health).toBeLessThan(40);
  });

  it('loads the revolver one round at a time and can stop to fire', async () => {
    const g = await newGame();
    arm(g, 'revolver38', 12);
    const p = g.player;
    p.mag.revolver38 = 2;
    run(g, 1 / 60, { reloadPressed: true });
    run(g, 0.6);
    expect(p.mag.revolver38).toBe(3);
    run(g, 0.6);
    expect(p.mag.revolver38).toBe(4);
    run(g, 1 / 60, { firePressed: true, fire: true });
    expect(p.reloadTimer).toBe(0);
    expect(p.mag.revolver38).toBe(3);
  });
});

describe('melee: block and dodge', () => {
  it('winds up before a pipe swing lands', async () => {
    const g = await newGame();
    teleport(g, X, Z, Math.PI / 2);
    const e = spawn(g, 'thug', X + 1.3, Z);
    e.state = 'combat';
    e.lastKnown = { ...g.player.pos };
    const ups: string[] = [];
    g.events.on((ev) => ev.type === 'windup' && ups.push(ev.who));
    const before = g.player.health;
    run(g, 0.2);
    expect(ups).toEqual(['thug']);
    expect(g.player.health).toBe(before);
    run(g, WINDUP);
    expect(g.player.health).toBeLessThan(before);
  });

  it('takes much less from a blocked swing and leaves the attacker off balance', async () => {
    const hit = async (guard: boolean) => {
      const g = await newGame();
      teleport(g, X, Z, Math.PI / 2);
      arm(g, 'bat');
      const e = spawn(g, 'thug', X + 1.3, Z);
      e.state = 'combat';
      e.lastKnown = { ...g.player.pos };
      run(g, 0.9, guard ? { aim: true } : {});
      return { lost: 100 - g.player.health, stagger: e.stagger };
    };
    const open = await hit(false);
    const blocked = await hit(true);
    expect(open.lost).toBeGreaterThan(10);
    expect(blocked.lost).toBeLessThan(open.lost * 0.4);
    expect(blocked.stagger).toBeGreaterThan(0);
  });

  it('slips a swing with a well-timed dodge', async () => {
    const g = await newGame();
    teleport(g, X, Z, Math.PI / 2);
    const e = spawn(g, 'thug', X + 1.3, Z);
    e.state = 'combat';
    e.lastKnown = { ...g.player.pos };
    // The swing starts at once and lands WINDUP seconds later; dodge just before.
    run(g, WINDUP - 0.15);
    run(g, 1 / 60, { dodgePressed: true, moveX: 1 });
    run(g, 0.3, { moveX: 1 });
    expect(g.player.health).toBe(100);
  });

  it('kills an unaware enemy with a knife from behind', async () => {
    const g = await newGame();
    teleport(g, X, Z, Math.PI / 2);
    arm(g, 'knife');
    const e = spawn(g, 'mark', X + 1.1, Z, 'revolver_npc');
    e.yaw = Math.PI / 2;
    run(g, 1 / 60, { firePressed: true });
    run(g, 0.5);
    expect(e.state).toBe('dead');
  });

  it('walks a patrol route until alerted', async () => {
    const g = await newGame();
    teleport(g, -60, -6.5);
    const e = spawn(g, 'walker', 40, Z, 'revolver_npc', [
      { x: 40, y: 0, z: Z },
      { x: 52, y: 0, z: Z },
    ]);
    // A short wait at the first point, then the walk.
    run(g, 9);
    expect(e.pos.x).toBeGreaterThan(45);
    expect(e.state).toBe('idle');
  });
});
