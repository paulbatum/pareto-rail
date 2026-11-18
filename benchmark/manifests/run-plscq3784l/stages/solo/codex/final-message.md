Built **Tinker Ball** as a 60-second benchmark level. Shattering glue creatures sends their stolen supplies onto the worktable. The ball steers through each fresh debris field and carries the rescued pieces into the three-shell spill finale. [Gallery card](/tmp/pareto-rail-run-plscq3784l/tmp/tinker-ball-l402-gallery.png) · [Level source](/tmp/pareto-rail-run-plscq3784l/src/benchmark-levels/tinker-ball-l402/index.ts)

Typecheck, production build, simulation, and floor checks passed. An automated playthrough cleared all **59 targets**, gathered **305 supplies**, and reached REPLAY. The floor check reported zero target-occlusion warnings and zero performance failures.

All nine source changes are inside the assigned directory, verified against the Git baseline. The official scope checker could not run because this checkout lacks `scripts/benchmark/protocol.mjs`.

Visual inspection used the headless renderer. The remaining human check is a WebGPU playthrough with sound, especially the timing of the boss-shell breaks against the music.