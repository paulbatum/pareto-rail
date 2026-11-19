# Tinker Ball

A warm, sunlit craftsman's worktable transformed by changing scale: roll from a cat's-eye marble among buttons and paperclips into a melon-sized Katamari of spools, rulers, paint pots, and jars, shattering dark glue monsters so every rescued supply scatters onto the tabletop and visibly sticks to your tumbling surface.

## Visual language
Honeyed procedural oak planks under a towering brass-and-enamel desk lamp, carved tabletop scratches acting as lane roads, a teal self-healing cutting mat, glossy pitch-black adhesive enemy cores rimmed in coral-amber, vibrant matte-and-gloss craft supplies (4-hole buttons, pins, glass beads, paperclips, thread spools, pink-blue erasers, paint pots, wooden blocks, #2 pencils, inch rulers, clothespins, corrugated cardboard, and mason jars), tactile painted craft-tile START/REPLAY blocks, and a visible foreground rolling ball whose uneven crust records every enemy dismantled.

## Musical language
128 BPM (32 bars = 60.0s), bright eccentric workshop pop across five acts in D major / Lydian lift / B minor boss funk: bell-like glockenspiel/marimba mallets, clipped reed-organ stabs, bouncy octave-jumping synth bass, triple-flam handclaps, and tiny workshop percussion (ruler woodblocks and sewing-pin ticks). Player actions quantize to the live transport and sing from per-section melodic kill lanes, plus chord-harmonized pickup plinks whenever the ball rolls over rescued pieces.

## Mechanical signature
A 60-second scale-shifting run with a 4-point hull, five distinct glue-monster kinds (`beetle`, `walker`, `bird`, `crawler`, `tower`) plus interceptable sticky glue globs (`glob`), deliberate debris-field arcing where the ball and camera carve through every fresh pile of shattered supplies, and the Central Glue Spill boss — three orbiting outer adhesive cores (`spill-core`) guarding an armored `spill-heart` before a final roll straight through the center onto a spotless patch of table.

## What to read
- `src/benchmark-levels/tinker-ball-m8c8/index.ts`
- `src/benchmark-levels/tinker-ball-m8c8/timing.ts`
- `src/benchmark-levels/tinker-ball-m8c8/gameplay.ts`
- `src/benchmark-levels/tinker-ball-m8c8/audio.ts`
- `src/benchmark-levels/tinker-ball-m8c8/visuals/index.ts`
- `src/benchmark-levels/tinker-ball-m8c8/visuals/tinker-ball.ts`
- `src/benchmark-levels/tinker-ball-m8c8/visuals/enemies.ts`
- `src/benchmark-levels/tinker-ball-m8c8/visuals/environment.ts`

## What to study here
Tinker Ball demonstrates how to weave a persistent foreground protagonist (a physically rolling, growing ball with local-space surface sticking and debris-field steering) into the shared `createLockOnRunner` rail contract without touching engine code or triggering target occlusion.

## Status & notes
Inspection markers: `marble` (bar 0), `tennis` (bar 8), `melon` (bar 16), `bossEntrance` (bar 22), `heartExpose` (bar 26:2), `spotlessCoast` (bar 30).
