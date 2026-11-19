# Broadside

A sixty-second space-opera fleet strike at 128 BPM: launch off your own ice-white flagship's catapult deck straight into a chaotic engagement of kilometer-long cruisers slugging it out under a colossal magenta-and-gold nebula, ride a friendly broadside overhead, hush through the eye of the battle, rake an enemy dreadnought's underside turrets, and break the obsidian enemy flagship in two phases before pulling out across the burning, scattering battle line.

## Visual language
Everything is backlit by a huge vertex-colored magenta-and-gold nebula and rim-lit from ahead so vast capital hulls read as luminous silhouettes. Fleet allegiance reads at a glance: your ships are ice-white with electric-cyan engine arrays and cyan broadside lances; the enemy armada is obsidian streaked with molten orange, firing crimson. Procedural naval holo-plaques form `LAUNCH` and `SORTIE`, and every silhouette, reticle pip, and lock bracket remains solid and legible with bloom set to zero.

## Musical language
128 BPM, 32 bars (exact 60.0 seconds), scored as a full procedural space-opera orchestra in D minor resolving to triumphant D Major. Pitched timpani, military snare, swelling cymbals, resonant low brass, heroic French horns, sustained strings, and driving spiccato ostinatos swell with each push, drop to trembling high strings and heartbeat timpani in the Eye of the Battle (bars 11–12), slam back into Phrygian menace for the belly run and flagship pass, and bloom into a D Major brass victory fanfare on the pull-out. Locks, cannon volleys, and chained kills are transport-quantized and pitched from the live harmony, walking per-section soloist kill lanes.

## Mechanical signature
A 60-second variable-speed run with a 4-point hull and rail-paced swarm craft (`dart` slashing interceptors, `weaver` helical corkscrew raiders, `bomber` torpedo craft) alongside hull-anchored enemy dreadnought belly `turret`s and interceptable crimson point-defense bolts (`pdBolt`). The enemy flagship (`Iron Sovereign`) plays in two phases: a close-range port flank pass destroying four two-hit `shieldGen` emitters under point-defense fire, a high-G 180° turnaround through pouring escorts after the shield collapses, and a dorsal trench dive into three exposed `powerCore` reactor systems (culminating in a two-stage central core). Destroying the final core splits the flagship apart and triggers a panoramic pull-out camera across both fleets.

## What to read
- `src/benchmark-levels/broadside-1ofh/timing.ts`
- `src/benchmark-levels/broadside-1ofh/gameplay.ts`
- `src/benchmark-levels/broadside-1ofh/audio.ts`
- `src/benchmark-levels/broadside-1ofh/audio-voices.ts`
- `src/benchmark-levels/broadside-1ofh/visuals/index.ts`
- `src/benchmark-levels/broadside-1ofh/visuals/ships.ts`
- `src/benchmark-levels/broadside-1ofh/visuals/environment.ts`

## Status & notes
Showcase build. Authored inspection markers: `launch` (bar 0), `corkscrew` (bar 3:2), `broadside` (bar 6), `eye` (bar 11), `belly` (bar 13), `shieldPass` (bar 18), `turnaround` (bar 23), `trenchDive` (bar 26), and `victory` (bar 29). Human WebGPU playtest should first confirm nebula rim-light contrast with bloom at zero, the broadside downbeat salvos overhead, the Eye of the Battle orchestral hush, and the flagship split + pull-out finale.
