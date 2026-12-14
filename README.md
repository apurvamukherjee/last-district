<p align="center">
  <img src="docs/screenshots/title.jpg" alt="Last District title screen: a wet street at night in Port Calder" width="100%">
</p>

<h1 align="center">Last District</h1>

<p align="center">
  <b>The lights went out on Kettle Row three nights ago. Nobody says why.</b><br>
  An original third-person survival story game that runs in your browser.<br>
  Port Calder, winter 1994.
</p>

<p align="center">
  <a href="https://last-district-mauve.vercel.app/"><b>▶ Play it now</b></a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#screenshots">Screenshots</a>
  &nbsp;·&nbsp;
  <a href="#controls">Controls</a>
  &nbsp;·&nbsp;
  <a href="#run-it-yourself">Run it yourself</a>
  &nbsp;·&nbsp;
  <a href="#roadmap">Roadmap</a>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.2.0-e0a040">
  <img alt="Chapter" src="https://img.shields.io/badge/chapter-1%3A%20Brownout-7a8aa0">
  <img alt="Platform" src="https://img.shields.io/badge/platform-desktop%20browser-3c4a5c">
  <img alt="Built with" src="https://img.shields.io/badge/built%20with-Three.js%20%C2%B7%20TypeScript%20%C2%B7%20Rapier-2b2f36">
</p>

---

## About the game

Last District is set in Port Calder, a fictional American harbour city, in the cold, wet winter of 1994. A blackout has left the Kettle Row neighbourhood half dark for three nights. The people who live there are getting by on fire barrels and favours, a crew from the docks is helping itself to whatever isn't nailed down, and a private security firm called Kestrel has set up on Tanner Street.

You arrive on the last bus of the night. What starts as a favour for a woman who runs a market stall turns into getting the lights back on, one street at a time, and finding out who wanted them off.

Everything in the game is original: the city, the people, the story and the look. It is made entirely in code, with no bought assets.

## Features

- **A whole district to walk.** Kettle Row is nine city blocks of shops, alleys, yards, a covered market, a shut metro entrance and a security depot, with people on the pavements and cars parked along the kerbs.
- **Chapter 1: Brownout.** Seven story missions and three side jobs, from your first night at the market to a search of a Kestrel van in a back lane. Checkpoints save as you go, and you can save by hand from the pause menu.
- **Night, day and weather.** A full day and night cycle, with drizzle, rain, storms, clear spells and harbour fog. Sleep on a cot to pass the hours.
- **Light that matters.** Streetlamps, neon, fire barrels and paraffin lanterns light the wet streets, and the dark is cover. Stay off lit ground and you are harder to spot.
- **Survival without the busywork.** Watch your health, stamina, food and water. Eat, drink and patch yourself up from your bag, and buy what you need at the corner shops.
- **Fights that feel close.** A 9 mm pistol, a .38 revolver and a pump shotgun, plus a bat, a knife and a crowbar for when the shooting stops. Aim, block, dodge and crouch.
- **A map that shows the way.** A minimap in the corner and a full district map with your objective, the shops and any side jobs on offer.
- **Plays in a browser.** No install. Keyboard and mouse or a standard controller, built to hold 60 frames a second on a recent laptop.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/street-night.jpg" alt="Kettle Row at night in the rain"><br><sub><b>Kettle Row after dark.</b> Rain, neon and wet tarmac.</sub></td>
    <td width="50%"><img src="docs/screenshots/market-hud.jpg" alt="The covered market with a lantern and the game's HUD"><br><sub><b>The covered market.</b> Your first job, with the mission text, minimap and vitals on screen.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/kestrel.jpg" alt="The Kestrel Security depot in the rain"><br><sub><b>The Kestrel Security depot.</b> Somebody is paying for all this.</sub></td>
    <td width="50%"><img src="docs/screenshots/metro-plaza.jpg" alt="A fire barrel burning in a dark plaza by the metro"><br><sub><b>The metro plaza.</b> A fire barrel where the power used to be.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/street-day.jpg" alt="The same street on a grey winter morning"><br><sub><b>Daytime on Kettle Row.</b> Grey light, wet streets and fog down the avenue.</sub></td>
    <td width="50%"><img src="docs/screenshots/map.jpg" alt="The full map of the Kettle Row district"><br><sub><b>The district map.</b> Nine blocks, the shops and your next objective.</sub></td>
  </tr>
</table>

## Controls

| Action | Keyboard and mouse | Controller |
|---|---|---|
| Move | W A S D | Left stick |
| Look | Mouse | Right stick |
| Sprint | Shift | Left stick click |
| Crouch | C or Ctrl | B |
| Jump | Space | A |
| Aim | Right mouse | Left trigger |
| Fire or swing | Left mouse | Right trigger |
| Reload | R | Right bumper |
| Use (hold for switches) | E | X |
| Handguns, shotgun, melee | 1, 2, 3, or Q to cycle | Y |
| Block (with a melee weapon) | Right mouse | Left trigger |
| Dodge | V or Alt | Right stick click |
| Use a medkit | H | Left bumper |
| Eat, drink or bandage | G | D-pad down |
| Bag | Tab | View |
| Map | M | Touchpad |
| Pause | Esc | Start |
| Performance overlay | F3 | |

## Run it yourself

You need Node.js 20 or newer.

```sh
git clone https://github.com/apurvamukherjee/last-district.git
cd last-district
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173) in Chrome or Safari and press New game. If the screen stays black, turn on hardware acceleration in your browser's settings.

Other commands:

```sh
npm test         # simulation tests, run headless
npm run build    # production build in dist/
```

## How it is built

| Part | What it uses |
|---|---|
| Rendering | Three.js with its WebGPU renderer |
| Physics | Rapier |
| Language | TypeScript |
| Interface | Preact with signals |
| Content checks | zod |
| Saves | IndexedDB in the browser |
| Build and tests | Vite and Vitest |

How the code is laid out:

- `src/sim` is the game itself: a fixed 60 Hz simulation that owns all state (player, enemies, missions, clock, weather, survival). It has no rendering code and is tested headless.
- `src/physics` wraps Rapier behind a small interface, and nothing else imports Rapier.
- `src/content` holds the district, the streets, the missions, the items and the weapons as data, checked by schemas.
- `src/render`, `src/audio` and `src/ui` only read the simulation and draw, play or show it.
- `src/save` keeps checkpoint and manual saves in the browser and carries older saves forward.

Textures are drawn on canvases, characters are built and animated procedurally, and sounds are synthesised with Web Audio.

## Roadmap

- [x] **Phase 1: First Night.** One street block and a ten-minute mission, to prove the look and the feel.
- [x] **Phase 2: Kettle Row.** The full nine-block district and Chapter 1: Brownout. *This release.*
- [ ] **Phase 3: The metro.** Opening the shut station and the tunnels under the city.
- [ ] **Later:** more districts of Port Calder, the rest of the story and its endings, and sculpted character models.

## Status

Last District is in active development, and version 0.2.0 is the first full chapter. Saves from earlier builds carry forward into new ones.
