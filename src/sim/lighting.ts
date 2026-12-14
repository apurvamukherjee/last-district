import type { LampDef, LevelDef } from '../content/schemas';
import type { Vec3 } from '../core/math';

/** Whether a street lamp is lit, from its state and the flags that power it. */
export function lampOn(l: LampDef, flags: ReadonlySet<string>): boolean {
  return l.state === 'on' || l.state === 'flicker' || (l.state === 'restored' && flags.has(l.flag));
}

/**
 * How lit a spot is (0 dark .. 1 lit), used by AI vision: darkness halves sight range.
 * `daylight` 0..1 lifts everything during the day.
 */
export function lightLevel(level: LevelDef, flags: ReadonlySet<string>, pos: Vec3, daylight = 0): number {
  let best = 0.12 + daylight * 0.8;
  for (const l of level.lamps) {
    if (!lampOn(l, flags)) continue;
    const head = l.head ?? { x: l.pos.x, y: 0, z: l.pos.z - l.facing * 1.8 };
    const dx = head.x - pos.x;
    const dz = head.z - pos.z;
    if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
    const d = Math.hypot(dx, dz);
    const unsteady = l.state === 'flicker' && !flags.has(l.flag);
    if (d < 9) best = Math.max(best, (unsteady ? 0.6 : 1) * (1 - d / 9) + 0.25);
  }
  for (const li of level.lights) {
    if (!li.area || (li.flag && !flags.has(li.flag))) continue;
    const a = li.area;
    if (pos.x > a.x0 && pos.x < a.x1 && pos.z > a.z0 && pos.z < a.z1) best = Math.max(best, 0.9);
  }
  return Math.min(1, best);
}
