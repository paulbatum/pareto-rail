The level is complete. Here's the handoff.

## Vespers (`vespers-8qvg`) — handoff

**A 60-second flight down the nave of a cathedral at night, while something is eating the light out of it.**

### What was built

**The world** (`visuals/environment.ts`) — a full nave: merged black-stone piers rising floor-to-vault with capitals, arcade/gallery/clerestory wall tiers, ribbed vaults closing overhead, a floor of candles (520 instanced flames with per-flame shader flicker), 30 lancet windows that start dead and relight one by one, and the dead rose window at the west end — dark stone tracery with an open heart the Devourer nests in. Window glass is the only saturated thing in the frame (deep cobalt, blood red, bottle green, gold, violet), thrown onto the stone as wall glow and floor pools.

**The mechanic** — every pane enemy carries a stolen colour in its chest; killing one fires a light-streak back to the next dead window and lights it *for the rest of the run* — the sim shows the frame measurably brighter and more colourful at 46s than 20s. Six enemy kinds with distinct silhouettes and motion: flat drifting panes (some peel off the glass and descend), swinging censers, choirs processing in wide ellipses, armored heralds (pulpit-shaped, 2 stages, shoots homing wisps), rose-thorn spikes, and the Devourer core.

**The boss** — the Devourer sealed in the rose window: six thorns orbit the window's clear band; releasing the sealed core early is denied (`validateRelease` + `shielded` flash). On death the rose ignites petal-by-petal, the frame flashes, the organ opens — the biggest single event in the level.

**The music** (`audio.ts`, `audio-voices.ts`) — the building's own organ, 80 BPM, no percussion. The trace confirms the brief beat-for-beat: a single held pedal note opens (bar 0), the cantus enters at bar 1, counterpoint at bar 2, chorale at bar 4, the moving pulse at bar 6, choir + bells at the bar-8 swell, the quiet (bars 12–15) drops to *one voice*, and the finale (bar 16) opens every stop plus the principale — the voice held back all night. The player's locks/chiffs, fired tonguings, and kills are notes inside the polyphony (kill-melody lanes from the live harmony); the killing blow ducks the music and lands an A-major tutti — the minor turns major.

### Verified
- `npm run typecheck` ✓ · `npm run build` ✓ (bundle budget passed, catalog validation passed)
- `npm run check:floor -- --level vespers-8qvg` — **all gates pass** (7 kinds, full event coverage, occlusion 0 warnings, perf 0 failures, audio config clean). One soft warning: 25.4% centre concentration vs a 25% advisory threshold — inherent to the centre-nested boss; not a failure.
- `npm run simulate` — perfect 58/58 kills (S, boss slain), imperfect 56/58 (S); engagement report 51/51 contracts OK; event coverage complete
- `npm run trace:audio` — verified voice-entrance choreography and the one-voice quiet; `--graph` shows the cathedral bus (delay + convolution reverb returning through the duck)
- Gameplay snapshots render at full fidelity via the SwiftShader/WebGL fallback; composition verified programmatically (balanced light, growing window colour, dark-but-legible luminance throughout)

### Needs human eyes
1. **Real WebGPU visual quality** — headless here can't run the real renderer; the stills were captured through the reduced-fidelity fallback. Look first at: the dark-vs-glass contrast, the relight streaks, and the rose ignition.
2. **The audio mix** — organ registration gains, reverb level, and the player-voice volumes are tuned by ear-blind reasoning; the cantus/counterpoint blend and the quiet-section presence need a listen.
3. **Feel** — the boss fight pacing (thorns → core → ignition), the herald lunge telegraph, and whether the 25.4% centre cluster (boss) bothers you.
4. **Letter legibility** of ENTER/RISE at gameplay distance.

The knob most likely to need a playtest tune: the boss-wisp cadence and the length of the quiet (intentionally ~4.5s of near-nothing per the brief).