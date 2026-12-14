import { CARRY_LIMIT, item, LOOT_TABLES, SHOPS, type ItemDef } from '../content/items';

/** What the player carries besides weapons and loaded ammunition. */
export interface Pack {
  items: Record<string, number>;
  cash: number;
  /** Rounds by ammunition type, shared with the weapons. */
  reserve: Record<string, number>;
}

/** Hunger, thirst and bleeding (doc: Survival table). 100 means fed and watered. */
export const MAX_NEED = 100;
/** A full stomach lasts about 36 real minutes, a full drink about 24. */
export const HUNGER_RATE = MAX_NEED / (36 * 60);
export const THIRST_RATE = MAX_NEED / (24 * 60);
/** Health lost per second while starving or parched, each. */
export const NEED_DAMAGE = 0.35;
/** Health lost per second while bleeding. */
export const BLEED_RATE = 1.2;
/** A hit this hard can open a wound, more likely the harder it is. */
export const BLEED_MIN_DAMAGE = 12;
/** Game minutes before a searched spot has something in it again. */
export const LOOT_REFILL_MINUTES = 2 * 1440;

export function carriedWeight(pack: Pack): number {
  let w = 0;
  for (const [id, n] of Object.entries(pack.items)) w += item(id).weight * n;
  return w;
}

/**
 * Adds up to n of an item, as many as fit under the carry limit. Ammunition goes straight to the
 * reserve as rounds. Returns how many were taken.
 */
export function addItem(pack: Pack, id: string, n: number): number {
  const def = item(id);
  if (def.ammo) {
    pack.reserve[def.ammo.type] = (pack.reserve[def.ammo.type] ?? 0) + def.ammo.rounds * n;
    return n;
  }
  const room = Math.floor((CARRY_LIMIT - carriedWeight(pack) + 1e-9) / def.weight);
  const took = Math.max(0, Math.min(n, room));
  if (took > 0) pack.items[id] = (pack.items[id] ?? 0) + took;
  return took;
}

export function removeItem(pack: Pack, id: string, n = 1): boolean {
  const have = pack.items[id] ?? 0;
  if (have < n) return false;
  if (have === n) delete pack.items[id];
  else pack.items[id] = have - n;
  return true;
}

export interface Needs {
  health: number;
  hunger: number;
  thirst: number;
  bleeding: boolean;
}

/** Drains hunger and thirst and applies their damage and bleeding. Returns the health lost. */
export function tickNeeds(n: Needs, dt: number): number {
  n.hunger = Math.max(0, n.hunger - HUNGER_RATE * dt);
  n.thirst = Math.max(0, n.thirst - THIRST_RATE * dt);
  let loss = 0;
  if (n.hunger <= 0) loss += NEED_DAMAGE * dt;
  if (n.thirst <= 0) loss += NEED_DAMAGE * dt;
  if (n.bleeding) loss += BLEED_RATE * dt;
  loss = Math.min(n.health, loss);
  n.health -= loss;
  return loss;
}

/** Whether a hit of this size opens a wound, given a random number in 0..1. */
export function opensWound(damage: number, roll: number): boolean {
  if (damage < BLEED_MIN_DAMAGE) return false;
  return roll < Math.min(0.75, 0.2 + (damage - BLEED_MIN_DAMAGE) * 0.025);
}

export type UseResult = { ok: true; def: ItemDef } | { ok: false; reason: string };

/** Eats, drinks or applies one of an item. Healing over time is returned for the caller to run. */
export function useItem(pack: Pack, needs: Needs, id: string, maxHealth: number): UseResult & { heal?: number } {
  const def = item(id);
  if (!(pack.items[id] ?? 0)) return { ok: false, reason: 'none' };
  const useful =
    (def.food && needs.hunger < MAX_NEED - 2) ||
    (def.drink && needs.thirst < MAX_NEED - 2) ||
    (def.stopsBleed && needs.bleeding) ||
    (def.heal && needs.health < maxHealth);
  if (!useful) return { ok: false, reason: 'not needed' };
  removeItem(pack, id);
  if (def.food) needs.hunger = Math.min(MAX_NEED, Math.max(0, needs.hunger + def.food));
  if (def.drink) needs.thirst = Math.min(MAX_NEED, Math.max(0, needs.thirst + def.drink));
  if (def.stopsBleed) needs.bleeding = false;
  return { ok: true, def, heal: def.heal };
}

