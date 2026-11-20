import {
  AmbientLight, Color, DirectionalLight, FogExp2, Group, HemisphereLight, MathUtils, Mesh, Object3D, Quaternion, Vector3,
  type BufferGeometry, type Material, type PerspectiveCamera, type Scene,
} from 'three';
import { createPendingVisualRecords } from '../../../engine/visual-kit';
import type { VisualFactories } from '../../../engine/types';
import type { EventBus } from '../../../events';
import { MARKERS, railZ, SPEED, TETHER_X, TETHER_Y } from '../timing';
import { createAtmosphere } from './atmosphere';
import { createCutter, createGrapnel, createKite, createSentry, createSlug, createTug } from './craft';
import { createEffects } from './effects';
import { hardwareBatch } from './geometry';
import { AMBER, PAPER, RED, createHardwarePalette } from './palette';
import { createLetter, createSightKit } from './sights';
import { createClimber, createDock, createTether } from './station';

const SKY_KEYS = [
  // time, zenith, nadir, cloud light, cloud shade, fog density, cloud cover
  [0,    0x243447, 0x77848b, 0xb6b9b0, 0x354451, .0130, .94],
  [10,   0x34485d, 0x9fa9a8, 0xc1c4bc, 0x3c495a, .0128, .98],
  [13.5, 0x8298a5, 0xb3c2c5, 0xd5dbd6, 0x798590, .0135, 1],
  [15.8, 0x376799, 0xa2c9df, 0xf1edda, 0x7d9bb4, .0058, .66],
  [23,   0x16467f, 0x6a9dbd, 0xe1e4df, 0x8196b3, .0040, .46],
  [29,   0x151e4d, 0x4973ad, 0xe3e7e0, 0x60789e, .0028, .31],
  [34.5, 0x0c142e, 0x243d71, 0xd8e4e8, 0x435b82, .0014, .13],
  [40,   0x050913, 0x111c37, 0xd6e5ec, 0x424c67, .0001, 0],
] as const;

const skyColors = SKY_KEYS.map(([, top, bottom, sun, shade]) => [top, bottom, sun, shade].map((hex) => new Color(hex)));

