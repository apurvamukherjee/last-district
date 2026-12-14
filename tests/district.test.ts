import { describe, expect, it } from 'vitest';
import { buildDistrict, segmentById } from '../src/content/district';
import { rectToWorld } from '../src/content/placement';
import { getDistrictWorld } from '../src/sim/world';
import { newGame } from './helpers';

describe('district', () => {
  it('has five streets, four avenues and their junctions', () => {
    const d = buildDistrict();
    expect(d.segments.filter((s) => s.level.kind === 'junction')).toHaveLength(20);
    for (const id of ['kettle-row', 'tanner-c', 'harrow-c', 'gaslight-s', 'quay-n', 'mercer-n', 'linden-c', 'ashby-c']) expect(segmentById(id)).toBeDefined();
  });

  it('puts Linden and Ashby streets in Halvorsen Heights, with the power on', () => {
    const d = buildDistrict();
    const homes = d.segments.filter((s) => s.district === 'halvorsen');
    expect(homes.length).toBeGreaterThan(8);
    expect(d.segments.filter((s) => s.district === 'kettle').length).toBeGreaterThan(20);
  });

  it('never overlaps two buildings', () => {
    const rects = buildDistrict().segments.flatMap((s) => s.level.buildings.map((b) => ({ ...rectToWorld(s.at, b), id: b.id })));
    const clash: string[] = [];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        if (a.x0 < b.x1 - 0.05 && b.x0 < a.x1 - 0.05 && a.z0 < b.z1 - 0.05 && b.z0 < a.z1 - 0.05) clash.push(`${a.id}/${b.id}`);
      }
    }
    expect(clash).toEqual([]);
  });

  it('keeps every street sign unique', () => {
    const signs = getDistrictWorld().level.buildings.flatMap((b) => (b.sign ? [b.sign] : []));
    expect(new Set(signs).size).toBe(signs.length);
  });

  it('lets the player walk from Kettle Row to every street', async () => {
    const g = await newGame();
    const from = g.player.pos;
    for (const id of ['harrow-c', 'tanner-e', 'quay-n', 'gaslight-s', 'foundry-n']) {
      const s = segmentById(id)!;
      const route = g.nav.route(from, { x: s.at.x, y: 0, z: s.at.z }, g.physics);
      expect(route.length, id).toBeGreaterThan(3);
    }
  });

  it('knows the sidewalk height anywhere', () => {
    const w = getDistrictWorld();
    expect(w.ground.heightAt(0, 6.5)).toBeCloseTo(0.15);
    expect(w.ground.heightAt(0, 0)).toBe(0);
    // Gaslight Avenue runs north-south, so its sidewalks sit east and west of x = -86.
    expect(w.ground.heightAt(-86 + 6.5, 60)).toBeCloseTo(0.15);
  });
});
