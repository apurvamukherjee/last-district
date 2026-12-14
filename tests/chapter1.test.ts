import { describe, expect, it } from 'vitest';
import { CHAPTER_1 } from '../src/content/chapter1';
import { migrateSnapshot } from '../src/save/migrate';
import type { Game } from '../src/sim/game';
import { MissionRunner } from '../src/sim/mission';
import type { Snapshot } from '../src/sim/types';
import { defeat, interact, newChapter, onSegment, run, teleport } from './helpers';

function enterZone(g: Game, zone: string, at?: { x: number; z: number }): void {
  const z = g.level.zones.find((x) => x.id === zone)!;
  const p = at ?? { x: (z.x0 + z.x1) / 2, z: (z.z0 + z.z1) / 2 };
  teleport(g, p.x, p.z);
  run(g, 0.1);
}

describe('Chapter 1', () => {
  it('has seven main missions and three side jobs, all wired to things in the district', async () => {
    const g = await newChapter();
    expect(CHAPTER_1.main.length).toBe(7);
    expect(CHAPTER_1.sides.length).toBe(3);
    const ids = new Set(g.level.interactables.map((i) => i.id));
    const zones = new Set(g.level.zones.map((z) => z.id));
    const groups = new Set(g.level.spawns.map((s) => s.group));
    for (const m of [...CHAPTER_1.main, ...CHAPTER_1.sides]) {
      if (m.giver) expect(ids.has(m.giver), `${m.id} giver`).toBe(true);
      for (const s of m.steps) {
        const c = s.complete;
        if (c.type === 'interact') expect(ids.has(c.target), `${m.id}/${s.id} target ${c.target}`).toBe(true);
        if (c.type === 'reach') expect(zones.has(c.zone), `${m.id}/${s.id} zone ${c.zone}`).toBe(true);
        if (c.type === 'defeatGroup') expect(groups.has(c.group), `${m.id}/${s.id} group ${c.group}`).toBe(true);
      }
    }
  });

  it('plays from the last bus to Tomas\'s badge', async () => {
    const g = await newChapter();
    const passed: string[] = [];
    g.events.on((e) => {
      if (e.type === 'missionPassed') passed.push(e.title);
    });
    expect(g.mission.def.id).toBe('last-bus');
    expect(g.objective).toContain('Ruth');
    expect(g.objectiveMarker()).not.toBeNull();

    // 1. Last Bus to Kettle Row
    teleport(g, -36, -15.6, 0);
    interact(g, 'ruth');
    expect(g.player.weapons).toEqual(['bat']);
    expect(g.buy('shop-market', 'bread').ok).toBe(true);
    run(g, 0.1);
    expect(g.objective).toContain('Eat');
    g.use('bread');
    run(g, 0.1);
    expect(g.mission.def.id).toBe('hals-spare');

    // 2. Hal's Spare: the pawn shop is empty, Hal is in the yard on west Kettle Row.
    expect(g.buy('shop-pawn', 'ammo9').ok).toBe(false);
    teleport(g, 25.2, -11, Math.PI);
    run(g, 0.1);
    expect(g.flags.has('halInYard')).toBe(true);
    enterZone(g, 'yard', onSegment('kettle-w', 15, -11));
    expect(g.enemies.filter((e) => e.group === 'yard').length).toBe(2);
    expect(g.player.current).toBe('bat');
    defeat(g, 'yard');
    const hal = onSegment('kettle-w', 12, -19.6);
    teleport(g, hal.x, hal.z, Math.PI);
    interact(g, 'hal-yard');
    expect(g.flags.has('halTrusts')).toBe(true);
    teleport(g, 27, -15.2, Math.PI);
    interact(g, 'fuse');
    expect(g.mission.def.id).toBe('suds-o-mat');
    expect(g.buy('shop-pawn', 'ammo9').ok).toBe(true);

    // 3. Suds-O-Mat: the pistol, the crew, the breaker and the first night's sleep.
    teleport(g, -36, -15.6, 0);
    interact(g, 'ruth');
    expect(g.player.weapons).toContain('pistol9');
    expect(g.enemies.filter((e) => e.group === 'crew').length).toBe(3);
    defeat(g, 'crew');
    teleport(g, -32.5, 20.2, 0.6);
    interact(g, 'breaker', 2.5);
    expect(g.flags.has('safehouse')).toBe(true);
    teleport(g, -40, 19.3, 0);
    expect(g.interactPrompt()?.text).toBe('Sleep on the cot');
    interact(g, 'cot');
    expect(g.clock.minute).toBeGreaterThanOrEqual(7 * 60);
    expect(g.clock.minute).toBeLessThan(8 * 60);
    expect(g.mission.def.id).toBe('generator-run');

    // 4. Generator Run
    teleport(g, -36, -15.6, 0);
    interact(g, 'ruth');
    enterZone(g, 'garage', onSegment('gaslight-s', -8, 12));
    expect(g.enemies.filter((e) => e.group === 'garage').length).toBe(3);
    defeat(g, 'garage');
    expect(g.mission.notifyInteract('fuelcan')).toBe(true);
    expect(g.itemCount('fuel_can')).toBe(1);
    expect(g.player.weapons).toContain('crowbar');
    const cash = g.player.cash;
    teleport(g, -45.2, -19.6, -Math.PI / 2);
    interact(g, 'generator', 2);
    expect(g.itemCount('fuel_can')).toBe(0);
    expect(g.player.cash).toBe(cash + 40);
    expect(g.mission.def.id).toBe('night-shift');

    // 5. Night Shift: wait for dark, then the depot's guards are on patrol, not hunting.
    teleport(g, -36, -15.6, 0);
    interact(g, 'ruth');
    expect(g.player.weapons).toContain('knife');
    expect(g.objective).toContain('21:00');
    g.sleep();
    run(g, 0.1);
    const guards = g.enemies.filter((e) => e.group === 'depot');
    expect(guards.length).toBe(3);
    expect(guards.every((e) => e.state === 'idle')).toBe(true);
    const depot = g.level.zones.find((z) => z.id === 'depot')!;
    for (const e of guards) for (const pt of e.patrol) expect(pt.x > depot.x0 && pt.x < depot.x1 && pt.z > depot.z0 && pt.z < depot.z1).toBe(true);
    enterZone(g, 'depot', onSegment('tanner-e', -2, 12));
    expect(g.mission.notifyInteract('dutyboard')).toBe(true);
    teleport(g, -40, -2);
    run(g, 0.1);
    expect(g.mission.def.id).toBe('under-kettle-row');

    // 6. Under Kettle Row
    enterZone(g, 'metro-plaza', onSegment('mercer-n', 0, 11));
    expect(g.enemies.filter((e) => e.group === 'metro').length).toBe(3);
    defeat(g, 'metro');
    expect(g.mission.notifyInteract('metrogate')).toBe(true);
    expect(g.player.weapons).toContain('shotgun');
    expect(g.mission.def.id).toBe('badge-number');

    // 7. Badge Number
    teleport(g, -36, -15.6, 0);
    interact(g, 'ruth');
    enterZone(g, 'lane', { x: -10, z: 26 });
    defeat(g, 'van-guard');
    teleport(g, 11, 26, Math.PI / 2);
    interact(g, 'van');
    expect(g.status).toBe('complete');
    expect(passed).toEqual(CHAPTER_1.main.slice(0, 6).map((m) => m.title));
  }, 30_000);

  it('offers side jobs once their flags are set, and starts one when the giver is spoken to', async () => {
    const g = await newChapter();
    expect(g.jobsOnOffer().length).toBe(0);
    g.flags.add('lightsRestored');
    expect(g.jobsOnOffer().map((d) => d.id).sort()).toEqual(['cold-supper', 'dead-air']);
    expect(g.jobOffers().length).toBe(2);

    teleport(g, -27, 24.9, 0);
    expect(g.interactPrompt()?.text).toContain('job: Dead Air');
    interact(g, 'della');
    expect(g.sides.has('dead-air')).toBe(true);
    expect(g.jobs()[0]!.objective).toContain('fuse box');
    expect(g.jobs()[0]!.marker).not.toBeNull();

    const r = g.sides.get('dead-air')!;
    for (const id of ['fusebox-kw', 'fusebox-gn', 'fusebox-hw']) expect(r.notifyInteract(id)).toBe(true);
    expect(['grid-kettle-w', 'grid-gaslight-n', 'grid-harrow-w'].every((f) => g.flags.has(f))).toBe(true);
    const cash = g.player.cash;
    r.notifyInteract('della');
    expect(g.sidesDone.has('dead-air')).toBe(true);
    expect(g.player.cash).toBe(cash + 45);
    expect(g.jobsOnOffer().map((d) => d.id)).toEqual(['cold-supper']);
  });

  it('only takes a delivery when the player carries it', async () => {
    const g = await newChapter();
    g.flags.add('lightsRestored');
    g.startJob(CHAPTER_1.sides.find((d) => d.id === 'cold-supper')!);
    const r = g.sides.get('cold-supper')!;
    const notices: string[] = [];
    g.events.on((e) => {
      if (e.type === 'notice') notices.push(e.text);
    });
    expect(r.notifyInteract('marta')).toBe(false);
    run(g, 0.05);
    expect(notices[0]).toContain('2 × Can of soup');
    g.player.items.soup = 2;
    expect(r.notifyInteract('marta')).toBe(true);
    expect(g.itemCount('soup')).toBe(0);
    expect(g.itemCount('bandage')).toBe(2);
    expect(g.sidesDone.has('cold-supper')).toBe(true);
  });

  it("runs Hal's Ledger to the revolver", async () => {
    const g = await newChapter();
    g.flags.add('halTrusts');
    g.flags.add('halHome');
    g.startJob(CHAPTER_1.sides.find((d) => d.id === 'hals-ledger')!);
    expect(g.enemies.filter((e) => e.group === 'ledger').length).toBe(3);
    enterZone(g, 'service-yard', onSegment('quay-n', 3.5, -10.5));
    defeat(g, 'ledger');
    const r = g.sides.get('hals-ledger')!;
    expect(r.notifyInteract('ledger')).toBe(true);
    expect(r.notifyInteract('hal')).toBe(true);
    expect(g.player.weapons).toContain('revolver38');
    expect(g.player.reserve['ammo38']).toBe(12);
  });

  it('will not sleep with enemies hunting nearby, and sleeps a day through to 21:00', async () => {
    const g = await newChapter();
    g.runAction({ type: 'spawnGroup', group: 'crew' });
    g.enemies[0]!.state = 'combat';
    expect(g.sleep()).toBe(false);
    g.enemies[0]!.state = 'idle';
    g.clock.skip(14 * 60);
    expect(g.clock.minute).toBeLessThan(12 * 60);
    const health = (g.player.health = 50);
    expect(g.sleep()).toBe(true);
    expect(g.clock.minute).toBe(21 * 60);
    expect(g.player.health).toBe(health + 40);
    expect(g.lastCheckpoint).not.toBeNull();
  });
});

