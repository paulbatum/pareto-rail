# Strandline

A sixty-second underwater flight through the glowing trailing tentacles of a colossal jellyfish to free it from a violet parasite infestation. You bank between sunlit bioluminescent strands, swing wide into clear open water where the translucent bell fills the view like a green moon, dive back up into the crown to strip three webbing-fed broods from the parent organism, and pull far back as the whole cleaned animal drifts serenely on.

## Visual language
Clear blue-green sunlit water shading into deep pelagic blue, overhead caustic light shafts, and a single unified 3D jellyfish organism whose scalloped dome, radial canal ribs, golden-jade inner gonads, frilled oral arms, and forty-six beaded trailing tentacles brighten from muted teal to radiant green-gold as parasites are cleared. Sickly violet and toxic magenta belong exclusively to the infestation — strand clingers, articulated whip-worm lashers, two-hit brood-sacs, interceptable sting spores, winged broodlings, and the three-tier webbed parent organism dug into the crown. Procedural pearl-and-ring glyphs, a six-pip nautilus-iris reticle, and gold-aqua darts stay crisp with bloom disabled.

## Musical language
96 BPM across 24 bars (60.0s exact) in pelagic D Dorian and F Lydian, resolving into serene Dmaj9 when the parent dies. Begins as a slow half-time underwater pulse and hushed low-passed pad, gaining warm marimba bass, water-rim percussion, tide hats, and rippling kelp-harp arpeggios as the creature comes back to life. Player locks, shots, chips, and kills snap to the transport and retune to live harmony, while chained kills sing per-section melodic lanes and webbing die-backs bloom with ascending Lydian chimes.

## Mechanical signature
A 60-second, four-hull variable-speed run featuring strand-detaching clingers, figure-eight lashers, two-hit spore-spitting brood-sacs, interceptable homing sting spores, and a crown boss whose three-tier violet webbing lattice dies back layer by layer as each pumped brood wave is cleared before exposing its two-stage, twelve-lock core — triggering a sweeping grand pullback finale.

## What to read
- `src/benchmark-levels/strandline-gcb3/timing.ts`
- `src/benchmark-levels/strandline-gcb3/state.ts`
- `src/benchmark-levels/strandline-gcb3/gameplay.ts`
- `src/benchmark-levels/strandline-gcb3/boss.ts`
- `src/benchmark-levels/strandline-gcb3/audio.ts`
- `src/benchmark-levels/strandline-gcb3/visuals/index.ts`
- `src/benchmark-levels/strandline-gcb3/visuals/jellyfish.ts`

## Status & notes
Built to the standing brief from the Strandline theme assignment. Inspection markers: `wideSwing` (bar 4), `greenMoon` (bar 6), `diveBack` (bar 8), `awakening` (bar 11), `crownBoss` (bar 14), and `finale` (bar 21). Human WebGPU playtest should first confirm bloom-zero contrast of violet parasites against sunlit strands, the green-moon bell framing during the wide swing, the webbing die-back readability at the crown, and the serene camera pullback resolution.
