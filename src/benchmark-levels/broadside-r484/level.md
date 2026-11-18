# Broadside

Sixty seconds across a full fleet engagement. A catapult throws you off your flagship's deck on the bar-1 downbeat; you thread hard banks and corkscrews between kilometre-long cruisers trading fire, ride a friendly flank flat-out while its batteries light off overhead, rake the turrets hanging from an enemy carrier's belly, drift through a sudden silence between the lines — and then break the enemy flagship in two passes before the camera pulls out over the whole battle.

## Visual language
Everything is backlit by a magenta-and-gold nebula that owns a third of the sky, so hulls are silhouettes with a coloured rim and the sides read by colour first: the home fleet is ice-white plating with cyan lamps, engines, and fire; the enemy is obsidian split by long molten-orange veins, firing crimson. Capital ships are lofted procedurally (blade-and-tier cruisers against fork-prowed, spined ones) and sit a few units off the canopy, so speed is read from ribs, lamps, and gun barrels that cross the frame on the beat. Hundreds of tracers are flown in the vertex shader. The swarm is dark arrowheads, twin-boom corkscrew fighters, and hexagonal gunships with molten edges and crimson eyes; emplacements are ring-mounted ball turrets, shield generators feeding beams into a visible shield film, and three petal-armoured power cores. Letters are deck signal boards — pale tiles on a dark plate — and the reticle is a gunsight inside a six-cell battery that fills as locks are taken. The finale is a flash cut to a letterboxed pull-out over both fleets, with or without the flagship breaking into three.

## Musical language
152 BPM in D minor, 38 bars = exactly 60 seconds, through-composed for a synthesised orchestra: one chord per bar and no loop. A timpani roll and cymbal swell sit under the catapult; a horn call fires with it; the hero theme rides a galloping string ostinato, gains trumpets, and lifts to F major for the flank run, where the cruiser's guns are written into the percussion on every bar line and half bar. The carrier's belly drops the tune for a 3+3+2 low-brass grind; the eye of the battle is near silence — one far horn over a low fifth — and whatever the player shoots there plays the hero theme note by note on celesta. The flagship has its own semitone motif; the trench climbs a step a bar onto a dominant pedal that only resolves if the cores die, into a D-major victory theme that always cadences on the last two bars however early the kill lands. Locks pluck up the live scale, shots tick beneath, and kills play written per-section lanes on trumpet and bells in the register the orchestra leaves free.

## Mechanical signature
A four-point hull and three swarm grammars flown in the camera's own look frame — darts that swoop into formation slots and break past the canopy, weavers that never stop drawing a helix, gunships that drop in, telegraph, and fire interceptable crimson bolts — plus emplacements that are bolted to their ships and overtaken: ten ventral turrets under the carrier, a picket line the come-about sweeps across the frame, six hull turrets, and four three-hit shield generators. Each generator left standing films one of the three power cores with an extra layer; cores are a one-hit shell over a two-hit heart, so the killing blow on the flagship is a full six-lock volley, on a hard bar-36 deadline. Volleys resolve as sixteenth-note runs (tightened shot timing), a perfect six pays a broadside bonus, and S rank needs the flagship, all four generators, and the volleys to match. START/REPLAY are LAUNCH/SORTIE.

## What to read
- `src/benchmark-levels/broadside-r484/timing.ts`
- `src/benchmark-levels/broadside-r484/flight.ts`
- `src/benchmark-levels/broadside-r484/gameplay.ts`
- `src/benchmark-levels/broadside-r484/flagship.ts`
- `src/benchmark-levels/broadside-r484/audio.ts`
- `src/benchmark-levels/broadside-r484/audio-voices.ts`
- `src/benchmark-levels/broadside-r484/visuals/index.ts`
- `src/benchmark-levels/broadside-r484/visuals/battlefield.ts`
- `src/benchmark-levels/broadside-r484/visuals/fleet.ts`

## Status & notes
Built to the standing brief from the Broadside theme assignment. The rail is not hand-placed: `flight.ts` integrates an airspeed/heading/pitch script keyed to bar lines, and `battlefield.ts` places every hull from that script. True airspeed is deliberately low (the engine's homing shots cannot run down camera-paced targets much above 30 units/s), so the fast stretches are flown as overtakes and the speed comes from proximity. Verified headless: typecheck, build, benchmark scope, floor (simulation, occlusion, perf), and the audio trace. `?debugFinale=win` in a dev build previews the victory pull-out and score without flying the fight. WSL2 cannot render WebGPU, so a human playtest should check first: the orchestral mix (brass against the soloist's trumpet and bells), that the flank's cannon hits land with the batteries firing overhead, hull-pass readability with bloom at zero, and whether the flash cut into the pull-out reads as a cut rather than a glitch.
