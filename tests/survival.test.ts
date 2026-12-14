import { describe, expect, it } from 'vitest';
import { applyDamage, falloff, hitZoneMultiplier, tickStamina, STAMINA_REGEN_DELAY } from '../src/sim/survival';

describe('survival rules', () => {
  it('drains stamina while sprinting and waits before regenerating', () => {
    const v = { health: 100, stamina: 100, staminaDelay: 0 };
    tickStamina(v, 1, true);
    expect(v.stamina).toBeCloseTo(84);
    tickStamina(v, STAMINA_REGEN_DELAY - 0.5, false);
    expect(v.stamina).toBeCloseTo(84);
    tickStamina(v, 0.5, false);
    tickStamina(v, 1, false);
    expect(v.stamina).toBeCloseTo(100);
  });

  it('never takes more health than is left', () => {
    const v = { health: 20, stamina: 0, staminaDelay: 0 };
    expect(applyDamage(v, 50)).toBe(20);
    expect(v.health).toBe(0);
  });

  it('scores head and leg hits', () => {
    expect(hitZoneMultiplier(1.6, false)).toEqual({ mult: 2.5, head: true });
    expect(hitZoneMultiplier(0.5, false).mult).toBe(0.7);
    expect(hitZoneMultiplier(1.1, false).mult).toBe(1);
    expect(hitZoneMultiplier(1.0, true).head).toBe(true);
  });

  it('falls off damage with range', () => {
    expect(falloff(10, 25, 80, 0.5)).toBe(1);
    expect(falloff(80, 25, 80, 0.5)).toBe(0.5);
    expect(falloff(52.5, 25, 80, 0.5)).toBeCloseTo(0.75);
  });
});
