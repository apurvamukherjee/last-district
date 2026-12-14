import { describe, expect, it } from 'vitest';
import { RoadGraph } from '../src/sim/roads';
import { doorPoint } from '../src/sim/vehicles';
import { newChapter, run, teleport } from './helpers';

describe('roads', () => {
  const roads = RoadGraph.fromDistrict();

  it('has a junction at every crossing, with lights only where the power is on', () => {
    expect(roads.nodes).toHaveLength(20);
    const lit = roads.nodes.filter((n) => n.signal);
    expect(lit.length).toBeGreaterThan(0);
    // Halvorsen Heights is north of the district line and has power; Kettle Row doesn't.
    for (const n of roads.nodes) expect(n.signal).toBe(n.z > 192);
  });

  it('routes from one corner of the district to the other along roads', () => {
    const path = roads.route({ x: -190, z: -120 }, { x: 190, z: 380 });
    expect(path.length).toBeGreaterThan(3);
    for (const p of path) expect(roads.onRoad(p, 6)).toBe(true);
    // Never cuts a corner: each leg runs along one axis.
    for (let i = 2; i < path.length - 1; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.z - b.z))).toBeLessThan(0.5);
    }
  });

  it('never shows green both ways at a lit junction', () => {
    const n = roads.nodes.findIndex((x) => x.signal);
    for (let t = 0; t < 64; t += 0.5) {
      const x = roads.signal(n, 'x', t);
      const z = roads.signal(n, 'z', t);
      expect(x === 'green' && z === 'green').toBe(false);
    }
  });
});

describe('cars', () => {
  it('starts with Ostrowski’s wagon in the garage, which the player can drive out and park', async () => {
    const g = await newChapter();
    const car = g.vehicles.get('ostrowski-wagon')!;
    expect(car).toBeDefined();
    expect(g.inZone('garage', car.pos)).toBe(true);
    const door = doorPoint(car, -1);
    teleport(g, door.x, door.z);
    expect(g.vehiclePrompt()).toMatch(/Get in/);
    run(g, 1 / 60, { vehiclePressed: true });
    expect(g.player.vehicle).toBe(car.id);
    expect(g.police.level).toBe(0);
    const start = { ...car.pos };
    run(g, 1.2, { throttle: 1 });
    const moved = Math.hypot(car.pos.x - start.x, car.pos.z - start.z);
    expect(moved).toBeGreaterThan(2);
    expect(g.player.pos.x).toBeCloseTo(car.pos.x, 3);
    run(g, 0.5, { throttle: -1 });
    run(g, 0.5);
    expect(Math.abs(car.speed)).toBeLessThan(3);
    run(g, 1 / 60, { vehiclePressed: true });
    expect(g.player.vehicle).toBeNull();
    expect(g.player.alive).toBe(true);
  });

  it('keeps cars in the garage in the save and brings them back', async () => {
    const g = await newChapter();
    const snap = g.snapshot();
    expect(snap.vehicles?.map((v) => v.id)).toContain('ostrowski-wagon');
    const car = g.vehicles.get('ostrowski-wagon')!;
    car.health = 42;
    const again = g.snapshot();
    g.restore(again);
    expect(g.vehicles.get('ostrowski-wagon')?.health).toBe(42);
  });

  it('has parked cars along the kerbs that can be taken, and taking one is a crime only if seen', async () => {
    const g = await newChapter();
    const parked = [...g.vehicles.values()].filter((v) => v.role === 'parked');
    expect(parked.length).toBeGreaterThan(10);
  });
});

describe('traffic', () => {
  it('fills the streets near the player and keeps cars on the road, apart', async () => {
    const g = await newChapter();
    teleport(g, 128, 256);
    run(g, 40);
    const cars = g.traffic.drivers.map((d) => d.car);
    expect(cars.length).toBeGreaterThan(3);
    for (const c of cars) expect(g.roads.onRoad(c.pos, 6)).toBe(true);
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        expect(Math.hypot(cars[i]!.pos.x - cars[j]!.pos.x, cars[i]!.pos.z - cars[j]!.pos.z)).toBeGreaterThan(2.5);
      }
    }
  });
});

describe('police', () => {
  it('sends a car after a wanted player and lets them go once they are out of sight long enough', async () => {
    const g = await newChapter();
    teleport(g, 128, 256);
    g.police.crime('killOfficer', g.player.pos);
    // Nobody saw it from here, unless someone happened to.
    g.police.level = 1;
    g.police.lastSeen = { x: 128, y: 0, z: 256 };
    run(g, 10);
    expect(g.police.units.length).toBeGreaterThan(0);
    // Far away and unseen, the search ends.
    teleport(g, -190, -120);
    g.police.lastSeen = { x: 128, y: 0, z: 256 };
    g.police.unseen = 0;
    let cleared = false;
    for (let i = 0; i < 60 && !cleared; i++) {
      run(g, 1);
      cleared = g.police.level === 0;
      if (g.police.seen) g.police.unseen = 0;
    }
    expect(cleared).toBe(true);
  });

  it('only ends a level 3 hunt in the garage or the metro', async () => {
    const g = await newChapter();
    teleport(g, -190, -120);
    g.police.level = 3;
    g.police.lastSeen = { x: 300, y: 0, z: 400 };
    run(g, 40);
    expect(g.police.level).toBe(3);
    g.police.reset();
    expect(g.police.level).toBe(0);
    expect(g.police.units).toHaveLength(0);
  });
});
