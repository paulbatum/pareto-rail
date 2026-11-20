Skyhook is built as a complete 60-second level in `src/benchmark-levels/skyhook-wsic/`. `typecheck`, `build` and `check:floor` pass. `check:scope` cannot pass here, and nothing has been seen or heard on real WebGPU hardware.

## What was checked
- **Floor gate:** 8 enemy kinds spawned, full event coverage, 0 occlusion warnings, 0 perf failures, 0 audio config failures, no centre/distance warnings.
- **Scope check:** the script only accepts `src/levels/<id>/` and has no `main` ref to diff against. Run against `HEAD`, the only changes are the level directory and the regenerated `docs/level-gallery.md`.
- **Simulator:** the perfect policy docks with hull 6/6, rank A, 73/74 kills. Its only dead-air gaps are the cloud-deck breakout (about 4.5 s) and the dock. The imperfect policy reaches the boss on all three seeds tried and wins one; the other two lose the car at the deadline.
- **Stills:** SwiftShader snapshots across the whole run, including bloom off, death mid-run, the boss reaching the car, the boss dying, and the docked REPLAY screen. All read clearly.
- **Audio:** a 60-second run in headless Chrome with a real AudioContext and synthetic player events threw no errors. Measured loudness falls from the storm through vacuum, as intended.

## What needs a human
- **Motion and feel:** I only saw stills. Check kite banking, the two camera crane moves (after the breakout at 15 s, and the tilt up to the boss at 38–41 s), lock snap and volley recoil.
- **The mix:** nothing has been listened to. Listen for whether the boss's footsteps are too loud for "barely there", and whether the start screen is too quiet.
- **Boss difficulty:** a player who only fires two- or three-lock volleys will probably lose the car at bar 29. That is the intended fail state, but whether it is fair on a first run is a playtest call.
- **Camera snap on death:** the view jumps to straight up the tether, covered by a white flash. The runner owns the camera after a run ends, so I could not ease it.

## Things you might not expect
- **The camera rides a 1:30 scale rail.** The engine's homing shots fly in world space and cannot catch targets on a rig really moving at 150 m/s, so the rig creeps and the scenery scrolls past at full climb speed. The cost is that the engine's motion blur does not streak the scenery; rain, collars and debris are stretched by speed instead.
- **The tether is flagged as a non-occluder.** Targets orbit and crawl on a sub-metre ribbon, which tripped the occlusion check on momentary crossings. The car itself still counts, and spawn lanes were moved off it.
- **The start word is `ASCEND`**, not `START`; replay is the default `REPLAY`.
- **Two dev aids ship in the level folder.** `autopilot.ts` is an auto-gunner (`?debugPilot=auto` in dev, `--debug-value auto` in the snapshot tools) so the boss kill and dock can be inspected without playing. `visuals/preview.ts` feeds the model snapshot tool.

Nothing is committed.