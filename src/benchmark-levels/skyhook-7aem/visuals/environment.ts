import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  FogExp2,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { sampleRailFrame } from '../../../engine/rail';
import {
  CLIMBER_BOW_LOCAL,
  CLOUD_BREAK_TIME,
  createSkyhookRail,
  SKYHOOK_DURATION,
  speedFactorAt,
  type SkyhookTelemetry,
} from '../gameplay';
import {
  AMBER_WARNING,
  CARBON_DARK,
  CERAMIC_WHITE,
  GUNMETAL,
  HAZARD_ORANGE,
  hdr,
  PRIMER_GREY,
  SIGNAL_RED,
  SKY_STOPS,
  STEEL_GREY,
  TUNGSTEN_WHITE,
  type SkyStop,
} from './palette';

export type SkyhookEnvironment = {
  root: Group;
  update(
    dt: number,
    elapsed: number,
    runTime: number,
    runProgress: number,
    running: boolean,
    cameraPos: Vector3,
    cameraQuat: Quaternion,
    telemetry: SkyhookTelemetry,
  ): void;
  getClimberBowWorld(out: Vector3): Vector3;
  dispose(scene: Scene): void;
};

const PYLON_COUNT = 40;
const CLOUD_COUNT = 96;
const STREAK_COUNT = 90;
const STAR_COUNT = 420;

const _mat4 = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _up = new Vector3(0, 1, 0);
const _zAxis = new Vector3(0, 0, 1);
const _dir = new Vector3();
const _colA = new Color();
const _colB = new Color();

