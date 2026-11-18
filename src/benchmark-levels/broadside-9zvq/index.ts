import type { LevelDefinition } from '../../engine/types';
import { createLockOnRunner } from '../../engine/lock-on-runner';
import { createAudio } from './audio';
import { BPM, createBroadsideGameplay, flightLog, sections } from './gameplay';
import { battlefield, combatVisuals } from './visuals';

export const broadsideLevel: LevelDefinition = {
  id: 'broadside-9zvq',
  title: 'Broadside',
  bpm: BPM,
  description:
    'Launch from Ark Royal and cross the line of battle. Strip the shields from the enemy flagship, round her bow and strike the reactors.',
  markers: {
    launch: 2,
    melee: 8,
    broadside: 16,
    belly: 25,
    eye: 31,
    shields: 36,
    scramble: 44,
    trench: 52,
    breakaway: 58.5,
  },
  sections,
  createAudio,
  post: {
    clearColor: 0x110e22,
    bloom: { strength: 0.48, threshold: 0.82, radius: 0.31 },
    vignette: { inner: 0.45, outer: 1.13, strength: 0.38 },
  },
  createRuntime(ctx) {
    const { camera, scene, bus, hud } = ctx;
    const state = flightLog(),
      gameplay = createBroadsideGameplay(bus, state);
    const field = battlefield(scene, camera, state),
      combat = combatVisuals(scene, camera, bus);
    let next = 0,
      until = -1,
      now = 0;
    const say = (words: string, hold: number) => {
      hud.setCallout(words);
      until = now + hold;
    };
    const orders: [number, string, number][] = [
      [0.2, 'ARK ROYAL  /  CATAPULT GREEN', 1.65],
      [12.3, 'PORT BATTERY  /  SALVO AWAY', 1.6],
      [21.0, 'RAKE THE VENTRAL GUNS', 1.7],
      [33.1, 'FLAGSHIP  /  BREAK THREE SHIELD GENERATORS', 2.5],
      [42.8, 'ESCORTS LAUNCHING', 1.55],
    ];
    const off = [
      bus.on('runstart', () => {
        next = 0;
        until = -1;
      }),
      bus.on('bossphase', ({ phase }) => {
        if (phase === 'exposed') say('SHIELD DOWN  /  ROUND THE BOW', 2.15);
        if (phase === 'destroyed') say('CHAIN REACTION  /  BREAK AWAY', 2.45);
      }),
      bus.on('stage', () => say('MAIN REACTOR OPEN  /  FIRE AGAIN', 1.1)),
      bus.on('runend', () => {
        hud.setCallout('');
        until = -1;
      }),
    ];
    const game = createLockOnRunner({ ...ctx, level: gameplay, visuals: combat.factories });
    field.update(0, 0);
    let last = 0;
    return {
      update(dt, elapsed) {
        now = elapsed;
        game.update(dt);
        if (game.state === 'running') {
          const t = state.time;
          while (next < orders.length && t >= orders[next][0]) {
            say(orders[next][1], orders[next][2]);
            next++;
          }
          if (last < 48 && t >= 48)
            say(
              state.exposed ? 'TRENCH CLEAR  /  THREE REACTORS' : 'SHIELD HOLDS  /  COVER THE WITHDRAWAL',
              2.2,
            );
          if (last < 58.4 && t >= 58.4 && state.cores === 3) say('ENEMY LINE BROKEN', 1.5);
          last = t;
        }
        if (until >= 0 && now >= until) {
          hud.setCallout('');
          until = -1;
        }
        field.update(state.time, elapsed);
        combat.update(dt);
      },
      dispose() {
        game.dispose();
        combat.dispose();
        off.forEach((f) => f());
        scene.remove(field.world);
        scene.fog = null;
        field.world.traverse((o) => {
          if ('isInstancedMesh' in o && 'dispose' in o && typeof o.dispose === 'function') o.dispose();
        });
      },
    };
  },
};
