/** Health and stamina rules (doc: Survival table). Pure functions so they are easy to test. */
export const MAX_HEALTH = 100;
export const MAX_STAMINA = 100;
export const STAMINA_REGEN_DELAY = 3;
export const STAMINA_REGEN_RATE = 25;
export const SPRINT_DRAIN = 16;
export const JUMP_COST = 8;
export const MEDKIT_HEAL = 40;
export const MEDKIT_TIME = 1.2;
/** Under this health the screen desaturates. */
export const LOW_HEALTH = 25;

export interface Vitals {
  health: number;
  stamina: number;
  staminaDelay: number;
}

export function spendStamina(v: Vitals, amount: number): boolean {
  if (v.stamina <= 0) return false;
  v.stamina = Math.max(0, v.stamina - amount);
  v.staminaDelay = STAMINA_REGEN_DELAY;
  return true;
}

export function tickStamina(v: Vitals, dt: number, sprinting: boolean): void {
  if (sprinting) {
    v.stamina = Math.max(0, v.stamina - SPRINT_DRAIN * dt);
    v.staminaDelay = STAMINA_REGEN_DELAY;
    return;
  }
  if (v.staminaDelay > 0) {
    v.staminaDelay = Math.max(0, v.staminaDelay - dt);
    return;
  }
  v.stamina = Math.min(MAX_STAMINA, v.stamina + STAMINA_REGEN_RATE * dt);
}

/** Applies damage and returns the damage actually taken. */
export function applyDamage(v: Vitals, amount: number): number {
  const taken = Math.min(v.health, Math.max(0, amount));
  v.health -= taken;
  return taken;
}

/** Damage multiplier by where on the body a hit landed (head x2.5, legs x0.7). */
export function hitZoneMultiplier(heightAboveFeet: number, crouching: boolean): { mult: number; head: boolean } {
  const headLine = crouching ? 0.95 : 1.48;
  const legLine = crouching ? 0.45 : 0.85;
  if (heightAboveFeet >= headLine) return { mult: 2.5, head: true };
  if (heightAboveFeet < legLine) return { mult: 0.7, head: false };
  return { mult: 1, head: false };
}

/** Linear falloff from falloffStart to range, down to falloffMin. */
export function falloff(distance: number, start: number, range: number, min: number): number {
  if (distance <= start) return 1;
  if (distance >= range) return min;
  return 1 - ((distance - start) / (range - start)) * (1 - min);
}
