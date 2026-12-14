import { MissionSchema, type MissionInput } from './schemas';

const input: MissionInput = {
  id: 'first-night',
  title: 'First Night',
  briefing:
    "Port Calder, November 1994. Three nights into the blackout, your brother Tomas is missing and Kettle Row is going dark block by block. Ruth Okafor runs the covered market. Start with her.",
  steps: [
    {
      id: 'meet-ruth',
      objective: 'Find Ruth Okafor at the covered market',
      marker: { x: -36, y: 2.1, z: -14.6 },
      complete: { type: 'interact', target: 'ruth' },
      onComplete: [
        {
          type: 'dialogue',
          speaker: 'Ruth',
          lines: [
            "Eli Varga. Tomas always said you'd come back if he ever went missing.",
            "Grid's been dead three nights. Doyle's Pier Nine boys are stripping the block, and your brother's laundromat is next.",
            "Hal keeps a spare fuse behind his counter. Get the breaker running and the place is yours to sleep in.",
            "Take the bat. And this. Don't make me sorry.",
          ],
        },
        { type: 'giveWeapon', weapon: 'bat' },
        { type: 'giveWeapon', weapon: 'pistol9', ammo: 30 },
      ],
    },
    {
      id: 'get-fuse',
      objective: "Get the spare fuse from Hal's Pawn & Loan",
      checkpoint: true,
      marker: { x: 27, y: 1.6, z: -16.3 },
      complete: { type: 'interact', target: 'fuse' },
      onComplete: [
        { type: 'setFlag', flag: 'hasFuse' },
        { type: 'dialogue', speaker: 'Eli', lines: ["Fuse looks good. Hal left the register open. He left in a hurry."] },
      ],
    },
    {
      id: 'crew',
      objective: 'Drive off the looting crew',
      checkpoint: true,
      marker: { x: -32, y: 1.5, z: 5 },
      onStart: [
        { type: 'spawnGroup', group: 'crew' },
        {
          type: 'dialogue',
          speaker: 'Ruth (radio)',
          lines: ["Eli, three of Doyle's crew just kicked in the laundromat door. They're armed. Watch the alley."],
        },
      ],
      complete: { type: 'defeatGroup', group: 'crew' },
      onComplete: [{ type: 'dialogue', speaker: 'Eli', lines: ["That's the last of them."] }],
    },
    {
      id: 'breaker',
      objective: 'Restore power at the laundromat breaker',
      checkpoint: true,
      marker: { x: -31.6, y: 1.9, z: 21.4 },
      complete: { type: 'interact', target: 'breaker' },
      onComplete: [
        { type: 'setFlag', flag: 'lightsRestored' },
        {
          type: 'dialogue',
          speaker: 'Ruth (radio)',
          lines: [
            'Lights at the laundromat! First light on Kettle Row in three nights.',
            "There's a white van that's been sitting in the back lane since the outage started. Kestrel plates. Take a look.",
          ],
        },
      ],
    },
    {
      id: 'van',
      objective: 'Search the Kestrel Security van in the back lane',
      marker: { x: 12.3, y: 1.8, z: 26 },
      complete: { type: 'interact', target: 'van' },
      onComplete: [
        {
          type: 'dialogue',
          speaker: 'Eli',
          lines: ['A Calder Light & Rail work badge. T. VARGA, Fennick Substation.', 'Tomas... what were you doing in a Kestrel van?'],
        },
      ],
    },
  ],
};

export const FIRST_NIGHT = MissionSchema.parse(input);
