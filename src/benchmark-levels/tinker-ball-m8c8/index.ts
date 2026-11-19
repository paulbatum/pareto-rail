import type { LevelDefinition } from '../../engine/types';
import { createCameraFeel } from '../../engine/camera-feel';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio, notifyTinkerBallPickup } from './audio';
import {
  createTinkerBallGameplay,
  createTinkerBallRail,
  scaleTierAt,
  TINKER_BALL_BPM,
  tinkerRunProgress,
} from './gameplay';
import {
  TINKER_BALL_DURATION,
  TINKER_BALL_TIME,
  TINKER_MARKERS,
  TINKER_RUN_SECTIONS,
} from './timing';
import { createTinkerVisualRuntime } from './visuals';
import { composeTinkerBallOutput } from './visuals/post-fx';

export const tinkerBallM8c8Level: LevelDefinition = {
  id: 'tinker-ball-m8c8',
  title: 'Tinker Ball',
  description:
    'Roll across one giant sunlit worktable from marble to melon scale, blasting dark glue monsters so every rescued button, spool, and ruler sticks to your surface.',
  bpm: TINKER_BALL_BPM,
  markers: TINKER_MARKERS,
  sections: TINKER_RUN_SECTIONS.map((section) => ({
    name: section.name,
    time: TINKER_BALL_TIME.bar(section.fromBar),
  })),
  post: {
    clearColor: 0x21150e,
    bloom: { strength: 0.42, threshold: 0.82, radius: 0.16 },
    vignette: { inner: 0.42, outer: 1.08, strength: 0.42 },
    composeOutput: composeTinkerBallOutput,
  },
  createAudio,
  createRuntime({ scene, camera, canvas, bus, hud, onPause, onFullscreen, startTip }) {
    const cameraFeel = createCameraFeel(camera);
    const gameplay = createTinkerBallGameplay(bus);
    const railCurve = createTinkerBallRail();

    const visuals = createTinkerVisualRuntime(scene, bus, cameraFeel, {
      onRescuePieces(count) {
        gameplay.recordPiecesRescued(count);
      },
    });

    // Narrative HUD callouts for scale leaps and the Central Glue Spill climax
    let runTime = 0;
    let now = 0;
    let calloutUntil = -1;
    let nextCallout = 0;

    const say = (text: string, seconds: number) => {
      hud.setCallout(text);
      calloutUntil = now + seconds;
    };

    const timedCallouts = [
      { at: 0.35, text: 'MARBLE SCALE', hold: 2.0 },
      { at: TINKER_MARKERS.tennis, text: 'TENNIS-BALL SCALE', hold: 2.2 },
      { at: TINKER_MARKERS.melon, text: 'MELON SCALE', hold: 2.2 },
      { at: TINKER_BALL_DURATION + 10, text: '', hold: 0 },
    ];

    const unsubStart = bus.on('runstart', () => {
      runTime = 0;
      nextCallout = 0;
      calloutUntil = -1;
      hud.setCallout('');
    });

    const unsubBoss = bus.on('bossphase', ({ phase }) => {
      if (phase === 'summoned') say('CENTRAL GLUE SPILL — CRACK THE CORES', 2.8);
      else if (phase === 'exposed') say('HEART OF THE SPILL EXPOSED!', 2.5);
      else if (phase === 'destroyed') say('SPOTLESS TABLE!', 3.2);
    });

    const unsubEnd = bus.on('runend', () => {
      calloutUntil = -1;
      hud.setCallout('');
    });

    const game = createLockOnRunner({
      scene,
      camera,
      canvas,
      bus,
      hud,
      onPause,
      onFullscreen,
      startTip,
      level: {
        ...gameplay,
        updateAttractCamera({ camera: cam, curve, modeTime }) {
          const base = curve.getPointAt(0);
          const look = curve.getPointAt(0.032);
          cam.position.set(
            base.x + Math.sin(modeTime * 0.55) * 0.65,
            base.y + 0.55 + Math.cos(modeTime * 0.7) * 0.14,
            base.z + Math.cos(modeTime * 0.45) * 0.55,
          );
          cam.lookAt(look.x, look.y + 0.25, look.z);
        },
        updateCameraEffects({ camera: cam, curve, runTime: rt, runProgress: rp, dt }) {
          visuals.updateCameraEffects({
            camera: cam,
            curve,
            runTime: rt,
            runProgress: rp,
            dt,
            feel: cameraFeel,
          });
        },
      },
      visuals: {
        createEnemyMesh: visuals.createEnemyMesh,
        setEnemyLocked: visuals.setEnemyLocked,
        setEnemyDenied: visuals.setEnemyDenied,
        createProjectileMesh: visuals.createProjectileMesh,
        createReticle: visuals.createReticle,
        setReticleActive: visuals.setReticleActive,
      },
    });

    return {
      update(dt, elapsed) {
        now = elapsed;
        const running = game.state === 'running';
        if (running) {
          runTime = Math.min(TINKER_BALL_DURATION, runTime + dt);
          while (nextCallout < timedCallouts.length - 1 && runTime >= timedCallouts[nextCallout].at) {
            const c = timedCallouts[nextCallout];
            say(c.text, c.hold);
            nextCallout += 1;
          }
        }
        if (calloutUntil >= 0 && elapsed >= calloutUntil) {
          calloutUntil = -1;
          hud.setCallout('');
        }

        game.update(dt);

        const runProgress = running ? tinkerRunProgress(runTime, TINKER_BALL_DURATION) : 0;
        visuals.update({
          dt,
          elapsed,
          camera,
          curve: railCurve,
          running,
          runTime,
          runProgress,
          spillCleanProgress: gameplay.stats.spillCleanProgress,
          onPickup: () => notifyTinkerBallPickup(scaleTierAt(runTime)),
        });
      },
      dispose() {
        unsubStart();
        unsubBoss();
        unsubEnd();
        cameraFeel.dispose();
        visuals.dispose();
        game.dispose();
      },
    };
  },
};
