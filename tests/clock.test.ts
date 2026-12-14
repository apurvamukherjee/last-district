import { describe, expect, it } from 'vitest';
import { daylightAt, WorldClock } from '../src/sim/clock';
import { newGame, run } from './helpers';

describe('clock and weather', () => {
  it('is dark at night, light at noon and eases through dusk', () => {
    expect(daylightAt(2 * 60)).toBe(0);
    expect(daylightAt(12 * 60)).toBe(1);
    const dusk = daylightAt(17.75 * 60);
    expect(dusk).toBeGreaterThan(0.1);
    expect(dusk).toBeLessThan(0.9);
  });

  it('starts the story at 20:00 and runs a minute a second', async () => {
    const g = await newGame();
    expect(g.clock.label).toBe('20:00');
    run(g, 90);
    expect(g.clock.minute).toBeCloseTo(21.5 * 60, 1);
  });

  it('changes the weather over a day and keeps it between 0 and 1', () => {
    const c = new WorldClock(7);
    const kinds = new Set<string>();
    for (let i = 0; i < 1440 * 3; i++) {
      c.step(1);
      kinds.add(c.weather.kind);
      expect(c.weather.rain).toBeGreaterThanOrEqual(0);
      expect(c.weather.rain).toBeLessThanOrEqual(1);
    }
    expect(kinds.size).toBeGreaterThan(2);
    expect(c.day).toBe(3);
  });

  it('makes the player easier to see by day', async () => {
    const g = await newGame();
    const p = { x: 0, y: 0, z: 0 };
    const night = g.lightAt(p);
    g.clock.minute = 12 * 60;
    expect(g.lightAt(p)).toBeGreaterThan(night);
  });
});
