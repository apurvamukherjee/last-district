import { mulberry32 } from '../core/math';

/** One real second is one minute in Port Calder: a full day takes 24 real minutes. */
export const GAME_MINUTES_PER_SECOND = 1;
export const START_MINUTE = 20 * 60;

export type WeatherKind = 'clear' | 'drizzle' | 'rain' | 'storm' | 'fog';

export interface WeatherState {
  kind: WeatherKind;
  /** 0..1 how hard it rains right now. */
  rain: number;
  /** 0..1 how thick the fog is right now. */
  fog: number;
}

const TARGET: Record<WeatherKind, { rain: number; fog: number }> = {
  clear: { rain: 0, fog: 0.15 },
  drizzle: { rain: 0.35, fog: 0.3 },
  rain: { rain: 0.75, fog: 0.35 },
  storm: { rain: 1, fog: 0.45 },
  fog: { rain: 0.05, fog: 1 },
};

/** Winter on the harbour: mostly wet, sometimes clearing, now and then a fog off the water. */
const NEXT: [WeatherKind, number][] = [
  ['rain', 0.32],
  ['drizzle', 0.26],
  ['storm', 0.12],
  ['fog', 0.14],
  ['clear', 0.16],
];

export interface ClockSnapshot {
  minute: number;
  day: number;
  weather: WeatherKind;
  next: number;
  seed: number;
}

/**
 * Time of day and weather. Owned by the simulation so stealth (how lit the player is) and the
 * picture agree; the renderer only reads it.
 */
export class WorldClock {
  /** Minutes since midnight. */
  minute = START_MINUTE;
  /** Days since the story began, from 0. */
  day = 0;
  weather: WeatherState = { kind: 'rain', ...TARGET.rain };
  /** Game minute (counted from day 0) when the weather next changes. */
  private next = START_MINUTE + 150;
  private seed: number;
  private rand: () => number;

  constructor(seed = 1994) {
    this.seed = seed;
    this.rand = mulberry32(seed);
  }

  get total(): number {
    return this.day * 1440 + this.minute;
  }

  step(dt: number): void {
    this.advance(dt * GAME_MINUTES_PER_SECOND, dt);
  }

  /** Moves time on, e.g. when the player sleeps; the weather settles at once. */
  skip(minutes: number): void {
    this.advance(minutes, 3600);
  }

  private advance(minutes: number, settle: number): void {
    this.minute += minutes;
    while (this.minute >= 1440) {
      this.minute -= 1440;
      this.day++;
    }
    while (this.total >= this.next) {
      this.weather.kind = this.pick();
      this.seed = (this.seed * 1103515245 + 12345) >>> 0;
      this.next += 90 + Math.floor(this.rand() * 210);
    }
    const t = TARGET[this.weather.kind];
    // Weather eases over about a minute of real time.
    const k = Math.min(1, settle / 60);
    this.weather.rain += (t.rain - this.weather.rain) * k;
    this.weather.fog += (t.fog - this.weather.fog) * k;
  }

  private pick(): WeatherKind {
    let r = this.rand();
    for (const [kind, p] of NEXT) {
      if ((r -= p) <= 0 && kind !== this.weather.kind) return kind;
    }
    return this.weather.kind === 'rain' ? 'drizzle' : 'rain';
  }

  /** 0 at night, 1 in full daylight, easing through dawn (06:00-07:30) and dusk (17:00-18:30). */
  get daylight(): number {
    return daylightAt(this.minute);
  }

  /** "21:07" */
  get label(): string {
    const h = Math.floor(this.minute / 60);
    const m = Math.floor(this.minute % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  snapshot(): ClockSnapshot {
    return { minute: this.minute, day: this.day, weather: this.weather.kind, next: this.next, seed: this.seed };
  }

  restore(s: ClockSnapshot): void {
    this.minute = s.minute;
    this.day = s.day;
    this.next = s.next;
    this.seed = s.seed;
    this.rand = mulberry32(s.seed);
    this.weather = { kind: s.weather, ...TARGET[s.weather] };
  }
}

export function daylightAt(minute: number): number {
  const ramp = (a: number, b: number, v: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));
  const s = (x: number) => x * x * (3 - 2 * x);
  if (minute < 12 * 60) return s(ramp(6 * 60, 7.5 * 60, minute));
  return s(1 - ramp(17 * 60, 18.5 * 60, minute));
}
