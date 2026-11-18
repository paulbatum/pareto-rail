import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  DoubleSide,
  Fog,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three';
import { capital, cyan, flagship, flagshipCenter, lava } from './ships';
import { skyDome } from './sky';
import { randomStream, Shipyard, shipMesh } from './yard';
import { friendlyInterceptor, target } from './targets';
import { routePoint } from '../gameplay';
import { flameMap } from './combustion';

type FleetMember = {
  ship: Mesh;
  anchor: Vector3;
  yaw: number;
  roll: number;
  enemy: boolean;
  mobile: boolean;
};
type Salvo = {
  from: Vector3;
  to: Vector3;
  period: number;
  offset: number;
  size: number;
  enemy: boolean;
  length: number;
  speed: number;
};
type BattleState = { time: number; shields: number; cores: number; breakTime: number; exposed: boolean };
const friendly = 0x76f2ff,
  enemyShot = 0xff3552;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function shieldVeil() {
  const vertices: number[] = [];
  const point = (angle: number, z: number) => [44 + Math.cos(angle) * 50, Math.sin(angle) * 23, z - 906];
  for (let row = 0; row < 12; row++)
    for (let col = 0; col < 19; col++) {
      const a = (row * Math.PI) / 12,
        z = col * 15 - 140;
      const p = point(a, z + (row % 2) * 7.5),
        q = point(a + Math.PI / 12, z + 7.5 - (row % 2) * 7.5);
      vertices.push(...p, ...q, ...p, ...point(a, z + 15 + (row % 2) * 7.5));
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  return new LineSegments(
    g,
    new LineBasicMaterial({
      color: 0xff8a5c,
      transparent: true,
      opacity: 0.12,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
  );
}

export function battlefield(scene: Scene, camera: PerspectiveCamera, state: BattleState) {
  const world = new Group();
  scene.add(world);
  scene.fog = new Fog(0x4d324e, 170, 1650);
  camera.far = 4000;
  camera.updateProjectionMatrix();
  const sky = skyDome();
  world.add(sky);
  const rand = randomStream(387662),
    fleet: FleetMember[] = [],
    shots: Salvo[] = [];
  function addShip(
    enemy: boolean,
    carrier: boolean,
    x: number,
    y: number,
    z: number,
    length: number,
    yaw: number,
    roll: number,
    pitch: number,
    mobile = true,
  ) {
    const ship = capital(enemy, carrier, fleet.length % 3, !mobile);
    ship.name = (enemy ? 'Enemy' : 'Allied') + ' hull ' + fleet.length;
    ship.position.set(x, y, z);
    ship.scale.setScalar(length / 100);
    ship.rotation.set(pitch, yaw, roll, 'YXZ');
    world.add(ship);
    fleet.push({ ship, anchor: ship.position.clone(), yaw, roll, enemy, mobile });
    return ship;
  }
  addShip(false, true, 0, -11.5, 104, 257, 0, 0, 0, false);
  addShip(false, false, -58.5, 6, -278, 329, 0.018, 0, 0, false);
  addShip(true, false, 24, 34, -550, 266, 0.055, -0.045, -0.025, false);
  const capitalShip = flagship(),
    veil = shieldVeil();
  capitalShip.children.forEach((part, i) => {
    part.name = 'Flagship hull ' + i;
  });
  world.add(capitalShip, veil);
  // Deck and hull fixtures stay behind after a successful hit: an empty burnt socket.
  const mounts = new Shipyard();
  for (const [x, y, z] of [
    [22, 17, -499],
    [28, 17, -555],
    [12, 17, -610],
  ]) {
    mounts.box(x, y + 6.5, z, 4.8, 9.8, 7.1, 0x694b59);
    mounts.box(x, y + 2.4, z, 6, 0.85, 7.9, 0x996856);
  }
  for (const [x, z] of [
    [-4, -811],
    [-4.2, -885],
    [-3.8, -979],
  ]) {
    mounts.box(x + 8, 5.3, z, 12.1, 4.3, 5.9, 0x685066);
    mounts.box(x + 3.3, 5.3, z, 1.0, 6.2, 7.7, 0xa36d61);
  }
  for (const [x, z] of [
    [40, -1032],
    [49, -956],
    [42, -865],
  ]) {
    mounts.box(x, 0.62, z, 5.4, 2.75, 7.4, 0x443648);
    for (const dir of [-1, 1]) mounts.box(x + dir * 2.5, 2.1, z, 0.28, 0.3, 6.3, lava, 1.2, false);
  }
  const foundations = shipMesh(mounts);
  foundations.name = 'Battery foundations';
  world.add(foundations);
  // Close silhouettes are composed from the rail. The distant ships use a
  // much wider scattering volume, so the engagement also reads in reverse.
  const tableaux = [
    [0, -88, 25, -81, 142, -0.96, -0.12, 0.095],
    [1, 125, 45, -119, 172, 0.99, 0.15, -0.12],
    [1, -170, 59, -278, 188, -1.32, 0.29, 0.15],
    [0, 108, -42, -226, 146, 1.04, 0.23, -0.08],
    [0, 147, 83, -396, 173, -1.2, -0.1, 0.1],
    [1, 114, 8, -377, 129, 0.88, -0.15, 0.2],
    [0, -140, -48, -458, 160, -0.89, 0.22, -0.12],
    [1, -126, 48, -582, 194, 1.17, -0.2, 0.17],
    [1, 151, -49, -653, 219, -1.14, -0.12, 0.22],
    [0, -190, 2, -725, 189, -1.26, 0.22, -0.09],
    [1, 213, 31, -937, 181, 0.75, 0.15, 0.09],
    [0, -157, -60, -1010, 183, -1.05, -0.12, 0.13],
    [1, 112, 83, -1259, 189, 1.37, 0.12, -0.17],
    [0, -224, 42, -1174, 191, -0.93, 0.18, 0.09],
  ];
  for (const [e, x, y, z, l, a, b, p] of tableaux) addShip(!!e, !e && l % 2 === 0, x, y, z, l, a, b, p);
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    addShip(
      i % 3 === 0,
      i % 4 === 1,
      side * (235 + rand() * 680),
      (rand() - 0.47) * 390,
      345 - rand() * 1910,
      80 + rand() * 170,
      (rand() - 0.5) * 3.5,
      (rand() - 0.5) * 0.64,
      (rand() - 0.5) * 0.4,
    );
  }
  function salvo(
    from: Vector3,
    to: Vector3,
    period: number,
    offset: number,
    size: number,
    enemy: boolean,
    length: number,
    speed: number,
  ) {
    shots.push({ from, to, period, offset, size, enemy, length, speed });
  }
  for (let i = 3; i < fleet.length; i++) {
    const a = fleet[i],
      foes = fleet.filter(
        (s) =>
          s.enemy !== a.enemy &&
          Math.abs(s.anchor.z - a.anchor.z) < 550 &&
          Math.sign(s.anchor.x) !== Math.sign(a.anchor.x),
      );
    if (!foes.length) continue;
    for (let j = 0; j < 3; j++) {
      const b = foes[Math.floor(rand() * foes.length)];
      const from = a.anchor.clone().add(new Vector3((rand() - 0.5) * 44, rand() * 5, (rand() - 0.5) * 30));
      const to = b.anchor
        .clone()
        .add(new Vector3((rand() - 0.5) * 17, (rand() - 0.5) * 12, (rand() - 0.5) * 32));
      salvo(
        from,
        to,
        2.8 + rand() * 3.8,
        rand() * 7,
        0.38 + rand() * 0.43,
        a.enemy,
        8 + rand() * 15,
        145 + rand() * 94,
      );
    }
  }
  // The port cruiser sequentially unmasks twelve guns, sweeping over the cockpit.
  for (let i = 0; i < 12; i++) {
    const z = -141 - i * 21.4;
    salvo(
      new Vector3(-25, 13.4, z),
      new Vector3(182, 17 + i * 0.3, z - 32),
      2.0,
      (12.06 + i * 0.59) % 2,
      0.68,
      false,
      22,
      184,
    );
    salvo(
      new Vector3(-25, 13.4, z - 2.8),
      new Vector3(182, 18 + i * 0.3, z - 36),
      2.0,
      (12.14 + i * 0.59) % 2,
      0.46,
      false,
      17,
      194,
    );
  }
  for (let i = 0; i < 18; i++) {
    const z = -774 - i * 15;
    salvo(
      new Vector3(-1.2, 9, z),
      new Vector3(-88, 10 + rand() * 32, z + 28 + rand() * 48),
      1.65 + (i % 3) * 0.31,
      i * 0.69,
      0.28,
      true,
      7,
      86,
    );
  }
  const tracer = new InstancedMesh(
    new OctahedronGeometry(1),
    new MeshBasicMaterial({ color: 0xffffff }),
    shots.length,
  );
  const glints = new InstancedMesh(
    new OctahedronGeometry(1, 0),
    new MeshBasicMaterial({ color: 0xffffff }),
    shots.length * 2,
  );
  for (const mesh of [tracer, glints]) {
    mesh.frustumCulled = false;
    mesh.material.depthWrite = false;
    world.add(mesh);
  }
  const dummy = new Object3D(),
    vec = new Vector3(),
    forward = new Vector3(0, 0, 1),
    tone = new Color();
  // Distant squadrons peel away from their carriers in groups of three or five.
  const craftModel = target('rapier').children[0] as Mesh;
  const flights = new InstancedMesh(craftModel.geometry, craftModel.material, 72);
  flights.frustumCulled = false;
  world.add(flights);
  const trails = new InstancedMesh(
    new BoxGeometry(1, 1, 1),
    new MeshBasicMaterial({ color: 0xffffff, depthWrite: false }),
    72,
  );
  trails.frustumCulled = false;
  world.add(trails);
  const wings = Array.from({ length: 18 }, (_, i) => {
    const carrier = fleet[3 + (i % 14)];
    return {
      pivot: carrier.anchor.clone(),
      side: Math.sign(carrier.anchor.x),
      phase: rand() * 6.28,
      enemy: carrier.enemy,
      range: 32 + rand() * 45,
      speed: 0.14 + rand() * 0.16,
    };
  });
  const escort = friendlyInterceptor();
  const wingmen = new InstancedMesh(escort.geometry, escort.material, 4);
  const exhaust = new InstancedMesh(
    new OctahedronGeometry(1),
    new MeshBasicMaterial({ color: new Color(0x77efff).multiplyScalar(1.9), depthWrite: false }),
    8,
  );
  wingmen.name = 'Flight escort';
  world.add(wingmen, exhaust);
  wingmen.frustumCulled = exhaust.frustumCulled = false;
  const port = new Vector3(),
    normal = new Vector3(0, 1, 0),
    heading = new Vector3(),
    jet = new Object3D();
  const passTimes = [
    [0, 6.8],
    [12.3, 5.4],
    [42.8, 4.2],
  ];
  function escortPass(t: number) {
    const pass = passTimes.find(([start, len]) => t >= start && t < start + len);
    wingmen.count = pass ? 4 : 0;
    exhaust.count = pass ? 8 : 0;
    if (!pass) return;
    const [start, len] = pass,
      a = (t - start) / len,
      launch = start === 0;
    const base = routePoint(t);
    heading.subVectors(routePoint(t + 0.35), base).normalize();
    port.crossVectors(heading, normal).normalize();
    for (let j = 0; j < 4; j++) {
      const side = j % 2 ? 1 : -1,
        section = Math.floor(j / 2);
      const peel = clamp((a - 0.34 - section * 0.1) / 0.52);
      const lateral = (launch ? 7.6 : 16) + section * (launch ? 4.3 : 5.0) + peel * peel * (launch ? 51 : 75);
      const alt = launch ? -0.95 + Math.max(0, a - 0.17) * 9 : side * 4 + 1;
      dummy.position
        .copy(base)
        .addScaledVector(heading, launch ? 15 + section * 4.8 + a * a * 80 : -17 + section * 7.8 + a * 112)
        .addScaledVector(port, side * lateral);
      dummy.position.y += alt + peel * peel * (section ? 29 : 18);
      dummy.quaternion.setFromUnitVectors(
        forward,
        vec
          .copy(heading)
          .addScaledVector(port, side * peel * 0.94)
          .normalize(),
      );
      dummy.rotateZ(side * peel * 0.88);
      dummy.scale.setScalar(launch ? 0.76 : 1.0);
      dummy.updateMatrix();
      wingmen.setMatrixAt(j, dummy.matrix);
      for (let k = 0; k < 2; k++) {
        jet.position
          .set(k ? 1.09 : -1.09, -0.1, -2.63)
          .multiplyScalar(dummy.scale.x)
          .applyQuaternion(dummy.quaternion)
          .add(dummy.position);
        jet.quaternion.copy(dummy.quaternion);
        jet.scale.set(0.17, 0.12, 0.66 + a * 0.55).multiplyScalar(dummy.scale.x);
        jet.updateMatrix();
        exhaust.setMatrixAt(j * 2 + k, jet.matrix);
      }
    }
    wingmen.instanceMatrix.needsUpdate = exhaust.instanceMatrix.needsUpdate = true;
  }
  // Rolling fireballs cool to charcoal as the blast front passes down the spine.
  const blast = new InstancedMesh(
    new PlaneGeometry(2, 2),
    new MeshBasicMaterial({ map: flameMap(), transparent: true, depthWrite: false }),
    108,
  );
  const shrapnel = new InstancedMesh(
    new OctahedronGeometry(1),
    new MeshBasicMaterial({ color: 0xffc278, depthWrite: false }),
    174,
  );
  shrapnel.frustumCulled = false;
  shrapnel.count = 0;
  world.add(shrapnel);
  const shock = new Mesh(
    new RingGeometry(0.978, 1, 144),
    new MeshBasicMaterial({
      color: 0xffbf8d,
      transparent: true,
      opacity: 0,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  shock.position.set(44, 2, -893);
  shock.rotation.set(-1.32, 0.14, -0.23);
  world.add(shock);
  blast.frustumCulled = false;
  world.add(blast);
  blast.count = 0;
  const fireSites = Array.from({ length: 108 }, (_, i) => {
    const remote = i > 62;
    const side = i % 2 ? 1 : -1;
    const parent = remote
      ? fleet[[4, 5, 8, 10, 11, 13, 15][i % 7]].ship
      : capitalShip.children[side < 0 ? 1 : 2];
    const origin = new Vector3(
      remote ? (rand() - 0.5) * 11 : (rand() - 0.5) * 15,
      remote ? 3.2 : 9 + (rand() - 0.5) * 3,
      (rand() - 0.5) * (remote ? 79 : 277),
    );
    return {
      parent,
      origin,
      spin: rand() * 6.28,
      side,
      sx: (rand() - 0.5) * 11,
      sy: 4 + rand() * 7,
      sz: (rand() - 0.5) * 9,
      delay: rand() * 0.48 + (origin.z + 140) * 0.0041 + (remote ? 0.55 : 0),
      scale: 3 + rand() * 8,
    };
  });
  function update(t: number, elapsed: number) {
    escortPass(t);
    sky.position.copy(camera.position);
    const death = state.breakTime >= 0 ? Math.max(0, t - state.breakTime) : 0;
    const broken = clamp(death / 3);
    for (let i = 0; i < fleet.length; i++) {
      const f = fleet[i];
      if (!f.mobile) continue;
      const scatter = f.enemy ? broken : 0;
      f.ship.position.copy(f.anchor);
      f.ship.position.x += Math.sin(elapsed * 0.043 + i) * 3.8 + scatter * death * 4.5 * Math.sin(i + 1);
      f.ship.position.y += Math.sin(elapsed * 0.072 + i) * 1.7 + scatter * death * 1.8;
      f.ship.rotation.y = f.yaw + Math.sin(elapsed * 0.022 + i) * 0.027 + scatter * death * 0.047;
      f.ship.rotation.z = f.roll + Math.sin(elapsed * 0.041 + i) * 0.016 + scatter * 0.27 * Math.sin(i);
    }
    for (const [idx, side] of [
      [1, -1],
      [2, 1],
    ]) {
      const half = capitalShip.children[idx];
      half.position.set(side * (30 + broken * death * 3.4), -broken * death * 0.6, side * death * 1.2);
      half.rotation.set(side * death * 0.023, side * death * 0.028, side * death * 0.063);
    }
    veil.visible = !state.exposed;
    veil.material.opacity = 0.105 + 0.035 * Math.sin(elapsed * 2);
    let bolts = 0,
      flares = 0;
    for (const s of shots) {
      const phase = (((elapsed - s.offset) % s.period) + s.period) % s.period;
      vec.subVectors(s.to, s.from);
      const dist = vec.length(),
        p = (phase * s.speed) / dist;
      const color = s.enemy ? enemyShot : friendly;
      if (p < 1) {
        dummy.position.copy(s.from).lerp(s.to, p);
        dummy.quaternion.setFromUnitVectors(forward, vec.normalize());
        dummy.scale.set(s.size, s.size, s.length * 0.5);
        dummy.updateMatrix();
        tracer.setMatrixAt(bolts, dummy.matrix);
        tracer.setColorAt(bolts++, tone.setHex(color).multiplyScalar(2.1));
      }
      const impact = phase - dist / s.speed;
      if (phase < 0.19 || (impact >= 0 && impact < 0.28)) {
        const muzzle = phase < 0.19,
          life = muzzle ? phase / 0.19 : impact / 0.28;
        dummy.position.copy(muzzle ? s.from : s.to);
        dummy.scale.setScalar((1 - life) * s.size * (muzzle ? 6 : 8) + 0.05);
        dummy.updateMatrix();
        glints.setMatrixAt(flares, dummy.matrix);
        glints.setColorAt(flares++, tone.setHex(muzzle ? color : 0xffb975).multiplyScalar(2.65));
      }
    }
    tracer.count = bolts;
    glints.count = flares;
    let n = 0;
    for (const w of wings)
      for (let j = 0; j < 4; j++) {
        const a = w.phase + elapsed * w.speed - j * 0.075;
        dummy.position.copy(w.pivot);
        dummy.position.x -= w.side * (Math.sin(a) * 0.5 + 0.63) * w.range;
        dummy.position.y += Math.cos(a * 1.7) * 9 + 9 + (j % 2) * 2.2;
        dummy.position.z += Math.cos(a) * w.range + j * 2.6;
        dummy.rotation.set(
          0.12 * Math.cos(a),
          Math.atan2(-w.side * 0.5 * Math.cos(a), -Math.sin(a)),
          Math.sin(a * 1.7) * 0.57,
        );
        dummy.scale.setScalar(0.69);
        dummy.updateMatrix();
        flights.setMatrixAt(n, dummy.matrix);
        dummy.translateZ(-2.2);
        dummy.scale.set(0.18, 0.12, 2.4);
        dummy.updateMatrix();
        trails.setMatrixAt(n, dummy.matrix);
        trails.setColorAt(n++, tone.setHex(w.enemy ? lava : cyan).multiplyScalar(1.8));
      }
    let fires = 0,
      sparks = 0;
    if (death > 0) {
      capitalShip.updateWorldMatrix(true, true);
      for (let j = 0; j < fireSites.length; j++) {
        const f = fireSites[j];
        if (death < f.delay) continue;
        const age = (death - f.delay) % 2.25,
          k = age / 2.25;
        f.parent.updateWorldMatrix(true, false);
        vec.copy(f.origin).applyMatrix4(f.parent.matrixWorld);
        dummy.position.copy(vec);
        dummy.position.x += age * (f.sx + f.side * 1.8);
        dummy.position.y += age * (f.sy + 1.8);
        dummy.position.z += age * f.sz;
        dummy.quaternion.copy(camera.quaternion);
        dummy.rotateZ(f.spin + k * 0.48);
        const radius = Math.sin(k * Math.PI) ** 0.68 * f.scale * (1.18 + broken);
        dummy.scale.set(radius, radius * (1 + k * 0.54), 1);
        dummy.updateMatrix();
        blast.setMatrixAt(fires, dummy.matrix);
        blast.setColorAt(fires++, tone.setRGB(1.2 - k * 0.51, 1.1 - k * 0.47, 1.03 - k * 0.38));
        if (j % 2 === 0)
          for (let n = 0; n < 3; n++) {
            const flight = (death - f.delay + n * 0.17) % 1.47;
            const velocity = port.set(
              f.sx * 5.4 + Math.cos(f.spin + n) * 15,
              f.sy * (1.5 + n * 0.8),
              f.sz * (3.5 + n),
            );
            dummy.position.copy(vec).addScaledVector(velocity, flight);
            dummy.quaternion.setFromUnitVectors(forward, velocity.normalize());
            dummy.scale.set(0.24, 0.34, 2.2 + flight * 4);
            dummy.updateMatrix();
            shrapnel.setMatrixAt(sparks, dummy.matrix);
            shrapnel.setColorAt(sparks++, tone.setRGB(2.2 - flight * 0.85, 1.25 - flight * 0.65, 0.52));
          }
      }
    }
    shrapnel.count = sparks;
    blast.count = fires;
    shock.visible = death > 0 && death < 3.8;
    shock.scale.setScalar(8 + death * 105);
    shock.material.opacity = 0.65 * (1 - clamp(death / 3.8)) ** 2;
    for (const mesh of [tracer, glints, flights, trails, blast, shrapnel]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  return { update, world };
}
