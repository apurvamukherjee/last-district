import { describe, expect, it } from 'vitest';
import { METRO_Y } from '../src/content/metro';
import { interact, newChapter, onSegment, run, teleport } from './helpers';

describe('metro', () => {
  it('takes the player down from Halvorsen Heights, through the tunnel and back up', async () => {
    const g = await newChapter();
    const top = onSegment('mercer-h2', 0, 16.4);
    teleport(g, top.x, top.z, Math.PI / 2);
    expect(g.player.interactTarget).toBe('metro-down-halvorsen');
    interact(g, 'metro-down-halvorsen');
    run(g, 1);
    // Standing on the station floor, not falling through it.
    expect(g.player.pos.y).toBeGreaterThan(METRO_Y - 0.3);
    expect(g.player.pos.y).toBeLessThan(METRO_Y + 0.5);
    expect(g.lightAt(g.player.pos)).toBeGreaterThan(0.3);
    // Kestrel's crew is down there.
    expect(g.enemies.filter((e) => e.group === 'metro-crew')).toHaveLength(3);

    // Walk south along the track bed: the tunnel is open all the way to Mercer station.
    g.player.pos = { x: 120, y: METRO_Y + 0.2, z: 300 };
    g.physics.setCharacterPosition('player', g.player.pos);
    g.player.aimYaw = Math.PI;
    run(g, 6, { moveZ: 1, sprint: true });
    expect(g.player.pos.z).toBeLessThan(270);
    expect(g.player.pos.y).toBeGreaterThan(METRO_Y - 0.3);

    // The Kettle Row exit is chained until the padlock is cut in Chapter 1.
    g.player.pos = { x: 103, y: METRO_Y + 0.2, z: 45 };
    g.physics.setCharacterPosition('player', g.player.pos);
    g.player.aimYaw = Math.PI;
    run(g, 0.3);
    expect(g.player.interactTarget).not.toBe('metro-up-kettle');
    g.flags.add('gateOpen');
    run(g, 0.1);
    expect(g.player.interactTarget).toBe('metro-up-kettle');
    interact(g, 'metro-up-kettle');
    run(g, 0.5);
    expect(g.player.pos.y).toBeGreaterThan(-0.5);
    expect(Math.hypot(g.player.pos.x - 102, g.player.pos.z - 64)).toBeLessThan(2);
  });
});
