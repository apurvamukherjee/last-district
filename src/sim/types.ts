import type { ClockSnapshot } from './clock';
import type { Vec3 } from '../core/math';

/** What E acts on: a mission or job step, a job offer, a bed, a loot spot or a shop counter. */
export type InteractKind = 'mission' | 'job' | 'giver' | 'sleep' | 'loot' | 'store' | 'travel';

/** What the player wants to do this step, read from keyboard, mouse or gamepad. */
export interface Actions {
  /** Strafe (-1 left .. 1 right) and forward (-1 back .. 1 forward). */
  moveX: number;
  moveZ: number;
  sprint: boolean;
  crouchPressed: boolean;
  jumpPressed: boolean;
  fire: boolean;
  firePressed: boolean;
  aim: boolean;
  reloadPressed: boolean;
  interact: boolean;
  interactPressed: boolean;
  slot1Pressed: boolean;
  slot2Pressed: boolean;
  slot3Pressed: boolean;
  /** Quick sidestep that slips a melee swing. */
  dodgePressed: boolean;
  swapPressed: boolean;
  healPressed: boolean;
  /** Eat, drink or bandage, whichever is needed most. */
  usePressed: boolean;
  /** Get in or out of a car. */
  vehiclePressed: boolean;
  /** Driving: -1 brake or reverse .. 1 accelerate. */
  throttle: number;
  handbrake: boolean;
  horn: boolean;
}

export const NO_ACTIONS: Actions = {
  moveX: 0,
  moveZ: 0,
  sprint: false,
  crouchPressed: false,
  jumpPressed: false,
  fire: false,
  firePressed: false,
  aim: false,
  reloadPressed: false,
  interact: false,
  interactPressed: false,
  slot1Pressed: false,
  slot2Pressed: false,
  slot3Pressed: false,
  dodgePressed: false,
  swapPressed: false,
  healPressed: false,
  usePressed: false,
  vehiclePressed: false,
  throttle: 0,
  handbrake: false,
  horn: false,
};

export interface PlayerState {
  pos: Vec3;
  prevPos: Vec3;
  velX: number;
  velZ: number;
  velY: number;
  /** Body facing. */
  yaw: number;
  prevYaw: number;
  /** Camera aim, set from input every frame. */
  aimYaw: number;
  aimPitch: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
  aiming: boolean;
  /** Horizontal speed, for animation. */
  speed: number;
  health: number;
  stamina: number;
  /** Seconds before stamina starts to come back. */
  staminaDelay: number;
  alive: boolean;
  weapons: string[];
  current: string | null;
  mag: Record<string, number>;
  reserve: Record<string, number>;
  medkits: number;
  healLeft: number;
  /** Carried items by id, and dollars. */
  items: Record<string, number>;
  cash: number;
  /** 100 is fed and watered, 0 is starving or parched. */
  hunger: number;
  thirst: number;
  bleeding: boolean;
  fireCooldown: number;
  reloadTimer: number;
  /** Extra spread in degrees from recent shots. */
  bloom: number;
  /** Seconds since the last shot or swing, so the body keeps facing the aim. */
  sinceAttack: number;
  swingTimer: number;
  swingHitDone: boolean;
  /** Holding a melee weapon up to take a hit (aim button with a melee weapon). */
  blocking: boolean;
  /** Seconds left in a dodge, and its direction. */
  dodgeTimer: number;
  dodgeX: number;
  dodgeZ: number;
  interactTarget: string | null;
  /** What the target is: a mission step, a spot to search, or a shop counter. */
  interactKind: InteractKind | null;
  holdProgress: number;
  stepDistance: number;
  /** Recoil the camera should apply this frame (degrees), consumed by input. */
  recoilPitch: number;
  recoilYaw: number;
  /** The car being driven, if any. */
  vehicle: string | null;
}

export type EnemyMode = 'idle' | 'combat' | 'dead';

export interface Enemy {
  id: string;
  group: string;
  role: 'anchor' | 'flanker';
  outfit: string;
  pos: Vec3;
  prevPos: Vec3;
  yaw: number;
  prevYaw: number;
  velY: number;
  speed: number;
  health: number;
  state: EnemyMode;
  crouching: boolean;
  weapon: string;
  mag: number;
  reloadTimer: number;
  fireCooldown: number;
  burstLeft: number;
  /** Delay between noticing the player and the first shot. */
  reactTimer: number;
  lastKnown: Vec3 | null;
  lastSeenAt: number;
  seesPlayer: boolean;
  perceptionTimer: number;
  cover: Vec3 | null;
  coverTimer: number;
  phaseTimer: number;
  peeking: boolean;
  path: Vec3[];
  thinkTimer: number;
  retreated: boolean;
  hitTimer: number;
  diedAt: number;
  /** Set for one step when firing, for muzzle flash; for melee, when the swing lands. */
  firedAt: number;
  /** Melee: seconds left winding up a swing, the player's cue to block or dodge. */
  windup: number;
  /** Knocked off balance by a blocked swing or a hard hit. */
  stagger: number;
  patrol: Vec3[];
  patrolIndex: number;
  /** Seconds to stand at a patrol point. */
  patrolWait: number;
}

export interface Stats {
  shotsFired: number;
  shotsHit: number;
  headshots: number;
  damageTaken: number;
  kills: number;
}

/** A car left in the safe-house garage. */
export interface SavedVehicle {
  id: string;
  model: string;
  livery: string;
  color: string;
  pos: Vec3;
  yaw: number;
  health: number;
}

export interface Snapshot {
  version: 3;
  savedAt: number;
  /** The chapter, and which of its main missions is being played. */
  campaignId: string;
  mainIndex: number;
  missionId: string;
  /** Saved after the chapter ended, in free roam. */
  roaming?: boolean;
  stepIndex: number;
  /** Side jobs under way (job id to step) and the ones finished. */
  sides: Record<string, number>;
  sidesDone: string[];
  /** True for a checkpoint taken before the step's start actions ran; they run again on load. */
  pendingOnStart: boolean;
  flags: string[];
  time: number;
  /** Time of day and weather; missing in saves from the one-block prototype. */
  clock?: ClockSnapshot;
  taken: string[];
  /** Game minute each loot spot was last searched; missing in older saves. */
  searched?: Record<string, number>;
  stats: Stats;
  player: {
    pos: Vec3;
    yaw: number;
    health: number;
    stamina: number;
    weapons: string[];
    current: string | null;
    mag: Record<string, number>;
    reserve: Record<string, number>;
    medkits: number;
    /** Survival state; missing in saves from the one-block prototype. */
    items?: Record<string, number>;
    cash?: number;
    hunger?: number;
    thirst?: number;
    bleeding?: boolean;
  };
  /** `alerted` false for someone still on patrol; missing in older saves, which kept only fights. */
  enemies: { id: string; pos: Vec3; health: number; alerted?: boolean }[];
  /** Cars kept in the safe-house garage; missing before cars, when the garage held its own. */
  vehicles?: SavedVehicle[];
}

export type GameStatus = 'playing' | 'dead' | 'complete';
