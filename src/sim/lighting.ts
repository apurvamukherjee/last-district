import { distXZ, type Vec3 } from '../core/math';
import type { LevelDef } from '../content/schemas';

/** How lit a spot is (0 dark .. 1 lit), used by AI vision: darkness halves sight range. */
export function lightLevel(level: LevelDef, restored: boolean, pos: Vec3): number {
  let best = 0.12;
  for (const l of level.lamps) {
    const on = l.state === 'on' || l.state === 'flicker' || (l.state === 'restored' && restored);
    if (!on) continue;
    const head = { x: l.pos.x, y: 0, z: l.pos.z - l.facing * 1.6 };
    const d = distXZ(head, pos);
    if (d < 9) best = Math.max(best, (l.state === 'flicker' ? 0.6 : 1) * (1 - d / 9) + 0.25);
  }
  if (restored) {
    const ld = level.buildings.find((b) => b.id === 'laundromat');
    if (ld && pos.x > ld.x0 && pos.x < ld.x1 && pos.z > ld.z0 - 3 && pos.z < ld.z1) best = Math.max(best, 0.9);
  }
  return Math.min(1, best);
}
