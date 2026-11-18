import { Material, Mesh } from 'three';
import type { LevelDefinition } from '../../engine/types';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { BPM, duration, markers, tinkerBallGameplay } from './gameplay';
import * as visuals from './visuals';
import { buildBench } from './visuals/bench';
import { cleanupCrew } from './visuals/cleanup';

export const tinkerBallLevel: LevelDefinition = {
  id: 'tinker-ball-l402',
  title: 'Tinker Ball',
  bpm: BPM,
  description: 'Pop the pitch-black glue cores and roll their stolen buttons, pencils and bobbins into one gloriously lopsided marble.',
  markers,
  sections: Object.entries(markers).map(([name, time]) => ({ name, time })),
  post: { clearColor: 0xe1cbb1, bloom: { strength: .13, threshold: 1.04, radius: .16 }, vignette: { inner: .38, outer: 1.14, strength: .27 } },
  createAudio,
  createRuntime(context) {
    const { scene, bus, camera, hud } = context;
    const bench = buildBench(scene);
    const crew = cleanupCrew(scene, bus, bench.shadeMat);
    let runTime = 0, elapsed = 0, until = 0, last = -1;
    const say = (s: string) => {
      hud.setCallout(s);
      until = elapsed + 1.7;
    };
    const off = [bus.on('runstart', () => {
      runTime = 0;
      last = -1;
    }), bus.on('stage', e => say(e.stageIndex === 1 ? 'THE SPILL  /  SECOND SHELL' : 'THE SPILL  /  LAST CORE'))];
    const game = createLockOnRunner({ ...context, level: { ...tinkerBallGameplay, detailsForRun: crew.details }, visuals });
    const captions: [number, string][] = [
      [.25, 'BUTTON BOX'], [markers.bobbins, 'BOBBIN ALLEY'], [markers.lumber, 'THE LONG MEASURE'],
      [markers.spill, 'THE SPILL'], [58.05, 'CLEAN SWEEP'],
    ];
    return {
      update(dt) {
        elapsed += dt;
        if (game.state === 'running') runTime = Math.min(duration, runTime + dt);
        game.update(dt);
        if (game.state === 'running' && last + 1 < captions.length && runTime >= captions[last + 1][0]) say(captions[++last][1]);
        if (until && elapsed > until) {
          until = 0;
          hud.setCallout('');
        }
        crew.update(dt, runTime, game.state === 'running', camera.quaternion);
      },
      dispose() {
        off.forEach(f => f());
        const materials = new Set<Material>();
        scene.traverse(o => {
          if (o instanceof Mesh) {
            o.geometry.dispose();
            for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
          }
        });
        materials.forEach(m => {
          if ('map' in m) (m.map as { dispose(): void; } | null)?.dispose();
          m.dispose();
        });
        game.dispose();
        crew.dispose();
        bench.root.removeFromParent();
        scene.fog = null;
      }
    };
  },
};
