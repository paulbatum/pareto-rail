import { MathUtils } from 'three';
import type { LevelDefinition } from '../../engine/types';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { createSkyhookGameplay, SKYHOOK_SPAWN_SYNC } from './gameplay';
import { BPM, BREACH_TIME, MARKERS, TIME } from './timing';
import { createSkyhookVisuals } from './visuals';

export const skyhook1ip4Level: LevelDefinition = {
  id: 'skyhook-1ip4',
  title: 'Skyhook',
  description: 'Escort a space-elevator climber through the storm and into its orbital terminal.',
  bpm: BPM,
  markers: MARKERS,
  sections: SKYHOOK_SPAWN_SYNC.sections.map(({ name, fromBar }) => ({ name, time: TIME.bar(fromBar) })),
  post: {
    clearColor: 0x050913,
    bloom: { strength: .39, threshold: .87, radius: .21 },
    vignette: { inner: .49, outer: 1.22, strength: .36 },
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip }) {
    const visual = createSkyhookVisuals(scene, camera, bus);
    const gameplay = createSkyhookGameplay(bus);
    const baseFov = camera.fov;
    let seconds = 0;
    let destroyed = false;
    let stage = 0;
    let carrier = -1;
    let tempoClock = 0;
    let callout = '';
    const detach = [
      bus.on('runstart', () => { seconds = 0; destroyed = false; stage = 0; carrier = -1; }),
      bus.on('spawn', ({ kind, enemyId }) => { if (kind === 'grapnel') carrier = enemyId; }),
      bus.on('stage', ({ enemyId, stageIndex }) => { if (enemyId === carrier) stage = stageIndex; }),
      bus.on('bossphase', ({ phase }) => { if (phase === 'destroyed') destroyed = true; }),
      bus.on('runend', ({ died }) => {
        if (!died) seconds = MARKERS.end;
        hud.setCallout('');
        callout = '';
      }),
    ];

    const game = createLockOnRunner({
      scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip,
      level: {
        ...gameplay,
        updateCameraEffects(context) {
          gameplay.updateCameraEffects?.(context);
          seconds = context.runTime;
          const { shake, recoil } = visual.cameraFeel();
          const storm = (1 - MathUtils.smoothstep(seconds, 13, 17));
          const settle = MathUtils.smoothstep(seconds, 54, 59.3);
          const slip = MathUtils.smoothstep(seconds, 12.7, 15) * (1 - MathUtils.smoothstep(seconds, 15.7, 18.8));
          camera.fov = baseFov + slip * 2.8 - settle * 4.6 + recoil * .7;
          camera.rotateX(Math.sin(seconds * 31) * shake * .009 + storm * Math.sin(seconds * 3.3) * .008);
          camera.rotateZ(Math.sin(seconds * 22) * shake * .018 + storm * Math.sin(seconds * 5.2) * .007);
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld();
        },
      },
      visuals: visual.factory,
    });

    return {
      update(dt) {
        tempoClock += dt;
        game.update(dt);
        const running = game.state === 'running';
        if (running) {
          let message = '';
          if (seconds < 1.9) message = 'CLIMBER 07  ·  ASCENT';
          else if (seconds >= 7.75 && seconds < 10.5) message = 'CUTTERS INBOUND  ·  PROTECT THE CAR';
          else if (seconds >= MARKERS.breakout - .27 && seconds < MARKERS.breakout + 1.7) message = 'CLOUD BREAK';
          else if (seconds >= MARKERS.orbit && seconds < MARKERS.orbit + 1.6) message = 'ORBITAL TRANSFER';
          if (seconds >= MARKERS.contact) {
            if (destroyed) {
              if (seconds >= MARKERS.dock + .35) message = 'HARD DOCK  ·  WELCOME TO SKYHOOK';
              else if (seconds >= MARKERS.approach - .5) message = 'BAY 07  ·  AUTOMATIC CAPTURE';
              else message = 'TETHER CLEAR  ·  TERMINAL AHEAD';
            } else if (seconds >= BREACH_TIME) message = 'HULL BREACH';
            else message = `GRAPNEL  ·  ${['BREAK THE CLAMPS', 'STRIP THE ARMOR', 'DRIVE EXPOSED'][stage]}  ·  ${(BREACH_TIME - seconds).toFixed(1)} S`;
          }
          if (message !== callout) {
            hud.setCallout(message);
            callout = message;
          }
        }
        visual.update(dt, seconds, running, tempoClock);
      },
      dispose() {
        detach.forEach((off) => off());
        game.dispose();
        gameplay.dispose();
        visual.dispose();
        camera.fov = baseFov;
        camera.updateProjectionMatrix();
      },
    };
  },
};
