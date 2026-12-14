import { MissionSchema, type MissionDef, type MissionInput } from './schemas';

/** A chapter: main missions played in order, and side jobs offered once their flags are set. */
export interface CampaignDef {
  id: string;
  title: string;
  main: MissionDef[];
  sides: MissionDef[];
}

const say = (speaker: string, ...lines: string[]) => ({ type: 'dialogue' as const, speaker, lines });
const flag = (f: string) => ({ type: 'setFlag' as const, flag: f });

const main: MissionInput[] = [
  {
    id: 'last-bus',
    title: 'Last Bus to Kettle Row',
    briefing:
      'Port Calder, November 1994. Three nights into the blackout, Eli Varga steps off the last bus into Kettle Row. His brother Tomas stopped answering the phone a week ago. Ruth Okafor runs the covered market and knows everyone. Start with her.',
    steps: [
      {
        id: 'find-ruth',
        objective: 'Find Ruth Okafor at the covered market',
        complete: { type: 'interact', target: 'ruth' },
        onStart: [say('Eli', 'Kettle Row. Darker than I remember.', 'Tomas said the market stays open no matter what. Ruth will know where he is.')],
        onComplete: [
          say(
            'Ruth',
            "Eli Varga. You've got your brother's chin. He said you'd turn up if he ever went quiet.",
            "He hasn't been home in six days. Neither has his work van.",
            "The grid's dead and Doyle's Pier Nine boys think the block is theirs. Take the bat. Nobody here walks around empty-handed now.",
            "And eat something. You look like the bus ate you.",
          ),
          { type: 'giveWeapon', weapon: 'bat' },
        ],
      },
      {
        id: 'buy-food',
        objective: 'Buy food or water at the market stall (E at the counter)',
        complete: { type: 'flag', flag: 'did:bought' },
      },
      {
        id: 'eat',
        objective: 'Eat or drink something (G uses what you need most)',
        complete: { type: 'flag', flag: 'did:ate' },
        onComplete: [
          say(
            'Ruth',
            "Better. Watch those two bars by your clock: food and water. Let them run dry and you'll start losing blood you can't spare.",
            "Tomas kept his laundromat as a bolt-hole, the Suds-O-Mat across the street. The breaker's blown. Hal at the pawn shop has a spare fuse.",
          ),
        ],
      },
    ],
  },
  {
    id: 'hals-spare',
    title: "Hal's Spare",
    briefing: "Hal Brennan keeps a spare 30-amp fuse behind his counter. Get it, and the laundromat's lights come back on.",
    steps: [
      {
        id: 'to-pawn',
        objective: "Go to Hal's Pawn & Loan",
        checkpoint: true,
        complete: { type: 'reach', zone: 'pawn' },
        onComplete: [
          say('Eli', "Door's been jemmied. Register's empty. No Hal.", 'Boot prints in the mud, heading west. Two sets, and drag marks.'),
          flag('halInYard'),
        ],
      },
      {
        id: 'to-yard',
        objective: 'Follow the tracks to the yard on west Kettle Row',
        complete: { type: 'reach', zone: 'yard' },
      },
      {
        id: 'yard-fight',
        objective: 'Get Hal away from the Pier Nine crew',
        checkpoint: true,
        onStart: [
          { type: 'spawnGroup', group: 'yard' },
          say('Pier Nine', "Look who's come to watch.", 'Walk away, friend. This is a payment plan.'),
          say('Tip', 'Hold right mouse to guard with the bat. Press V to sidestep a swing just before it lands.'),
        ],
        complete: { type: 'defeatGroup', group: 'yard' },
      },
      {
        id: 'talk-hal',
        objective: 'Talk to Hal',
        complete: { type: 'interact', target: 'hal-yard' },
        onComplete: [
          say(
            'Hal',
            "Varga's brother? Thank God for the family resemblance.",
            "Doyle wants rent on my own shop. Said the lights stay off until the block pays.",
            "The fuse is behind my counter, take it. And my door's open to you now. Pawn prices, but fair ones.",
          ),
          flag('halTrusts'),
          flag('halHome'),
        ],
      },
      {
        id: 'take-fuse',
        objective: "Take the spare fuse from behind Hal's counter",
        checkpoint: true,
        complete: { type: 'interact', target: 'fuse' },
        onComplete: [flag('hasFuse'), say('Eli', 'Thirty amps. That should do it.')],
      },
    ],
  },
  {
    id: 'suds-o-mat',
    title: 'Suds-O-Mat',
    briefing: "Tomas's laundromat is dark and the crew knows it. Ruth has something for you before you go in.",
    steps: [
      {
        id: 'ruth-pistol',
        objective: 'Go back to Ruth',
        checkpoint: true,
        complete: { type: 'interact', target: 'ruth' },
        onComplete: [
          say(
            'Ruth',
            "You got the fuse? Good. Then take this too. It was my husband's.",
            "Right mouse to aim, left to fire, R to reload. Short bursts, and only when you mean it. Bullets cost more than bread now.",
          ),
          { type: 'giveWeapon', weapon: 'pistol9', ammo: 30 },
        ],
      },
      {
        id: 'crew',
        objective: 'Drive the looting crew out of the laundromat',
        checkpoint: true,
        onStart: [
          { type: 'spawnGroup', group: 'crew' },
          say('Ruth (radio)', "Eli, three of Doyle's lot just kicked in the laundromat door. They're armed. Watch the alley."),
        ],
        complete: { type: 'defeatGroup', group: 'crew' },
      },
      {
        id: 'breaker',
        objective: "Restore the laundromat's breaker",
        complete: { type: 'interact', target: 'breaker' },
        onComplete: [
          flag('lightsRestored'),
          flag('safehouse'),
          say(
            'Ruth (radio)',
            'I can see the sign from here. Blue as a gas flame.',
            "That's your place now. There's a cot in the back room. Sleep, and the night passes safe.",
          ),
        ],
      },
      {
        id: 'sleep',
        objective: 'Sleep on the cot in the back room',
        complete: { type: 'flag', flag: 'did:slept' },
        onComplete: [say('Eli', "Tomas's handwriting on the wall calendar. Thursday, circled. 'K. van 7.'", 'Kestrel. The security firm.')],
      },
    ],
  },
  {
    id: 'generator-run',
    title: 'Generator Run',
    briefing: "The market's freezers are spoiling and Ruth's generator is dry. Ostrowski's garage on Gaslight Avenue had fuel when the lights went.",
    steps: [
      {
        id: 'ruth-generator',
        objective: 'See Ruth about the market generator',
        checkpoint: true,
        complete: { type: 'interact', target: 'ruth' },
        onComplete: [
          say(
            'Ruth',
            "Two hundred dollars of chicken going bad in those freezers.",
            "Ostrowski's garage, south on Gaslight Avenue. He kept a jerry can for the tow truck. Doyle's boys found the garage first, so be ready.",
          ),
        ],
      },
      {
        id: 'to-garage',
        objective: 'Go to Ostrowski Auto on Gaslight Avenue',
        complete: { type: 'reach', zone: 'garage' },
      },
      {
        id: 'garage-fight',
        objective: 'Clear the garage',
        checkpoint: true,
        onStart: [{ type: 'spawnGroup', group: 'garage' }],
        complete: { type: 'defeatGroup', group: 'garage' },
      },
      {
        id: 'take-fuel',
        objective: 'Take the jerry can from the workbench',
        complete: { type: 'interact', target: 'fuelcan' },
        onComplete: [
          flag('tookFuel'),
          { type: 'giveItem', item: 'fuel_can' },
          { type: 'giveWeapon', weapon: 'crowbar' },
          say('Eli', "Full can. And Ostrowski's crowbar. He won't miss it tonight."),
        ],
      },
      {
        id: 'fuel-generator',
        objective: 'Bring the fuel to the market generator',
        checkpoint: true,
        complete: { type: 'interact', target: 'generator', needs: { item: 'fuel_can' } },
        onComplete: [
          { type: 'takeItem', item: 'fuel_can' },
          { type: 'giveCash', amount: 40 },
          flag('marketPower'),
          say('Ruth', 'Listen to that. Ugliest noise in the world.', "Here, forty dollars. Don't argue, it's the chicken's money."),
        ],
      },
    ],
  },
  {
    id: 'night-shift',
    title: 'Night Shift',
    briefing: "Tomas wrote 'K. van 7' on his calendar. Kestrel Security runs its vans out of a fenced depot on Tanner Street, and their duty board lists who drives what.",
    steps: [
      {
        id: 'ruth-kestrel',
        objective: 'Ask Ruth about Kestrel Security',
        checkpoint: true,
        complete: { type: 'interact', target: 'ruth' },
        onComplete: [
          say(
            'Ruth',
            "Kestrel. White vans, blue jackets. The city hired them to guard the substations when the strikes started.",
            "Tomas did night jobs for them. Cable work, he said. Paid cash.",
            "Their depot's on Tanner Street. Floodlit, guarded. Go after dark, keep low (C), and stay out of the light.",
            'Take my folding knife. It makes less noise than that pistol.',
          ),
          { type: 'giveWeapon', weapon: 'knife' },
        ],
      },
      {
        id: 'wait-dark',
        objective: 'Wait until after 21:00 (sleeping on the cot passes the day)',
        complete: { type: 'time', from: 1260, to: 300 },
      },
      {
        id: 'to-depot',
        objective: 'Get into the Kestrel depot on Tanner Street',
        checkpoint: true,
        onStart: [{ type: 'spawnGroup', group: 'depot' }],
        complete: { type: 'reach', zone: 'depot' },
      },
      {
        id: 'duty-board',
        objective: 'Read the duty board outside the depot office',
        complete: { type: 'interact', target: 'dutyboard' },
        onComplete: [
          flag('sawDutyBoard'),
          say(
            'Eli',
            "Van 7: T. Varga, cable crew. Signed out Thursday, 22:00. Never signed back in.",
            "Destination column says 'Mercer stn.' The metro's been shut since the blackout.",
          ),
        ],
      },
      {
        id: 'get-out',
        objective: 'Get back to Kettle Row',
        complete: { type: 'reach', zone: 'kettle-row' },
      },
    ],
  },
  {
    id: 'under-kettle-row',
    title: 'Under Kettle Row',
    briefing: 'Van 7 was signed out to Mercer station. The Kettle Row metro entrance on Mercer Avenue has been chained since the grid went down.',
    steps: [
      {
        id: 'to-metro',
        objective: 'Check the metro entrance on Mercer Avenue',
        checkpoint: true,
        complete: { type: 'reach', zone: 'metro-plaza' },
      },
      {
        id: 'metro-fight',
        objective: 'Fight off the crew at the metro gate',
        checkpoint: true,
        onStart: [{ type: 'spawnGroup', group: 'metro' }, say('Pier Nine', "It's the laundromat guy. Doyle said if he shows, he doesn't leave.")],
        complete: { type: 'defeatGroup', group: 'metro' },
      },
      {
        id: 'cut-padlock',
        objective: 'Cut the padlock on the metro gate',
        complete: { type: 'interact', target: 'metrogate' },
        onComplete: [
          { type: 'giveWeapon', weapon: 'shotgun', ammo: 10 },
          flag('gateOpen'),
          say(
            'Eli',
            'New cable, running down the stairs into the dark. Not transit cable. Kestrel tags on every coil.',
            "And a shotgun someone left on the steps. Whatever's down there, they're guarding it.",
            "Not tonight. First I find that van.",
          ),
        ],
      },
    ],
  },
  {
    id: 'badge-number',
    title: 'Badge Number',
    briefing: 'Ruth has heard where van 7 ended up.',
    steps: [
      {
        id: 'ruth-van',
        objective: 'Tell Ruth what you found',
        checkpoint: true,
        complete: { type: 'interact', target: 'ruth' },
        onComplete: [
          say(
            'Ruth',
            "Metro cable. Kestrel. God help us.",
            "Della on the radio says a white van's been parked in the lane behind Rewind Video since Thursday. Two men in blue jackets sleep in it in shifts.",
          ),
        ],
      },
      {
        id: 'to-lane',
        objective: 'Find the Kestrel van in the back lane',
        checkpoint: true,
        onStart: [{ type: 'spawnGroup', group: 'van-guard' }],
        complete: { type: 'reach', zone: 'lane' },
      },
      {
        id: 'van-guards',
        objective: "Deal with the van's guards",
        complete: { type: 'defeatGroup', group: 'van-guard' },
      },
      {
        id: 'search-van',
        objective: 'Search the van',
        complete: { type: 'interact', target: 'van' },
        onComplete: [
          say(
            'Eli',
            "Number 7 on the tailgate.",
            "Tomas's work badge, under the seat. Lanyard's been cut.",
            "Kestrel Security, Badge 0417. Cable crew. Clearance: Mercer substation, tunnels.",
            "You went underground, Tomas. So I'm going down after you.",
          ),
        ],
      },
    ],
  },
];