/**
 * Picks what to eat, drink or patch up with from one key press: a bandage when bleeding, then
 * whichever of hunger and thirst is lower, using the smallest thing that helps.
 */
export function bestToUse(pack: Pack, needs: Needs): string | null {
  const have = Object.keys(pack.items).filter((id) => (pack.items[id] ?? 0) > 0);
  if (needs.bleeding && have.includes('bandage')) return 'bandage';
  const wantFood = needs.hunger < MAX_NEED - 10;
  const wantDrink = needs.thirst < MAX_NEED - 10;
  if (!wantFood && !wantDrink) return null;
  const key: 'food' | 'drink' = wantDrink && (!wantFood || needs.thirst <= needs.hunger) ? 'drink' : 'food';
  const gap = key === 'food' ? MAX_NEED - needs.hunger : MAX_NEED - needs.thirst;
  const options = have.map(item).filter((d) => (d[key] ?? 0) > 0);
  if (!options.length) {
    const other: 'food' | 'drink' = key === 'food' ? 'drink' : 'food';
    const fallback = have.map(item).filter((d) => (d[other] ?? 0) > 0 && (other === 'food' ? wantFood : wantDrink));
    return fallback.sort((a, b) => (a[other] ?? 0) - (b[other] ?? 0))[0]?.id ?? null;
  }
  // The smallest item that fills the gap, else the biggest there is.
  options.sort((a, b) => (a[key] ?? 0) - (b[key] ?? 0));
  return (options.find((d) => (d[key] ?? 0) >= gap) ?? options[options.length - 1]!).id;
}

export interface Found {
  items: { id: string; n: number }[];
  cash: number;
}

/** Rolls a container's contents from its table. */
export function rollLoot(table: string, rand: () => number): Found {
  const t = LOOT_TABLES[table];
  if (!t) throw new Error(`Unknown loot table ${table}`);
  const found: Found = { items: [], cash: 0 };
  if (rand() < t.empty) return found;
  const rolls = t.rolls[0] + Math.floor(rand() * (t.rolls[1] - t.rolls[0] + 1));
  const total = t.entries.reduce((s, e) => s + e.weight, 0);
  for (let i = 0; i < rolls; i++) {
    let r = rand() * total;
    const e = t.entries.find((x) => (r -= x.weight) < 0) ?? t.entries[t.entries.length - 1]!;
    const n = e.min + Math.floor(rand() * (e.max - e.min + 1));
    const same = found.items.find((x) => x.id === e.item);
    if (same) same.n += n;
    else found.items.push({ id: e.item, n });
  }
  if (t.cash[1] > 0) found.cash = t.cash[0] + Math.floor(rand() * (t.cash[1] - t.cash[0] + 1));
  return found;
}

/** Shop prices: they sell at twice what they pay. */
export function buyPrice(id: string): number {
  return item(id).value * 2;
}
export function sellPrice(id: string): number {
  return item(id).value;
}

export function shopOpen(shopId: string, flags: Set<string>): boolean {
  const s = SHOPS[shopId];
  return !!s && (!s.opensWith || flags.has(s.opensWith));
}

export type TradeResult = { ok: true } | { ok: false; reason: 'closed' | 'not stocked' | 'cash' | 'weight' | 'none' };

export function buy(pack: Pack, shopId: string, flags: Set<string>, id: string): TradeResult {
  if (!shopOpen(shopId, flags)) return { ok: false, reason: 'closed' };
  if (!SHOPS[shopId]!.stock.includes(id)) return { ok: false, reason: 'not stocked' };
  const price = buyPrice(id);
  if (pack.cash < price) return { ok: false, reason: 'cash' };
  if (addItem(pack, id, 1) < 1) return { ok: false, reason: 'weight' };
  pack.cash -= price;
  return { ok: true };
}

export function sell(pack: Pack, shopId: string, flags: Set<string>, id: string): TradeResult {
  if (!shopOpen(shopId, flags)) return { ok: false, reason: 'closed' };
  if (!removeItem(pack, id)) return { ok: false, reason: 'none' };
  pack.cash += sellPrice(id);
  return { ok: true };
}
