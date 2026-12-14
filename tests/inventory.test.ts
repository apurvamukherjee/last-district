import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/core/math';
import { CARRY_LIMIT, ITEMS, LOOT_TABLES, SHOPS } from '../src/content/items';
import {
  addItem,
  bestToUse,
  buy,
  carriedWeight,
  opensWound,
  rollLoot,
  sell,
  tickNeeds,
  type Pack,
} from '../src/sim/inventory';
import { newGame, run, teleport } from './helpers';

const pack = (items: Record<string, number> = {}, cash = 0): Pack => ({ items: { ...items }, cash, reserve: {} });

describe('items and loot tables', () => {
  it('only lists items that exist', () => {
    for (const t of Object.values(LOOT_TABLES)) for (const e of t.entries) expect(ITEMS[e.item], e.item).toBeDefined();
    for (const s of Object.values(SHOPS)) for (const id of s.stock) expect(ITEMS[id], id).toBeDefined();
  });

  it('rolls the same contents for the same seed and only from the table', () => {
    const a = rollLoot('kitchen', mulberry32(7));
    const b = rollLoot('kitchen', mulberry32(7));
    expect(a).toEqual(b);
    const allowed = new Set(LOOT_TABLES.kitchen!.entries.map((e) => e.item));
    const r = mulberry32(3);
    for (let i = 0; i < 200; i++) for (const f of rollLoot('kitchen', r).items) expect(allowed.has(f.id)).toBe(true);
  });

  it('leaves trash empty a fair share of the time', () => {
    const r = mulberry32(11);
    let empty = 0;
    for (let i = 0; i < 1000; i++) if (!rollLoot('trash', r).items.length) empty++;
    expect(empty).toBeGreaterThan(350);
    expect(empty).toBeLessThan(550);
  });
});

describe('carrying, eating and trading', () => {
  it('stops taking items at the carry limit', () => {
    const p = pack();
    const took = addItem(p, 'fuel_can', 10);
    expect(took).toBe(Math.floor(CARRY_LIMIT / 5));
    expect(carriedWeight(p)).toBeLessThanOrEqual(CARRY_LIMIT);
  });

  it('puts ammunition straight into the reserve as rounds', () => {
    const p = pack();
    addItem(p, 'shells', 2);
    expect(p.reserve.shells).toBe(10);
    expect(p.items.shells).toBeUndefined();
  });

  it('picks a bandage first when bleeding, otherwise whatever helps the lower need', () => {
    const p = pack({ bandage: 1, water: 1, beans: 1 });
    expect(bestToUse(p, { health: 80, hunger: 50, thirst: 60, bleeding: true })).toBe('bandage');
    expect(bestToUse(p, { health: 80, hunger: 50, thirst: 30, bleeding: false })).toBe('water');
    expect(bestToUse(p, { health: 80, hunger: 30, thirst: 70, bleeding: false })).toBe('beans');
    expect(bestToUse(p, { health: 80, hunger: 99, thirst: 99, bleeding: false })).toBeNull();
  });

  it('drains needs and hurts once they run out or while bleeding', () => {
    const n = { health: 100, hunger: 1, thirst: 100, bleeding: false };
    tickNeeds(n, 60);
    expect(n.hunger).toBe(0);
    expect(n.health).toBeLessThan(100);
    const b = { health: 100, hunger: 100, thirst: 100, bleeding: true };
    tickNeeds(b, 10);
    expect(b.health).toBeCloseTo(88, 0);
  });

  it('opens wounds only on heavy hits', () => {
    expect(opensWound(8, 0)).toBe(false);
    expect(opensWound(30, 0.1)).toBe(true);
    expect(opensWound(30, 0.99)).toBe(false);
  });

  it('buys at twice the price it sells for, and refuses when broke or closed', () => {
    const p = pack({}, 10);
    expect(buy(p, 'shop-market', new Set(), 'water')).toEqual({ ok: true });
    expect(p.cash).toBe(8);
    expect(sell(p, 'shop-market', new Set(), 'water')).toEqual({ ok: true });
    expect(p.cash).toBe(9);
    expect(buy(pack({}, 1), 'shop-market', new Set(), 'beans')).toEqual({ ok: false, reason: 'cash' });
    expect(buy(pack({}, 100), 'shop-pawn', new Set(), 'shells')).toEqual({ ok: false, reason: 'closed' });
    expect(buy(pack({}, 100), 'shop-pawn', new Set(['halTrusts']), 'shells')).toEqual({ ok: true });
  });
});

describe('searching in the game', () => {
  it('gives every dumpster and crate stack a spot to search, and some cars', async () => {
    const g = await newGame();
    const ids = new Set(g.level.loot.map((l) => l.id));
    for (const p of g.level.props) {
      if (p.kind === 'dumpster' || p.kind === 'crates') expect(ids.has(`loot:${p.id}`), p.id).toBe(true);
    }
    const cars = g.level.props.filter((p) => p.kind === 'sedan');
    const searchable = cars.filter((c) => ids.has(`loot:${c.id}`)).length;
    expect(searchable / cars.length).toBeGreaterThan(0.25);
    expect(searchable / cars.length).toBeLessThan(0.6);
  });

  it('searches the laundromat cupboard by holding E, and not again until it refills', async () => {
    const g = await newGame();
    teleport(g, -43.6, 19.8, Math.atan2(-1, 0.8));
    expect(g.player.interactTarget).toBe('suds-cupboard');
    expect(g.interactPrompt()?.text).toContain('back-room cupboard');
    const found: unknown[] = [];
    g.events.on((e) => e.type === 'found' && found.push(e));
    run(g, 1.4, { interact: true });
    expect(found).toHaveLength(1);
    expect(g.lootReady('suds-cupboard')).toBe(false);
    run(g, 0.5, { interact: true });
    expect(found).toHaveLength(1);
    g.clock.skip(2 * 1440);
    expect(g.lootReady('suds-cupboard')).toBe(true);
  });

  it('opens the diner window as a shop and trades through the game', async () => {
    const g = await newGame();
    teleport(g, -3, 6.4, 0);
    expect(g.player.interactKind).toBe('store');
    const shops: string[] = [];
    g.events.on((e) => e.type === 'shop' && shops.push(e.shop));
    run(g, 1 / 60, { interactPressed: true });
    expect(shops).toEqual(['shop-diner']);
    const cash = g.player.cash;
    expect(g.buy('shop-diner', 'coffee').ok).toBe(true);
    expect(g.player.cash).toBe(cash - 6);
  });

  it('eats and drinks with G, and keeps it all through a save', async () => {
    const g = await newGame();
    g.player.thirst = 20;
    run(g, 1 / 60, { usePressed: true });
    expect(g.player.thirst).toBeGreaterThan(55);
    expect(g.player.items.water).toBeUndefined();
    g.player.bleeding = true;
    g.player.items.bandage = 2;
    const snap = g.snapshot();
    const h = await newGame();
    h.restore(snap);
    expect(h.player.bleeding).toBe(true);
    expect(h.player.items.bandage).toBe(2);
    run(h, 1 / 60, { usePressed: true });
    expect(h.player.bleeding).toBe(false);
  });

  it('starts older saves with a fresh bag', async () => {
    const g = await newGame();
    const snap = g.snapshot();
    const old = { ...snap, player: { ...snap.player } };
    delete old.player.items;
    delete old.player.hunger;
    delete old.searched;
    g.restore(old);
    expect(g.player.hunger).toBeGreaterThan(50);
    expect(g.player.items.water).toBe(1);
  });
});
