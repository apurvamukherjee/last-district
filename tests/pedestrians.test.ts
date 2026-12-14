import { describe, expect, it } from 'vitest';
import { distXZ } from '../src/core/math';
import { Crowd, crowdTarget } from '../src/sim/pedestrians';
import { getDistrictWorld } from '../src/sim/world';
import { newGame, run } from './helpers';

const world = getDistrictWorld();
const onSidewalk = (x: number, z: number) => world.ground.heightAt(x, z) > 0;

function filled(player = { x: -10, y: 0, z: 0 }, daylight = 1, seconds = 6): Crowd {
  const c = new Crowd(world.ground.rects, world.boxes, 5);
  for (let i = 0; i < seconds * 60; i++) c.update(1 / 60, player, { daylight, rain: 0 });
  return c;
}

describe('pedestrians', () => {
  it('fills the streets by day and thins out at night and in rain', () => {
    expect(crowdTarget({ daylight: 1, rain: 0 })).toBeGreaterThan(crowdTarget({ daylight: 0, rain: 0 }) * 2);
    expect(crowdTarget({ daylight: 1, rain: 1 })).toBeLessThan(crowdTarget({ daylight: 1, rain: 0 }));
    expect(filled().peds.length).toBe(crowdTarget({ daylight: 1, rain: 0 }));
    expect(filled(undefined, 0).peds.length).toBe(crowdTarget({ daylight: 0, rain: 0 }));
  });

  it('spawns out of the way and keeps to the sidewalks', () => {
    const player = { x: -10, y: 0, z: 0 };
    const c = new Crowd(world.ground.rects, world.boxes, 9);
    const seen = new Set<string>();
    for (let i = 0; i < 40 * 60; i++) {
      c.update(1 / 60, player, { daylight: 1, rain: 0 });
      for (const p of c.peds) {
        if (!seen.has(p.id)) {
          seen.add(p.id);
          expect(distXZ(p.pos, player)).toBeGreaterThan(30);
        }
        expect(onSidewalk(p.pos.x, p.pos.z), `${p.id} at ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}`).toBe(true);
      }
    }
    // People walk, not just stand.
    expect(c.peds.some((p) => p.speed > 0.8)).toBe(true);
  });

  it('runs from gunfire', () => {
    const c = filled();
    const near = c.peds.filter((p) => distXZ(p.pos, { x: -10, y: 0, z: 0 }) < 70);
    expect(near.length).toBeGreaterThan(0);
    c.scare({ x: -10, y: 1, z: 0 }, 70);
    const before = near.map((p) => distXZ(p.pos, { x: -10, y: 0, z: 0 }));
    for (let i = 0; i < 60; i++) c.update(1 / 60, { x: -10, y: 0, z: 0 }, { daylight: 1, rain: 0 });
    near.forEach((p, i) => {
      expect(p.state).toBe('flee');
      // A turn at the end of a block can cost a little ground, never much.
      expect(distXZ(p.pos, { x: -10, y: 0, z: 0 })).toBeGreaterThan(before[i]! - 1);
    });
    expect(near.some((p) => p.speed > 4)).toBe(true);
  });

  it('runs inside the game and scatters when the player fires', async () => {
    const g = await newGame();
    g.clock.minute = 720;
    run(g, 6);
    expect(g.crowd.peds.length).toBeGreaterThan(5);
    g.crowd.scare(g.player.pos, 200);
    run(g, 0.1);
    expect(g.crowd.peds.every((p) => p.state === 'flee')).toBe(true);
  });
});
