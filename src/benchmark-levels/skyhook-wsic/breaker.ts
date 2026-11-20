import { MathUtils, Vector3 } from 'three';
import type { EventBus } from '../../events';
import type { SkyhookSpawnData, SkyhookSpawnEntry, SkyhookUpdate } from './gameplay';
import { BEAT, CONTACT_TIME, IN_RANGE_TIME, MAW_OPEN_TIME, REACH_TIME, bar } from './timing';

// THE BREAKER — a salvage crawler the size of a tower block. It latches onto
// the tether far above at bar 20 and climbs down toward the car one beat at a
// time; the fight is a countdown you can see. Four leg clamps hold it to the
// tether. Shoot them off and it hangs by its jaws; when the jaws open to bite,
// the core is exposed. Break the core twice before bar 29 or it takes the car.
//
// The body is scenery driven by this state; only the clamps and the core are
// lockable targets, and they only exist once they are in gun range.

/** Height above the car (metres) against bars. The curve is the fight's clock. */
const DESCENT_KEYS: ReadonlyArray<readonly [number, number]> = [
  [bar(20), 340],
  [bar(21.5), 230],
  [bar(23), 96],
  [bar(25.5), 50],
  [bar(27.5), 26],
  [REACH_TIME, 0],
];

export const CLAMP_COUNT = 4;
export const CLAMP_RADIUS = 19;
export const CLAMP_DROP = 8; // clamps sit below the hull, toward the car
export const CORE_DROP = 5.6;
const CLAMP_SLIP = 9; // metres it loses when a clamp is shot off
const SLIP_RECOVERY = 4.2; // metres per second it claws back
const RECOIL_BEATS = 2;
const FINAL_STAGE_RESERVE = 3.0; // seconds always left to land the last volley

/** Boss bolt volleys: [bar, flight seconds]. Each fires a pair at the car. */
const BOLT_VOLLEYS: ReadonlyArray<readonly [number, number]> = [
  [22, 3.6],
  [24.5, 3.0],
  [26.5, 2.8],
];

export type BreakerState = {
  /** Latched on and visible. */
  active: boolean;
  /** Metres above the car, including slip. */
  height: number;
  slip: number;
  slipGoal: number;
  /** 0..1 inside the current step; 0 is the instant a leg slams down. */
  stepPhase: number;
  stepIndex: number;
  yaw: number;
  armed: boolean;
  clampAlive: boolean[];
  clampsSpawned: number;
  clampsAlive: number;
  coreSpawned: boolean;
  coreId: number;
  coreOpen: boolean;
  rage: boolean;
  recoilUntil: number;
  killedAt: number;
  reachedAt: number;
  position: Vector3;
};

export function createBreakerState(): BreakerState {
  return {
    active: false,
    height: DESCENT_KEYS[0][1],
    slip: 0,
    slipGoal: 0,
    stepPhase: 0,
    stepIndex: 0,
    yaw: 0,
    armed: false,
    clampAlive: [true, true, true, true],
    clampsSpawned: 0,
    clampsAlive: 0,
    coreSpawned: false,
    coreId: -1,
    coreOpen: false,
    rage: false,
    recoilUntil: -1,
    killedAt: -1,
    reachedAt: -1,
    position: new Vector3(),
  };
}

/** Shared with the visuals, which draw the body from it every frame. */
export const breaker: BreakerState = createBreakerState();

function resetBreaker() {
  Object.assign(breaker, createBreakerState(), { position: breaker.position.set(0, 0, 0) });
}

function smoothDescent(time: number) {
  if (time <= DESCENT_KEYS[0][0]) return DESCENT_KEYS[0][1];
  for (let i = 1; i < DESCENT_KEYS.length; i += 1) {
    if (time <= DESCENT_KEYS[i][0]) {
      const [t0, h0] = DESCENT_KEYS[i - 1];
      const [t1, h1] = DESCENT_KEYS[i];
      return MathUtils.lerp(h0, h1, (time - t0) / (t1 - t0));
    }
  }
  return 0;
}

export function createBreakerEntries(): SkyhookSpawnEntry[] {
  const director: SkyhookSpawnEntry = {
    time: CONTACT_TIME,
    kind: 'director',
    lockable: false,
    countsTowardTotal: false,
    data: { role: 'director' },
  };
  // The clamps arm in a four-note ripple on the eighth-note grid.
  const clamps: SkyhookSpawnEntry[] = [0, 1, 2, 3].map((socket) => ({
    time: IN_RANGE_TIME + socket * (BEAT / 2),
    kind: 'clamp',
    hitPoints: 2,
    data: { role: 'clamp', socket },
  }));
  return [director, ...clamps];
}

