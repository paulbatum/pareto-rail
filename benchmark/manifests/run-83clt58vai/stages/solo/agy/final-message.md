I've implemented Broadside (`broadside-1ofh`) and verified that `npm run typecheck`, `npm run build`, and `npm run check:floor` all pass with zero warnings and zero occlusion/performance/audio failures. Currently capturing an 8-frame gameplay review sheet and start-screen snapshot to visually inspect each act and refine the polish.
Re-rendering the 8-frame review sheet, start screen, and a bloom-off (`postless`) frame after bringing the magenta-and-gold nebula dome inside `camera.far`, tuning hull roughness to remove specular glare, and raising the Act VII flyover path. Waiting for the snapshots to finish so I can inspect them.
Waiting for the v3 review sheet and full-resolution start screen captures to finish with the tuned bloom threshold and high-contrast magenta-and-gold nebula.
Running the full verification gate suite (`gallery`, `typecheck`, `build`, `check:benchmark-scope`, and `check:floor`). Typecheck, build, and benchmark scope already passed; waiting for `check:floor` to finish.
Applied two targeted clearance adjustments for the belly warship keel and turnaround weavers, and re-running the final verification suite (`typecheck`, `build`, `check:benchmark-scope`, and `check:floor`). Waiting for `check:floor` to complete.
Adjusted the turnaround bomber elevation to clear the flagship stern spire and re-running the full verification suite (`typecheck`, `build`, `check:benchmark-scope`, `check:floor`, and `simulate`). Waiting for completion.
Raised both turnaround bombers so their fired bolts clear the stern command towers and re-running the complete verification suite (`typecheck`, `build`, `check:benchmark-scope`, `check:floor`, and `simulate`). Waiting for completion.
Built the **Broadside** benchmark level (`broadside-1ofh`) under [src/benchmark-levels/broadside-1ofh/](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/index.ts), with regenerated gallery card in [docs/level-gallery.md](file:///tmp/pareto-rail-run-83clt58vai/docs/level-gallery.md) and showcase images in [public/level-content/broadside-1ofh/](file:///tmp/pareto-rail-run-83clt58vai/public/level-content/broadside-1ofh/hero.png).

### Level Overview & Architecture

- **Timing & Structure ([timing.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/timing.ts))**: `128 BPM`, `32 bars` = exact **60.0 seconds** across 7 narrative sections:
  1. **Catapult Launch & Through the Gaps** (bars 0–6): Launch off your own flagship's flight deck (`UNS Aegis`), banking hard and rolling a 360° fighter corkscrew through crossfire between irregularly angled kilometer-scale cruisers.
  2. **Friendly Cruiser Broadside Flank** (bars 6–11): High-speed run down the flank of the ice-white/cyan dreadnought `UNS Horizon` while its overhead broadside guns fire cyan plasma salvos on the musical beats into an opposing enemy battleship.
  3. **Eye of the Battle** (bars 11–13): Dynamic speed & orchestral drop to near silence—trembling high strings and distant heartbeat timpani—drifting past listing wrecks as sparse scouts cut wide arcs.
  4. **Enemy Warship Belly Run** (bars 13–18): Full brass slams back in as you roar underneath the obsidian dreadnought `Oblivion`, raking 6 hull-mounted underside `turret`s while ventral swarm craft drop out.
  5. **Enemy Flagship Phase 1 — Shield Pass** (bars 18–22): Close-range flanking pass down the port hull of the obsidian flagship `Iron Sovereign`, destroying 4 two-hit `shieldGen` emitters under interceptable crimson point-defense (`pdBolt`) fire.
  6. **Turnaround & Escort Fight** (bars 22–25): The flagship's hexagonal shield shatters and escort waves (`dart`, `weaver`, `bomber`) pour in across a sweeping 180° high-G bank around its glowing molten stern engines.
  7. **Enemy Flagship Phase 2 — Trench Dive & Victory Pull-Out** (bars 25–32): Dive down `Iron Sovereign`'s open dorsal trenchwork to destroy 3 exposed `powerCore` systems (ending with a two-stage central core). Blowing the final core splits the flagship into two drifting, exploding halves, burns and scatters the enemy line, and smoothly pulls the camera out past the breaking flagship and both fleets against the nebula as the score resolves onto the D Major victory theme.

- **Gameplay & Mechanics ([gameplay.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/gameplay.ts))**:
  - Uses `createLockOnRunner`, `createSpeedProfile`, `createRailPacer`, and `src/engine/hostile-shot.ts`.
  - 7 target kinds: `dart` (swept-wing slashers), `weaver` (helical corkscrew raiders), `bomber` (two-hit torpedo craft), `turret` (belly-mounted warship guns), `pdBolt` (interceptable homing point-defense bolts), `shieldGen` (Phase 1 flagship shield emitters), and `powerCore` (Phase 2 trench power systems, central core `hitStages: [2, 2]`).
  - 4-point hull (`playerHealth: 4`), `LAUNCH` / `SORTIE` words, 6-lock "Full Broadside" volley bonus, and tactical run summary details.

- **Space-Opera Procedural Orchestra ([audio.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/audio.ts), [audio-voices.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/audio-voices.ts))**:
  - Built on `createBeatLevelAudio`, `createScore`, `defineInstruments`, `createArrangement`, and hall reverb + delay sends.
  - Synthesizes pitched timpani, military field snare, swelling/crashing cymbals, resonant low brass, heroic French horns, sustained and high-register strings, and urgent spiccato ostinatos across D minor, Phrygian imperial tension, the near-silent Eye of the Battle, and a D Major brass victory fanfare.
  - Player locks, volleys, hits, and kills are transport-quantized and pitched from live harmony, with per-section soloist kill lanes and boss destruction ducking/flourishes.

- **Visuals & Content Images ([visuals/index.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/visuals/index.ts), [visuals/ships.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/visuals/ships.ts), [visuals/environment.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/visuals/environment.ts), [visuals/enemies.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/visuals/enemies.ts), [visuals/letters.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/visuals/letters.ts), [visuals/effects.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/visuals/effects.ts), [visuals/post-fx.ts](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/visuals/post-fx.ts))**:
  - Procedural vertex-colored magenta-and-gold nebula sky dome + layered veils + starfield + directional rim lighting so every capital hull reads as a rim-lit silhouette without washing out bloom.
  - Ice-white/cyan allied fleet vs. obsidian/molten-orange/crimson enemy fleet, merged static ship hulls and instanced crossfire/dogfights/embers (peak 135 draw calls, 188 scene objects), plus bloom-zero-legible `LAUNCH`/`SORTIE` naval holo-plaques, 6-pip gunsight reticle, and lock brackets.
  - Showcase imagery installed and wired in [level.json](file:///tmp/pareto-rail-run-83clt58vai/src/benchmark-levels/broadside-1ofh/level.json): [hero.png](file:///tmp/pareto-rail-run-83clt58vai/public/level-content/broadside-1ofh/hero.png), [overview.png](file:///tmp/pareto-rail-run-83clt58vai/public/level-content/broadside-1ofh/overview.png), and [start.png](file:///tmp/pareto-rail-run-83clt58vai/public/level-content/broadside-1ofh/start.png).

### Verification Summary

- `npm run typecheck`: **PASS**
- `npm run build` (including `validate:level-catalog`): **PASS**
- `npm run check:benchmark-scope -- --level broadside-1ofh --base HEAD`: **PASS** (`benchmark scope valid (19 paths)`)
- `npm run check:floor -- --level broadside-1ofh`: **ACCEPT**
  - Duration `60.0s`, 7 spawned kinds (`bomber`, `dart`, `pdBolt`, `powerCore`, `shieldGen`, `turret`, `weaver`), `event coverage missing: none`
  - Target occlusion warnings: `0`
  - Performance gate failures: `0` (peak 135 draw calls / 500 limit, peak 188 objects / 5,000 limit, 0.86× late draw-call growth)
  - Audio configuration failures: `0`
  - Spawn centerness/distance warnings: `0`
- `npm run simulate -- --level broadside-1ofh`:
  - `none`: `0/66` kills, 4 hull hits, died at `27.30s`
  - `perfect`: `55/66` kills, Rank `A`
  - `imperfect (seed=1)`: `60/66` kills, 0 hull hits, score `53400`, Rank `S`
- Visual inspection completed via headless SwiftShader `snapshot:gameplay` across 8 timestamps, start screen, and `postless` (bloom-off) mode.

### Needs Human WebGPU Playtest

Headless Chrome in this Linux environment cannot render WebGPU natively, so final real-hardware WebGPU visuals and live Web Audio mixing need a human playthrough. First things to check in a real playtest:
1. **Nebula rim-light & bloom balance**: Verify the magenta-and-gold nebula backlights both fleets crisply with bloom on and remains legible with bloom at zero.
2. **Orchestral mix & dynamic contrast**: Confirm the brass/strings/timpani balance, the sudden drop to near-silence in the Eye of the Battle (bars 11–12), the soloist kill melodies cutting cleanly through the orchestra, and the D Major victory theme swell.
3. **Boss feel & victory pull-out**: Check Phase 1 shield-generator strafing vs. point-defense bolts, Phase 2 trench dive readability, and the smooth camera pull-out past the splitting flagship and scattering enemy line when the last power core blows.
