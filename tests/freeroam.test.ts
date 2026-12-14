import { describe, expect, it } from 'vitest';
import { newChapter, run } from './helpers';

describe('free roam', () => {
  it('keeps the city open after the last mission, and a save made then loads back into free roam', async () => {
    const g = await newChapter();
    // Pass the second-to-last mission, then the last.
    g.mainIndex = g.campaign.main.length - 2;
    g.complete();
    g.complete();
    expect(g.status).toBe('complete');
    g.freeRoam();
    expect(g.status).toBe('playing');
    expect(g.objectiveMarker()).toBeNull();
    run(g, 1, { moveZ: 1 });
    expect(g.status).toBe('playing');

    const snap = g.snapshot();
    expect(snap.roaming).toBe(true);
    const h = await newChapter();
    h.restore(JSON.parse(JSON.stringify(snap)));
    expect(h.roaming).toBe(true);
    expect(h.objective).toMatch(/Free roam/);
  });

  it('routes along the roads between the two districts', async () => {
    const g = await newChapter();
    const route = g.roads.route({ x: 0, z: 0 }, { x: 86, z: 320 });
    expect(route.length).toBeGreaterThan(2);
    for (const p of route) expect(g.roads.onRoad(p, 6)).toBe(true);
  });
});
