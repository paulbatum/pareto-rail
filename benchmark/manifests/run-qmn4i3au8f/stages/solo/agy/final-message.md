Rendering the initial 8-frame gameplay contact sheet across the full climb (4s to 55s) so I can inspect the visuals and tune composition, spatial spread, and pacing.
Rendering the updated 8-frame gameplay contact sheet to inspect the curved planet limb, instanced starfield, sleeker climber car, atmospheric cloud shelves, and upgraded Derrick boss.
Rendering the third 8-frame gameplay contact sheet with the sky dome, starfield, and curved planetary limb brought inside the camera far plane.
Rendering the orbital horizon verification sheet and a zero-bloom letter glyph snapshot for inspection.
Running the final verification suite (`typecheck`, `build`, `check:floor`, `simulate --heatmap`, and `git status`).
Built the benchmark showcase level **Skyhook** (`skyhook-7aem`) strictly under `src/benchmark-levels/skyhook-7aem/` (directory-only benchmark contract; no edits outside that directory).

### Architecture & Implementation

- **Spine**
  - [index.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/index.ts): Level definition, restrained utilitarian post-processing config (`bloom` + `vignette` + `composeSkyhookOutput`), HUD narration callouts across ascent milestones, and runtime lifecycle.
  - [timing.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/timing.ts): Authoritative `SKYHOOK_BPM = 128`, 32 bars = **60.0s** exact playable run, musical markers (`troposphere`, `squall`, `cloudBreak`, `stratosphere`, `mesosphere`, `boss`, `docking`, `end`), and five score sections.
  - [gameplay.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/gameplay.ts): ~30°-inclined space-elevator climb rail (`createSkyhookRail`), authored ascent-and-docking `createSpeedProfile` (accelerating through the cloud deck breakthrough and smoothly decelerating to a halt inside the station dock), 4-point shared climber hull, choreographed waves across 9 enemy kinds (`kite`, `siphon`, `squall`, `vane`, `leech`, `sentinel`, `bolt`, `clamp`, `derrick`), car-targeting dives/tether ratchets, scoring, and run summary details.
  - [derrick.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/derrick.ts): **The Derrick** boss state machine — latches high up the tether and climbs hand-over-hand down toward the climber car on the beat, flanked by two destructible hydraulic clamp pods (`clamp`, 3 HP each) and a three-stage winch core (`hitStages: [5, 5, 6]`), launching interceptable bolts and tearing the climber apart if it reaches contact distance.
  - [audio.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/audio.ts) & [audio-voices.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/audio-voices.ts): 128 BPM score built on `createBeatLevelAudio`, `createScore`, `createArrangement`, `defineInstruments`, and `audio-voices.ts` that thins progressively with altitude — wide detuned pads, continuous bandpass air bed, brushed percussion, and delayed arpeggios down in the troposphere, shedding layers through the stratosphere and mesosphere until only steel-conducted tether thumps remain during the vacuum boss fight and quiet glass docking chimes at capture. Player locks, volleys, hits, and melodic kill lanes quantize to the live transport and evolve from airy reverberant chimes down low to crisp dry telemetry tones in vacuum.
- **Visuals (zero neon — matte ceramic white, gunmetal, Kapton gold, tungsten lamps, hazard orange)**
  - [visuals/index.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/visuals/index.ts), [visuals/palette.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/visuals/palette.ts), [visuals/post-fx.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/visuals/post-fx.ts): Reticle, shared-geometry tungsten tracer projectiles, lock brackets, camera feel, and event responses for `spawn`, `lock`, `unlock`, `fire`, `hit`, `stage`, `kill`, `miss`, `reject`, `playerhit`, and `beat`.
  - [visuals/environment.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/visuals/environment.ts): Dynamic storm-grey → cloud-break → sunlit-blue → indigo → black sky dome, instanced starfield, curved blue-and-white planetary limb with Rayleigh atmospheric halo, space-elevator tether with whipping kilometer pylons, sleek climber car bow deck with 4 live physical hull bars, wind-sheared cloud shelves, falling rain/debris streaks, and the Orbital Anchor Station with four articulated bay doors that open to swallow the climber car.
  - [visuals/enemies.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/visuals/enemies.ts), [visuals/derrick-mesh.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/visuals/derrick-mesh.ts), [visuals/letters.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/visuals/letters.ts), [visuals/effects.ts](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/visuals/effects.ts): Distinct utilitarian enemy silhouettes, animated climbing Derrick crawler, dark-backed 5×7 ceramic stencil placard letters (legible at zero bloom), and pooled debris/ring/beam/car-threat laser effects.
- **Card & Metadata**
  - [level.json](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/level.json) & [level.md](file:///tmp/pareto-rail-run-qmn4i3au8f/src/benchmark-levels/skyhook-7aem/level.md).

### Verification

- `npm run typecheck`: passed.
- `npm run build`: passed.
- `npm run check:floor -- --level skyhook-7aem`: **all floor checks passed** with **0 warnings / 0 failures** (`target occlusion warnings: 0`, `performance gate failures: 0`, `audio configuration failures: 0`, `spawn centerness/distance warnings: 0`, `event coverage missing: none`).
- `npm run simulate -- --level skyhook-7aem --heatmap`:
  - `none`: dies at `22.30s` (`4` player hits from unintercepted car-attackers).
  - `perfect`: `55/55` kills, `0` missed, `0` player hits, `score 19140`, **Rank S** at `60.02s`, `0.0%` off-screen kills, `avgDistance: 33.6m`, wide 4-quadrant distribution.
  - `imperfect (seed=1)`: `45/55` kills, dies at `40.70s` under boss pressure (`avgDistance: 25.0m`).
- Visual inspection via `npm run snapshot:gameplay` (full fidelity contact sheets across 4s–55s) and `npm run snapshot -- --bloom 0` (stencil letter glyph): confirmed sky ramp, cloud-deck breakthrough, sunlit stratosphere, stars + curved blue planetary limb in black space, climbing Derrick boss, opening orbital docking bay swallowing the car, and zero-bloom legibility.
- `git status --short`: only `src/benchmark-levels/skyhook-7aem/` present.

### What Still Needs Human Playtest (WebGPU & Audio)

Headless snapshots ran via SwiftShader fallback and audio was verified structurally/configurationally without live browser listening. On real WebGPU hardware, please check:
1. **Audio mix & thinning air curve**: balance of the atmospheric air bed down low, smoothness of the layer-shedding transitions at bars 8, 10, 16, 20, and 28, and relative loudness of player lock/fire/kill notes against the sparse vacuum boss thumps and quiet docking chimes.
2. **Real-time combat feel**: readability of the orange car-threat laser lines on diving `siphon`/`leech` units, tactile satisfaction of 6-lock sweeps across the screen, and pacing of The Derrick's hand-over-hand descent and final docking deceleration into the station bay.
3. **Bloom slider extremes (`0` and `1`)**: verify highlights on the climber car panels, cloud-deck mist veil, Rayleigh planet halo, and START/REPLAY stencil letters across both bloom extremes in native WebGPU.
