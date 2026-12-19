# Skylantern Run

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/sudah-lah/skylantern-run/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/sudah-lah/skylantern-run/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A sunset flight game over the Lantern Archipelago. Thread the glowing rings
in order, gather floating paper lanterns for fuel, mind the radio masts and
the stall — then grease her onto runway 18 before night falls.

Built for the make.fun "Make the best flight game" bounty:
https://make.fun/bounty/best-flight-game-20261219-1200

## Play

Open `game/index.html` in a desktop browser, or serve it locally:

```sh
node serve.ts        # then open http://localhost:8080
```

No build step, no network, no assets: the 3D renderer, terrain, aircraft and
every sound are procedural JavaScript and WebAudio in `game/src/`.

## Controls

| Input | Action |
|---|---|
| ← → or A/D | Bank and turn |
| ↑ / ↓ | Climb / descend |
| Mouse | Steer by offset from screen centre |
| W / S (or Shift/Ctrl) | Throttle up / down |
| P / Esc | Pause |
| R | Restart sortie |
| M | Mute |

## The sorties

1. **First Light** — 6 wide rings, calm air.
2. **Lantern Dusk** — 8 rings, a crosswind, village lamps coming on.
3. **Night Run** — 10 tight rings in the dark; follow the gold ring's light pillar.

Centre hits and fast ring-to-ring combos multiply the score. Fuel burns with
the throttle, lanterns refill it, mast strikes damage the hull, and the
landing is judged on speed, sink rate and centreline. Ranks run C to S.

## Structure

- `game/src/world.js` — island heightfield, ring course, runway, scenery
- `game/src/plane.js` — flight physics (pure, node-testable) and the aircraft model
- `game/src/render3d.js` — software 3D renderer: sky, terrain, rings, villages
- `game/src/hud.js` — lit instruments, tapes, compass, title/win/loss screens
- `game/src/input.js`, `game/src/audio.js`, `game/src/shots.js`, `game/src/main.js`
- `tools/simulate.mjs` — autopilot simulation that flies each sortie in Node
- `main.ts` — make.fun hand-in: copies `game/` + `screenshots/` to `/output`
  and writes the dossier with the vendored kit library

## Verify

```sh
node tools/simulate.mjs
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed; see `LICENSE`.
