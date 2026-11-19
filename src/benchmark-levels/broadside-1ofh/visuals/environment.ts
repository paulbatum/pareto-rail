import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Scene,
  SphereGeometry,
  Vector3,
} from 'three';
import { mulberry32 } from '../../../engine/rng';
import {
  ENEMY_BELLY_END,
  ENEMY_BELLY_MID,
  ENEMY_BELLY_START,
  ENEMY_FLAGSHIP_CENTER,
  FRIENDLY_FLANK_END,
  FRIENDLY_FLANK_MID,
  FRIENDLY_FLANK_START,
  getBroadsideState,
} from '../gameplay';
import { BROADSIDE_TIME } from '../timing';
import { spawnCapitalBeam, spawnExplosion, spawnFlagshipDetonationBurst } from './effects';
import {
  CRIMSON,
  CYAN,
  hdr,
  ICE_WHITE,
  MOLTEN_GOLD,
  MOLTEN_ORANGE,
  NEBULA_AMBER,
  NEBULA_DEEP,
  NEBULA_GOLD,
  NEBULA_MAGENTA,
  NEBULA_ROSE,
  SPACE_VOID,
} from './palette';
import {
  buildEnemyCruiser,
  buildEnemyFlagship,
  buildFriendlyCruiser,
  buildFriendlyLaunchDeck,
  type EnemyFlagshipRig,
} from './ships';

type BattleCruiserRecord = {
  mesh: Group;
  faction: 'friendly' | 'enemy';
  basePos: Vector3;
  baseRot: Vector3;
  driftVel: Vector3;
  scatterVel: Vector3;
  scatterRot: Vector3;
};

type CrossfireBolt = {
  from: Vector3;
  to: Vector3;
  phase: number;
  speed: number;
  length: number;
  faction: 'friendly' | 'enemy';
};

type SwarmDrone = {
  center: Vector3;
  radius: number;
  speed: number;
  phase: number;
  tilt: number;
  faction: 'friendly' | 'enemy';
};

export type BroadsideEnvironment = {
  root: Group;
  flagship: EnemyFlagshipRig;
  update(dt: number, elapsed: number, runTime: number, running: boolean, cameraPos: Vector3): void;
  triggerBroadsideSalvo(beatIndex: number): void;
  pulseShieldHit(): void;
  reset(): void;
  dispose(): void;
};

// ---- Procedural Magenta-and-Gold Nebula Sky Dome ----

