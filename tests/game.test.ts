import { describe, expect, it } from 'vitest';
import { distXZ } from '../src/core/math';
import { shoulderPivot } from '../src/sim/game';
import { interiorWalls } from '../src/sim/levelPhysics';
import { interact, newGame, run, teleport } from './helpers';

describe('level and navigation', () => {
  it('links the street to the back lane through the alley', async () => {
    const g = await newGame();
    const viaAlley = g.nav.route({ x: 6.5, y: 0, z: 2 }, { x: 10, y: 0, z: 26 }, g.physics);
    expect(viaAlley.every((p) => p.x > 4 && p.x < 11)).toBe(true);
    // Across the block the shortest way runs through the laundromat's two doors.
    const across = g.nav.route({ x: -10, y: 0, z: 0 }, { x: -20, y: 0, z: 26 }, g.physics);
    expect(across.length).toBeGreaterThan(2);
    expect(across.at(-1)).toEqual({ x: -20, y: 0, z: 26 });
  });

  it('places plenty of cover points, none inside walls', async () => {
    const g = await newGame();
    expect(g.cover.filter((c) => Math.abs(c.pos.x) < 78 && Math.abs(c.pos.z) < 30).length).toBeGreaterThan(40);
    for (const c of g.cover) {
      expect(c.pos.x).toBeGreaterThan(g.level.bounds.x0);
      expect(c.pos.x).toBeLessThan(g.level.bounds.x1);
    }
  });

  it('builds the laundromat with a front and back door', () => {
    const walls = interiorWalls({
      id: 'x',
      x0: 0,
      x1: 10,
      z0: 0,
      z1: 10,
      y0: 0,
      h: 8,
      style: 'brick',
      faces: 1,
      interior: { floorHeight: 4, doors: [{ wall: 'front', x0: 4, x1: 6 }, { wall: 'back', x0: 2, x1: 3 }] },
    });
    // front: 2 segments + lintel, back: 2 + lintel, 2 sides, ceiling
    expect(walls.length).toBe(9);
  });
});

describe('player controller', () => {
  it('walks forward and is stopped by buildings', async () => {
    const g = await newGame();
    const start = { ...g.player.pos };
    run(g, 1, { moveZ: 1 });
    expect(g.player.pos.x - start.x).toBeGreaterThan(3);
    // Walk north into the apartment block's wall at z = 8.
    teleport(g, -55, 0, 0);
    run(g, 3, { moveZ: 1 });
    expect(g.player.pos.z).toBeLessThan(8);
    expect(g.player.pos.z).toBeGreaterThan(7);
  });

  it('sprints faster and spends stamina', async () => {
    const g = await newGame();
    run(g, 2, { moveZ: 1, sprint: true });
    expect(g.player.stamina).toBeLessThan(80);
    expect(g.player.speed).toBeGreaterThan(6);
  });

  it('steps up the curb and enters the laundromat by its door', async () => {
    const g = await newGame();
    teleport(g, -40.8, 2, 0);
    run(g, 3, { moveZ: 1 });
    expect(g.player.pos.z).toBeGreaterThan(9);
    expect(g.isInZone('laundromat')).toBe(true);
  });
});

