import type { LevelDefinition } from '../../engine/types';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { BPM, MARKERS, createSkyhookGameplay } from './gameplay';
import { createSkyhookVisuals } from './visuals';

export const skyhookKlhzLevel: LevelDefinition = {
  id: 'skyhook-klhz',
  title: 'Skyhook',
  description: 'Ride Car 07 out of the weather. Keep its cable shoes intact and clear the tether to port.',
  bpm: BPM,
  markers: MARKERS,
  sections: Object.entries(MARKERS).map(([name, time]) => ({ name, time })),
  post: {
    clearColor: 0x132431,
    bloom: { strength: 0.26, threshold: 0.98, radius: 0.14 },
    vignette: { inner: 0.48, outer: 1.08, strength: 0.19 },
  },
  createAudio,
  createRuntime(context) {
    const { scene, bus, hud } = context;
    const car = { shoes: 3, hull: 4, bossDown: false, torn: false };
    const level = createSkyhookGameplay(bus, car);
    const visual = createSkyhookVisuals(scene, bus, car);
    let time = 0,
      progress = 0,
      until = -1,
      shoes = 3,
      grip = 0;
    function signal(label: string, duration = 1.65) {
      hud.setCallout(label);
      until = time + duration;
    }
    const off = [
      bus.on('runstart', () => {
        time = 0;
        progress = 0;
        shoes = 3;
        grip = 0;
        signal('CAR 07   /   ASCENT', 1.8);
      }),
      bus.on('bossphase', (e) => {
        if (e.phase === 'summoned') signal('DERRICK ON THE LINE', 2.1);
        if (e.phase === 'exposed')
          signal(['HOLD ON THE CORE · RELEASE', 'REAR GRIP OPEN', 'DRIVE EXPOSED'][grip++], 1.15);
        if (e.phase === 'destroyed') signal('TETHER CLEAR   /   PORT 07', 2.25);
      }),
      bus.on('stage', (e) => signal(e.stageIndex === 1 ? 'FORWARD GRIP SHEARED' : 'DRIVE CASING SHED', 0.98)),
      bus.on('runend', () => hud.setCallout('')),
    ];
    const labels: [number, string][] = [
      [6.9, 'WATCH THE CABLE SHOES'],
      [MARKERS.cloudbreak, 'CLOUDBREAK'],
      [MARKERS.mesopause, 'PRESSURE EXTERNAL   /   ZERO'],
      [58.85, 'HARD DOCK'],
    ];
    const game = createLockOnRunner({
      ...context,
      startTip: 'Hold and sweep across all six plates, then release. Protect the three cable shoes.',
      level,
      visuals: visual.factories,
    });
    return {
      update(dt, elapsed) {
        const running = game.state === 'running';
        if (running) {
          const before = time;
          time = Math.min(level.duration, time + dt);
          progress = level.easeRunProgress!(time, level.duration);
          for (const [at, label] of labels) if (before < at && time >= at) signal(label);
          if (until >= 0 && time >= until) {
            until = -1;
            hud.setCallout('');
          }
        }
        game.update(dt);
        if (running && game.state === 'running' && shoes !== car.shoes) {
          shoes = car.shoes;
          signal('CABLE SHOE LOST   /   ' + shoes + ' LEFT', 1.3);
        }
        visual.update(dt, elapsed, time, progress);
      },
      dispose() {
        off.forEach((f) => f());
        game.dispose();
        visual.dispose();
      },
    };
  },
};