function createNebulaBackdrop(): Group {
  const group = new Group();
  group.userData.raildIgnoreOcclusion = true;

  // 1. Vertex-colored cosmic nebula dome (radius 1950, well inside camera.far = 2600):
  //    deep cosmic plum zenith, sweeping magenta & rose bands, and a blazing molten-gold
  //    heart backlighting the enemy fleet & flagship (-Z).
  const domeGeo = new SphereGeometry(1950, 56, 36);
  const posAttr = domeGeo.getAttribute('position');
  const colors = new Float32Array(posAttr.count * 3);
  const tmp = new Color();
  const dir = new Vector3();

  for (let i = 0; i < posAttr.count; i += 1) {
    dir.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).normalize();

    // Rich diagonal galactic nebula ribbon wrapping around the sky:
    // keeps deep starlit cosmic plum space in the corners while glowing rich
    // magenta, rose, and focused gold strictly below bloom threshold (0.78) so
    // the sky never blooms into whiteout and silhouettes stay razor-sharp!
    const forwardMask = Math.pow(Math.max(0, -dir.z * 0.85 + 0.15), 1.4);
    const reverseMask = Math.pow(Math.max(0, dir.z * 0.6 + 0.1), 1.6);
    const diagBand = Math.exp(-((dir.y * 1.65 - dir.x * 0.72 + Math.sin(dir.z * 3.4) * 0.22) ** 2) * 3.1);
    const secondBand = Math.exp(-((dir.y * 1.4 + dir.x * 0.85 - Math.cos(dir.z * 2.8) * 0.18) ** 2) * 4.2);
    const swirl =
      0.5 +
      0.32 * Math.sin(dir.x * 6.2 + dir.y * 4.8 + Math.cos(dir.z * 4.0) * 1.8) +
      0.18 * Math.cos(dir.x * 10.4 - dir.y * 8.2 + dir.z * 5.0);

    const goldCore = Math.pow(Math.max(0, -dir.z * 0.94 + dir.x * 0.14 + dir.y * 0.16), 5.2);
    const goldSpine = Math.pow(diagBand, 2.2) * forwardMask * (0.4 + 0.6 * swirl);
    const magentaCloud = Math.min(
      1,
      (diagBand * 0.88 + secondBand * 0.6) * (0.38 + 0.62 * swirl) * (0.28 + 0.72 * forwardMask + 0.35 * reverseMask),
    );

    tmp.copy(SPACE_VOID);
    tmp.lerp(NEBULA_DEEP, 0.38 + 0.45 * Math.max(diagBand, secondBand));
    tmp.lerp(NEBULA_MAGENTA, magentaCloud * 0.56);
    tmp.lerp(NEBULA_ROSE, Math.pow(magentaCloud, 2.2) * 0.24);
    tmp.lerp(NEBULA_AMBER, Math.min(1, goldCore * 0.58 + goldSpine * 0.26));
    tmp.lerp(NEBULA_GOLD, Math.pow(goldCore, 2.0) * 0.48);

    // Clamp sky luminance cleanly below bloom threshold so only HDR engines/fire bloom
    colors[i * 3] = Math.min(0.64, tmp.r);
    colors[i * 3 + 1] = Math.min(0.56, tmp.g);
    colors[i * 3 + 2] = Math.min(0.62, tmp.b);
  }
  domeGeo.setAttribute('color', new BufferAttribute(colors, 3));

  const domeMat = new MeshBasicMaterial({
    vertexColors: true,
    side: BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new Mesh(domeGeo, domeMat);
  dome.renderOrder = -100;
  group.add(dome);

  // 2. Subtle luminous nebula veil filaments backlighting the fleet (tuned below bloom whiteout)
  const veilSpecs = [
    { pos: new Vector3(-240, 220, -1480), rot: [0.1, 0.18, -0.34], scale: [1250, 480, 1], col: NEBULA_MAGENTA, op: 0.18 },
    { pos: new Vector3(260, -110, -1520), rot: [-0.08, -0.18, 0.26], scale: [1180, 440, 1], col: NEBULA_ROSE, op: 0.14 },
    { pos: new Vector3(30, 80, -1580), rot: [0.04, 0, -0.18], scale: [760, 340, 1], col: NEBULA_GOLD, op: 0.18 },
    { pos: new Vector3(-90, -60, -1540), rot: [-0.05, 0.1, 0.14], scale: [720, 300, 1], col: NEBULA_AMBER, op: 0.14 },
    { pos: new Vector3(-180, 180, 1450), rot: [0.08, Math.PI - 0.16, 0.3], scale: [1150, 440, 1], col: NEBULA_MAGENTA, op: 0.18 },
    { pos: new Vector3(140, 60, 1500), rot: [-0.06, Math.PI + 0.14, -0.22], scale: [880, 360, 1], col: NEBULA_AMBER, op: 0.14 },
  ] as const;

  for (const spec of veilSpecs) {
    const planeGeo = new PlaneGeometry(1, 1, 16, 8);
    const pAttr = planeGeo.getAttribute('position');
    const pCol = new Float32Array(pAttr.count * 3);
    for (let i = 0; i < pAttr.count; i += 1) {
      const px = pAttr.getX(i) * 2;
      const py = pAttr.getY(i) * 2;
      const radial = Math.max(0, 1 - (px * px + py * py * 1.25));
      const falloff = radial * radial;
      pCol[i * 3] = spec.col.r * falloff;
      pCol[i * 3 + 1] = spec.col.g * falloff;
      pCol[i * 3 + 2] = spec.col.b * falloff;
    }
    planeGeo.setAttribute('color', new BufferAttribute(pCol, 3));
    const mat = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: spec.op,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
    });
    const mesh = new Mesh(planeGeo, mat);
    mesh.position.copy(spec.pos);
    mesh.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
    mesh.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
    mesh.renderOrder = -95;
    group.add(mesh);
  }

  // 3. Crisp starfield (ice-white, gold, soft rose) well inside camera.far
  const rng = mulberry32(42071);
  const starCount = 1300;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const u = rng();
    const v = rng();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = 1280 + rng() * 520;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const pick = rng();
    const c = pick < 0.55 ? ICE_WHITE : pick < 0.82 ? NEBULA_GOLD : NEBULA_ROSE;
    const bright = 0.65 + rng() * 0.45;
    starCol[i * 3] = c.r * bright;
    starCol[i * 3 + 1] = c.g * bright;
    starCol[i * 3 + 2] = c.b * bright;
  }
  const starGeo = new BufferGeometry();
  starGeo.setAttribute('position', new BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new BufferAttribute(starCol, 3));
  const starMat = new PointsMaterial({
    size: 5.5,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    fog: false,
  });
  const stars = new Points(starGeo, starMat);
  stars.renderOrder = -90;
  group.add(stars);

  return group;
}

