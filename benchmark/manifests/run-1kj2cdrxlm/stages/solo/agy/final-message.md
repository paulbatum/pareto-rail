Running the final verification gate suite (`typecheck`, `build`, `check:benchmark-scope`, `check:floor`, and `simulate`) now; waiting for the run to complete before presenting the final summary.
Built **Strandline** (`strandline-gcb3`) under the benchmark directory-only output contract at [src/benchmark-levels/strandline-gcb3/](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/).

### What was built

- **Identity & structure**
  - [level.json](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/level.json), [index.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/index.ts), [timing.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/timing.ts), [state.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/state.ts), and [level.md](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/level.md) (with [docs/level-gallery.md](file:///tmp/pareto-rail-run-1kj2cdrxlm/docs/level-gallery.md) regenerated via `npm run gallery`).
  - **60.0s exact run** (24 bars at **96 BPM**) across five acts: *Dim Strands* (bars 0–4), *Wide Swing / Green Moon* (bars 4–8), *Dive Back & Awakening* (bars 8–14), *The Crown Boss* (bars 14–21), and *Serene Pullback Finale* (bars 21–24, triggered immediately when the Parent Organism is torn loose).

- **World, enemies & boss**
  - [visuals/jellyfish.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/visuals/jellyfish.ts): Unified 3D jellyfish organism in clear blue-green sunlit water with soft overhead god-rays, a 18-lappet scalloped dome, glowing radial canal ribs, pulsing golden-jade inner gonads, four ruffled oral arms, 46 Laplacian-smoothed glowing trailing tentacles with instanced bioluminescent nematocyst beads, instanced plankton, and a 3-tier violet crown webbing lattice. Bioluminescence brightens from dim teal to clean emerald-gold as parasites are cleared and a cleansing wave ripples down the strands upon victory.
  - [gameplay.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/gameplay.ts), [boss.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/boss.ts), and [visuals/enemies.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/visuals/enemies.ts): Six distinct sickly-violet enemy kinds — strand-detaching `clinger`s, 6-segment undulating `lasher` whip-worms, 2-HP spore-spitting `broodsac`s, interceptable homing `spore`s (`hostile-shot.ts`), winged `broodling` crown swarmers, and the staged (`[6, 6]`) `parent-core` boss. Clearing each of its three broods visibly kills back one tier of crown webbing until the Parent Organism is bare and can be torn loose, triggering a sweeping grand camera pullback (`+200m`) that frames the entire cleaned animal drifting on.
  - [visuals/glyphs.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/visuals/glyphs.ts), [visuals/index.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/visuals/index.ts), and [visuals/post-fx.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/visuals/post-fx.ts): Bioluminescent pearl-and-ring `START!`/`REPLAY` glyphs, a 6-pip nautilus-iris reticle, gold-aqua dart projectiles, event-driven bioluminescent bursts/lock halos/denials, curve-banking camera feel, and subtle TSL caustic/heal/sting post effects.

- **Procedural music & synesthesia**
  - [audio.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/audio.ts) and [audio-voices.ts](file:///tmp/pareto-rail-run-1kj2cdrxlm/src/benchmark-levels/strandline-gcb3/audio-voices.ts): 96 BPM pelagic D Dorian / F Lydian score starting slow and hushed (`subPulse`, dark `oceanPad`, sparse `droplet`s), layering in warm marimba `currentBass`, `waterRim`, `tideHat`, and 16th-note `kelpHarp` as the jellyfish wakes, tightening for the Crown Boss with ascending Lydian webbing-dieback chimes and escalating Parent hits, and resolving into a serene `Dmaj9` ocean-bell drift when the Parent dies. Locks, shots, chips, and kills quantize to the transport and retune to live harmony, with per-section melodic `KILL_LANES`.

- **Showcase imagery**
  - Generated and inspected via the `level-content-images` workflow: [hero.png](file:///tmp/pareto-rail-run-1kj2cdrxlm/public/level-content/strandline-gcb3/hero.png), [overview.png](file:///tmp/pareto-rail-run-1kj2cdrxlm/public/level-content/strandline-gcb3/overview.png), and [start.png](file:///tmp/pareto-rail-run-1kj2cdrxlm/public/level-content/strandline-gcb3/start.png).

### Verification

- `npm run typecheck` — passed.
- `npm run build` — passed (catalog validation + Vite production bundle).
- `npm run check:benchmark-scope -- --level strandline-gcb3 --base HEAD` — passed (`benchmark scope valid (18 paths)`).
- `npm run check:floor -- --level strandline-gcb3` — passed (`FLOOR VERDICT: ACCEPT`; 6 spawned kinds, `event coverage missing: none`, 0 occlusion warnings, 0 perf gate failures, 0 audio config errors, 0 centerness/distance warnings).
- `npm run simulate -- --level strandline-gcb3` — `none`: 0/67 kills, dies at 28.32s (4 hull hits); `perfect`: 72/82 kills, 0 player hits, score 30200, **Rank S** (boss killed with ~5.5s serene pullback); `imperfect seed=1`: 67/82 kills, 1 player hit, score 32715, **Rank A**.
- `npm run check:perf -- --level strandline-gcb3` — 154 peak draw calls (limit 500), 238 peak scene objects (limit 5,000), all growth gates passed.
- `npm run trace:audio -- --level strandline-gcb3` — 766 events across 60.0s @ 96 BPM, 96 beats, progressive layer entries verified (`kelpHarp@10.1s`, `tideHat@10.4s`, `waterRim@10.7s`, `oceanSwell@32.6s`).
- Visual review via `snapshot:gameplay` (`fidelity=full`, SwiftShader/WebGL fallback) confirmed balanced luminance (0.24–0.44), smooth tentacle geometry, legible glyphs, green-moon framing, and crown webbing die-back across acts.

### What still needs human eyes and ears

Headless Linux/WSL2 cannot run real WebGPU rendering or live audio playback. In a real WebGPU browser playtest, check first:
1. **Bloom-zero legibility** of the sickly-violet parasites, lock halos, reticle, and `START!`/`REPLAY` glyphs against sunlit water and god-rays.
2. **Wide-swing green-moon reveal** (bars 4–8) and banking feel through the trailing strands.
3. **Boss readability & grand pullback finale** — verify that each brood's webbing die-back reads unmistakably and that tearing the Parent loose delivers a smooth, serene pullback revealing the entire glowing jellyfish.
4. **Mix balance** — confirm perceived loudness across the progressive backing layers, melodic kill lanes, and the serene `Dmaj9` resolution.