export function createSkyhookVisuals(scene: Scene, camera: PerspectiveCamera, bus: EventBus) {
  const hardware = createHardwarePalette();
  const effects = createEffects();
  const sightKit = createSightKit();
  const atmosphere = createAtmosphere({
    zenith: new Color(), nadir: new Color(), cloudLit: new Color(), cloudShade: new Color(),
    ocean: new Color(0x235582), land: new Color(0x79876b), rim: new Color(0x85bfea), haze: new Color(0xf2e3cf),
    ice: 0xc2d8df, rain: 0xd8e8ef,
  });
  const car = createClimber(hardware);
  const tether = createTether(hardware, [.7, 6, 14.03, 28.45].map(railZ));
  const dock = createDock(hardware, railZ(MARKERS.approach + 1.45));
  const grapnel = createGrapnel(hardware);
  const root = new Group();
  root.name = 'Skyhook';
  const oldFog = scene.fog;
  const fog = new FogExp2(0x758891, .013);
  scene.fog = fog;

  const sun = new DirectionalLight(0xffebd4, 2.55);
  sun.position.set(-36, 49, 32);
  const bounce = new HemisphereLight(0xe3ecfb, 0x4a5368, 1.4);
  const fill = new AmbientLight(0xfff0db, .28);
  root.add(atmosphere.root, tether.root, sun, bounce, fill, car, dock.root, effects.root);
  scene.add(root);

  const models = {
    kite: createKite(hardware), cutter: createCutter(hardware), sentry: createSentry(hardware),
    tug: createTug(hardware), grapnel: grapnel.root, slug: createSlug(hardware),
  };
  const letters = new Map<string, Group>();
  const projectile = hardwareBatch();
  projectile.round(hardware.lamp, .115, .58, [0, 0, .05], undefined, 6);
  projectile.round(hardware.iceLamp, .077, .68, [0, 0, .16], undefined, 6, .045);
  const shot = projectile.finish('Kinetic tracer');

  type Sight = ReturnType<typeof sightKit.makeTargetSight>;
  type Target = { mesh: Object3D; kind: string; sight: Sight; age: number; locks: number; denied: number };
  const sights = new WeakMap<Object3D, Target>();
  const records = createPendingVisualRecords<Target, Target>({ createRecord: (record) => record });
  const temp = new Vector3();
  const inverted = new Quaternion();
  const deckImpulse = new Vector3();
  let beat = 0;
  let elapsed = 0;
  let bossKilledAt = Infinity;
  let falling = false;
  let shake = 0;
  let recoil = 0;
  let lastVolley = -1;
  let weatherStrike = 0;
  let wreckSparks = 0;

  const hooks = [
    bus.on('runstart', () => {
      records.clear({ pending: true });
      effects.reset(camera);
      bossKilledAt = Infinity;
      falling = false;
      grapnel.root.removeFromParent();
      grapnel.root.scale.setScalar(1);
      deckImpulse.set(0, 0, 0);
      beat = recoil = shake = weatherStrike = wreckSparks = 0;
      lastVolley = -1;
    }),
    bus.on('beat', ({ isDownbeat, beatNumber }) => {
      beat = isDownbeat ? 1 : .30;
      if (isDownbeat && (beatNumber === 4 || beatNumber === 20 || beatNumber === 28) && elapsed < 15) weatherStrike = 1;
    }),
    bus.on('spawn', ({ enemyId, kind, worldPosition }) => {
      records.claim(enemyId);
      if (kind !== 'letter') {
        effects.pulse(worldPosition, kind === 'cutter' ? RED : PAPER, kind === 'grapnel' ? 3 : 1.7, kind === 'grapnel' ? 6 : 2.4, .48, .65);
      }
    }),
    bus.on('lock', ({ enemyId, worldPosition, lockCount }) => {
      const record = records.get(enemyId);
      if (record) record.locks += 1;
      effects.pulse(worldPosition, AMBER, .42, 1.65, .23, .83);
      if (lockCount === 6) recoil = .39;
    }),
    bus.on('unlock', ({ enemyId }) => {
      const record = records.get(enemyId);
      if (record) record.locks = 0;
    }),
    bus.on('fire', ({ volleyId, volleySize, worldPosition, targetPosition, letter }) => {
      effects.fire(worldPosition, targetPosition, volleySize);
      if (volleyId === lastVolley || letter) return;
      lastVolley = volleyId ?? -1;
      recoil = volleySize === 6 ? 1.35 : .26 + volleySize * .08;
      effects.pulse(worldPosition, AMBER, .2, volleySize === 6 ? 2.4 : .68, .21, .6);
    }),
    bus.on('hit', ({ enemyId, worldPosition, lethal }) => {
      const boss = records.get(enemyId)?.kind === 'grapnel';
      effects.burst(worldPosition, boss ? 13 : 7, lethal ? 10 : 7);
      effects.pulse(worldPosition, AMBER, .35, boss ? 3.75 : 1.7, .28, .86);
      if (boss) shake += .13;
    }),
    bus.on('stage', ({ enemyId, worldPosition }) => {
      if (records.get(enemyId)?.kind !== 'grapnel') return;
      shake += .55;
      effects.pulse(worldPosition, RED, 1.9, 7.3, .66, .83);
      effects.burst(worldPosition, 24, 35, 1.4);
    }),
    bus.on('kill', ({ enemyId, worldPosition, letter }) => {
      const record = records.get(enemyId);
      records.delete(enemyId);
      if (record?.kind === 'grapnel') {
        bossKilledAt = elapsed;
        falling = true;
        shake += 1.15;
        wreckSparks = 0;
        root.attach(grapnel.root);
        effects.pulse(worldPosition, AMBER, 2.8, 18, .94, .92);
        effects.burst(worldPosition, 34, 81, 2.9);
      } else {
        effects.burst(worldPosition, letter ? 5 : 12, letter ? 13 : 21, letter ? 1.2 : 1.5);
        effects.pulse(worldPosition, PAPER, .9, letter ? 1.5 : 2.8, .40, .66);
      }
    }),
    bus.on('miss', ({ enemyId, worldPosition }) => {
      const record = records.get(enemyId);
      records.delete(enemyId);
      if (record?.kind === 'cutter') effects.burst(worldPosition, 9, 20, .75);
      effects.pulse(worldPosition, RED, .85, 1.90, .29, .44);
    }),
    bus.on('reject', () => { recoil = .22; }),
    bus.on('playerhit', ({ healthRemaining }) => {
      shake += healthRemaining === 0 ? 1.5 : .88;
      deckImpulse.set(TETHER_X, TETHER_Y + 1.58, camera.position.z - 6.2);
      effects.burst(deckImpulse, 11, 33, 1.1);
    }),
  ];

  const factory: VisualFactories = {
    createEnemyMesh(kind, letter) {
      const mesh = new Group();
      let model: Group;
      if (kind === 'letter') {
        const character = letter ?? '!';
        const template = letters.get(character) ?? createLetter(hardware, character);
        letters.set(character, template);
        model = template.clone();
      } else {
        const template = models[kind as keyof typeof models];
        model = kind === 'grapnel' ? template : template.clone();
        if (kind === 'grapnel') {
          model.position.set(0, 0, 0);
          model.rotation.set(0, 0, 0);
          model.scale.setScalar(1);
          grapnel.update(0, 0, false, 1);
        }
      }
      const sight = sightKit.makeTargetSight(kind === 'letter', kind === 'cutter' || kind === 'slug', kind === 'grapnel');
      mesh.add(model, sight.root);
      const record = { mesh, kind, sight, age: 0, locks: 0, denied: 0 };
      sights.set(mesh, record);
      records.enqueue(record);
      return mesh;
    },
    setEnemyLocked(mesh, locked) {
      const target = sights.get(mesh);
      if (target && !locked) target.locks = 0;
    },
    setEnemyDenied(mesh) {
      const target = sights.get(mesh);
      if (target) target.denied = .45;
    },
    createProjectileMesh() { return shot.clone(); },
    createReticle: sightKit.createReticle,
    setReticleActive: sightKit.setReticleActive,
  };

  function updateAtmosphere(dt: number, seconds: number, running: boolean, idleClock: number) {
    const next = SKY_KEYS.findIndex(([time]) => time > seconds);
    const index = next > 0 ? next - 1 : SKY_KEYS.length - 2;
    const u = MathUtils.smoothstep(seconds, SKY_KEYS[index][0], SKY_KEYS[index + 1][0]);
    const [current, following] = [skyColors[index], skyColors[index + 1]];
    [atmosphere.zenith, atmosphere.nadir, atmosphere.cloudLit, atmosphere.cloudShade].forEach((node, i) => {
      node.value.copy(current[i]).lerp(following[i], u);
    });
    weatherStrike *= Math.exp(-dt * 9);
    const flash = weatherStrike * (.18 + .11 * Math.sin(idleClock * 69));
    atmosphere.cloudLit.value.multiplyScalar(1 + flash);
    fog.color.copy(atmosphere.nadir.value).lerp(atmosphere.zenith.value, .33);
    const density = MathUtils.lerp(SKY_KEYS[index][5], SKY_KEYS[index + 1][5], u);
    fog.density = density;
    atmosphere.weather.value = MathUtils.lerp(SKY_KEYS[index][6], SKY_KEYS[index + 1][6], u);
    atmosphere.sunlight.value = MathUtils.smoothstep(seconds, 12, 18) * (1 - .94 * MathUtils.smoothstep(seconds, 28, 39));
    atmosphere.orbit.value = MathUtils.smoothstep(seconds, 26.7, 39.8);
    const breakFront = MathUtils.smoothstep(seconds, 10, 13.6) * (1 - MathUtils.smoothstep(seconds, 13.9, 16.7));
    atmosphere.vaporStrength.value = atmosphere.weather.value * .21 + breakFront * .31;
    const thin = MathUtils.smoothstep(seconds, 23, 31);
    const settle = 1 - MathUtils.smoothstep(seconds, 54, 59);
    const drift = running ? -camera.position.z : -camera.position.z + (seconds === 0 ? idleClock * 1.5 : 0);
    const lightning = {
      opacity: flash > .07 && seconds < 14.5 ? Math.min(.82, flash * 3.6) : 0,
      x: seconds > 9 ? 48 : 0,
      bend: seconds > 11 ? .22 : -.13,
    };
    atmosphere.update(camera, running ? seconds : seconds + (seconds === 0 ? idleClock * .5 : 0), drift, SPEED.speedAt(seconds), thin, settle, lightning);
    const daytime = MathUtils.smoothstep(seconds, 12, 17);
    const interior = MathUtils.smoothstep(seconds, 55.3, 57.15);
    sun.intensity = MathUtils.lerp(1.05 + daytime * 1.95 + flash, .42, interior);
    bounce.intensity = MathUtils.lerp(1.32 - daytime * .60, 1.3, interior);
    fill.intensity = .38 + interior * .42;
  }

  function updateTarget(record: Target, dt: number) {
    const { sight, mesh, kind } = record;
    record.age += dt;
    record.denied = Math.max(0, record.denied - dt);
    const boss = kind === 'grapnel';
    const letter = kind === 'letter';
    const distance = camera.position.distanceTo(mesh.position);
    const radius = boss ? Math.max(2.2, distance * .031) :
      letter ? 1.24 : kind === 'slug' ? Math.max(.68, distance * .03) :
      Math.max(kind === 'kite' ? 1.65 : 1.88, distance * .038);
    const exposed = !boss || mesh.userData.exposed === true;
    const attack = Number(mesh.userData.attack ?? 0);
    const locked = record.locks > 0;
    const denied = record.denied > 0;
    sight.root.quaternion.copy(inverted.copy(mesh.quaternion).invert()).multiply(camera.quaternion);
    sight.root.scale.setScalar(radius * (1 + .22 * Math.exp(-record.age * 10)));
    sight.denied.visible = denied && Math.sin(record.denied * 42) > -.4;
    sight.acquire.visible = locked && !denied;
    sight.acquire.scale.setScalar(.98 - Math.min(record.locks, 6) * .034);
    sight.standby.visible = !locked && !denied && exposed;
    sight.standby.scale.setScalar(1 + attack * .19 * Math.sin(record.age * 20));
    const integrity = Number(mesh.userData.integrity ?? 1);
    sight.pips.forEach((pip, i) => { pip.visible = (boss || integrity > 1) && i < integrity; });
    if (boss) {
      grapnel.update(Number(mesh.userData.gait), Number(mesh.userData.phase), exposed, dt);
      if (integrity < 5 && Math.floor(record.age * 8) !== Math.floor((record.age - dt) * 8)) effects.burst(mesh.position, 5, 3, 1.5);
    }
  }

  return {
    factory,
    update(dt: number, seconds: number, running: boolean, idleClock: number) {
      elapsed = seconds;
      beat *= Math.exp(-dt * 5);
      recoil *= Math.exp(-dt * 11);
      shake *= Math.exp(-dt * 4.3);
      const driftTime = seconds > 0 ? seconds : idleClock;
      const vibration = 1 - MathUtils.smoothstep(seconds, 54, 59.8);
      const heave = (Math.sin(driftTime * 5.1) * .072 + beat * .032 - recoil * .10) * vibration;
      car.position.set(0, -1.88 + heave, camera.position.z + .49 + recoil * .33 * vibration);
      car.rotation.z = (Math.sin(driftTime * 6.9) * .005 + Math.sin(driftTime * 27) * shake * .027) * vibration;
      tether.update(camera.position.z);
      const entrance = Math.max(MARKERS.contact + 9.6, bossKilledAt + .36);
      dock.open(MathUtils.smoothstep(seconds - entrance, .14, 1.64));
      updateAtmosphere(dt, seconds, running, idleClock);
      for (const record of records.values()) updateTarget(record, dt);
      if (falling) {
        const age = seconds - bossKilledAt;
        grapnel.root.position.x -= dt * (4 + age * 4);
        grapnel.root.position.y += dt * (4.3 - age * 2.65);
        grapnel.root.position.z += dt * (7 + age * 3.3);
        grapnel.root.rotation.z += dt * (.29 + age * .38);
        grapnel.root.rotation.y += dt * .5;
        grapnel.update(0, 2, true, dt);
        if (age < 3.2 && age > wreckSparks) {
          wreckSparks += .16;
          temp.copy(grapnel.root.position).x += Math.sin(age * 11) * 3;
          effects.burst(temp, 11, 7, 1.8);
        }
        if (age > 4.5) {
          falling = false;
          grapnel.root.removeFromParent();
        }
      }
      effects.update(dt, camera);
    },
    cameraFeel() { return { shake, recoil }; },
    dispose() {
      hooks.forEach((off) => off());
      effects.reset(camera);
      effects.root.removeFromParent();
      const geometries = new Set<BufferGeometry>();
      const materials = new Set<Material>();
      for (const group of [root, ...Object.values(models), ...letters.values(), shot]) {
        group.traverse((object) => {
          if (object instanceof Mesh || 'geometry' in object) {
            const drawable = object as Mesh;
            geometries.add(drawable.geometry);
            const slots = Array.isArray(drawable.material) ? drawable.material : [drawable.material];
            slots.forEach((material) => materials.add(material));
            if ('isInstancedMesh' in drawable && drawable.isInstancedMesh) (drawable as import('three').InstancedMesh).dispose();
          }
        });
      }
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      Object.values(hardware).filter((material) => !materials.has(material)).forEach((material) => material.dispose());
      sightKit.dispose();
      effects.dispose();
      root.removeFromParent();
      scene.fog = oldFog;
      records.clear({ pending: true });
    },
  };
}