function sampleSkyStop(t: number): SkyStop {
  const clamped = MathUtils.clamp(t, 0, SKYHOOK_DURATION);
  let a = SKY_STOPS[0];
  let b = SKY_STOPS[SKY_STOPS.length - 1];
  for (let i = 0; i < SKY_STOPS.length - 1; i += 1) {
    if (clamped >= SKY_STOPS[i].time && clamped <= SKY_STOPS[i + 1].time) {
      a = SKY_STOPS[i];
      b = SKY_STOPS[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, b.time - a.time);
  const f = MathUtils.clamp((clamped - a.time) / span, 0, 1);
  return {
    time: clamped,
    zenith: a.zenith.clone().lerp(b.zenith, f),
    mid: a.mid.clone().lerp(b.mid, f),
    horizon: a.horizon.clone().lerp(b.horizon, f),
    fog: a.fog.clone().lerp(b.fog, f),
    fogDensity: MathUtils.lerp(a.fogDensity, b.fogDensity, f),
    sunColor: a.sunColor.clone().lerp(b.sunColor, f),
    sunIntensity: MathUtils.lerp(a.sunIntensity, b.sunIntensity, f),
    ambientSky: a.ambientSky.clone().lerp(b.ambientSky, f),
    ambientGround: a.ambientGround.clone().lerp(b.ambientGround, f),
    ambientIntensity: MathUtils.lerp(a.ambientIntensity, b.ambientIntensity, f),
    starOpacity: MathUtils.lerp(a.starOpacity, b.starOpacity, f),
  };
}

function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function createEnvironmentInternal(scene: Scene): SkyhookEnvironment {
  const root = new Group();
  root.userData.raildIgnoreOcclusion = true;
  const rail = createSkyhookRail();
  const railLength = rail.getLength();

  // ---- Lighting & Fog ----
  const sunLight = new DirectionalLight(0xd8e0ea, 1.4);
  sunLight.position.set(160, 220, 140);
  const hemiLight = new HemisphereLight(0x7c8a98, 0x2d353e, 0.95);
  root.add(sunLight, hemiLight);

  const fog = new FogExp2(0x4f5a66, 0.0044);
  scene.fog = fog;
  scene.background = new Color(0x4f5b68);

  // ---- 1. Gradient Sky Dome (inside engine camera.far = 500, infinite renderOrder) ----
  const skyRadius = 440;
  const skyGeo = new SphereGeometry(skyRadius, 32, 20);
  const skyPosAttr = skyGeo.attributes.position as BufferAttribute;
  const skyColors = new Float32Array(skyPosAttr.count * 3);
  skyGeo.setAttribute('color', new BufferAttribute(skyColors, 3));
  const skyMat = new MeshBasicMaterial({
    vertexColors: true,
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const skyDome = new Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -100;
  skyDome.frustumCulled = false;
  root.add(skyDome);

  function updateSkyDome(sky: SkyStop) {
    const arr = (skyGeo.attributes.color as BufferAttribute).array as Float32Array;
    for (let i = 0; i < skyPosAttr.count; i += 1) {
      const yNorm = MathUtils.clamp(skyPosAttr.getY(i) / skyRadius, -1, 1);
      if (yNorm >= 0.30) {
        const f = MathUtils.clamp((yNorm - 0.30) / 0.70, 0, 1);
        _colA.copy(sky.mid).lerp(sky.zenith, f);
      } else if (yNorm >= -0.05) {
        const f = MathUtils.clamp((yNorm + 0.05) / 0.35, 0, 1);
        _colA.copy(sky.horizon).lerp(sky.mid, f);
      } else {
        const f = MathUtils.clamp((-yNorm - 0.05) / 0.95, 0, 1);
        _colB.copy(sky.horizon).multiplyScalar(0.55);
        _colA.copy(sky.horizon).lerp(_colB, f);
      }
      arr[i * 3] = _colA.r;
      arr[i * 3 + 1] = _colA.g;
      arr[i * 3 + 2] = _colA.b;
    }
    skyGeo.attributes.color.needsUpdate = true;
  }

  // ---- 2. Crisp Instanced Starfield (inside camera.far = 500, sharp across WebGPU & WebGL) ----
  const starGeo = new OctahedronGeometry(1, 0);
  const starMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const starsInst = new InstancedMesh(starGeo, starMat, STAR_COUNT);
  starsInst.renderOrder = -90;
  starsInst.frustumCulled = false;

  for (let i = 0; i < STAR_COUNT; i += 1) {
    const azim = (hash(i * 3.1) - 0.5) * Math.PI * 1.65;
    const elev = -0.05 + hash(i * 7.3) * 1.42;
    const r = 410;
    const sx = Math.sin(azim) * Math.cos(elev) * r;
    const sy = Math.sin(elev) * r;
    const sz = -Math.cos(azim) * Math.cos(elev) * r;
    const mag = 0.42 + Math.pow(hash(i * 19.3), 2.5) * 1.25;
    _pos.set(sx, sy, sz);
    _quat.identity();
    _scale.set(mag, mag, mag);
    _mat4.compose(_pos, _quat, _scale);
    starsInst.setMatrixAt(i, _mat4);

    const temp = hash(i * 11.7);
    const bright = 0.65 + hash(i * 23.1) * 0.35;
    if (temp < 0.28) _colA.setRGB(0.84 * bright, 0.92 * bright, 1.0 * bright);
    else if (temp < 0.78) _colA.setRGB(bright, bright, bright);
    else _colA.setRGB(1.0 * bright, 0.92 * bright, 0.80 * bright);
    starsInst.setColorAt(i, _colA);
  }
  starsInst.instanceMatrix.needsUpdate = true;
  if (starsInst.instanceColor) starsInst.instanceColor.needsUpdate = true;
  root.add(starsInst);

  // ---- 3. Curved Planet Limb & Rayleigh Blue Atmospheric Crescent (inside camera.far = 500) ----
  const planetGroup = new Group();
  const planetRadius = 290;
  const planetGeo = new SphereGeometry(planetRadius, 56, 36);
  const pPos = planetGeo.attributes.position as BufferAttribute;
  const pCols = new Float32Array(pPos.count * 3);
  for (let i = 0; i < pPos.count; i += 1) {
    const x = pPos.getX(i) / planetRadius;
    const y = pPos.getY(i) / planetRadius;
    const z = pPos.getZ(i) / planetRadius;
    const continent = Math.sin(x * 6.5 + z * 4.0) * Math.cos(y * 8.0 + x * 2.5);
    const cloudSwirl =
      Math.sin(x * 14.0 - z * 9.5 + Math.cos(y * 7.0)) * Math.cos(y * 11.0 + z * 6.0);
    // Sunlit curved upper limb fading smoothly into deep orbital terminator
    const sunShade = MathUtils.clamp(0.38 + y * 0.56 + z * 0.28, 0.18, 0.96);
    if (cloudSwirl > 0.20) {
      _colA.setHex(0xdfe9f4).multiplyScalar(sunShade);
    } else if (continent > 0.36) {
      _colA.setHex(0x466069).multiplyScalar(sunShade);
    } else {
      _colA.setHex(0x164a8c).multiplyScalar(sunShade);
    }
    pCols[i * 3] = _colA.r;
    pCols[i * 3 + 1] = _colA.g;
    pCols[i * 3 + 2] = _colA.b;
  }
  planetGeo.setAttribute('color', new BufferAttribute(pCols, 3));
  const planetMat = new MeshBasicMaterial({
    vertexColors: true,
    depthWrite: false,
    fog: false,
  });
  const planetMesh = new Mesh(planetGeo, planetMat);
  planetMesh.renderOrder = -80;

  // Crisp luminous Rayleigh blue atmospheric limb halo hugging the curved horizon
  const haloGeo = new SphereGeometry(planetRadius + 7.5, 52, 32);
  const haloMat = new MeshBasicMaterial({
    color: new Color(0x56b2ff),
    transparent: true,
    opacity: 0.3,
    blending: AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const planetHalo = new Mesh(haloGeo, haloMat);
  planetHalo.renderOrder = -79;

  const limbArcGeo = new SphereGeometry(planetRadius + 16, 48, 28);
  const limbArcMat = new MeshBasicMaterial({
    color: new Color(0x246cc8),
    transparent: true,
    opacity: 0.15,
    blending: AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const planetOuterHalo = new Mesh(limbArcGeo, limbArcMat);
  planetOuterHalo.renderOrder = -78;

  planetGroup.add(planetMesh, planetHalo, planetOuterHalo);
  planetGroup.visible = false;
  root.add(planetGroup);

  // ---- 4. Space Elevator Tether Ribbon & Whipping Guide Pylons ----
  const tetherPoints: Vector3[] = [];
  const tetherSamples = 64;
  for (let i = 0; i <= tetherSamples; i += 1) {
    const u = i / tetherSamples;
    const frame = sampleRailFrame(rail, u);
    tetherPoints.push(frame.position.clone().addScaledVector(frame.up, -2.7));
  }
  const tetherCurve = new CatmullRomCurve3(tetherPoints);

  const ribbonGeo = new TubeGeometry(tetherCurve, 120, 0.26, 6, false);
  const ribbonMat = new MeshLambertMaterial({ color: CARBON_DARK, flatShading: true });
  const ribbonMesh = new Mesh(ribbonGeo, ribbonMat);

  const leftCablePts = tetherPoints.map((p, idx) => {
    const f = sampleRailFrame(rail, idx / tetherSamples);
    return p.clone().addScaledVector(f.right, -1.05);
  });
  const rightCablePts = tetherPoints.map((p, idx) => {
    const f = sampleRailFrame(rail, idx / tetherSamples);
    return p.clone().addScaledVector(f.right, 1.05);
  });
  const leftCableGeo = new TubeGeometry(new CatmullRomCurve3(leftCablePts), 96, 0.075, 4, false);
  const rightCableGeo = new TubeGeometry(new CatmullRomCurve3(rightCablePts), 96, 0.075, 4, false);
  const cableMat = new MeshBasicMaterial({ color: PRIMER_GREY });
  const leftCable = new Mesh(leftCableGeo, cableMat);
  const rightCable = new Mesh(rightCableGeo, cableMat);
  root.add(ribbonMesh, leftCable, rightCable);

  // Whipping kilometer tether pylons (strictly ahead of the climber car clamps!)
  const pylonGeo = new BoxGeometry(2.9, 0.28, 0.36);
  const pylonMat = new MeshLambertMaterial({ color: PRIMER_GREY, flatShading: true });
  const pylonInst = new InstancedMesh(pylonGeo, pylonMat, PYLON_COUNT);
  pylonInst.frustumCulled = false;

  const pylonBandGeo = new BoxGeometry(0.8, 0.38, 0.48);
  const pylonBandMat = new MeshBasicMaterial({ color: HAZARD_ORANGE });
  const pylonBandInst = new InstancedMesh(pylonBandGeo, pylonBandMat, PYLON_COUNT);
  pylonBandInst.frustumCulled = false;
  root.add(pylonInst, pylonBandInst);

  // ---- 5. Sleek Utilitarian Climber Car Bow Deck (bottom ~15% of viewport) ----
  const climberCar = new Group();
  const hullBars: MeshBasicMaterial[] = [];

  const deckWhiteMat = new MeshLambertMaterial({ color: new Color(0xcfd7df), flatShading: true });
  const gunmetalMat = new MeshLambertMaterial({ color: GUNMETAL, flatShading: true });
  const orangeTrimMat = new MeshLambertMaterial({ color: HAZARD_ORANGE, flatShading: true });
  const primerMat = new MeshLambertMaterial({ color: PRIMER_GREY, flatShading: true });
  const seamLineMat = new LineBasicMaterial({ color: CARBON_DARK });

  // Lower chassis block
  const deckBase = new Mesh(new BoxGeometry(4.4, 0.55, 3.0), gunmetalMat);
  deckBase.position.set(0, -0.36, 0);

  // Left & right ceramic thermal panels with crisp dark aerospace seam outlines
  const panelGeo = new BoxGeometry(1.58, 0.24, 2.55);
  const panelEdges = new EdgesGeometry(panelGeo);
  const leftPanel = new Mesh(panelGeo, deckWhiteMat);
  leftPanel.position.set(-1.38, 0.02, 0.05);
  leftPanel.rotation.z = -0.09;
  leftPanel.add(new LineSegments(panelEdges, seamLineMat));

  const rightPanel = new Mesh(panelGeo, deckWhiteMat);
  rightPanel.position.set(1.38, 0.02, 0.05);
  rightPanel.rotation.z = 0.09;
  rightPanel.add(new LineSegments(panelEdges, seamLineMat));

  // Hazard-orange industrial bow bumper & side grab rails
  const bumper = new Mesh(new BoxGeometry(4.65, 0.16, 0.22), orangeTrimMat);
  bumper.position.set(0, 0.12, 1.48);
  const leftRail = new Mesh(new BoxGeometry(0.14, 0.2, 2.45), orangeTrimMat);
  leftRail.position.set(-2.2, 0.14, 0.25);
  const rightRail = new Mesh(new BoxGeometry(0.14, 0.2, 2.45), orangeTrimMat);
  rightRail.position.set(2.2, 0.14, 0.25);

  // Twin central tether clamp jaws gripping the elevator ribbon
  const leftClampJaw = new Mesh(new BoxGeometry(0.38, 0.34, 1.35), primerMat);
  leftClampJaw.position.set(-0.56, 0.04, 0.95);
  const rightClampJaw = new Mesh(new BoxGeometry(0.38, 0.34, 1.35), primerMat);
  rightClampJaw.position.set(0.56, 0.04, 0.95);

  // Forward amber navigation markers
  const markerMat = new MeshBasicMaterial({ color: hdr(AMBER_WARNING, 1.45) });
  const leftMarker = new Mesh(new BoxGeometry(0.22, 0.12, 0.12), markerMat);
  leftMarker.position.set(-2.12, 0.24, 1.48);
  const rightMarker = new Mesh(new BoxGeometry(0.22, 0.12, 0.12), markerMat);
  rightMarker.position.set(2.12, 0.24, 1.48);

  // 4 physical Hull Integrity bars inset on the coaming strip!
  const coaming = new Mesh(new BoxGeometry(2.6, 0.16, 0.26), gunmetalMat);
  coaming.position.set(0, 0.16, -0.58);
  for (let i = 0; i < 4; i += 1) {
    const barMat = new MeshBasicMaterial({ color: hdr(TUNGSTEN_WHITE, 1.3) });
    hullBars.push(barMat);
    const barMesh = new Mesh(new BoxGeometry(0.44, 0.09, 0.12), barMat);
    barMesh.position.set(-0.84 + i * 0.56, 0.25, -0.56);
    climberCar.add(barMesh);
  }

  climberCar.add(
    deckBase,
    leftPanel,
    rightPanel,
    bumper,
    leftRail,
    rightRail,
    leftClampJaw,
    rightClampJaw,
    leftMarker,
    rightMarker,
    coaming,
  );
  root.add(climberCar);

  // ---- 6. Storm Ground Floor & Sunlit Cloud Sea Below ----
  const groundMat = new MeshBasicMaterial({ color: new Color(0x28323c), side: DoubleSide });
  const groundPlane = new Mesh(new CircleGeometry(900, 32), groundMat);
  groundPlane.rotation.x = -Math.PI / 2;
  groundPlane.position.set(0, -85, -180);
  root.add(groundPlane);

  const cloudSeaMat = new MeshBasicMaterial({
    color: new Color(0xe8f1f9),
    side: DoubleSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const cloudSea = new Mesh(new CircleGeometry(1100, 36), cloudSeaMat);
  cloudSea.rotation.x = -Math.PI / 2;
  cloudSea.position.set(0, 118, -260);
  root.add(cloudSea);

  // ---- 7. Wind-Sheared Layered Cloud Shelves (flat atmospheric strata, never rock-like) ----
  const cloudGeo = new IcosahedronGeometry(1, 1);
  const cloudMat = new MeshLambertMaterial({
    color: new Color(0x9fb0c0),
    flatShading: true,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  });
  const cloudInst = new InstancedMesh(cloudGeo, cloudMat, CLOUD_COUNT);
  cloudInst.frustumCulled = false;
  root.add(cloudInst);

  type CloudSeed = {
    x: number;
    y: number;
    zOffset: number;
    sx: number;
    sy: number;
    sz: number;
    speedScale: number;
    rotY: number;
    tint: number;
  };
  const cloudSeeds: CloudSeed[] = [];
  for (let i = 0; i < CLOUD_COUNT; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const isFloorShelf = i % 4 === 0;
    const x = isFloorShelf
      ? (hash(i * 4.7) - 0.5) * 140
      : side * (26 + hash(i * 5.3) * 68);
    const y = isFloorShelf
      ? -18 - hash(i * 9.1) * 32
      : -12 + hash(i * 8.3) * 44;
    const tint = 0.72 + hash(i * 37.7) * 0.36;
    cloudSeeds.push({
      x,
      y,
      zOffset: hash(i * 13.7) * 260,
      sx: 20 + hash(i * 17.1) * 30,
      sy: 2.8 + hash(i * 21.3) * 4.8,
      sz: 18 + hash(i * 23.9) * 26,
      speedScale: 0.75 + hash(i * 29.3) * 0.5,
      rotY: hash(i * 31.1) * Math.PI * 2,
      tint,
    });
    _colA.setScalar(tint);
    cloudInst.setColorAt(i, _colA);
  }
  if (cloudInst.instanceColor) cloudInst.instanceColor.needsUpdate = true;

  // ---- 8. High-Speed Falling Rain / Mist / Ice / Debris Streaks ----
  const streakGeo = new BoxGeometry(0.055, 0.055, 4.8);
  const streakMat = new MeshBasicMaterial({
    color: new Color(0xcbd6e2),
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const streakInst = new InstancedMesh(streakGeo, streakMat, STREAK_COUNT);
  streakInst.frustumCulled = false;
  root.add(streakInst);

  type StreakSeed = { x: number; y: number; phase: number; len: number };
  const streakSeeds: StreakSeed[] = [];
  for (let i = 0; i < STREAK_COUNT; i += 1) {
    const angle = hash(i * 6.7) * Math.PI * 2;
    const radius = 8.0 + hash(i * 11.3) * 26;
    streakSeeds.push({
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius * 0.74 + 1.2,
      phase: hash(i * 15.9),
      len: 0.65 + hash(i * 27.1) * 1.15,
    });
  }

  // ---- 9. Orbital Anchor Station & Opening Docking Bay ----
  const stationGroup = new Group();
  const endFrame = sampleRailFrame(rail, 0.995);
  stationGroup.position
    .copy(endFrame.position)
    .addScaledVector(endFrame.tangent, 16)
    .addScaledVector(endFrame.up, 0.4);
  stationGroup.lookAt(stationGroup.position.clone().sub(endFrame.tangent));

  const stWhiteMat = new MeshLambertMaterial({ color: CERAMIC_WHITE, flatShading: true });
  const stPrimerMat = new MeshLambertMaterial({ color: PRIMER_GREY, flatShading: true });
  const stDarkMat = new MeshLambertMaterial({ color: GUNMETAL, flatShading: true });
  const stOrangeMat = new MeshLambertMaterial({ color: HAZARD_ORANGE, flatShading: true });
  const stLampMat = new MeshBasicMaterial({ color: hdr(TUNGSTEN_WHITE, 1.6) });
  const stBeaconMat = new MeshBasicMaterial({ color: hdr(HAZARD_ORANGE, 1.8) });

  const outerRing = new Mesh(new TorusGeometry(30, 3.2, 8, 8), stWhiteMat);
  const innerCollar = new Mesh(new TorusGeometry(19, 1.8, 8, 16), stDarkMat);
  const orangeChevronRing = new Mesh(new TorusGeometry(21.4, 0.65, 6, 16), stOrangeMat);
  orangeChevronRing.position.z = 2.0;
  stationGroup.add(outerRing, innerCollar, orangeChevronRing);

  for (let i = 0; i < 4; i += 1) {
    const wing = new Group();
    wing.rotation.z = (i * Math.PI) / 2;
    const truss = new Mesh(new BoxGeometry(4.2, 46, 3.2), stPrimerMat);
    truss.position.set(0, 50, -3);
    const radiator = new Mesh(new BoxGeometry(12, 34, 0.6), stWhiteMat);
    radiator.position.set(0, 56, -3);
    const orangeBand = new Mesh(new BoxGeometry(5.2, 3.2, 3.6), stOrangeMat);
    orangeBand.position.set(0, 33, -1.5);
    const tipBeacon = new Mesh(new SphereGeometry(0.95, 8, 8), stBeaconMat);
    tipBeacon.position.set(0, 74, -2);
    wing.add(truss, radiator, orangeBand, tipBeacon);
    stationGroup.add(wing);
  }

  const bayTunnelGeo = new CylinderGeometry(16.5, 16.5, 58, 12, 1, true);
  bayTunnelGeo.rotateX(Math.PI / 2);
  const bayTunnelMat = new MeshLambertMaterial({ color: STEEL_GREY, side: BackSide, flatShading: true });
  const bayTunnel = new Mesh(bayTunnelGeo, bayTunnelMat);
  bayTunnel.position.z = -28;
  stationGroup.add(bayTunnel);

  for (let i = 0; i < 6; i += 1) {
    const rib = new Mesh(new TorusGeometry(15.6, 0.48, 6, 12), i % 2 === 0 ? stWhiteMat : stOrangeMat);
    rib.position.z = -4 - i * 8.5;
    stationGroup.add(rib);
  }
  for (const sx of [-9.5, 9.5]) {
    const guideRail = new Mesh(new BoxGeometry(0.45, 0.45, 52), stLampMat);
    guideRail.position.set(sx, -5.5, -26);
    stationGroup.add(guideRail);
  }
  const backWall = new Mesh(new CircleGeometry(16.5, 12), stDarkMat);
  backWall.position.z = -56;
  const dockSign = new Mesh(new RingGeometry(4.2, 5.4, 16), stLampMat);
  dockSign.position.z = -55.2;
  stationGroup.add(backWall, dockSign);

  const bayDoors: Array<{ pivot: Group; dirX: number; dirY: number }> = [];
  const doorDirs: Array<[number, number]> = [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ];
  for (const [dx, dy] of doorDirs) {
    const pivot = new Group();
    const slab = new Mesh(new BoxGeometry(14.5, 14.5, 2.2), stWhiteMat);
    slab.position.set(dx * 7.2, dy * 7.2, 1.4);
    const stripe = new Mesh(new BoxGeometry(12.2, 1.6, 2.4), stOrangeMat);
    stripe.position.set(dx * 7.2, dy * 3.8, 1.5);
    pivot.add(slab, stripe);
    stationGroup.add(pivot);
    bayDoors.push({ pivot, dirX: dx, dirY: dy });
  }

  root.add(stationGroup);
  scene.add(root);

  // ---- Runtime animation state ----
  let fallScroll = 0;
  let pylonScroll = 0;
  const climberBowWorld = new Vector3();

  function update(
    dt: number,
    elapsed: number,
    runTime: number,
    runProgress: number,
    running: boolean,
    cameraPos: Vector3,
    cameraQuat: Quaternion,
    telemetry: SkyhookTelemetry,
  ) {
    const t = running ? runTime : 0;
    const speed = running ? speedFactorAt(t) : 0.72;
    const sky = sampleSkyStop(t);
    const baseU = running ? runProgress : 0;
    const frame = sampleRailFrame(rail, baseU);

    // 1. Sky Dome, Background, Fog, Lighting
    skyDome.position.copy(cameraPos);
    updateSkyDome(sky);
    (scene.background as Color).copy(sky.mid);
    fog.color.copy(sky.fog);
    fog.density = sky.fogDensity;

    sunLight.color.copy(sky.sunColor);
    sunLight.intensity = sky.sunIntensity;
    hemiLight.color.copy(sky.ambientSky);
    hemiLight.groundColor.copy(sky.ambientGround);
    hemiLight.intensity = sky.ambientIntensity;

    // 2. Crisp Instanced Starfield emerges overhead as sky deepens from indigo to black!
    starsInst.position.copy(cameraPos);
    starMat.opacity = sky.starOpacity;
    starsInst.visible = sky.starOpacity > 0.01;

    // 3. Curved Planet Limb placed inside camera.far = 500 in rail-relative coordinates so its
    // glowing blue-and-white curved horizon arcs unmistakably across the lower third of the viewport!
    const planetVis = MathUtils.smoothstep(t, 22.0, 29.0) * (1 - MathUtils.smoothstep(t, 52.5, 56.0));
    planetGroup.visible = planetVis > 0.01;
    if (planetGroup.visible) {
      const orbitClimb = MathUtils.clamp((t - 22) / 30, 0, 1);
      const forwardDist = 295;
      const downOffset = MathUtils.lerp(318, 362, orbitClimb);
      planetGroup.position
        .copy(cameraPos)
        .addScaledVector(frame.tangent, forwardDist)
        .addScaledVector(frame.up, -downOffset);
      planetGroup.rotation.y = elapsed * 0.014;
      planetGroup.rotation.x = 0.25;
      haloMat.opacity = 0.30 * planetVis;
      limbArcMat.opacity = 0.14 * planetVis;
    }

    // 4. Storm ground floor & sunlit cloud sea dropping below
    groundPlane.visible = t < 18;
    if (groundPlane.visible) {
      groundPlane.position
        .copy(cameraPos)
        .addScaledVector(frame.tangent, 160)
        .addScaledVector(frame.up, -45 - t * 14);
    }

    const cloudSeaAlpha =
      t < CLOUD_BREAK_TIME + 0.5
        ? 0
        : t < 29
          ? MathUtils.smoothstep(t, CLOUD_BREAK_TIME + 0.5, 19.0) * (1 - MathUtils.smoothstep(t, 23.0, 29.0))
          : 0;
    cloudSea.visible = cloudSeaAlpha > 0.01;
    if (cloudSea.visible) {
      cloudSeaMat.opacity = cloudSeaAlpha * 0.9;
      cloudSea.position
        .copy(cameraPos)
        .addScaledVector(frame.tangent, 210)
        .addScaledVector(frame.up, -26 - (t - CLOUD_BREAK_TIME) * 18);
    }

    // 5. Whipping Tether Pylons (strictly ahead of climber bow at >= 9.0m so zero clipping!)
    pylonScroll = (pylonScroll + dt * speed * 64) % railLength;
    const pylonSpacing = 5.4;
    for (let i = 0; i < PYLON_COUNT; i += 1) {
      const aheadMeters = 9.0 + ((i * pylonSpacing - (pylonScroll % pylonSpacing) + 220) % 216);
      const sampleU = MathUtils.clamp(baseU + aheadMeters / railLength, 0, 0.992);
      const pf = sampleRailFrame(rail, sampleU);
      _pos.copy(pf.position).addScaledVector(pf.up, -2.7);
      _quat.setFromUnitVectors(_zAxis, pf.tangent);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      pylonInst.setMatrixAt(i, _mat4);
      pylonBandInst.setMatrixAt(i, _mat4);
    }
    pylonInst.instanceMatrix.needsUpdate = true;
    pylonBandInst.instanceMatrix.needsUpdate = true;

    // 6. Climber Car Bow Deck anchored sleekly along bottom edge of viewport
    const airBuffet = Math.max(0, 1 - t / 24);
    const impactAge = t - telemetry.lastCarImpactAt;
    const impactJolt = impactAge >= 0 && impactAge < 0.4 ? Math.sin(impactAge * 55) * (1 - impactAge / 0.4) * 0.18 : 0;
    const vibX = Math.sin(elapsed * 29) * 0.02 * airBuffet + impactJolt;
    const vibY = Math.cos(elapsed * 37) * 0.016 * airBuffet - Math.abs(impactJolt) * 0.4;

    climberBowWorld
      .copy(cameraPos)
      .addScaledVector(frame.right, CLIMBER_BOW_LOCAL.x + vibX)
      .addScaledVector(frame.up, CLIMBER_BOW_LOCAL.y + vibY)
      .addScaledVector(frame.tangent, CLIMBER_BOW_LOCAL.z);

    climberCar.position.copy(climberBowWorld);
    climberCar.quaternion.copy(cameraQuat);
    climberCar.rotateX(0.11 + impactJolt * 0.3);

    for (let i = 0; i < hullBars.length; i += 1) {
      const alive = i < telemetry.health;
      if (alive) {
        const warning = telemetry.health <= 1 && Math.sin(elapsed * 16) > 0;
        hullBars[i].color.copy(warning ? hdr(SIGNAL_RED, 1.5) : hdr(TUNGSTEN_WHITE, 1.3));
      } else {
        hullBars[i].color.copy(CARBON_DARK);
      }
    }

    // 7. Wind-Sheared Layered Cloud Shelves
    fallScroll += dt * speed;
    const cloudOpacity = t < 19.5 ? 0.56 : Math.max(0, 0.56 * (1 - (t - 19.5) / 9.5));
    cloudInst.visible = cloudOpacity > 0.02;
    if (cloudInst.visible) {
      cloudMat.opacity = cloudOpacity;
      const sunLift = MathUtils.smoothstep(t, 10.0, 16.8);
      cloudMat.color.setHex(0x6c7a88).lerp(new Color(0xf4f8fc), sunLift);

      const deckBoost = Math.exp(-Math.pow((t - (CLOUD_BREAK_TIME + 0.7)) / 1.7, 2));
      const dropBias = Math.max(0, t - 17.0) * 4.8;

      for (let i = 0; i < CLOUD_COUNT; i += 1) {
        const seed = cloudSeeds[i];
        const cycle = 260;
        const dist = ((seed.zOffset - fallScroll * 52 * seed.speedScale) % cycle + cycle) % cycle - 24;
        const xSpread = MathUtils.lerp(1, 0.65, deckBoost);
        _pos
          .copy(cameraPos)
          .addScaledVector(frame.right, seed.x * xSpread)
          .addScaledVector(frame.up, seed.y - dropBias)
          .addScaledVector(frame.tangent, dist);
        _quat.setFromAxisAngle(_up, seed.rotY);
        const sBoost = 1 + deckBoost * 0.35;
        _scale.set(seed.sx * sBoost, seed.sy * sBoost, seed.sz * sBoost);
        _mat4.compose(_pos, _quat, _scale);
        cloudInst.setMatrixAt(i, _mat4);
      }
      cloudInst.instanceMatrix.needsUpdate = true;
    }

    // 8. High-Speed Falling Rain / Mist / Ice / Debris Streaks
    const streakAlpha =
      t < 53
        ? (t < 18 ? 0.52 : 0.32) * MathUtils.clamp(speed, 0.05, 1.5)
        : Math.max(0, 0.32 * (1 - (t - 53) / 4));
    streakInst.visible = streakAlpha > 0.02;
    if (streakInst.visible) {
      streakMat.opacity = streakAlpha;
      streakMat.color.setHex(t < 17 ? 0xbecad6 : 0xeef5fc);
      _quat.setFromUnitVectors(_zAxis, frame.tangent);
      for (let i = 0; i < STREAK_COUNT; i += 1) {
        const seed = streakSeeds[i];
        const cycle = 135;
        const dist = ((seed.phase * cycle - fallScroll * 98) % cycle + cycle) % cycle - 12;
        _pos
          .copy(cameraPos)
          .addScaledVector(frame.right, seed.x)
          .addScaledVector(frame.up, seed.y)
          .addScaledVector(frame.tangent, dist);
        _scale.set(1, 1, seed.len * Math.max(0.25, speed));
        _mat4.compose(_pos, _quat, _scale);
        streakInst.setMatrixAt(i, _mat4);
      }
      streakInst.instanceMatrix.needsUpdate = true;
    }

    // 9. Orbital Anchor Station & Articulated Docking Bay Doors
    const openEase =
      telemetry.dockingOpenProgress * telemetry.dockingOpenProgress * (3 - 2 * telemetry.dockingOpenProgress);
    for (const door of bayDoors) {
      door.pivot.position.set(door.dirX * openEase * 15.5, door.dirY * openEase * 15.5, 0);
    }
    const beaconBlink = Math.sin(elapsed * 4.5) > 0 ? 1.85 : 0.45;
    stBeaconMat.color.copy(hdr(HAZARD_ORANGE, beaconBlink));

    _dir.copy(stationGroup.position).sub(cameraPos);
    const distToStation = _dir.length();
    const dockGlow = MathUtils.clamp(1.6 - distToStation / 420, 0.9, 1.7);
    stLampMat.color.copy(hdr(TUNGSTEN_WHITE, dockGlow));
  }

  function getClimberBowWorld(out: Vector3) {
    return out.copy(climberBowWorld);
  }

  function dispose(targetScene: Scene) {
    targetScene.remove(root);
    skyGeo.dispose();
    skyMat.dispose();
    starGeo.dispose();
    starMat.dispose();
    planetGeo.dispose();
    planetMat.dispose();
    haloGeo.dispose();
    haloMat.dispose();
    limbArcGeo.dispose();
    limbArcMat.dispose();
    ribbonGeo.dispose();
    ribbonMat.dispose();
    leftCableGeo.dispose();
    rightCableGeo.dispose();
    cableMat.dispose();
    pylonGeo.dispose();
    pylonMat.dispose();
    pylonBandGeo.dispose();
    pylonBandMat.dispose();
    cloudGeo.dispose();
    cloudMat.dispose();
    streakGeo.dispose();
    streakMat.dispose();
    groundPlane.geometry.dispose();
    groundMat.dispose();
    cloudSea.geometry.dispose();
    cloudSeaMat.dispose();
  }

  return { root, update, getClimberBowWorld, dispose };
}
