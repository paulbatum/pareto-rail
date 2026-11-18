Strandline is built at `src/benchmark-levels/strandline-v7t7/` and passes every gate, but nothing has been seen or heard on real WebGPU. WSL2 can't render it, so all visual checks were through the SwiftShader/WebGL fallback and the mix has not been listened to at all.

## What it is

- **Run**: 60.0 s at 112 BPM (28 bars), 4-point hull, start word `RESCUE`.
- **World**: one jellyfish swimming in profile. The rail threads its strands, swings wide once so the bell fills the frame (bar 8–11), dives back into the thicket, and hooks round under the bell to the crown.
- **Parasites**: all latched to actual strands and come off as you close in.
  - Mites hop to guard posts on eighth notes.
  - Leeches uncoil and cross in an S; marked ones turn and bite.
  - Sacs stay rooted and spit homing spores you can shoot down.
- **Boss**: the parent sits behind three rings of webbing. Each brood member is tied by a filament to one web segment; kill it and that segment withers, clear the brood and the ring dies. With all three down the core is exposed for two stages of three hits.
- **Endings**: killing the parent starts the pull-back immediately and it runs to the last frame, with the strands lighting clean from the crown outward. If the parent is still alive at bar 26, the camera pulls back on a still-infested animal and the harmony stays unresolved.
- **Music**: the pulse starts as one thump a bar and gains layers. A low-pass on the whole music bus opens as parasites are cleared. Locks, shots and kills are quantised and pitched from the live chord, with a written kill melody per section.

## Verified

- `typecheck`, `build`, `check:floor` (ACCEPT) and `check:benchmark-scope` against `HEAD` all pass. Within the floor check, target occlusion, performance and the spread/distance check came back clean.
- Simulator: the perfect-policy bot kills the parent around bar 22–23 with rank A; the imperfect policy killed it on all four seeds tried. A player who never fires dies at about 31 s.
- A headless Chrome test fired every gameplay and boss event through the audio code with a live AudioContext; nothing threw.
- I reviewed fallback renders of every section, both endings, the start and replay screens, a no-bloom pass, and a bot-played run showing locks, shots and kills.

## Needs a human playtest

- **Mix balance**: every level was set by reasoning, not by ear. Listen first for whether the parasite's heartbeat and minor-second drone at the crown sit under the player's notes or over them.
- **Strand legibility**: strands are translucent and never hide a target's centre, but the thicket (bars 11–15) is busy. Check targets still read there with bloom at zero.
- **The release**: whether kill → flash → pull-back → D major lands as one gesture, and whether the long pull-back a fast player earns (10 s or more) feels like a reward or a wait.
- **Deadline fairness**: bar 26 gave the imperfect bot a few seconds of slack; a first-time player may still miss the good ending.
- **WGSL**: the shaders compiled on the WebGL fallback only.

## Additions you didn't ask for

- The level raises the camera far plane to 2000 while mounted (restored on dispose), because the pull-back ends about 330 units out.
- A debug scenario, `?scenario=finale` (or `--debug-value finale` for snapshots), clears the parent at bar 21 so the ending can be previewed without playing the fight.
- Gallery images are in `public/level-content/strandline-v7t7/` and referenced from `level.json`. The fourth overview frame uses the debug scenario.

Nothing is committed; the changes are in the working tree (`docs/level-gallery.md` regenerated, plus the two new directories).