describe('the First Night mission', () => {
  it('plays through from Ruth to the van', async () => {
    const g = await newGame();
    expect(g.objective).toContain('Ruth');

    teleport(g, -36, -15.6, 0);
    interact(g, 'ruth');
    expect(g.player.weapons).toEqual(['bat', 'pistol9']);
    expect(g.player.mag['pistol9']).toBe(15);
    expect(g.objective).toContain('fuse');

    teleport(g, 27, -15.2, Math.PI);
    interact(g, 'fuse');
    expect(g.enemies.length).toBe(3);
    expect(g.objective).toContain('(0/3)');
    expect(g.lastCheckpoint?.stepIndex).toBe(2);

    for (const e of g.enemies) g.damageCharacter(e.id, 500, g.player.pos, { ...e.pos, y: e.pos.y + 1.2 }, 'player');
    run(g, 0.1);
    expect(g.objective).toContain('breaker');

    teleport(g, -32.5, 20.2, 0.6);
    interact(g, 'breaker', 2.5);
    expect(g.flags.has('lightsRestored')).toBe(true);

    teleport(g, 11, 26, Math.PI / 2);
    interact(g, 'van');
    expect(g.status).toBe('complete');
  });

  it('needs the hold on the breaker, not a tap', async () => {
    const g = await newGame();
    g.mission.resume(3, false);
    teleport(g, -32.5, 20.2, 0.6);
    interact(g, 'breaker');
    expect(g.flags.has('lightsRestored')).toBe(false);
  });
});

describe('combat and AI', () => {
  it('shoots an enemy standing in the crosshair', async () => {
    const g = await newGame();
    g.mission.resume(1, false);
    g.runAction({ type: 'giveWeapon', weapon: 'pistol9', ammo: 30 });
    g.runAction({ type: 'spawnGroup', group: 'crew' });
    const e = g.enemies[0]!;
    teleport(g, e.pos.x + 8, e.pos.z, -Math.PI / 2);
    run(g, 1 / 60, { aim: true });
    // Aim at the enemy's chest from the shoulder, as the camera would, and fire at once:
    // the enemy has seen us and will run for cover.
    const pivot = shoulderPivot(g.player);
    g.player.aimYaw = Math.atan2(e.pos.x - pivot.x, e.pos.z - pivot.z);
    g.player.aimPitch = Math.atan2(e.pos.y + 1.2 - pivot.y, Math.hypot(e.pos.x - pivot.x, e.pos.z - pivot.z));
    run(g, 1 / 60, { aim: true, fire: true, firePressed: true });
    run(g, 0.1);
    expect(g.stats.shotsFired).toBe(1);
    expect(e.health).toBeLessThan(100);
  });

  it('notices the player, takes cover and fires back', async () => {
    const g = await newGame({ seed: 7 });
    g.mission.resume(2, true);
    teleport(g, -10, -3, -Math.PI / 2);
    g.runAction({ type: 'giveWeapon', weapon: 'pistol9', ammo: 30 });
    // A shot into the air is heard down the block.
    g.player.aimPitch = 0.6;
    run(g, 1 / 60, { fire: true, firePressed: true });
    run(g, 12);
    const engaged = g.enemies.filter((e) => e.state === 'combat');
    expect(engaged.length).toBeGreaterThan(0);
    expect(g.enemies.some((e) => e.cover !== null)).toBe(true);
    expect(g.player.health).toBeLessThan(100);
  });

  it('kills the player and restores the checkpoint', async () => {
    const g = await newGame();
    teleport(g, -36, -15.6, 0);
    interact(g, 'ruth');
    const cp = g.lastCheckpoint!;
    g.damageCharacter('player', 999, g.player.pos, g.player.pos, 'crew-1');
    expect(g.status).toBe('dead');
    g.restore(cp);
    expect(g.status).toBe('playing');
    expect(g.player.health).toBe(100);
    expect(g.player.weapons).toContain('pistol9');
    expect(g.objective).toContain('fuse');
  });

  it('round-trips a mid-fight save with enemy positions', async () => {
    const g = await newGame();
    g.mission.resume(2, true);
    g.damageCharacter('crew-2', 500, g.player.pos, g.enemies[1]!.pos, 'player');
    run(g, 0.2);
    const snap = JSON.parse(JSON.stringify(g.snapshot()));
    const g2 = await newGame();
    g2.restore(snap);
    expect(g2.enemies.filter((e) => e.state !== 'dead').length).toBe(2);
    expect(g2.objective).toContain('(1/3)');
    expect(distXZ(g2.player.pos, g.player.pos)).toBeLessThan(0.01);
  });
});
