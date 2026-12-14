import { WeaponSchema, type WeaponDef } from './schemas';

const raw = [
  {
    id: 'pistol9',
    name: '9 mm pistol',
    kind: 'gun',
    damage: 34,
    rate: 4.5,
    range: 80,
    falloffStart: 25,
    falloffMin: 0.55,
    magazine: 15,
    reloadTime: 1.6,
    spreadHip: 2.6,
    spreadAim: 0.6,
    spreadMoving: 1.6,
    bloomPerShot: 1.1,
    bloomRecovery: 6,
    recoilPitch: 1.8,
    recoilYaw: 0.6,
    staminaCost: 0,
    ammoType: 'ammo9',
  },
  {
    id: 'bat',
    name: 'Baseball bat',
    kind: 'melee',
    damage: 45,
    rate: 1.4,
    range: 1.9,
    falloffStart: 0,
    falloffMin: 1,
    magazine: 0,
    reloadTime: 0,
    spreadHip: 0,
    spreadAim: 0,
    spreadMoving: 0,
    bloomPerShot: 0,
    bloomRecovery: 0,
    recoilPitch: 0,
    recoilYaw: 0,
    staminaCost: 15,
    ammoType: null,
  },
  {
    id: 'revolver_npc',
    name: '.38 revolver',
    kind: 'gun',
    damage: 11,
    rate: 2.2,
    range: 60,
    falloffStart: 18,
    falloffMin: 0.5,
    magazine: 6,
    reloadTime: 2.4,
    spreadHip: 3.2,
    spreadAim: 3.2,
    spreadMoving: 2,
    bloomPerShot: 0.8,
    bloomRecovery: 4,
    recoilPitch: 0,
    recoilYaw: 0,
    staminaCost: 0,
    ammoType: null,
  },
] as const;

export const WEAPONS: Record<string, WeaponDef> = Object.fromEntries(
  raw.map((w) => {
    const def = WeaponSchema.parse(w);
    return [def.id, def];
  }),
);

export function weapon(id: string): WeaponDef {
  const w = WEAPONS[id];
  if (!w) throw new Error(`Unknown weapon ${id}`);
  return w;
}
