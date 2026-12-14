# Last District

An original third-person survival story game for desktop browsers, set in the fictional harbour city of Port Calder in the winter of 1994.

Built with Three.js, TypeScript and Rapier.

## Run it on your Mac

You need Node.js 20 or newer.

```sh
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173) in Chrome or Safari, and click New game.

Other commands: `npm test` runs the simulation tests, `npm run build` makes the production build in `dist/`.

## Controls

WASD to move, mouse to look, Shift to sprint, C to crouch, Space to jump, right mouse to aim, left mouse to fire or swing, R to reload, E to use (hold for switches), 1 and 2 or Q for weapons, H for a medkit, Esc to pause, F3 for the performance overlay. A standard controller works too.

## How the code is laid out

- `src/sim` is the game itself: a fixed 60 Hz simulation that owns all state (player, enemies, mission, saves). It has no rendering code and is tested headless.
- `src/physics` wraps Rapier behind a small interface; nothing else imports Rapier.
- `src/content` holds the street block, the mission and the weapons as data.
- `src/render`, `src/audio` and `src/ui` only read the simulation and draw, play or show it.
- `src/save` keeps checkpoint and manual saves in the browser's IndexedDB.

Everything you see and hear is made in code: textures are drawn on canvases, characters are built from simple shapes and animated procedurally, and sounds are synthesised with Web Audio.
