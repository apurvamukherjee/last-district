/**
 * Everything the player can carry. Weapons and their ammunition live in weapons.ts; ammunition
 * is listed here too so it can be found, bought and weighed.
 */
export type ItemKind = 'food' | 'drink' | 'medical' | 'ammo' | 'part' | 'valuable';

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  /** Kilograms per unit. */
  weight: number;
  /** Dollars a shop pays; shops sell at twice this. */
  value: number;
  /** Hunger restored (0..100 meter). */
  food?: number;
  /** Thirst restored (0..100 meter). */
  drink?: number;
  /** Health restored over a second or so. */
  heal?: number;
  /** Stops bleeding. */
  stopsBleed?: boolean;
  /** For ammunition: the ammo type it adds to, and rounds per unit. */
  ammo?: { type: string; rounds: number };
}

const list: ItemDef[] = [
  { id: 'beans', name: 'Can of beans', kind: 'food', weight: 0.45, value: 2, food: 34 },
  { id: 'bread', name: 'Half a loaf', kind: 'food', weight: 0.3, value: 2, food: 24 },
  { id: 'candy', name: 'Candy bar', kind: 'food', weight: 0.08, value: 1, food: 10, drink: -2 },
  { id: 'sandwich', name: "Marlowe's club sandwich", kind: 'food', weight: 0.3, value: 4, food: 45 },
  { id: 'soup', name: 'Can of soup', kind: 'food', weight: 0.4, value: 2, food: 22, drink: 12 },
  { id: 'water', name: 'Bottle of water', kind: 'drink', weight: 0.55, value: 1, drink: 42 },
  { id: 'soda', name: 'Can of soda', kind: 'drink', weight: 0.36, value: 1, drink: 26, food: 4 },
  { id: 'coffee', name: 'Thermos of coffee', kind: 'drink', weight: 0.7, value: 3, drink: 30 },
  { id: 'bandage', name: 'Bandage', kind: 'medical', weight: 0.05, value: 3, stopsBleed: true, heal: 5 },
  { id: 'painkillers', name: 'Painkillers', kind: 'medical', weight: 0.05, value: 6, heal: 18 },
  { id: 'ammo9', name: '9mm rounds', kind: 'ammo', weight: 0.12, value: 4, ammo: { type: 'ammo9', rounds: 12 } },
  { id: 'ammo38', name: '.38 rounds', kind: 'ammo', weight: 0.1, value: 5, ammo: { type: 'ammo38', rounds: 6 } },
  { id: 'shells', name: 'Shotgun shells', kind: 'ammo', weight: 0.2, value: 6, ammo: { type: 'shells', rounds: 5 } },
  { id: 'batteries', name: 'Batteries', kind: 'part', weight: 0.1, value: 2 },
  { id: 'scrap', name: 'Scrap copper', kind: 'part', weight: 0.8, value: 3 },
  { id: 'fuse', name: '30-amp fuse', kind: 'part', weight: 0.05, value: 2 },
  { id: 'spark_plug', name: 'Spark plug', kind: 'part', weight: 0.06, value: 3 },
  { id: 'fuel_can', name: 'Jerry can of gasoline', kind: 'part', weight: 5, value: 8 },
  { id: 'cigarettes', name: 'Pack of cigarettes', kind: 'valuable', weight: 0.03, value: 3 },
  { id: 'watch', name: 'Wristwatch', kind: 'valuable', weight: 0.06, value: 14 },
  { id: 'walkman', name: 'Cassette player', kind: 'valuable', weight: 0.3, value: 18 },
];

export const ITEMS: Record<string, ItemDef> = Object.fromEntries(list.map((i) => [i.id, i]));

export function item(id: string): ItemDef {
  const d = ITEMS[id];
  if (!d) throw new Error(`Unknown item ${id}`);
  return d;
}

/** How much the player can carry before they slow down. */
export const CARRY_LIMIT = 28;

/** One draw from a loot table: an item, how many, and how likely relative to the others. */
export interface LootEntry {
  item: string;
  min: number;
  max: number;
  weight: number;
}

export interface LootTable {
  /** Chance the container is empty. */
  empty: number;
  /** Number of draws. */
  rolls: [number, number];
  /** Cash found, in dollars, as [min, max]; 0 for none. */
  cash: [number, number];
  entries: LootEntry[];
}

const e = (item: string, weight: number, min = 1, max = 1): LootEntry => ({ item, min, max, weight });

export const LOOT_TABLES: Record<string, LootTable> = {
  trash: {
    empty: 0.45,
    rolls: [1, 2],
    cash: [0, 2],
    entries: [e('candy', 3), e('soda', 3), e('bread', 2), e('scrap', 3), e('batteries', 2), e('cigarettes', 1), e('bandage', 1)],
  },
  kitchen: {
    empty: 0.2,
    rolls: [1, 3],
    cash: [0, 6],
    entries: [e('beans', 4, 1, 2), e('soup', 3), e('water', 4, 1, 2), e('coffee', 1), e('bread', 2), e('candy', 2)],
  },
  medicine: {
    empty: 0.25,
    rolls: [1, 2],
    cash: [0, 0],
    entries: [e('bandage', 5, 1, 2), e('painkillers', 3), e('water', 2)],
  },
  garage: {
    empty: 0.3,
    rolls: [1, 2],
    cash: [0, 5],
    entries: [e('scrap', 4, 1, 2), e('batteries', 3), e('spark_plug', 1), e('water', 2), e('shells', 1)],
  },
  office: {
    empty: 0.3,
    rolls: [1, 2],
    cash: [2, 20],
    entries: [e('coffee', 2), e('batteries', 2), e('cigarettes', 2), e('watch', 1), e('ammo9', 1), e('ammo38', 1)],
  },
  crate: {
    empty: 0.35,
    rolls: [1, 2],
    cash: [0, 0],
    entries: [e('beans', 3, 1, 3), e('water', 3, 1, 2), e('scrap', 2), e('ammo9', 1), e('shells', 1), e('walkman', 1)],
  },
  car: {
    empty: 0.5,
    rolls: [1, 1],
    cash: [1, 12],
    entries: [e('cigarettes', 3), e('soda', 2), e('candy', 2), e('walkman', 1), e('ammo38', 1), e('bandage', 1)],
  },
};

export interface ShopDef {
  id: string;
  name: string;
  /** Items it sells. It buys anything at its value. */
  stock: string[];
  /** Flag that opens it, if it opens partway through the story. */
  opensWith?: string;
}

export const SHOPS: Record<string, ShopDef> = {
  'shop-market': { id: 'shop-market', name: 'Corner stall', stock: ['beans', 'bread', 'soup', 'water', 'soda', 'candy'] },
  'shop-diner': { id: 'shop-diner', name: "Marlowe's takeout window", stock: ['sandwich', 'coffee', 'soda', 'water'] },
  'shop-hardware': { id: 'shop-hardware', name: 'Dumont Hardware', stock: ['bandage', 'batteries', 'water', 'fuse'] },
  'shop-pawn': { id: 'shop-pawn', name: "Hal's Pawn", stock: ['ammo9', 'ammo38', 'shells', 'bandage', 'painkillers'], opensWith: 'halTrusts' },
};