const sides: MissionInput[] = [
  {
    id: 'cold-supper',
    title: 'Cold Supper',
    briefing: "Sister Marta runs the soup kitchen at St. Brendan's Hall on Tanner Street. The pantry is down to salt.",
    giver: 'marta',
    requires: ['lightsRestored'],
    offer: {
      speaker: 'Sister Marta',
      lines: [
        "Forty people came to the hall tonight and I fed thirty.",
        "Two cans of soup and nobody goes to bed hungry. The market sells them, or the city's cupboards still hide a few.",
      ],
    },
    steps: [
      {
        id: 'soup',
        objective: 'Bring Sister Marta 2 cans of soup',
        complete: { type: 'interact', target: 'marta', needs: { item: 'soup', n: 2 } },
        onComplete: [
          { type: 'takeItem', item: 'soup', n: 2 },
          { type: 'giveCash', amount: 30 },
          { type: 'giveItem', item: 'bandage', n: 2 },
          say('Sister Marta', "Bless you. Take this from the collection box, and these bandages. You look like you'll need them."),
        ],
      },
    ],
  },
  {
    id: 'dead-air',
    title: 'Dead Air',
    briefing: "Della Price broadcasts pirate radio from the lane behind Rewind Video. She wants three streets' lights back on.",
    giver: 'della',
    requires: ['lightsRestored'],
    offer: {
      speaker: 'Della',
      lines: [
        "You're the one who lit up the Suds-O-Mat. Half my listeners can't see their own front door.",
        "Three fuse boxes are dead: west Kettle Row, north Gaslight Avenue, west Harrow Street. Fix them and I'll tell the whole block who did it.",
      ],
    },
    steps: [
      {
        id: 'box-kw',
        objective: 'Fix the fuse box on west Kettle Row',
        complete: { type: 'interact', target: 'fusebox-kw' },
        onComplete: [flag('grid-kettle-w')],
      },
      {
        id: 'box-gn',
        objective: 'Fix the fuse box on north Gaslight Avenue',
        complete: { type: 'interact', target: 'fusebox-gn' },
        onComplete: [flag('grid-gaslight-n')],
      },
      {
        id: 'box-hw',
        objective: 'Fix the fuse box on west Harrow Street',
        complete: { type: 'interact', target: 'fusebox-hw' },
        onComplete: [flag('grid-harrow-w')],
      },
      {
        id: 'tell-della',
        objective: 'Tell Della the lights are on',
        complete: { type: 'interact', target: 'della' },
        onComplete: [
          { type: 'giveCash', amount: 45 },
          { type: 'giveItem', item: 'batteries', n: 2 },
          say('Della', "This is Kettle Row Free Radio, and the lights are on, people. Say thank you to the laundromat man.", 'Here. Batteries are worth more than cash this week.'),
        ],
      },
    ],
  },
  {
    id: 'hals-ledger',
    title: "Hal's Ledger",
    briefing: "Pier Nine took Hal's loan ledger. Every debt on the block is written in it.",
    giver: 'hal',
    requires: ['halTrusts'],
    offer: {
      speaker: 'Hal',
      lines: [
        "Doyle's boys took my ledger. Every loan on Kettle Row is in it, names and addresses.",
        "They meet in the service yard behind the gate on Quay Avenue. Bring it back and I'll make it worth your while.",
      ],
    },
    steps: [
      {
        id: 'to-yard',
        objective: 'Find the Pier Nine yard on Quay Avenue',
        onStart: [{ type: 'spawnGroup', group: 'ledger' }],
        complete: { type: 'reach', zone: 'service-yard' },
      },
      {
        id: 'clear',
        objective: 'Deal with the Pier Nine crew',
        complete: { type: 'defeatGroup', group: 'ledger' },
      },
      {
        id: 'take-ledger',
        objective: "Take Hal's ledger",
        complete: { type: 'interact', target: 'ledger' },
        onComplete: [flag('hasLedger')],
      },
      {
        id: 'return',
        objective: 'Bring the ledger back to Hal',
        complete: { type: 'interact', target: 'hal' },
        onComplete: [
          { type: 'giveWeapon', weapon: 'revolver38', ammo: 12 },
          { type: 'giveCash', amount: 25 },
          say('Hal', "Not a page missing. You're a rare thing, Varga.", "That revolver's been in my case since '78. It's yours. Ammo's at the counter, at cost."),
        ],
      },
    ],
  },
];

export const CHAPTER_1: CampaignDef = {
  id: 'chapter-1',
  title: 'Chapter 1: Brownout',
  main: main.map((m) => MissionSchema.parse(m)),
  sides: sides.map((m) => MissionSchema.parse(m)),
};

/** Wraps one mission as a campaign of its own, for tests and the prototype mission. */
export function singleMission(def: MissionDef): CampaignDef {
  return { id: def.id, title: def.title, main: [def], sides: [] };
}
