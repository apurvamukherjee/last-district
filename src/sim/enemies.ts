import { angleDelta, copy, dist, distXZ, jitterDir, norm, sub, yawTo, type Vec3 } from '../core/math';
import type { z } from 'zod';
import type { SpawnSchema } from '../content/schemas';
import { weapon } from '../content/weapons';
import { Layer } from '../physics/PhysicsWorld';
import type { Game } from './game';
import { PLAYER_ID } from './game';
import type { Enemy } from './types';

const RADIUS = 0.32;
const HALF_HEIGHT = 0.55;
const GRAVITY = 22;
const RUN = 4.1;
const FLANK_RUN = 4.5;
const SIGHT = 34;
const RETREAT_HEALTH = 35;
const WALK = 1.4;
/** Seconds a melee attacker telegraphs a swing before it lands. */
export const WINDUP = 0.5;

type Spawn = z.infer<typeof SpawnSchema>;

export function createEnemy(game: Game, s: Spawn): Enemy {
  game.physics.addCharacter(s.id, s.pos, RADIUS, HALF_HEIGHT);
  const w = weapon(s.weapon);
  const facing = s.patrol.length ? yawTo(s.pos, s.patrol[0]!) : yawTo(s.pos, { x: -40, y: 0, z: 14 });
  return {
    id: s.id,
    group: s.group,
    role: s.role,
    outfit: s.outfit,
    pos: copy(s.pos),
    prevPos: copy(s.pos),
    yaw: facing,
    prevYaw: facing,
    velY: 0,
    speed: 0,
    health: 100,
    state: 'idle',
    crouching: false,
    weapon: w.id,
    mag: w.magazine,
    reloadTimer: 0,
    fireCooldown: 0,
    burstLeft: 0,
    reactTimer: 0,
    lastKnown: null,
    lastSeenAt: -99,
    seesPlayer: false,
    perceptionTimer: game.rand() * 0.15,
    cover: null,
    coverTimer: 0,
    phaseTimer: 0,
    peeking: false,
    path: [],
    thinkTimer: 0,
    retreated: false,
    hitTimer: 0,
    diedAt: 0,
    firedAt: -99,
    windup: 0,
    stagger: 0,
    patrol: s.patrol.map(copy),
    patrolIndex: 0,
    patrolWait: 0,
  };
}

export function damageEnemy(game: Game, e: Enemy, amount: number, from: Vec3, head: boolean): void {
  if (e.state === 'dead') return;
  e.health -= amount;
  e.hitTimer = 0.3;
  game.events.emit({ type: 'damage', target: e.id, amount, from, headshot: head });
  if (e.health <= 0) {
    e.health = 0;
    e.state = 'dead';
    e.diedAt = game.time;
    e.path = [];
    game.physics.removeCharacter(e.id);
    game.stats.kills++;
    game.events.emit({ type: 'death', target: e.id });
    return;
  }
  if (e.state === 'idle') becomeAlert(game, e, 0.25);
  e.lastKnown = copy(game.player.pos);
  // Getting hit while hiding means the spot is no good.
  if (!e.peeking) e.coverTimer = Math.min(e.coverTimer, 0.4);
}

function becomeAlert(game: Game, e: Enemy, react: number): void {
  e.state = 'combat';
  e.reactTimer = react + game.rand() * 0.35;
  e.lastKnown ??= copy(game.player.pos);
  game.events.emit({ type: 'alert', who: e.id });
  // Call for help.
  for (const o of game.enemies) {
    if (o !== e && o.state === 'idle' && distXZ(o.pos, e.pos) < 30) {
      o.state = 'combat';
      o.lastKnown = copy(e.lastKnown!);
      o.reactTimer = 0.8 + game.rand() * 0.6;
    }
  }
}

export function eyeHeight(e: Pick<Enemy, 'crouching'>): number {
  return e.crouching ? 1.0 : 1.58;
}

function canSeePlayer(game: Game, e: Enemy): boolean {
  const p = game.player;
  if (!p.alive) return false;
  const eye = { x: e.pos.x, y: e.pos.y + eyeHeight(e), z: e.pos.z };
  const target = { x: p.pos.x, y: p.pos.y + (p.crouching ? 0.85 : 1.3), z: p.pos.z };
  const d = dist(eye, target);
  const dark = game.lightAt(p.pos) < 0.4;
  let range = SIGHT * (dark ? 0.5 : 1) * (p.crouching ? 0.75 : 1);
  if (e.state === 'combat') range *= 1.5;
  if (d > range) return false;
  const halfCone = e.state === 'combat' ? 1.9 : 1.15;
  // Close by they notice someone behind them too, unless that someone is still or creeping.
  const heard = d < 3.5 && (e.state === 'combat' || (!p.crouching && p.speed > 2.5));
  if (!heard && Math.abs(angleDelta(e.yaw, yawTo(e.pos, p.pos))) > halfCone) return false;
  const dir = norm(sub(target, eye));
  const hit = game.physics.castRay(eye, dir, d + 0.5, { ignore: e.id });
  return !!hit && (hit.owner === PLAYER_ID || (!!p.vehicle && hit.owner === p.vehicle));
}

