# Broadside

Launch from a friendly flagship into a fleet battle backlit by a magenta-and-gold nebula. Fly beneath a friendly cruiser's opening salvo, rake the guns along an enemy keel, and come about for a two-pass strike on the opposing flagship.

## Visual language

Ice-white armored cruisers with cyan running lights face obsidian warships with molten seams and crimson batteries. The battle continues around the player from deck level to the final wide shot. Needle fighters strike across the view, crescent specters roll through gaps, and slab-armored bombers advance between them. Cyan flight-deck stencils become the START and REPLAY glyphs.

## Musical language

Thirty bars at 120 BPM. A rising horn call and a bowed-string ostinato build through the fleet merge and the broadside. Timpani and cellos carry the keel attack, with sparse flute and strings in the eye. Locks and volleys follow the transport, and kills play authored melodic phrases drawn from the current harmony. A successful strike changes the withdrawal from a subdued minor cue to a D-major reprise of the launch fanfare.

## Mechanical signature

A 60-second flight with five hull points, interceptable shells, four keel batteries, and scoring bonuses for clearing formations in a volley. Destroy the three shield generators in sequence, cut through the escort breakout during the reversal, then hit the three power relays inside the exposed trench. The last relay has a second damage stage. Destroying it breaks apart the flagship and scatters the hostile fleet during the pullback.

## What to read

- `src/benchmark-levels/broadside-mtiu/index.ts`
- `src/benchmark-levels/broadside-mtiu/flight.ts`
- `src/benchmark-levels/broadside-mtiu/gameplay.ts`
- `src/benchmark-levels/broadside-mtiu/audio.ts`
- `src/benchmark-levels/broadside-mtiu/visuals/environment.ts`

## Status & notes

Inspection markers include `broadside`, `keel`, `eye`, `shield`, `trench`, and `withdrawal`. In a WebGPU playtest, check the overhead salvo, the shield generator windows, and the transition from trench combat to the victory fanfare.
