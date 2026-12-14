import { signal } from '@preact/signals';

export type Screen = 'loading' | 'menu' | 'playing' | 'paused' | 'bag' | 'map' | 'dead' | 'complete' | 'error';
export type Panel = null | 'controls' | 'settings';

export interface Settings {
  sensitivity: number;
  invertY: boolean;
  volume: number;
  difficulty: 'easy' | 'normal' | 'hard';
  quality: 'low' | 'medium' | 'high';
}

export const DIFFICULTY = { easy: 0.7, normal: 1, hard: 1.3 } as const;

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, invertY: false, volume: 0.8, difficulty: 'normal', quality: 'high' };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem('last-district:settings');
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem('last-district:settings', JSON.stringify(s));
  } catch {
    // Storage may be blocked; settings then last for this visit only.
  }
}

export interface HudState {
  health: number;
  stamina: number;
  weapon: string | null;
  weaponName: string;
  /** False for melee weapons, which show no ammo and a dot for a crosshair. */
  gun: boolean;
  blocking: boolean;
  mag: number;
  reserve: number;
  reloading: boolean;
  medkits: number;
  healing: boolean;
  /** Title of the main mission, and the side jobs under way. */
  mission: string;
  objective: string;
  jobs: { title: string; objective: string }[];
  prompt: { text: string; hold: boolean; progress: number } | null;
  /** Crosshair gap in pixels. */
  spread: number;
  aiming: boolean;
  marker: { x: number; y: number; dist: number; onScreen: boolean } | null;
  lowHealth: boolean;
  combat: boolean;
  /** "21:07" and the weather in a word. */
  clock: string;
  weather: string;
  hunger: number;
  thirst: number;
  bleeding: boolean;
  cash: number;
  /** What F does here: get in, break in, pull the driver out, get out. */
  carPrompt: string | null;
  /** The car the player drives: speed in km/h, damage 0..100, blown tyres. */
  car: { kmh: number; health: number; tyres: boolean; name: string } | null;
  /** Wanted level 0..3, and whether the police have lost sight and are searching. */
  wanted: number;
  searching: boolean;
}

export interface BagRow {
  id: string;
  name: string;
  n: number;
  /** "Food +34", "Stops bleeding" and the like. */
  detail: string;
  /** Price a shop pays, or charges in the stock list. */
  price: number;
  usable: boolean;
}

export interface BagState {
  rows: BagRow[];
  cash: number;
  weight: number;
  limit: number;
  hunger: number;
  thirst: number;
  bleeding: boolean;
  shop: { id: string; name: string; stock: BagRow[] } | null;
  message: string;
}

export interface Line {
  id: number;
  speaker: string;
  text: string;
}

export const screen = signal<Screen>('loading');
export const panel = signal<Panel>(null);
export const settings = signal<Settings>(loadSettings());
export const hud = signal<HudState | null>(null);
export const subtitles = signal<Line[]>([]);
export const toast = signal<{ id: number; text: string } | null>(null);
export const hitMarker = signal<{ id: number; head: boolean; kill: boolean } | null>(null);
export const hasSave = signal(false);
export const debugOn = signal(false);
export const debug = signal({ fps: 0, ms: 0, drawCalls: 0, triangles: 0, pos: '', backend: '' });
export const results = signal<{ time: number; accuracy: number; headshots: number; damage: number; kills: number } | null>(null);
export const errorText = signal('');
export const locked = signal(false);
export const bag = signal<BagState | null>(null);
