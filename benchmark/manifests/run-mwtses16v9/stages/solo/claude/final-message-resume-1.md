Broadside is built at `src/benchmark-levels/broadside-r484/` and passes every gate: `typecheck`, `build`, `check:benchmark-scope` (against `HEAD`), and `check:floor` (ACCEPT — zero occlusion, perf, audio-config, or spread warnings). Nothing is committed; the working tree holds the level directory, its three gallery images under `public/level-content/broadside-r484/`, and the regenerated `docs/level-gallery.md`.

I could not run WebGPU here (WSL2), so everything visual was checked through the SwiftShader/WebGL snapshot fallback, and nobody has heard the score.

## What the run is
- **Length:** 38 bars at 152 BPM, exactly 60 seconds.
- **Arc:** catapult launch on the bar-1 downbeat, the gaps with two corkscrews, the friendly flank with its batteries firing on every bar line and half bar, the carrier's belly, the eye at the 30-second mark, then the flagship in two passes with a bar-36 deadline.
- **Boss:**
  - Four three-hit shield generators on the first pass; each one left standing films a power core with an extra layer.
  - Each core is a one-hit shell over a two-hit heart, so the killing blow is a full six-lock volley.
- **Endings:** a win flash-cuts to a letterboxed pull-out over both fleets while the flagship breaks in three; a miss shows the same shot with the shield snapping back and the enemy line holding.
- **Score:** through-composed synthesised orchestra, one chord per bar. In the eye, each kill plays the next note of the hero theme. The victory theme always cadences on the last two bars, however early the kill lands.

## One design decision you should know about
The engine's homing shots cannot catch a target that paces the camera much above ~30 units/s. I rescaled the sortie so true airspeed stays low and hulls sit a few units off the canopy; the two fast stretches (flank, trench) are flown as overtakes. The speed is meant to read from proximity and beat-spaced ribs and lamps rather than distance covered — a human needs to judge whether it does.

I also widen the camera's near/far range while the level is mounted (restored on dispose), because the final pull-out frames the battle from over a kilometre back.

## What I verified
- **Simulation:**
  - The perfect bot kills 90 of 91, takes no hull damage, and destroys the flagship at about 53.8 s.
  - The imperfect bot kills 66 of 91 and still ranks A with the flagship destroyed.
  - The no-fire bot dies at 29.5 s.
  - All 88 engagement-window contracts pass.
- **Audio:** the trace is structurally correct. I also played the score in real time in headless Chrome with synthetic gameplay events: no console errors, peak 0.85 at half volume, and the eye measures near-silent against the sections around it.
- **Visuals:** snapshots of every section, both endings, the start screen, and bloom-off frames; enemies, letters and reticle stayed readable without bloom.

## What needs human eyes and ears first
- The orchestral mix, especially the soloist's trumpet and bells against the written brass.
- Whether the flank's cannon hits land with the batteries firing overhead.
- Whether the flash cut into the pull-out reads as a cut rather than a glitch.
- The wing cannons in the lower corners (a late addition): they anchor the banks and corkscrews but take up frame.

`?debugFinale=win` in a dev build previews the victory pull-out and score without flying the fight.