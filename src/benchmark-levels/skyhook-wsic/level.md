# Skyhook

Sixty seconds riding gun for a space-elevator climber car, from the foot of the tether in a thunderstorm to the dock at the top. The climb is the whole arc: storm grey, a white-out through the cloud deck, sunlit blue, indigo with the horizon starting to bend, then black sky and stars with the planet curving away below. Recognisable at a glance by the single white tether down the middle of every frame, and by ear because the music loses a layer at every altitude band until only the enemy's footsteps on the line keep time.

## Visual language
Utilitarian hardware lit only by the sky it is in: white paneling, hazard orange, carbon, warm work lamps. The wreckers are salvage red with bone edging and one hot sensor eye each. The sky is a single shader fed by an altitude table — storm ceiling, cloud deck seen from above, horizon dip, limb glow, stars. The camera is an authored crane: it looks up the tether in the weather, cranes out over the cloud sea after the breakout, levels with the car in vacuum, then tilts back up to find the boss. Speed is drawn, not blurred: rain, ice, tether collars, service rings and cutter sparks scroll past the rig at the real climb speed. Player graphics (gunsight, lock brackets, threat diamonds, tracers) are pale-over-carbon keylined so they read on white cloud and black sky alike, bloom on or off.

## Musical language
128 BPM, 32 bars, D dorian (F – C – Dm – G), scored the way air behaves. In the weather everything plays: wind and rain bed, thunder on the scripted lightning, pad, bass, kick, clap, hats, arp, a bell line. The breakout cuts the weather bed dead. Each four-bar phrase after that removes layers and closes a lowpass and the reverb/delay sends, so by vacuum there are no drums and the mix is dry and dull. The boss's steps on the tether are the only rhythm section of the fight. Inside the dock the air — and the room — comes back for one major chord and the clamps. The gun is the solo instrument: locks climb the live lead set, shots are pitched from the chord root, and kills walk a written per-section kill lane an octave above the arrangement.

## Mechanical signature
The car has the hull (6 points), so targets split into fly-bys worth score and boarders that must not arrive: spinners helix down the tether, latchers walk it one step per beat, pickers hop in on cold gas and grapple, bolts are lockable harpoons, some kites stoop at you or the car. Threats wear an orange diamond until they are locked. The Breaker latches on far above at bar 20 and climbs down on the beat; four clamps (2 HP each) come into range at bar 23, then the core (3, then a full six-lock finisher) is exposed when its jaws open. It reaches the car at bar 29 unless it is scrap. The last three bars are the dock.

## What to read
- `src/benchmark-levels/skyhook-wsic/index.ts`
- `src/benchmark-levels/skyhook-wsic/timing.ts`
- `src/benchmark-levels/skyhook-wsic/gameplay.ts`
- `src/benchmark-levels/skyhook-wsic/breaker.ts`
- `src/benchmark-levels/skyhook-wsic/audio.ts`
- `src/benchmark-levels/skyhook-wsic/visuals/index.ts`
- `src/benchmark-levels/skyhook-wsic/visuals/palette.ts`

## Status & notes
Built headless: verified with the simulator, floor gate, and SwiftShader gameplay snapshots; never seen or heard on real WebGPU hardware. The camera rides a 1:30 scale rail and the scenery scrolls at full climb speed, because the engine's world-space homing shots cannot catch targets on a rig that really moves at 150 m/s. `?debugPilot=auto` (dev) or `--debug-value auto` (snapshot tools) runs an autopilot gunner so the Breaker's death and the dock can be inspected without playing.
Inspection captures: `breakout` (cloud deck, bar 8), `bossEntrance` (tilt up to the Breaker, bar 21:3), `inRange` (clamps arm, bar 23), `dock` (station takes the car, bar 29).
