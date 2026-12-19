# makefun-flight-game-01

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/ysqzcy/makefun-flight-game-01/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/ysqzcy/makefun-flight-game-01/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Duskline** — the Ember Coast courier run. You fly the evening mail in a
little cream-and-ember prop plane (DK-07) over a dusk archipelago: thread
the glowing amber rings strung between harbour towns, pine ridges and a
lighthouse, chain them for combo multipliers, then bring her home to
runway 36 over the sea — gear down, flaps out, PAPI two red and two white —
for a judged landing. Three missions take you from golden hour through a
magenta crosswind canyon to a moonlit night-mail run over town lights.

Bounty: https://make.fun/bounty/best-flight-game-20261219-1200

## How to play

- **Pick a mission** on the title screen (click a card or press `1`–`3`):
  *Golden Hour Courier* (9 rings), *Canyon Post* (13 rings, gusty
  crosswind), *Night Mail* (14 rings by moonlight). Best scores are kept
  per mission.
- **Thread the amber ring.** The next gate wears a beacon pillar, a number
  flag and a bracket with its distance; the heading tape carries a target
  bug and the moving-map draws the whole course. Through the middle is a
  **CENTER** hit worth 800; anywhere inside the hoop is 500. Each ring
  raises your **combo** (up to ×5) for 26 seconds — miss a gate wide and
  the combo resets, but the ring stays open: circle back and take it.
- **Land on runway 36.** After the last ring, follow the approach rabbit
  over the water, drop the gear (`G`), add flaps (`F`), slow below ~105 kt
  and flare. Touchdowns are judged **BUTTER / SMOOTH / FIRM / HEAVY** on
  sink rate and centreline, with a bonus for the touchdown zone. Belly
  landings, overspeed arrivals and island-meets-plane endings are scored
  accordingly. Time under par and fuel remaining add to the total, and the
  debrief grades you S–D.
- **Fly the energy.** Climbing bleeds speed, diving gains it; below stall
  speed the nose drops and the airframe buffets. Wind and gusts push you
  off line, harder on later missions. Fuel burns with throttle — the tank
  is generous, not infinite.

## Controls

| Input | Action |
| --- | --- |
| `↑` / `↓` | pitch (climb / descend) |
| `←` `→` or `A` / `D` | bank |
| Mouse | steer (offset from centre = stick); wheel trims throttle |
| `W` / `S` (or `Shift` / `Ctrl`) | throttle up / down |
| `Q` / `E` | rudder |
| `Space` or `B` | air brake |
| `G` | landing gear |
| `F` | flaps (0 → 1 → 2) |
| `C` | chase / cockpit camera |
| `P` or `Esc` | pause |
| `R` | restart mission |
| `M` | mute |

## What's in the world

- A 24 × 24 km archipelago baked from seeded noise: eight islands, a
  carved north valley, snow-capped high island, harbour towns with lit
  windows, 3,000+ pines, wind turbines, a lighthouse with rotating beams,
  fishing boats with wakes, and drifting cloud banks — rendered with a
  voxel-space column raycaster (bilinear height + colour, per-pixel depth
  buffer, distance fog, sun-glitter sea) on a single canvas.
- A hand-drawn vector aircraft: banking airframe with deflecting ailerons
  and rudder, blurred three-blade prop, glass canopy and pilot, nav
  lights and strobes, exhaust flicker, wingtip contrails under load, gear
  legs and landing light, and a ground shadow that sharpens on approach.
  `C` swaps to a cockpit view with canopy frame and rear-view mirror.
- A full instrument panel: heading tape with target bug, airspeed dial
  with stall/flap arcs, attitude ball, altimeter, vertical-speed dial,
  throttle and fuel bars, gear/flap/brake annunciators, G meter, big
  SPD/ALT/AGL readouts, moving-map, pitch ladder, velocity vector, and
  STALL / PULL UP / GEAR / FUEL LOW warnings.
- Synthesized WebAudio throughout: engine and wind that follow throttle
  and airspeed, combo-pitched ring chimes, stall warner, gear clunks,
  touchdown thump and a title-screen pad. No audio files, no images, no
  libraries, no network requests — everything is drawn and sounded in code.

## Run it

Play: `node serve.ts`, then open http://localhost:8080 (any static server
works; `game/index.html` is the entry point).

Hand-in (Node 22): `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
copies `game/` and `screenshots/` to `out/` and writes `out/dossier.json`.

## Layout

- `game/index.html` — canvas shell
- `game/src/config.js` — world, palettes, mission courses
- `game/src/world.js` — archipelago heightfield/colour bake, scatter, minimap
- `game/src/flight.js` — flight model, rings, combo, judged landings
- `game/src/render.js` — voxel terrain, sky, objects, aircraft, cockpit
- `game/src/hud.js` — instruments, heading tape, moving-map, warnings
- `game/src/sound.js` — WebAudio synth (engine, wind, chimes)
- `game/src/input.js`, `game/src/random.js`, `game/src/shots.js`,
  `game/src/main.js` — keyboard/mouse, seeded RNG, screenshot staging,
  state machine and screens

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