describe('Chapter 1 saves', () => {
  it('keeps the mission, side jobs and patrols through a save and load', async () => {
    const g = await newChapter();
    g.flags.add('lightsRestored');
    g.startJob(CHAPTER_1.sides.find((d) => d.id === 'dead-air')!);
    g.sides.get('dead-air')!.notifyInteract('fusebox-kw');
    g.startJob(CHAPTER_1.sides.find((d) => d.id === 'cold-supper')!);
    g.player.items.soup = 2;
    g.sides.get('cold-supper')!.notifyInteract('marta');
    g.mainIndex = 4;
    g.mission = new MissionRunner(CHAPTER_1.main[4]!, g);
    g.mission.resume(2, true);
    expect(g.enemies.filter((e) => e.group === 'depot').length).toBe(3);
    const snap = g.snapshot();
    expect(snap.version).toBe(3);
    expect(snap.sides).toEqual({ 'dead-air': 1 });
    expect(snap.sidesDone).toEqual(['cold-supper']);

    const h = await newChapter();
    h.restore(structuredClone(snap));
    expect(h.mission.def.id).toBe('night-shift');
    expect(h.mission.stepIndex).toBe(2);
    expect(h.sides.get('dead-air')!.stepIndex).toBe(1);
    expect(h.sidesDone.has('cold-supper')).toBe(true);
    expect(h.objective).toContain('depot');
    const guards = h.enemies.filter((e) => e.group === 'depot');
    expect(guards.length).toBe(3);
    expect(guards.every((e) => e.state === 'idle')).toBe(true);
  });

  it('refuses a save from another chapter', async () => {
    const g = await newChapter();
    const snap = { ...g.snapshot(), campaignId: 'chapter-9' };
    expect(() => g.restore(snap)).toThrow();
  });

  it('carries a First Night save into Chapter 1', async () => {
    const g = await newChapter();
    const v2 = g.snapshot(true, 0);
    const { campaignId: _c, mainIndex: _m, sides: _s, sidesDone: _d, ...rest } = v2;
    const v1 = { ...rest, version: 1, missionId: 'first-night', stepIndex: 2, pendingOnStart: true, flags: ['did:ate'] };

    const migrated = migrateSnapshot(v1) as Snapshot;
    expect(migrated.version).toBe(3);
    expect(migrated.missionId).toBe('suds-o-mat');
    expect(migrated.stepIndex).toBe(1);
    expect(migrated.flags).toContain('halTrusts');

    g.restore(migrated);
    expect(g.mission.def.id).toBe('suds-o-mat');
    expect(g.objective).toContain('looting crew');
    expect(g.enemies.filter((e) => e.group === 'crew').length).toBe(3);

    expect(migrateSnapshot({ ...v1, stepIndex: 4 })?.missionId).toBe('badge-number');
    expect(migrateSnapshot({ ...v1, missionId: 'something-else' })).toBeNull();
    expect(migrateSnapshot(null)).toBeNull();
  });
});