function move(game: Game, e: Enemy, dx: number, dz: number, speed: number, dt: number): void {
  e.velY -= GRAVITY * dt;
  const res = game.physics.moveCharacter(e.id, { x: dx * speed * dt, y: e.velY * dt, z: dz * speed * dt });
  if (res.grounded) e.velY = 0;
  e.speed = distXZ(res.position, e.pos) / dt;
  e.pos = res.position;
}

export function updateEnemy(game: Game, e: Enemy, dt: number): void {
  if (e.state === 'dead') return;
  e.hitTimer = Math.max(0, e.hitTimer - dt);
  e.fireCooldown = Math.max(0, e.fireCooldown - dt);

  e.perceptionTimer -= dt;
  if (e.perceptionTimer <= 0) {
    e.perceptionTimer = 0.15;
    e.seesPlayer = canSeePlayer(game, e);
    if (e.seesPlayer) {
      e.lastKnown = copy(game.player.pos);
      e.lastSeenAt = game.time;
      if (e.state === 'idle') becomeAlert(game, e, 0.45);
    }
  }

  if (e.state === 'idle') {
    patrol(game, e, dt);
    return;
  }
  e.stagger = Math.max(0, e.stagger - dt);
  if (weapon(e.weapon).kind === 'melee') meleeCombat(game, e, dt);
  else combat(game, e, dt);
}

/** Walks between patrol points until something alerts them. */
function patrol(game: Game, e: Enemy, dt: number): void {
  const target = e.patrol[e.patrolIndex];
  if (!target) {
    move(game, e, 0, 0, 0, dt);
    return;
  }
  if (e.patrolWait > 0) {
    e.patrolWait -= dt;
    move(game, e, 0, 0, 0, dt);
    return;
  }
  const d = distXZ(e.pos, target);
  if (d < 0.6) {
    e.patrolIndex = (e.patrolIndex + 1) % e.patrol.length;
    e.patrolWait = 1.5 + game.rand() * 2;
    move(game, e, 0, 0, 0, dt);
    return;
  }
  const dir = norm({ x: target.x - e.pos.x, y: 0, z: target.z - e.pos.z });
  move(game, e, dir.x, dir.z, WALK, dt);
  e.yaw += angleDelta(e.yaw, Math.atan2(dir.x, dir.z)) * Math.min(1, dt * 5);
}

/**
 * Melee attackers close in and swing. Each swing is wound up for WINDUP seconds first, which is
 * the player's window to block or dodge. A blocked swing leaves them off balance.
 */
function meleeCombat(game: Game, e: Enemy, dt: number): void {
  const p = game.player;
  const w = weapon(e.weapon);
  e.reactTimer -= dt;
  e.thinkTimer -= dt;
  e.crouching = false;
  e.peeking = false;
  const d = distXZ(e.pos, p.pos);
  const face = yawTo(e.pos, p.pos);
  if (e.stagger > 0) {
    e.windup = 0;
    move(game, e, 0, 0, 0, dt);
    return;
  }
  if (e.windup > 0) {
    e.windup -= dt;
    move(game, e, 0, 0, 0, dt);
    e.yaw += angleDelta(e.yaw, face) * Math.min(1, dt * 5);
    if (e.windup <= 0) {
      e.firedAt = game.time;
      e.fireCooldown = 1 / w.rate;
      // The swing lands where they are facing, so stepping round them works too.
      if (d < w.range + 0.4 && Math.abs(angleDelta(e.yaw, face)) < 0.8) game.meleeHitPlayer(e, w.damage);
    }
    return;
  }
  if (e.reactTimer > 0 || !p.alive) {
    move(game, e, 0, 0, 0, dt);
    if (e.lastKnown) e.yaw += angleDelta(e.yaw, yawTo(e.pos, e.lastKnown)) * Math.min(1, dt * 6);
    return;
  }
  if (d < w.range && e.fireCooldown <= 0) {
    e.windup = WINDUP;
    e.path = [];
    game.events.emit({ type: 'windup', who: e.id, at: copy(e.pos) });
    return;
  }
  e.yaw += angleDelta(e.yaw, face) * Math.min(1, dt * 8);
  if (d < w.range * 0.75) {
    move(game, e, 0, 0, 0, dt);
    return;
  }
  // Straight at the player when close and in sight; otherwise follow the street graph.
  if (d < 6 && e.seesPlayer) {
    e.path = [];
    const dir = norm({ x: p.pos.x - e.pos.x, y: 0, z: p.pos.z - e.pos.z });
    move(game, e, dir.x, dir.z, RUN, dt);
    return;
  }
  const goal = e.seesPlayer ? p.pos : e.lastKnown;
  if (goal && (e.thinkTimer <= 0 || !e.path.length)) {
    e.thinkTimer = 0.6;
    e.path = game.nav.route(e.pos, goal, game.physics);
  }
  const next = e.path[0];
  if (next && distXZ(next, e.pos) < 0.45) e.path.shift();
  const wp = e.path[0];
  if (!wp) {
    move(game, e, 0, 0, 0, dt);
    return;
  }
  const dir = norm({ x: wp.x - e.pos.x, y: 0, z: wp.z - e.pos.z });
  move(game, e, dir.x, dir.z, FLANK_RUN, dt);
  e.yaw += angleDelta(e.yaw, Math.atan2(dir.x, dir.z)) * Math.min(1, dt * 9);
}