// ---- Environment Builder ----

export function createBroadsideEnvironment(scene: Scene): BroadsideEnvironment {
  scene.background = SPACE_VOID.clone();
  scene.fog = new FogExp2(0x1b0822, 0.00038);

  const root = new Group();
  scene.add(root);

  // Strong space-opera rim lighting from the magenta-and-gold nebula + cool fleet fill
  // Elevated light positions carve crisp rim edges without flat-deck specular blowout
  const ambient = new AmbientLight(0x523664, 1.25);
  const goldRimLight = new DirectionalLight(0xffbe55, 2.25);
  goldRimLight.position.set(220, 480, -1400);
  const magentaRimLight = new DirectionalLight(0xff42a5, 1.85);
  magentaRimLight.position.set(-540, 360, -1200);
  const cyanFillLight = new DirectionalLight(0x74d8ff, 1.35);
  cyanFillLight.position.set(-180, -140, 620);
  root.add(ambient, goldRimLight, magentaRimLight, cyanFillLight);

  // Nebula sky dome + stars
  const nebula = createNebulaBackdrop();
  root.add(nebula);

  // 1. Your own flagship launch deck (UNS Aegis)
  const launchDeck = buildFriendlyLaunchDeck();
  launchDeck.position.set(0, 0, 0);
  root.add(launchDeck);

  // 2. Hero Set-Piece Capital Ships (aligned precisely to the rail!)
  const cruisers: BattleCruiserRecord[] = [];

  // Act II: Friendly Cruiser UNS Horizon flanking upper-left of the broadside run
  const friendlyFlankShip = buildFriendlyCruiser(330, true);
  const flankPos = FRIENDLY_FLANK_MID.clone().add(new Vector3(-54, 24, 0));
  friendlyFlankShip.position.copy(flankPos);
  friendlyFlankShip.rotation.set(0, 0, 0.16);
  root.add(friendlyFlankShip);
  cruisers.push({
    mesh: friendlyFlankShip,
    faction: 'friendly',
    basePos: flankPos.clone(),
    baseRot: new Vector3(0, 0, 0.16),
    driftVel: new Vector3(0, 0, -1.8),
    scatterVel: new Vector3(-2, 1.5, -6),
    scatterRot: new Vector3(0, 0, 0),
  });

  // Opposing enemy battleship taking UNS Horizon's broadsides across the right flank!
  const flankTargetShip = buildEnemyCruiser(310, 'cruiser');
  const flankTargetPos = FRIENDLY_FLANK_MID.clone().add(new Vector3(135, -14, -20));
  flankTargetShip.position.copy(flankTargetPos);
  flankTargetShip.rotation.set(0.08, 0.24, -0.22);
  flankTargetShip.userData.raildIgnoreOcclusion = true;
  root.add(flankTargetShip);
  cruisers.push({
    mesh: flankTargetShip,
    faction: 'enemy',
    basePos: flankTargetPos.clone(),
    baseRot: new Vector3(0.08, 0.24, -0.22),
    driftVel: new Vector3(0, 0, 1.5),
    scatterVel: new Vector3(24, -8, -14),
    scatterRot: new Vector3(0.06, -0.08, -0.11),
  });

  // Act IIIb: Enemy Dreadnought Oblivion directly overhead for the Belly Run!
  // Centered over bars 13.0..16.2 (z = -1115..-1440), well clear of Iron Sovereign's bow (-1550),
  // with underside keel at y = +16.5 cleanly framing all 6 belly turrets below!
  const bellyWarship = buildEnemyCruiser(315, 'belly');
  const bellyPos = new Vector3(0, 32.5, -1275);
  bellyWarship.position.copy(bellyPos);
  bellyWarship.rotation.set(0, 0, 0);
  root.add(bellyWarship);
  cruisers.push({
    mesh: bellyWarship,
    faction: 'enemy',
    basePos: bellyPos.clone(),
    baseRot: new Vector3(bellyWarship.rotation.x, bellyWarship.rotation.y, bellyWarship.rotation.z),
    driftVel: new Vector3(0, 0, 1.2),
    scatterVel: new Vector3(-16, 12, -18),
    scatterRot: new Vector3(0.05, 0.09, 0.12),
  });

  // 3. Chaotic multi-ship fleet engagement on both sides ("no neat formation")
  const battleFleetSpecs: Array<{
    faction: 'friendly' | 'enemy';
    variant?: 'cruiser' | 'carrier';
    length: number;
    pos: [number, number, number];
    rot: [number, number, number];
  }> = [
    // Act I: Launch & Through the Gaps cruisers trading fire at wild angles
    { faction: 'friendly', length: 240, pos: [-96, -24, -245], rot: [0.18, -0.34, 0.26] },
    { faction: 'enemy', variant: 'carrier', length: 270, pos: [108, 36, -310], rot: [-0.14, 0.48, -0.32] },
    { faction: 'enemy', variant: 'cruiser', length: 250, pos: [-102, 42, -455], rot: [0.12, -0.42, 0.28] },
    { faction: 'friendly', length: 230, pos: [95, -34, -485], rot: [-0.2, 0.36, -0.24] },

    // Act II flanks (far background depth behind the broadside duel)
    { faction: 'friendly', length: 220, pos: [-165, -45, -760], rot: [0.1, -0.22, 0.18] },
    { faction: 'enemy', variant: 'carrier', length: 260, pos: [210, 62, -720], rot: [-0.16, 0.55, -0.26] },

    // Act IIIa: Eye of the Battle — two massive listing/crippled hulks framing the hush
    { faction: 'friendly', length: 250, pos: [-112, -18, -940], rot: [0.34, -0.52, 0.62] },
    { faction: 'enemy', variant: 'cruiser', length: 260, pos: [118, 30, -985], rot: [-0.28, 0.68, -0.55] },

    // Act IIIb & IV: Far-side enemy battle line flanking the Iron Sovereign
    { faction: 'enemy', variant: 'carrier', length: 290, pos: [148, -28, -1260], rot: [0.12, 0.38, -0.18] },
    { faction: 'friendly', length: 260, pos: [-155, -38, -1180], rot: [-0.14, -0.3, 0.22] },
    { faction: 'enemy', variant: 'cruiser', length: 280, pos: [175, 48, -1530], rot: [-0.1, 0.28, -0.24] },
    { faction: 'enemy', variant: 'cruiser', length: 265, pos: [-195, -36, -1590], rot: [0.16, -0.34, 0.3] },
    { faction: 'friendly', length: 280, pos: [-180, 58, -1340], rot: [0.08, -0.26, 0.14] },
  ];

  const fleetRng = mulberry32(99104);
  for (const spec of battleFleetSpecs) {
    const mesh =
      spec.faction === 'friendly'
        ? buildFriendlyCruiser(spec.length, false)
        : buildEnemyCruiser(spec.length, spec.variant ?? 'cruiser');
    mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    mesh.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
    mesh.userData.raildIgnoreOcclusion = true;
    root.add(mesh);

    const signX = Math.sign(spec.pos[0]) || 1;
    cruisers.push({
      mesh,
      faction: spec.faction,
      basePos: mesh.position.clone(),
      baseRot: new Vector3(spec.rot[0], spec.rot[1], spec.rot[2]),
      driftVel: new Vector3((fleetRng() - 0.5) * 1.2, (fleetRng() - 0.5) * 0.8, spec.faction === 'friendly' ? -2.2 : 1.4),
      scatterVel:
        spec.faction === 'enemy'
          ? new Vector3(signX * (18 + fleetRng() * 18), (fleetRng() - 0.35) * 18, -16 - fleetRng() * 14)
          : new Vector3(0, 2, -10),
      scatterRot:
        spec.faction === 'enemy'
          ? new Vector3((fleetRng() - 0.5) * 0.18, (fleetRng() - 0.5) * 0.22, signX * (0.08 + fleetRng() * 0.14))
          : new Vector3(0, 0, 0),
    });
  }

  // 4. Enemy Flagship Boss: IRON SOVEREIGN
  const flagship = buildEnemyFlagship();
  flagship.root.position.copy(ENEMY_FLAGSHIP_CENTER);
  root.add(flagship.root);

  // 5. Instanced background crossfire beams between capital ships (2 draw calls total!)
  const crossfireRng = mulberry32(31337);
  const crossfireBolts: CrossfireBolt[] = [];
  const friendlyShips = cruisers.filter((c) => c.faction === 'friendly');
  const enemyShips = cruisers.filter((c) => c.faction === 'enemy');

  for (let i = 0; i < 64; i += 1) {
    const isFriendly = i % 2 === 0;
    const fShip = friendlyShips[i % friendlyShips.length];
    const eShip = enemyShips[(i * 3 + 1) % enemyShips.length];
    const src = (isFriendly ? fShip : eShip).basePos
      .clone()
      .add(new Vector3((crossfireRng() - 0.5) * 40, (crossfireRng() - 0.5) * 20, (crossfireRng() - 0.5) * 120));
    const dst = (isFriendly ? eShip : fShip).basePos
      .clone()
      .add(new Vector3((crossfireRng() - 0.5) * 40, (crossfireRng() - 0.5) * 20, (crossfireRng() - 0.5) * 120));
    crossfireBolts.push({
      from: src,
      to: dst,
      phase: crossfireRng(),
      speed: 0.38 + crossfireRng() * 0.45,
      length: 18 + crossfireRng() * 26,
      faction: isFriendly ? 'friendly' : 'enemy',
    });
  }

  const boltGeo = new CylinderGeometry(0.42, 0.42, 1, 5);
  boltGeo.rotateX(Math.PI / 2);
  const friendlyCrossfireMat = new MeshBasicMaterial({
    color: hdr(CYAN, 1.75),
    transparent: true,
    opacity: 0.9,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const enemyCrossfireMat = new MeshBasicMaterial({
    color: hdr(CRIMSON, 1.75),
    transparent: true,
    opacity: 0.9,
    blending: AdditiveBlending,
    depthWrite: false,
  });

  const friendlyBoltCount = crossfireBolts.filter((b) => b.faction === 'friendly').length;
  const enemyBoltCount = crossfireBolts.length - friendlyBoltCount;
  const friendlyBoltMesh = new InstancedMesh(boltGeo, friendlyCrossfireMat, friendlyBoltCount);
  const enemyBoltMesh = new InstancedMesh(boltGeo, enemyCrossfireMat, enemyBoltCount);
  friendlyBoltMesh.frustumCulled = false;
  enemyBoltMesh.frustumCulled = false;
  friendlyBoltMesh.userData.raildIgnoreOcclusion = true;
  enemyBoltMesh.userData.raildIgnoreOcclusion = true;
  root.add(friendlyBoltMesh, enemyBoltMesh);

  // 6. Instanced background dogfight swarm craft knotted through the gaps (2 draw calls total!)
  const swarmRng = mulberry32(77123);
  const swarmDrones: SwarmDrone[] = [];
  for (let i = 0; i < 80; i += 1) {
    swarmDrones.push({
      center: new Vector3(
        (swarmRng() - 0.5) * 260,
        (swarmRng() - 0.5) * 110,
        -180 - swarmRng() * 1450,
      ),
      radius: 18 + swarmRng() * 44,
      speed: (0.7 + swarmRng() * 1.1) * (swarmRng() > 0.5 ? 1 : -1),
      phase: swarmRng() * Math.PI * 2,
      tilt: (swarmRng() - 0.5) * 0.9,
      faction: i % 2 === 0 ? 'friendly' : 'enemy',
    });
  }
  const droneGeo = new BoxGeometry(0.55, 0.25, 2.8);
  const friendlyDroneMesh = new InstancedMesh(droneGeo, friendlyCrossfireMat, 40);
  const enemyDroneMesh = new InstancedMesh(droneGeo, new MeshBasicMaterial({ color: hdr(MOLTEN_ORANGE, 1.5) }), 40);
  friendlyDroneMesh.frustumCulled = false;
  enemyDroneMesh.frustumCulled = false;
  friendlyDroneMesh.userData.raildIgnoreOcclusion = true;
  enemyDroneMesh.userData.raildIgnoreOcclusion = true;
  root.add(friendlyDroneMesh, enemyDroneMesh);

  // 7. Cockpit speed dust / battle embers (1 draw call, recycled around camera!)
  const emberCount = 120;
  const emberGeo = new BoxGeometry(0.08, 0.08, 2.4);
  const emberMat = new MeshBasicMaterial({
    color: hdr(NEBULA_GOLD, 1.35),
    transparent: true,
    opacity: 0.65,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const emberMesh = new InstancedMesh(emberGeo, emberMat, emberCount);
  emberMesh.frustumCulled = false;
  emberMesh.userData.raildIgnoreOcclusion = true;
  root.add(emberMesh);

  const emberOffsets: Vector3[] = [];
  const emberRng = mulberry32(5150);
  for (let i = 0; i < emberCount; i += 1) {
    emberOffsets.push(
      new Vector3(
        (emberRng() - 0.5) * 90,
        (emberRng() - 0.5) * 56,
        (emberRng() - 0.5) * 120,
      ),
    );
  }

  // Reusable scratch objects (zero per-frame GC!)
  const dummy = new Object3D();
  const tmpPos = new Vector3();
  const tmpTarget = new Vector3();
  let shieldHitFlash = 0;
  let lastDetonationTime = -1;
  let lastFleetBurnTime = -1;
  let lastShieldShatterHandled = false;

  // 6 broadside gun deck muzzle origins along UNS Horizon's starboard flank (facing the player lane)
  const broadsideOrigins = Array.from({ length: 6 }, (_, i) => {
    const t = i / 5;
    return FRIENDLY_FLANK_START.clone()
      .lerp(FRIENDLY_FLANK_END, 0.08 + t * 0.84)
      .add(new Vector3(-24, 14 + (i % 2) * 3, 0));
  });

  function triggerBroadsideSalvo(beatIndex: number) {
    // Fire 2 dramatic cyan plasma lances from UNS Horizon overhead across to the enemy battleship
    const idxA = Math.abs(beatIndex) % broadsideOrigins.length;
    const idxB = (idxA + 3) % broadsideOrigins.length;
    for (const idx of [idxA, idxB]) {
      const from = broadsideOrigins[idx];
      const to = flankTargetPos.clone().add(new Vector3(-16, (idx - 2.5) * 6, (idx - 2.5) * 36));
      spawnCapitalBeam(from, to, CYAN, 1.35, 0.62);
      spawnExplosion(to, CYAN, 2.2, 6);
    }
  }

  function pulseShieldHit() {
    shieldHitFlash = 1.0;
  }

  function reset() {
    shieldHitFlash = 0;
    lastDetonationTime = -1;
    lastFleetBurnTime = -1;
    lastShieldShatterHandled = false;

    for (const c of cruisers) {
      c.mesh.position.copy(c.basePos);
      c.mesh.rotation.set(c.baseRot.x, c.baseRot.y, c.baseRot.z);
    }

    flagship.root.position.copy(ENEMY_FLAGSHIP_CENTER);
    flagship.root.rotation.set(0, 0, 0);
    flagship.portHalf.position.set(0, 0, 0);
    flagship.portHalf.rotation.set(0, 0, 0);
    flagship.starboardHalf.position.set(0, 0, 0);
    flagship.starboardHalf.rotation.set(0, 0, 0);
    flagship.shieldShell.visible = true;
    flagship.shieldWire.visible = true;
    flagship.shieldShell.scale.set(1, 1, 1);
    flagship.shieldWire.scale.set(1, 1, 1);
    flagship.shieldMat.opacity = 0.22;
    flagship.shieldWireMat.opacity = 0.36;
  }

  function update(dt: number, elapsed: number, runTime: number, running: boolean, cameraPos: Vector3) {
    const state = getBroadsideState();
    shieldHitFlash = Math.max(0, shieldHitFlash - dt * 3.2);

    // 1. Update capital ships: slow majestic battle drift -> enemy burn & scatter after victory!
    const victoryAge = state.flagshipDestroyed && state.flagshipDestroyedAt >= 0
      ? Math.max(0, runTime - state.flagshipDestroyedAt)
      : 0;
    const scatterEase = MathUtils.clamp(victoryAge / 1.8, 0, 1);

    for (const c of cruisers) {
      if (running) {
        c.mesh.position.addScaledVector(c.driftVel, dt);
        if (victoryAge > 0) {
          c.mesh.position.addScaledVector(c.scatterVel, dt * scatterEase);
          c.mesh.rotation.x += c.scatterRot.x * dt * scatterEase;
          c.mesh.rotation.y += c.scatterRot.y * dt * scatterEase;
          c.mesh.rotation.z += c.scatterRot.z * dt * scatterEase;
        }
      }
    }

    // Enemy line burning explosions during victory pull-out!
    if (running && victoryAge > 0.2 && runTime - lastFleetBurnTime > 0.28) {
      lastFleetBurnTime = runTime;
      const eShip = enemyShips[Math.floor(runTime * 7) % enemyShips.length];
      if (eShip) {
        const blastPos = eShip.mesh.position
          .clone()
          .add(new Vector3((Math.random() - 0.5) * 40, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 140));
        spawnExplosion(blastPos, Math.random() > 0.4 ? MOLTEN_ORANGE : CRIMSON, 3.8, 6);
      }
    }

    // 2. Enemy Flagship shield & destruction breakup animation!
    if (state.shieldsDown) {
      if (!lastShieldShatterHandled) {
        lastShieldShatterHandled = true;
        spawnExplosion(ENEMY_FLAGSHIP_CENTER.clone().add(new Vector3(-30, 12, 0)), MOLTEN_GOLD, 5.0, 10);
      }
      const downAge = state.shieldsDownAt >= 0 ? Math.max(0, runTime - state.shieldsDownAt) : 1;
      if (downAge < 0.9) {
        const s = 1 + downAge * 0.55;
        flagship.shieldShell.scale.setScalar(s);
        flagship.shieldWire.scale.setScalar(s);
        flagship.shieldMat.opacity = Math.max(0, 0.36 * (1 - downAge / 0.9));
        flagship.shieldWireMat.opacity = Math.max(0, 0.65 * (1 - downAge / 0.9));
      } else {
        flagship.shieldShell.visible = false;
        flagship.shieldWire.visible = false;
      }
    } else {
      const shieldRatio = Math.max(0.25, (state.shieldsTotal - state.shieldsDestroyed) / state.shieldsTotal);
      const pulse = 0.85 + 0.15 * Math.sin(elapsed * 4.5);
      flagship.shieldMat.opacity = (0.14 + 0.12 * shieldRatio) * pulse + shieldHitFlash * 0.28;
      flagship.shieldWireMat.opacity = (0.24 + 0.18 * shieldRatio) * pulse + shieldHitFlash * 0.45;
      flagship.shieldMat.color.copy(shieldHitFlash > 0.2 ? MOLTEN_GOLD : CRIMSON).multiplyScalar(0.42);
    }

    // Flagship spine reactor pulse + cracking apart in two halves upon destruction!
    const corePulse = 1.4 + 0.35 * Math.sin(elapsed * 6.5);
    flagship.coreGlowMat.color.copy(hdr(MOLTEN_GOLD, corePulse));

    if (state.flagshipDestroyed && running) {
      const breakT = Math.min(8, victoryAge);
      // Port and starboard hull monoliths wrench apart, pitch, and roll!
      flagship.portHalf.position.set(-breakT * 5.2, -breakT * 1.4, breakT * 2.2);
      flagship.portHalf.rotation.set(breakT * 0.045, -breakT * 0.035, breakT * 0.095);
      flagship.starboardHalf.position.set(breakT * 5.8, breakT * 1.1, -breakT * 1.8);
      flagship.starboardHalf.rotation.set(-breakT * 0.05, breakT * 0.04, -breakT * 0.085);

      if (runTime - lastDetonationTime > 0.22) {
        lastDetonationTime = runTime;
        spawnFlagshipDetonationBurst(ENEMY_FLAGSHIP_CENTER, 34);
      }
    }

    // 3. Update Instanced Crossfire Bolts (quiet them down during Eye of the Battle bars 11..13!)
    const inEyeHush = running && runTime >= BROADSIDE_TIME.bar(11) && runTime < BROADSIDE_TIME.bar(13);
    const enemySilent = state.flagshipDestroyed && victoryAge > 1.2;
    let fi = 0;
    let ei = 0;
    for (const b of crossfireBolts) {
      const p = (b.phase + elapsed * b.speed) % 1;
      tmpPos.copy(b.from).lerp(b.to, p);
      dummy.position.copy(tmpPos);
      dummy.lookAt(b.to);
      const scale = inEyeHush ? 0.35 : (b.faction === 'enemy' && enemySilent ? 0.001 : 1.0);
      dummy.scale.set(scale, scale, b.length * scale);
      dummy.updateMatrix();
      if (b.faction === 'friendly') {
        friendlyBoltMesh.setMatrixAt(fi, dummy.matrix);
        fi += 1;
      } else {
        enemyBoltMesh.setMatrixAt(ei, dummy.matrix);
        ei += 1;
      }
    }
    friendlyBoltMesh.instanceMatrix.needsUpdate = true;
    enemyBoltMesh.instanceMatrix.needsUpdate = true;

    // 4. Update Instanced Background Dogfight Swarms
    let fdi = 0;
    let edi = 0;
    for (const d of swarmDrones) {
      const a = d.phase + elapsed * d.speed;
      const x = d.center.x + Math.cos(a) * d.radius;
      const y = d.center.y + Math.sin(a * 1.3) * d.radius * 0.45;
      const z = d.center.z + Math.sin(a) * d.radius;
      const nx = d.center.x + Math.cos(a + 0.1) * d.radius;
      const ny = d.center.y + Math.sin((a + 0.1) * 1.3) * d.radius * 0.45;
      const nz = d.center.z + Math.sin(a + 0.1) * d.radius;
      dummy.position.set(x, y, z);
      tmpTarget.set(nx, ny, nz);
      dummy.lookAt(tmpTarget);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      if (d.faction === 'friendly') {
        friendlyDroneMesh.setMatrixAt(fdi, dummy.matrix);
        fdi += 1;
      } else {
        enemyDroneMesh.setMatrixAt(edi, dummy.matrix);
        edi += 1;
      }
    }
    friendlyDroneMesh.instanceMatrix.needsUpdate = true;
    enemyDroneMesh.instanceMatrix.needsUpdate = true;

    // 5. Update Speed Embers wrapping seamlessly around cameraPos
    for (let i = 0; i < emberCount; i += 1) {
      const o = emberOffsets[i];
      const wx = cameraPos.x + ((((o.x - cameraPos.x) % 90) + 135) % 90) - 45;
      const wy = cameraPos.y + ((((o.y - cameraPos.y) % 56) + 84) % 56) - 28;
      const wz = cameraPos.z + ((((o.z - cameraPos.z) % 120) + 180) % 120) - 60;
      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, running ? (inEyeHush ? 0.5 : 1.35) : 0.4);
      dummy.updateMatrix();
      emberMesh.setMatrixAt(i, dummy.matrix);
    }
    emberMesh.instanceMatrix.needsUpdate = true;

    // Keep nebula centered on camera so parallax never clips
    nebula.position.copy(cameraPos);
  }

  function dispose() {
    root.removeFromParent();
  }

  return {
    root,
    flagship,
    update,
    triggerBroadsideSalvo,
    pulseShieldHit,
    reset,
    dispose,
  };
}
