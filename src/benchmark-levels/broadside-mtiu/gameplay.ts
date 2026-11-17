import { MathUtils, Quaternion, Vector3 } from 'three';
import type { Hud } from '../../ui/hud';
import type { EventBus } from '../../events';
import type { LockOnEnemyUpdate, LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner-types';
import { updateHostileShotImpact, type HostileShotImpactState } from '../../engine/hostile-shot';
import { coreMounts, defenseMounts, shieldMounts } from './battle-plan';
import { rail, railProgress, updateDeckCamera, updateFlightCamera } from './flight';
import { BPM, duration, markers, music } from './timing';

export type Kind = 'needle' | 'specter' | 'bomber' | 'turret' | 'shell' | 'generator' | 'reactor';
type Craft = 'needle' | 'specter' | 'bomber';
type Mount = 'turret' | 'generator' | 'reactor';
type Lane = readonly [x: number, y: number];
type Data =
  | { type: 'craft'; x: number; y: number; index: number; ingress: number }
  | { type: 'mount'; index: number }
  | { type: 'shell'; x: number; y: number };

type Update = LockOnEnemyUpdate<Kind, Data>;
type Spawn = LockOnSpawnEntry<Kind, Data>;

const waveA: Lane[] = [[-0.78, 0.5], [-0.38, 0.11], [0.1, -0.48], [0.6, -0.62], [0.75, 0.32], [0.37, 0.64]];
const waveB: Lane[] = [[0.77, 0.52], [0.48, -0.29], [-0.06, 0.63], [-0.61, -0.52], [-0.77, 0.41]];
const waveC: Lane[] = [[-0.66, -0.63], [-0.68, 0.51], [-0.2, 0.55], [0.37, -0.55], [0.72, 0.25], [0.68, -0.61]];
const escortLanes: Lane[] = [[0.77, 0.48], [0.54, -0.52], [0.02, -0.59], [0.09, 0.65]];
const waveD: Lane[] = [[0.68, 0.53], [0.57, -0.52], [-0.25, -0.56], [-0.78, -0.12], [-0.5, 0.58], [0.19, 0.71]];

function flight(time: number, kinds: Craft[], lanes: Lane[], ingress: number, rhythm = [0, 1, 2, 4, 5, 6]): Spawn[] {
  return kinds.map((kind, index) => ({
    kind, time: time + music.beats(rhythm[index] / 4),
    data: { type: 'craft', x: lanes[index][0], y: lanes[index][1], index, ingress },
    hitPoints: kind === 'bomber' ? 2 : 1,
  }));
}

function mount(kind: Mount, index: number, bar: number, beat: number, hitStages: number[]): Spawn {
  return { kind, time: music.bar(bar, beat), hitStages, data: { type: 'mount', index } };
}

function shell(bar: number, beat: number, x: number, y: number): Spawn {
  return { kind: 'shell', time: music.bar(bar, beat), data: { type: 'shell', x, y }, countsTowardTotal: false };
}

const timeline: Spawn[] = [
  ...flight(music.bar(0, 2), ['needle', 'needle', 'needle'], [[-0.58, 0.45], [0.08, 0.56], [0.63, 0.31]], -1, [0, 2, 4]),
  ...flight(music.bar(2), ['needle', 'needle', 'specter', 'specter', 'needle', 'needle'], waveA, -1),
  ...flight(music.bar(3, 2), ['specter', 'specter', 'needle', 'needle', 'bomber'], waveB, 1),
  ...flight(music.bar(5), ['needle', 'specter', 'bomber', 'needle', 'specter'], waveC, -1, [0, 1, 3, 7, 8]),
  shell(5, 3, -0.63, -0.49),
  ...flight(music.bar(6, 2), ['needle', 'needle', 'specter', 'specter', 'needle', 'needle'], waveD, -1),
  ...flight(music.bar(8), ['bomber', 'specter', 'needle', 'bomber', 'needle'], waveB, -1),
  shell(8, 3, 0.63, 0.68),
  ...flight(music.bar(9, 3), ['specter', 'needle', 'needle', 'specter', 'bomber', 'needle'], waveA, 1, [0, 1, 2, 6, 7, 8]),
  ...flight(music.bar(11), ['needle', 'specter', 'needle', 'specter'], [[-0.72, -0.47], [-0.33, 0.15], [0.36, -0.45], [0.76, 0.30]], 1),
  mount('turret', 0, 11, 0, [1]), mount('turret', 1, 11, 3, [1]),
  mount('turret', 2, 12, 2, [2]), mount('turret', 3, 13, 0, [1]),
  shell(12, 2, -0.55, 0.43),
  ...flight(music.bar(13, 3), ['needle', 'specter', 'specter', 'bomber'], waveD, 1),
  ...flight(music.bar(15, 3), ['needle', 'needle', 'specter'], [[-0.68, -0.32], [0.61, 0.6], [0.21, -0.47]], -1, [0, 3, 7]),
  ...flight(music.bar(17), ['bomber', 'needle', 'specter', 'needle', 'needle'], waveB, -1),
  mount('generator', 0, 18, 2, [1]), mount('generator', 1, 19, 2, [1]),
  mount('generator', 2, 20, 2, [2]),
  shell(18, 3, -0.59, -0.53), shell(20, 2, 0.64, 0.55), shell(21, 3, -0.58, 0.44),
  ...flight(music.bar(22, 3), ['specter', 'needle', 'needle', 'bomber', 'specter', 'needle'], [[-0.57, -0.62], [-0.31, 0.52], [0.13, 0.49], [0.37, -0.55], [0.72, 0.25], [0.68, -0.61]], -1),
  ...flight(music.bar(24, 1), ['needle', 'specter', 'needle', 'specter', 'bomber'], waveD, 1),
  mount('reactor', 0, 25, 2.5, [1]), mount('reactor', 1, 26, 1.5, [1]), mount('reactor', 2, 26, 2, [1, 1]),
].sort((a, b) => a.time - b.time);

export type BattleState = {
  time: number;
  running: boolean;
  shields: Set<number>;
  cores: Set<number>;
  turrets: Set<number>;
  exposedAt: number;
  destroyedAt: number;
};

export function createEngagement(bus: EventBus, hud?: Hud, baseFov = 62) {
  const state: BattleState = {
    time: 0, running: false, shields: new Set(), cores: new Set(), turrets: new Set(),
    exposedAt: Infinity, destroyedAt: Infinity,
  };
  const entries = timeline.map((entry) => ({ ...entry }));
  const byId = new Map<number, { kind: string; index: number }>();
  const mountedKinds: Partial<Record<Kind, readonly { x: number; y: number; z: number }[]>> = {
    turret: defenseMounts, generator: shieldMounts, reactor: coreMounts,
  };
  const passedGenerators = new Set<number>();
  const escortQueue: Spawn[] = [];
  let calloutUntil = 0;
  let lastSection = -1;
  let intercepted = 0;
  const flightOrientation = new Quaternion();
  const v = new Vector3();
  const phaseNotes: Array<[number, string]> = [
    [0, 'Launch clearance • Fly the gaps'],
    [markers.merge, 'Carrier wings incoming'],
    [markers.broadside, 'Fly beneath the friendly broadside'],
    [markers.keel, 'Keel scrape • Target the batteries'],
    [markers.eye, 'Hold formation'],
    [markers.shield, 'Flagship • Break all three shield generators'],
    [markers.turn, 'Coming around for the trench'],
    [markers.trench, 'Trench run • Strike the three power relays'],
    [markers.withdrawal, 'Withdraw • Flagship still operational'],
  ];

  function callout(text: string, seconds = 2.7) {
    hud?.setCallout(text);
    calloutUntil = state.time + seconds;
  }

  const off = [
    bus.on('runstart', () => {
      state.running = true;
      state.time = 0;
      state.shields.clear();
      state.cores.clear();
      state.turrets.clear();
      state.exposedAt = Infinity;
      state.destroyedAt = Infinity;
      passedGenerators.clear();
      byId.clear();
      escortQueue.length = 0;
      intercepted = 0;
      lastSection = -1;
      calloutUntil = 0;
    }),
    bus.on('runend', () => { state.running = false; hud?.setCallout(''); }),
    bus.on('spawn', ({ enemyId, kind }) => {
      if (kind === 'shell') byId.set(enemyId, { kind, index: -1 });
      if (kind === 'generator' || kind === 'reactor' || kind === 'turret') {
        if (kind === 'generator' && state.time < markers.shield + 1.5) bus.emit('bossphase', { phase: 'summoned' });
      }
    }),
    bus.on('kill', ({ enemyId }) => {
      const target = byId.get(enemyId);
      byId.delete(enemyId);
      if (!target) return;
      const { kind, index } = target;
      if (kind === 'shell') intercepted += 1;
      if (kind === 'turret') state.turrets.add(index);
      if (kind === 'generator') {
        passedGenerators.add(index);
        state.shields.add(index);
        if (state.shields.size === shieldMounts.length) {
          state.exposedAt = state.time;
          escortQueue.push(...flight(state.time + 0.12, ['needle', 'specter', 'needle', 'specter'], escortLanes, -1));
          callout('Shield down • Escorts breaking from the bays', 3);
          bus.emit('bossphase', { phase: 'exposed' });
        } else callout(`Shield generators ${state.shields.size} / 3`, 1.45);
      }
      if (kind === 'reactor') {
        state.cores.add(index);
        if (state.cores.size === coreMounts.length) {
          state.destroyedAt = state.time;
          callout('Flagship destroyed • Enemy line breaking', 5);
          bus.emit('bossphase', { phase: 'destroyed' });
        } else callout(`Power relays ${state.cores.size} / 3`, 1.35);
      }
    }),
    bus.on('miss', ({ enemyId }) => {
      const target = byId.get(enemyId);
      if (target?.kind === 'generator') passedGenerators.add(target.index);
      byId.delete(enemyId);
    }),
  ];

  function updateEnemy(context: Update) {
    const { enemy, runTime, age, camera, enemyState, damagePlayer } = context;
    const { kind, mesh, entry } = enemy;
    const { data } = entry;
    while (escortQueue[0]?.time <= runTime) {
      const escort = escortQueue.shift()!;
      context.spawnEnemy(escort);
    }
    if (data.type === 'mount') {
      const point = mountedKinds[kind]![data.index];
      if (age === 0) byId.set(enemy.id, { kind, index: data.index });
      mesh.position.set(point.x, point.y, point.z);
      mesh.quaternion.copy(flightOrientation);
      entry.lockable = kind === 'turret' || (kind === 'generator' && (data.index === 0 || passedGenerators.has(data.index - 1)))
        || (kind === 'reactor' && state.shields.size === shieldMounts.length);
      mesh.userData.standby = !entry.lockable;
      return kind === 'reactor' ? (age > 0.8 && mesh.position.z < camera.position.z - 4) || runTime >= markers.withdrawal + 0.1
        : age > 0.8 && mesh.position.z > camera.position.z + 4;
    }

    if (data.type === 'shell') {
      const life = 2.7;
      const flightState = enemyState(() => ({ impact: {} as HostileShotImpactState, velocity: new Vector3() }));
      const approach = MathUtils.clamp(age / life, 0, 1);
      const depth = MathUtils.lerp(40, 3.6, approach);
      const spread = depth * (1 - approach) ** 0.8;
      place(mesh.position, camera.position, data.x * spread * 0.66, data.y * spread * 0.48, depth);
      mesh.quaternion.copy(flightOrientation).multiply(shellRoll(age));
      const impact = updateHostileShotImpact({
        state: flightState.impact, camera, position: mesh.position, velocity: flightState.velocity,
        age, intercepted: (mesh.userData.lockCount as number | undefined ?? 0) > 0,
        config: { hitDistance: 5.8, impactBrake: 0.47, damageDistance: 2.2 },
      });
      if (impact.phase === 'braking' && impact.damaged) {
        damagePlayer();
        return true;
      }
      return age > 4;
    }

    const clearance = 1 - 0.34 * MathUtils.smoothstep(runTime, 47, 49) * (1 - MathUtils.smoothstep(runTime, 51, 51.8));
    const baseLifespan = kind === 'needle' ? 3.9 : kind === 'specter' ? 4.45 : 4.9;
    const nearTrench = entry.time >= music.bar(24, 1);
    const lifespan = nearTrench ? baseLifespan * 0.76 : baseLifespan;
    const progress = age / lifespan;
    const active = MathUtils.clamp(progress, 0, 1);
    const fold = (1 - MathUtils.smoothstep(age, 0, 0.88)) * data.ingress;
    const depth = 41 - active * 31 + 2.4 * Math.sin(age * 2 + data.index);
    const width = depth * 0.88;
    const height = depth * 0.49;
    const phase = data.index * 1.21;
    let x = data.x;
    let y = data.y;
    let bank = 0;
    let pitch = 0;
    if (kind === 'needle') {
      const slash = MathUtils.smoothstep(age, 0.95, 2.8);
      x += fold * 0.48 - data.x * slash * 0.92;
      y += Math.sin(age * 2.25 + phase) * 0.09 + Math.sign(data.y) * slash * 0.35;
      bank = data.ingress * (0.43 - slash * 1.17);
      pitch = -0.12;
    } else if (kind === 'specter') {
      const corkscrew = age * 3.1 + phase;
      x += fold * 0.29 + Math.cos(corkscrew) * 0.19;
      y += Math.sin(corkscrew) * 0.26;
      bank = corkscrew;
      pitch = Math.sin(corkscrew) * 0.22;
    } else {
      x += fold * 0.38 + Math.sin(age * 0.92 + phase) * 0.12;
      y += -0.25 * Math.exp(-age * 1.4) + Math.sin(age * 1.34 + phase) * 0.11;
      bank = Math.sin(age * 1.65 + phase) * 0.22;
      pitch = 0.24 * Math.exp(-age);
    }
    const escape = MathUtils.smoothstep(progress, 0.78, 1);
    x += Math.sign(data.x || data.ingress) * escape * 0.7;
    y += Math.sign(data.y) * escape * 0.48;
    place(mesh.position, camera.position, x * width * clearance, y * height, depth);
    mesh.quaternion.copy(flightOrientation);
    mesh.rotateY(0.22 * Math.sin(age * 1.8 + phase) + fold * 0.45);
    mesh.rotateX(pitch);
    mesh.rotateZ(bank);
    return age >= lifespan;
  }

  const axis = new Vector3(0, 0, 1);
  const spin = new Quaternion();
  function shellRoll(age: number) {
    return spin.setFromAxisAngle(axis, age * 3.8);
  }

  function place(out: Vector3, at: Vector3, x: number, y: number, depth: number) {
    out.copy(at).add(v.set(x, y, -depth).applyQuaternion(flightOrientation));
  }

  const level: LockOnRunnerLevel<Kind, Data> = {
    duration, bpm: BPM, createRail: () => rail, easeRunProgress: railProgress, spawnTimeline: entries,
    playerHealth: 5,
    lockRadiusNdc: 0.103,
    allowLockUndo: true,
    timing: { actionSfx: { enabled: true }, shotDelay: { pattern: 'linear', gapThirtyseconds: 1, releaseShare: 0.6 } },
    updateEnemy,
    updateAttractCamera({ camera, modeTime }) {
      updateDeckCamera(camera, modeTime, baseFov);
    },
    updateCameraEffects({ camera, runTime, runProgress }) {
      state.time = runTime;
      updateFlightCamera(camera, runTime, runProgress, baseFov, flightOrientation);
      const i = phaseNotes.findIndex(([start], index) => start <= runTime && (phaseNotes[index + 1]?.[0] ?? Infinity) > runTime);
      if (i !== lastSection) {
        lastSection = i;
        const message = i === 7 && state.shields.size < 3 ? 'Trench sealed • Flagship shield is still active' : phaseNotes[i][1];
        if (i !== 8 || !Number.isFinite(state.destroyedAt)) callout(message, 2.6);
      }
      if (runTime >= calloutUntil) { hud?.setCallout(''); calloutUntil = Infinity; }
    },
    scoreForHit(volley, enemy) {
      return (enemy.kind === 'generator' || enemy.kind === 'reactor' ? 165 : 55) + volley * 12;
    },
    scoreForKill(volley, enemy) {
      const value = { needle: 175, specter: 235, bomber: 410, shell: 175, turret: 390, generator: 850, reactor: 1350 };
      return value[enemy.kind] + (volley - 1) * 35;
    },
    scoreForVolley(results) {
      const kills = new Set(results.filter(({ enemy, killed }) => killed && enemy.hitPointsRemaining === 0).map(({ enemy }) => enemy.id)).size;
      return kills === 6 ? 2400 : kills >= 3 ? 60 * kills * kills : 0;
    },
    rankForRun(score) {
      if (state.cores.size < 3) return '—';
      return score >= 26500 ? 'S' : score >= 20000 ? 'A' : 'B';
    },
    detailsForRun() {
      return [
        state.cores.size === 3 ? 'VICTORY • FLAGSHIP DESTROYED'
          : state.shields.size === 3 ? 'FLAGSHIP DAMAGED • STRIKE INCOMPLETE' : 'ENEMY FLAGSHIP SURVIVED',
        `Generators ${state.shields.size}/3   ·   Power relays ${state.cores.size}/3`,
        `Keel batteries ${state.turrets.size}/4   ·   Shells intercepted ${intercepted}`,
      ];
    },
  };
  return { level, state, dispose: () => off.forEach((dispose) => dispose()) };
}

export function createBroadsideGameplay(bus: EventBus) {
  return createEngagement(bus).level;
}