function combat(game: Game, e: Enemy, dt: number): void {
  const p = game.player;
  e.reactTimer -= dt;
  e.coverTimer -= dt;
  e.thinkTimer -= dt;

  if (e.reloadTimer > 0) {
    e.reloadTimer -= dt;
    if (e.reloadTimer <= 0) e.mag = weapon(e.weapon).magazine;
  }

  if (e.health < RETREAT_HEALTH && !e.retreated) {
    e.retreated = true;
    pickCover(game, e, 'retreat');
  } else if (e.thinkTimer <= 0) {
    e.thinkTimer = 0.5;
    const atCover = !!e.cover && e.path.length === 0;
    const blind = game.time - e.lastSeenAt > 6;
    const exposed = atCover && !e.peeking && e.seesPlayer;
    if (!e.cover || e.coverTimer <= 0 || exposed) pickCover(game, e, e.role === 'flanker' ? 'flank' : 'hold');
    else if (atCover && blind) pickCover(game, e, 'advance');
  }

  // Movement.
  if (e.path.length) {
    const wp = e.path[0]!;
    if (distXZ(wp, e.pos) < 0.45) e.path.shift();
    const next = e.path[0];
    if (next) {
      const d = norm({ x: next.x - e.pos.x, y: 0, z: next.z - e.pos.z });
      e.crouching = false;
      e.peeking = false;
      move(game, e, d.x, d.z, e.role === 'flanker' ? FLANK_RUN : RUN, dt);
      const faceYaw = e.seesPlayer ? yawTo(e.pos, p.pos) : Math.atan2(d.x, d.z);
      e.yaw += angleDelta(e.yaw, faceYaw) * Math.min(1, dt * 9);
      // Anchors give covering fire on the move, badly.
      if (e.role === 'anchor' && e.seesPlayer) tryFire(game, e, 2.5);
      if (!e.path.length) e.phaseTimer = 0.6;
      return;
    }
  }

  move(game, e, 0, 0, 0, dt);
  if (e.lastKnown) e.yaw += angleDelta(e.yaw, yawTo(e.pos, e.lastKnown)) * Math.min(1, dt * 8);

  if (!e.cover) {
    // No cover to use: stand and fight, or close in until we can see.
    e.crouching = false;
    e.peeking = true;
    if (e.seesPlayer) tryFire(game, e, 0.6);
    else if (e.lastKnown && distXZ(e.pos, e.lastKnown) > 3) e.path = game.nav.route(e.pos, e.lastKnown, game.physics);
    return;
  }

  // At cover: hide, then peek and fire a burst, then hide again. Reload behind cover.
  e.phaseTimer -= dt;
  if (e.phaseTimer <= 0) {
    e.peeking = !e.peeking && e.reloadTimer <= 0;
    e.phaseTimer = e.peeking ? 1.6 + game.rand() * 1.0 : 1.1 + game.rand() * 1.2;
    if (e.peeking) e.burstLeft = 2 + Math.floor(game.rand() * 2);
  }
  e.crouching = !e.peeking;
  if (e.peeking && e.seesPlayer) tryFire(game, e, 0);
}