type BreakerOptions = {
  carPoint(context: SkyhookUpdate, target: Vector3): Vector3;
  fireBolt(context: SkyhookUpdate, fromWorld: Vector3, flight: number): void;
};

export function createBreaker(bus: EventBus, options: BreakerOptions) {
  const clampIds = new Map<number, number>();
  let coreEntry: SkyhookSpawnEntry | null = null;
  const scratch = new Vector3();
  const muzzle = new Vector3();

  bus.on('runstart', () => {
    resetBreaker();
    clampIds.clear();
    coreEntry = null;
  });

  bus.on('kill', ({ enemyId }) => {
    const socket = clampIds.get(enemyId);
    if (socket !== undefined) {
      clampIds.delete(enemyId);
      breaker.clampAlive[socket] = false;
      breaker.clampsAlive = Math.max(0, breaker.clampsAlive - 1);
      breaker.slipGoal += CLAMP_SLIP;
    }
    if (enemyId === breaker.coreId) {
      breaker.killedAt = lastRunTime;
      breaker.coreOpen = false;
    }
  });

  bus.on('stage', ({ enemyId }) => {
    if (enemyId !== breaker.coreId || !coreEntry) return;
    // First core break: the jaws slam shut and it comes down angry. The shut
    // time shrinks late in the fight so the last volley always has a window.
    const recoil = MathUtils.clamp(REACH_TIME - FINAL_STAGE_RESERVE - lastRunTime, 0.3, RECOIL_BEATS * BEAT);
    coreEntry.lockable = false;
    breaker.coreOpen = false;
    breaker.rage = true;
    breaker.recoilUntil = lastRunTime + recoil;
    breaker.slipGoal += CLAMP_SLIP * 0.7;
  });

  let lastRunTime = 0;

  function updateDirector(context: SkyhookUpdate) {
    const { enemy, runTime, age, camera } = context;
    const state = context.enemyState(() => ({ lastAge: 0, volley: 0, secondShotAt: -1, secondFlight: 0 }));
    const dt = Math.max(0, age - state.lastAge);
    state.lastAge = age;
    lastRunTime = runTime;

    // The director itself is never on screen: park it behind the camera.
    camera.getWorldDirection(scratch);
    enemy.mesh.position.copy(camera.position).addScaledVector(scratch, -60);

    breaker.active = true;
    breaker.armed = runTime >= IN_RANGE_TIME;
    if (breaker.killedAt >= 0) return false;

    // Descent: it moves on the beat (on the eighth once enraged). Each step
    // snaps down to where the curve will be at the next step and then holds.
    const stepSeconds = breaker.rage ? BEAT / 2 : BEAT;
    const stepFloat = runTime / stepSeconds;
    const stepIndex = Math.floor(stepFloat);
    const stepPhase = stepFloat - stepIndex;
    const lunge = 1 - (1 - Math.min(1, stepPhase / 0.42)) ** 3;
    const base = MathUtils.lerp(
      smoothDescent(stepIndex * stepSeconds),
      smoothDescent((stepIndex + 1) * stepSeconds),
      lunge,
    );
    breaker.stepPhase = stepPhase;
    breaker.stepIndex = stepIndex;

    breaker.slipGoal = Math.max(0, breaker.slipGoal - SLIP_RECOVERY * dt);
    breaker.slip += (breaker.slipGoal - breaker.slip) * Math.min(1, dt * 7);
    // Slip is relief, not a reprieve: it fades out as the deadline closes in.
    const slipScale = MathUtils.clamp((REACH_TIME - runTime) / 2.5, 0, 1);
    breaker.height = Math.max(0, base + breaker.slip * slipScale);
    breaker.yaw = Math.sin(runTime * 0.45) * 0.1;

    options.carPoint(context, breaker.position);
    breaker.position.z -= breaker.height;

    // Bolt volleys, a pair per phrase accent, second bolt a beat behind.
    if (state.volley < BOLT_VOLLEYS.length && runTime >= bar(BOLT_VOLLEYS[state.volley][0])) {
      const flight = BOLT_VOLLEYS[state.volley][1];
      fireFromHardpoint(context, state.volley * 2, flight);
      state.secondShotAt = runTime + BEAT;
      state.secondFlight = flight;
      state.volley += 1;
    }
    if (state.secondShotAt >= 0 && runTime >= state.secondShotAt) {
      fireFromHardpoint(context, state.volley * 2 + 1, state.secondFlight);
      state.secondShotAt = -1;
    }

    // Core: exposed once the clamps are gone and the jaws are low enough to bite.
    if (!breaker.coreSpawned && breaker.clampsSpawned >= CLAMP_COUNT && breaker.clampsAlive === 0 && runTime >= MAW_OPEN_TIME) {
      coreEntry = { time: runTime, kind: 'breaker', hitStages: [3, 6], data: { role: 'core' } };
      breaker.coreSpawned = true;
      breaker.coreOpen = true;
      breaker.coreId = context.spawnEnemy(coreEntry);
    }
    if (coreEntry && breaker.recoilUntil >= 0 && runTime >= breaker.recoilUntil) {
      coreEntry.lockable = true;
      breaker.coreOpen = true;
      breaker.recoilUntil = -1;
    }

    // It arrives.
    if (breaker.height <= 0.6) {
      if (breaker.reachedAt < 0) breaker.reachedAt = runTime;
      context.damagePlayer(Math.max(1, context.playerHealth));
    }
    return false;
  }

  // Hardpoints sit on the camera side of the hull so a bolt's whole flight is
  // in view rather than hidden behind the tether.
  const HARDPOINT_ANGLES = [215, 325, 250, 290].map((degrees) => (degrees * Math.PI) / 180);

  function fireFromHardpoint(context: SkyhookUpdate, index: number, flight: number) {
    const angle = HARDPOINT_ANGLES[index % HARDPOINT_ANGLES.length];
    muzzle.copy(breaker.position);
    muzzle.x += Math.cos(angle) * 9;
    muzzle.y -= Math.sin(angle) * 9;
    muzzle.z += 4;
    options.fireBolt(context, muzzle, flight);
  }

  function clampPosition(socket: number, target: Vector3) {
    const angle = Math.PI / 4 + socket * (Math.PI / 2) + breaker.yaw;
    return target.set(
      breaker.position.x + Math.cos(angle) * CLAMP_RADIUS,
      breaker.position.y - Math.sin(angle) * CLAMP_RADIUS,
      breaker.position.z + CLAMP_DROP,
    );
  }

  function updateClamp(context: SkyhookUpdate, data: Extract<SkyhookSpawnData, { role: 'clamp' }>) {
    const { enemy, age } = context;
    context.enemyState(() => {
      clampIds.set(enemy.id, data.socket);
      breaker.clampsSpawned += 1;
      breaker.clampsAlive += 1;
      return true;
    });
    clampPosition(data.socket, enemy.mesh.position);
    // A wounded clamp chatters against the tether.
    if (enemy.hitPointsRemaining < 2) {
      enemy.mesh.position.x += Math.sin(age * 31 + data.socket) * 0.16;
      enemy.mesh.position.y += Math.cos(age * 27 + data.socket) * 0.16;
    }
    enemy.mesh.quaternion.copy(context.camera.quaternion);
    enemy.mesh.rotateZ(Math.PI / 4 + data.socket * (Math.PI / 2));
    return false;
  }

  function updateCore(context: SkyhookUpdate) {
    const { enemy, age } = context;
    enemy.mesh.position.set(breaker.position.x, breaker.position.y, breaker.position.z + CORE_DROP);
    if (enemy.hitStageIndex > 0) {
      enemy.mesh.position.x += Math.sin(age * 23) * 0.12;
      enemy.mesh.position.y += Math.cos(age * 19) * 0.12;
    }
    enemy.mesh.quaternion.copy(context.camera.quaternion);
    enemy.mesh.userData.open = breaker.coreOpen;
    return false;
  }

  return {
    updateDirector,
    updateClamp,
    updateCore,
    clampPosition,
    killed: () => breaker.killedAt >= 0,
    summaryLine() {
      if (!breaker.active) return undefined;
      if (breaker.killedAt >= 0) return 'Breaker scrapped';
      if (breaker.reachedAt >= 0) return 'The Breaker took the car';
      return 'Breaker still on the line';
    },
  };
}