function tryFire(game: Game, e: Enemy, extraSpread: number): void {
  if (e.reactTimer > 0 || e.fireCooldown > 0 || e.reloadTimer > 0 || e.stagger > 0) return;
  const w = weapon(e.weapon);
  if (e.mag <= 0) {
    e.reloadTimer = w.reloadTime;
    e.peeking = false;
    e.phaseTimer = w.reloadTime;
    game.events.emit({ type: 'reload', who: e.id, weapon: w.id });
    return;
  }
  const p = game.player;
  const muzzle = { x: e.pos.x + Math.sin(e.yaw) * 0.45, y: e.pos.y + (e.crouching ? 1.0 : 1.42), z: e.pos.z + Math.cos(e.yaw) * 0.45 };
  const target = { x: p.pos.x, y: p.pos.y + (p.crouching ? 0.8 : 1.15), z: p.pos.z };
  const d = dist(muzzle, target);
  const dark = game.lightAt(p.pos) < 0.4 ? 1.4 : 0;
  const spreadDeg = (w.spreadAim + d * 0.05 + (p.speed > 3 ? 1.6 : 0) + dark + extraSpread) / game.difficulty;
  const aim = norm(sub(target, muzzle));
  e.mag--;
  e.firedAt = game.time;
  e.burstLeft--;
  e.fireCooldown = e.burstLeft > 0 ? 1 / w.rate : 0.9 + game.rand() * 0.7;
  if (e.burstLeft <= 0) e.burstLeft = 2 + Math.floor(game.rand() * 2);
  for (let i = 0; i < w.pellets; i++) {
    game.resolveShot(e.id, muzzle, jitterDir(aim, (spreadDeg * Math.PI) / 180, game.rand), w.id, i > 0);
  }
}

type CoverMode = 'hold' | 'flank' | 'advance' | 'retreat';

function pickCover(game: Game, e: Enemy, mode: CoverMode): void {
  const target = e.lastKnown ?? game.player.pos;
  const head = { x: target.x, y: target.y + 1.5, z: target.z };
  const myDist = distXZ(e.pos, target);
  const allies = game.enemies.filter((o) => o !== e && o.state === 'combat');
  const claimed = allies.map((o) => o.cover).filter((c): c is Vec3 => !!c);
  const centroid = allies.length
    ? {
        x: allies.reduce((s, o) => s + o.pos.x, 0) / allies.length,
        y: 0,
        z: allies.reduce((s, o) => s + o.pos.z, 0) / allies.length,
      }
    : null;

  const candidates = game.cover
    .map((c) => ({ c, travel: distXZ(c.pos, e.pos) }))
    .filter(({ travel }) => travel < 30)
    .sort((a, b) => a.travel - b.travel)
    .slice(0, 28);

  let best: { pos: Vec3; score: number } | null = null;
  for (const { c, travel } of candidates) {
    if (claimed.some((k) => distXZ(k, c.pos) < 1.6)) continue;
    if (e.cover && mode !== 'retreat' && distXZ(e.cover, c.pos) < 0.5 && mode !== 'hold') continue;
    const dT = distXZ(c.pos, target);
    if (mode === 'retreat') {
      if (dT < myDist + 3 || dT > 32) continue;
    } else if (mode === 'advance') {
      if (dT < 4 || dT > Math.max(6, myDist - 3)) continue;
    } else if (dT < 6 || dT > 24) continue;

    // Protected: something solid between the crouched spot and the target.
    const low = { x: c.pos.x, y: c.pos.y + 0.8, z: c.pos.z };
    const toTarget = norm(sub(head, low));
    const block = game.physics.castRay(low, toTarget, 2.6, { layers: Layer.World });
    if (!block) continue;
    // Can shoot from it when standing.
    const high = { x: c.pos.x, y: c.pos.y + 1.5, z: c.pos.z };
    const dHigh = dist(high, head);
    const peekBlock = game.physics.castRay(high, norm(sub(head, high)), dHigh - 0.6, { layers: Layer.World });

    let score = -0.3 * travel - 0.25 * Math.abs(dT - 13) + (peekBlock ? 0 : 4);
    if (mode === 'retreat') score += 0.25 * dT;
    if (mode === 'flank' && centroid) {
      const a1 = Math.atan2(c.pos.x - target.x, c.pos.z - target.z);
      const a2 = Math.atan2(centroid.x - target.x, centroid.z - target.z);
      score += 7 * (Math.abs(angleDelta(a1, a2)) / Math.PI);
    }
    if (!best || score > best.score) best = { pos: c.pos, score };
  }

  if (!best) {
    e.cover = null;
    e.coverTimer = 3;
    return;
  }
  e.cover = copy(best.pos);
  e.path = game.nav.route(e.pos, best.pos, game.physics);
  e.coverTimer = mode === 'retreat' ? 12 : 7 + game.rand() * 4;
}
