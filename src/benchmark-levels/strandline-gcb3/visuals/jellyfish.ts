import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  Scene,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { createAtmosphereRamp } from '../../../engine/environment-kit';
import { mulberry32 } from '../../../engine/rng';
import { createAdditiveBasicMaterial, disposeObject3D } from '../../../engine/visual-kit';
import { createStrandlineRail } from '../gameplay';
import {
  BELL_INITIAL_POS,
  BELL_RADIUS,
  CROWN_LOCAL_OFFSET,
  JELLYFISH_TILT_X,
  type StrandlineRunState,
} from '../state';

export type JellyfishEnvironment = {
  root: Group;
  update(dt: number, elapsed: number, runTime: number, runProgress: number, beatPulse: number, state: StrandlineRunState): void;
  dispose(): void;
};

type BeadInfo = {
  /** Local position inside jellyfish group. */
  localPos: Vector3;
  /** 0 at bell rim -> 1 at trailing tail tip (drives cleansing wave & beat ripple). */
  alongStrand: number;
  baseScale: number;
  phase: number;
  /** True for beads near infestation patches that start sickly violet before cleansing. */
  infested: boolean;
};

type PlanktonInfo = {
  x: number;
  y: number;
  z: number;
  speed: number;
  scale: number;
  phase: number;
};

const COLOR_BIO_DIM = new Color(0x166862);
const COLOR_BIO_GOLD = new Color(0xc4f862);
const COLOR_BIO_EMERALD = new Color(0x1ed898);
const COLOR_INFESTED_VIOLET = new Color(0x9824e8);
const COLOR_CROWN_SICK = new Color(0x6d1ba8);
const COLOR_CROWN_CLEAN = new Color(0xc8f464);
const COLOR_BELL_DIM = new Color(0x094e4c);
const COLOR_BELL_ALIVE = new Color(0x12a87e);
const COLOR_RIB_DIM = new Color(0x288c76);
const COLOR_RIB_ALIVE = new Color(0xc6f266);

export function createStrandlineEnvironment(scene: Scene): JellyfishEnvironment {
  const rng = mulberry32(962403);
  const root = new Group();
  root.userData.raildIgnoreOcclusion = true;

  // Clear blue-green ocean atmosphere shading into deep pelagic blue with distance.
  scene.background = new Color(0x042338);
  scene.fog = new FogExp2(0x052b44, 0.0054);

  const atmosphereRamp = createAtmosphereRamp(scene, [
    { progress: 0.0, background: 0x042236, fog: 0x052a42, density: 0.0060 },
    { progress: 0.28, background: 0x063652, fog: 0x084462, density: 0.0040 }, // Wide swing — crystal clear sunlit water!
    { progress: 0.56, background: 0x063b56, fog: 0x094a66, density: 0.0048 }, // Climbing upper strands
    { progress: 0.78, background: 0x07435e, fog: 0x0a526e, density: 0.0045 }, // Crown arena
    { progress: 1.0, background: 0x074864, fog: 0x0b5874, density: 0.0038 },
  ]);

  // Lighting: sunlit surface from above + deep blue-green ambient bounce.
  const hemiLight = new HemisphereLight(0x74ece0, 0x051c32, 1.35);
  root.add(hemiLight);

  const sunLight = new DirectionalLight(0xaef6ee, 1.4);
  sunLight.position.set(24, 150, 40);
  root.add(sunLight);

  // ---- Overhead sunlit water surface & soft vertex-faded god-ray shafts ----
  const oceanLightGroup = new Group();
  oceanLightGroup.userData.raildIgnoreOcclusion = true;

  const surfaceMat = createAdditiveBasicMaterial({
    color: 0x4ad6c8,
    opacity: 0.16,
    side: DoubleSide,
  });
  const surfaceDisc = new Mesh(new CircleGeometry(145, 32), surfaceMat);
  surfaceDisc.position.set(18, 158, -145);
  surfaceDisc.rotation.x = Math.PI * 0.5;
  oceanLightGroup.add(surfaceDisc);

  // Soft vertically-faded cylinder geometry so god-rays have feathered ends & soft glow
  const rayGeo = createSoftGodRayGeometry(4.5, 19.5, 225);
  const godRays: Array<{ mesh: Mesh; mat: MeshBasicMaterial; baseOpacity: number; phase: number; baseX: number }> = [];
  for (let i = 0; i < 12; i += 1) {
    const baseOpacity = 0.026 + rng() * 0.022;
    const mat = new MeshBasicMaterial({
      color: i % 3 === 0 ? 0x8efce4 : 0x42d2c8,
      vertexColors: true,
      transparent: true,
      opacity: baseOpacity,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    const ray = new Mesh(rayGeo, mat);
    const rx = (rng() - 0.35) * 145;
    const rz = -15 - i * 24 + (rng() - 0.5) * 16;
    ray.position.set(rx, 68, rz);
    ray.rotation.z = -0.15 + (rng() - 0.5) * 0.07;
    ray.rotation.x = 0.08 + (rng() - 0.5) * 0.05;
    oceanLightGroup.add(ray);
    godRays.push({ mesh: ray, mat, baseOpacity, phase: rng() * Math.PI * 2, baseX: rx });
  }
  root.add(oceanLightGroup);

  // ---- The Colossal Jellyfish Organism ------------------------------------
  const jellyGroup = new Group();
  jellyGroup.userData.raildIgnoreOcclusion = true;
  jellyGroup.position.copy(BELL_INITIAL_POS);

  const bellGroup = new Group();
  bellGroup.rotation.x = JELLYFISH_TILT_X;
  jellyGroup.add(bellGroup);

  const bellLight = new PointLight(0x66e8a6, 2.2, 130, 1.5);
  bellLight.position.set(0, 4, 0);
  bellGroup.add(bellLight);

  // 1) Outer Sculpted Scalloped Dome (Exumbrella) — rich translucent emerald-aqua without whiteout
  const domeGeo = createScallopedBellGeometry(BELL_RADIUS, 18);
  const domeMat = new MeshStandardMaterial({
    color: 0x109478,
    emissive: 0x094e4c,
    emissiveIntensity: 0.48,
    roughness: 0.32,
    metalness: 0.05,
    transparent: true,
    opacity: 0.52,
    side: DoubleSide,
    depthWrite: false,
  });
  const domeMesh = new Mesh(domeGeo, domeMat);
  bellGroup.add(domeMesh);

  // 2) Inner Bioluminescent Subumbrella Mantle (gentle inner depth glow)
  const innerDomeGeo = createScallopedBellGeometry(BELL_RADIUS * 0.85, 18);
  const innerDomeMat = createAdditiveBasicMaterial({
    color: 0x1aa882,
    opacity: 0.14,
    side: DoubleSide,
  });
  const innerDomeMesh = new Mesh(innerDomeGeo, innerDomeMat);
  innerDomeMesh.position.y = -1.2;
  bellGroup.add(innerDomeMesh);

  // 3) 18 Bioluminescent Radial Canal Ribs (merged into 1 mesh!)
  const ribGeos: BufferGeometry[] = [];
  for (let i = 0; i < 18; i += 1) {
    const theta = (i / 18) * Math.PI * 2;
    const pts: Vector3[] = [];
    for (let s = 0; s <= 14; s += 1) {
      const f = s / 14;
      const phi = f * Math.PI * 0.56;
      const scallop = 1 + Math.sin(theta * 18) * 0.045 * Math.pow(f, 2);
      const r = BELL_RADIUS * Math.sin(phi) * (1.005 + 0.03 * Math.sin(f * Math.PI)) * scallop;
      const y = BELL_RADIUS * 0.68 * Math.cos(phi) - 6.5;
      pts.push(new Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
    }
    const curve = new CatmullRomCurve3(pts);
    ribGeos.push(new TubeGeometry(curve, 16, i % 2 === 0 ? 0.38 : 0.22, 5, false));
  }
  const ribMat = new MeshBasicMaterial({
    color: 0x6ee28a,
    transparent: true,
    opacity: 0.85,
  });
  const ribMesh = new Mesh(mergeSimpleGeometries(ribGeos), ribMat);
  bellGroup.add(ribMesh);

  // 4) Scalloped Marginal Rim Ring
  const rimPts: Vector3[] = [];
  for (let i = 0; i <= 72; i += 1) {
    const theta = (i / 72) * Math.PI * 2;
    const wave = Math.sin(theta * 18);
    const r = BELL_RADIUS * 0.985 + wave * 1.4;
    const y = -11.0 + wave * 0.9;
    rimPts.push(new Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
  }
  const rimCurve = new CatmullRomCurve3(rimPts, true);
  const rimMat = new MeshBasicMaterial({ color: 0x98ec72 });
  const rimMesh = new Mesh(new TubeGeometry(rimCurve, 72, 0.52, 6, true), rimMat);
  bellGroup.add(rimMesh);

  // 5) Four Inner Glowing Golden-Jade Gonad Lobes (warm golden glow inside the moon-bell)
  const gonadGroup = new Group();
  const gonadMat = createAdditiveBasicMaterial({
    color: 0xdfbe44,
    opacity: 0.34,
  });
  const gonadGeo = new TorusGeometry(7.6, 2.0, 8, 22, Math.PI * 1.45);
  for (let i = 0; i < 4; i += 1) {
    const lobe = new Mesh(gonadGeo, gonadMat);
    const angle = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    lobe.position.set(Math.cos(angle) * 10.2, 5.2, Math.sin(angle) * 10.2);
    lobe.rotation.x = Math.PI * 0.46;
    lobe.rotation.z = angle + Math.PI * 0.78;
    gonadGroup.add(lobe);
  }
  bellGroup.add(gonadGroup);

  // 6) Crown Nexus Hub (underside where all strands root & Parent digs in)
  const crownHubMat = new MeshStandardMaterial({
    color: 0x62dc82,
    emissive: 0x6d1ba8,
    emissiveIntensity: 0.72,
    roughness: 0.36,
  });
  const crownHub = new Mesh(new TorusGeometry(6.5, 1.15, 8, 24), crownHubMat);
  crownHub.position.copy(CROWN_LOCAL_OFFSET);
  crownHub.rotation.x = Math.PI * 0.14;
  jellyGroup.add(crownHub);

  // 7) 3-Tier Sickly-Violet Webbing Lattice shielding the Parent Organism at the Crown
  const webbingTiers: Array<{ group: Group; mat: MeshBasicMaterial; tier: number; scale: number }> = [];
  const tierSpecs = [
    { tier: 1, radius: 5.8, strands: 10, zOffset: 2.2, tube: 0.22 },
    { tier: 2, radius: 9.2, strands: 14, zOffset: 3.9, tube: 0.2 },
    { tier: 3, radius: 13.0, strands: 18, zOffset: 5.6, tube: 0.18 },
  ];
  for (const spec of tierSpecs) {
    const tierGroup = new Group();
    tierGroup.position.set(
      CROWN_LOCAL_OFFSET.x,
      CROWN_LOCAL_OFFSET.y,
      CROWN_LOCAL_OFFSET.z + spec.zOffset,
    );
    const webGeos: BufferGeometry[] = [];
    const ringPts: Vector3[] = [];
    for (let i = 0; i <= spec.strands; i += 1) {
      const a = (i / spec.strands) * Math.PI * 2;
      const jitter = 1 + Math.sin(i * 3.7 + spec.tier) * 0.08;
      ringPts.push(new Vector3(Math.cos(a) * spec.radius * jitter, Math.sin(a) * spec.radius * 0.8 * jitter, Math.sin(a * 3) * 0.45));
    }
    webGeos.push(new TubeGeometry(new CatmullRomCurve3(ringPts, true), spec.strands * 2, spec.tube, 4, true));

    // Crisscrossing violet web chords + spokes anchored to the crown rim
    for (let i = 0; i < spec.strands; i += 1) {
      const a = (i / spec.strands) * Math.PI * 2;
      const nextA = ((i + 3) / spec.strands) * Math.PI * 2;
      const p0 = new Vector3(Math.cos(a) * spec.radius, Math.sin(a) * spec.radius * 0.8, 0);
      const pMid = new Vector3(
        Math.cos((a + nextA) * 0.5) * spec.radius * 0.36,
        Math.sin((a + nextA) * 0.5) * spec.radius * 0.28,
        0.55,
      );
      const p1 = new Vector3(Math.cos(nextA) * spec.radius, Math.sin(nextA) * spec.radius * 0.8, 0);
      webGeos.push(new TubeGeometry(new CatmullRomCurve3([p0, pMid, p1]), 6, spec.tube * 0.82, 4, false));
    }

    const mat = new MeshBasicMaterial({
      color: spec.tier === 1 ? 0xe048ff : spec.tier === 2 ? 0xb82eff : 0x8f1ee6,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    });
    const mesh = new Mesh(mergeSimpleGeometries(webGeos), mat);
    tierGroup.add(mesh);
    jellyGroup.add(tierGroup);
    webbingTiers.push({ group: tierGroup, mat, tier: spec.tier, scale: 1 });
  }

  // 8) 4 Monumental Frilled Oral Arms trailing from beneath the crown
  const oralArmGeos: BufferGeometry[] = [];
  for (let arm = 0; arm < 4; arm += 1) {
    const angle = (arm / 4) * Math.PI * 2 + 0.45;
    const armCurvePts: Vector3[] = [];
    for (let s = 0; s <= 16; s += 1) {
      const f = s / 16;
      const spiral = angle + f * 1.4;
      const spread = 8.5 + f * 15.0 + Math.sin(f * Math.PI * 2.5 + arm) * 3.2;
      const x = Math.cos(spiral) * spread + (arm % 2 === 0 ? -12 : 12) * Math.pow(f, 1.3);
      const y = -15 - f * 52 + Math.sin(f * Math.PI * 3 + arm) * 2.4;
      const z = 14 + f * 168;
      armCurvePts.push(new Vector3(x, y, z));
    }
    const armCurve = new CatmullRomCurve3(armCurvePts);
    oralArmGeos.push(createRuffledRibbonGeometry(armCurve, 38, 3.2, arm));
  }
  const oralArmMat = createAdditiveBasicMaterial({
    color: 0x3ce496,
    opacity: 0.16,
    side: DoubleSide,
  });
  const oralArmsMesh = new Mesh(mergeSimpleGeometries(oralArmGeos), oralArmMat);
  jellyGroup.add(oralArmsMesh);

  // 9) The Forest of 46 Silky-Smooth Glowing Trailing Tentacles!
  const railCurve = createStrandlineRail();
  const railSamples: Vector3[] = [];
  for (let i = 0; i <= 90; i += 1) {
    const wp = railCurve.getPointAt(i / 90);
    railSamples.push(new Vector3(
      wp.x - BELL_INITIAL_POS.x,
      wp.y - BELL_INITIAL_POS.y,
      wp.z - BELL_INITIAL_POS.z,
    ));
  }

  const primaryStrandGeos: BufferGeometry[] = [];
  const fineStrandGeos: BufferGeometry[] = [];
  const beads: BeadInfo[] = [];

  const totalStrands = 46;
  for (let i = 0; i < totalStrands; i += 1) {
    const isPrimary = i < 16;
    const theta = (i / totalStrands) * Math.PI * 2 + (isPrimary ? 0 : 0.17);
    const rimRadius = BELL_RADIUS * (isPrimary ? 0.74 + (i % 3) * 0.07 : 0.88 + rng() * 0.09);
    const startX = Math.cos(theta) * rimRadius;
    const startY = -12.5 + Math.sin(theta * 6) * 1.3;
    const startZ = Math.sin(theta) * rimRadius * 0.62 + 4;

    const lengthZ = isPrimary ? 270 + rng() * 30 : 230 + rng() * 64;
    const driftY = -48 - rng() * 34;
    const waveFreq = 1.4 + rng() * 1.2;
    const wavePhase = rng() * Math.PI * 2;
    const waveAmp = 3.0 + rng() * 4.0;

    // Keep the tentacle curtain centered in x ∈ [-46, +24] so when the rail swings
    // far right to x=+54 in Act 2, the entire curtain drapes majestically to the left
    // beneath the giant glowing green-moon bell!
    const targetTailX = isPrimary
      ? Math.cos(theta) * 26 - 6 + (rng() - 0.5) * 12
      : Math.cos(theta) * 42 - 10 + (rng() - 0.5) * 16;

    const pts: Vector3[] = [];
    const segs = 20;
    for (let s = 0; s <= segs; s += 1) {
      const f = s / segs;
      const easeOut = Math.pow(f, 0.88);
      let lx = MathUtils.lerp(startX, targetTailX, easeOut) + Math.sin(f * Math.PI * waveFreq + wavePhase) * waveAmp * f;
      let ly = MathUtils.lerp(startY, driftY, Math.pow(f, 0.92)) + Math.cos(f * Math.PI * waveFreq * 0.85 + wavePhase) * (waveAmp * 0.6) * f;
      const lz = startZ + f * lengthZ;

      // Soft clearance envelope around the rail centerline
      if (f > 0.08) {
        const minClearance = isPrimary ? 8.2 : 9.8;
        let closestDistSq = Infinity;
        let closestPt = railSamples[0];
        for (let r = 0; r < railSamples.length; r += 1) {
          const rp = railSamples[r];
          if (Math.abs(rp.z - lz) > 18) continue;
          const dx = lx - rp.x;
          const dy = ly - rp.y;
          const dz = lz - rp.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < closestDistSq) {
            closestDistSq = dSq;
            closestPt = rp;
          }
        }
        if (closestDistSq < minClearance * minClearance) {
          const dx = lx - closestPt.x;
          const dy = ly - closestPt.y;
          const len = Math.hypot(dx, dy) || 1;
          const push = minClearance - Math.sqrt(closestDistSq);
          lx += (dx / len) * (push + 0.5);
          ly += (dy / len) * (push + 0.5);
        }
      }

      pts.push(new Vector3(lx, ly, lz));
    }

    // 3 passes of Laplacian curve smoothing remove any abrupt clearance kinks,
    // ensuring every trailing tentacle flows like real underwater silk!
    for (let pass = 0; pass < 3; pass += 1) {
      for (let s = 1; s < segs; s += 1) {
        const prev = pts[s - 1];
        const curr = pts[s];
        const next = pts[s + 1];
        curr.x = prev.x * 0.25 + curr.x * 0.5 + next.x * 0.25;
        curr.y = prev.y * 0.25 + curr.y * 0.5 + next.y * 0.25;
      }
    }

    const strandCurve = new CatmullRomCurve3(pts);
    const radius = isPrimary ? 0.30 : 0.14;
    const tubeGeo = new TubeGeometry(strandCurve, isPrimary ? 34 : 24, radius, 4, false);
    if (isPrimary) primaryStrandGeos.push(tubeGeo);
    else fineStrandGeos.push(tubeGeo);

    // Populate delicate glowing nematocyst pearl beads along every strand.
    const beadCount = isPrimary ? 15 : 9;
    for (let b = 1; b <= beadCount; b += 1) {
      const bf = b / (beadCount + 1);
      const pos = strandCurve.getPointAt(bf);
      // Taper slightly smaller right near the rim so beads never stack into a bright clump
      const rimFade = MathUtils.smoothstep(bf, 0.04, 0.22);
      beads.push({
        localPos: pos,
        alongStrand: bf,
        baseScale: (isPrimary ? 0.34 : 0.2) * (0.45 + 0.55 * rimFade) * (0.8 + (1 - bf) * 0.35),
        phase: rng() * Math.PI * 2,
        infested: rng() < 0.24 && bf > 0.12 && bf < 0.85,
      });
    }
  }

  const primaryStrandMat = new MeshBasicMaterial({
    color: 0x2ad496,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
  });
  const primaryStrandsMesh = new Mesh(mergeSimpleGeometries(primaryStrandGeos), primaryStrandMat);
  jellyGroup.add(primaryStrandsMesh);

  const fineStrandMat = createAdditiveBasicMaterial({
    color: 0x42df9e,
    opacity: 0.28,
  });
  const fineStrandsMesh = new Mesh(mergeSimpleGeometries(fineStrandGeos), fineStrandMat);
  jellyGroup.add(fineStrandsMesh);

  // Instanced bioluminescent nematocyst beads along the tentacles (1 draw call!)
  const beadGeo = new SphereGeometry(1, 6, 5);
  const beadMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.68,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const beadMesh = new InstancedMesh(beadGeo, beadMat, beads.length);
  const dummy = new Object3D();
  const tempColor = new Color();
  for (let i = 0; i < beads.length; i += 1) {
    const b = beads[i];
    dummy.position.copy(b.localPos);
    dummy.scale.setScalar(b.baseScale);
    dummy.updateMatrix();
    beadMesh.setMatrixAt(i, dummy.matrix);
    beadMesh.setColorAt(i, COLOR_BIO_DIM);
  }
  beadMesh.instanceMatrix.needsUpdate = true;
  if (beadMesh.instanceColor) beadMesh.instanceColor.needsUpdate = true;
  jellyGroup.add(beadMesh);

  root.add(jellyGroup);

  // ---- Instanced Underwater Plankton / Bioluminescent Water Motes ----------
  const planktonCount = 240;
  const planktonData: PlanktonInfo[] = [];
  const planktonGeo = new SphereGeometry(0.14, 5, 4);
  const planktonMat = createAdditiveBasicMaterial({
    color: 0x7ae8dc,
    opacity: 0.52,
  });
  const planktonMesh = new InstancedMesh(planktonGeo, planktonMat, planktonCount);
  for (let i = 0; i < planktonCount; i += 1) {
    const info: PlanktonInfo = {
      x: (rng() - 0.32) * 145,
      y: -15 + rng() * 115,
      z: 30 - rng() * 320,
      speed: 0.35 + rng() * 0.75,
      scale: 0.55 + rng() * 1.05,
      phase: rng() * Math.PI * 2,
    };
    planktonData.push(info);
    dummy.position.set(info.x, info.y, info.z);
    dummy.scale.setScalar(info.scale);
    dummy.updateMatrix();
    planktonMesh.setMatrixAt(i, dummy.matrix);
  }
  planktonMesh.instanceMatrix.needsUpdate = true;
  root.add(planktonMesh);

  scene.add(root);

  const reusableMatrix = new Matrix4();
  const reusableScale = new Vector3();

  function update(
    dt: number,
    elapsed: number,
    runTime: number,
    runProgress: number,
    beatPulse: number,
    state: StrandlineRunState,
  ) {
    atmosphereRamp(runProgress);

    // Open the water clarity during the Grand Pullback Finale so the entire
    // freed jellyfish shines crisp from ~195m away!
    if (scene.fog instanceof FogExp2 && state.pullbackProgress > 0) {
      scene.fog.density = MathUtils.lerp(scene.fog.density, 0.0019, state.pullbackProgress);
    }

    jellyGroup.position.copy(state.bellPosition);

    // Organic jellyfish bell contraction synced to the 96 BPM bar rhythm + beat pulse!
    const breathPhase = (runTime / 2.5) * Math.PI * 2;
    const contract = Math.sin(breathPhase);
    const radialScale = 1 + contract * 0.052 + beatPulse * 0.024;
    const heightScale = 1 - contract * 0.045 + beatPulse * 0.015;
    bellGroup.scale.set(radialScale, heightScale, radialScale);
    gonadGroup.rotation.y = elapsed * 0.12;

    primaryStrandsMesh.rotation.z = Math.sin(elapsed * 0.45) * 0.022;
    fineStrandsMesh.rotation.z = Math.cos(elapsed * 0.38) * 0.028;
    oralArmsMesh.rotation.y = Math.sin(elapsed * 0.52) * 0.045;

    // Color & bioluminescence recovery driven by state.vitality & state.cleanseWave!
    const v = MathUtils.clamp(state.vitality, 0, 1);
    const pulseBoost = 1 + beatPulse * 0.18;

    domeMat.emissive.copy(COLOR_BELL_DIM).lerp(COLOR_BELL_ALIVE, v);
    domeMat.emissiveIntensity = (0.42 + v * 0.48) * pulseBoost;
    innerDomeMat.opacity = 0.12 + v * 0.14 + beatPulse * 0.04;

    ribMat.color.copy(COLOR_RIB_DIM).lerp(COLOR_RIB_ALIVE, v).multiplyScalar(0.95 + v * 0.32 + beatPulse * 0.14);
    rimMat.color.copy(COLOR_BIO_EMERALD).lerp(COLOR_BIO_GOLD, v * 0.82).multiplyScalar(0.95 + v * 0.35 + beatPulse * 0.16);
    gonadMat.opacity = 0.24 + v * 0.24 + beatPulse * 0.08;

    bellLight.intensity = 1.8 + v * 1.8 + beatPulse * 0.6;

    // Crown nexus shifts from bruised sickly-violet while infested to pure emerald-gold when freed!
    const crownClean = state.bossDestroyed ? 1 : (3 - state.webbingTiersRemaining) / 3 * 0.65;
    crownHubMat.emissive.copy(COLOR_CROWN_SICK).lerp(COLOR_CROWN_CLEAN, crownClean);
    crownHubMat.emissiveIntensity = 0.58 + crownClean * 0.72 + beatPulse * 0.22;

    primaryStrandMat.color.copy(COLOR_BIO_DIM).lerp(COLOR_BIO_EMERALD, 0.35 + v * 0.65);
    primaryStrandMat.opacity = 0.52 + v * 0.24;
    fineStrandMat.color.copy(COLOR_BIO_EMERALD).lerp(COLOR_BIO_GOLD, v * 0.72);
    fineStrandMat.opacity = 0.22 + v * 0.20 + beatPulse * 0.05;
    oralArmMat.color.copy(COLOR_BIO_EMERALD).lerp(COLOR_BIO_GOLD, v * 0.65);
    oralArmMat.opacity = 0.13 + v * 0.12 + beatPulse * 0.04;

    // Update the 3-tier violet webbing lattice (dies back smoothly as each brood is cleared!).
    for (const tier of webbingTiers) {
      const alive = state.bossActive && state.webbingTiersRemaining >= tier.tier && !state.bossDestroyed;
      const targetScale = alive ? 1 : 0;
      const rate = alive ? 4.5 : 3.2;
      tier.scale = MathUtils.lerp(tier.scale, targetScale, Math.min(1, dt * rate));
      tier.group.visible = tier.scale > 0.02;
      if (tier.group.visible) {
        const throb = 1 + Math.sin(elapsed * 4.2 + tier.tier * 1.7) * 0.045;
        tier.group.scale.setScalar(tier.scale * throb);
        tier.group.rotation.z = elapsed * (tier.tier % 2 === 0 ? -0.18 : 0.14);
        tier.mat.opacity = 0.86 * tier.scale;
      }
    }

    // Update bioluminescent nematocyst beads: traveling pulse wave + cleansing ripple!
    const wavePos = (elapsed * 0.42) % 1.4;
    for (let i = 0; i < beads.length; i += 1) {
      const b = beads[i];
      const rippleDist = Math.abs(b.alongStrand - wavePos);
      const ripple = Math.max(0, 1 - rippleDist * 5.5);

      const cleansed = state.bossDestroyed && state.cleanseWave >= b.alongStrand * 0.92;
      const cleanFactor = cleansed ? 1 : v;

      if (b.infested && !cleansed && v < 0.75) {
        const sickAmount = MathUtils.clamp(1 - v * 1.35, 0, 1);
        tempColor.copy(COLOR_BIO_EMERALD).lerp(COLOR_INFESTED_VIOLET, sickAmount);
      } else {
        tempColor.copy(COLOR_BIO_DIM).lerp(COLOR_BIO_EMERALD, 0.3 + cleanFactor * 0.7);
        tempColor.lerp(COLOR_BIO_GOLD, MathUtils.clamp(ripple * 0.8 + cleanFactor * 0.32 + (cleansed ? 0.3 : 0), 0, 1));
      }

      const hdrBoost = 0.82 + ripple * 0.45 + beatPulse * 0.18 + (cleansed ? 0.25 : 0);
      tempColor.multiplyScalar(hdrBoost);
      beadMesh.setColorAt(i, tempColor);

      const s = b.baseScale * (1 + ripple * 0.36 + beatPulse * 0.12);
      reusableScale.set(s, s, s);
      reusableMatrix.makeTranslation(b.localPos.x, b.localPos.y, b.localPos.z);
      reusableMatrix.scale(reusableScale);
      beadMesh.setMatrixAt(i, reusableMatrix);
    }
    beadMesh.instanceMatrix.needsUpdate = true;
    if (beadMesh.instanceColor) beadMesh.instanceColor.needsUpdate = true;

    for (const ray of godRays) {
      ray.mesh.position.x = ray.baseX + Math.sin(elapsed * 0.32 + ray.phase) * 3.5;
      ray.mat.opacity = ray.baseOpacity * (0.82 + 0.26 * Math.sin(elapsed * 0.7 + ray.phase) + v * 0.28);
    }

    for (let i = 0; i < planktonCount; i += 1) {
      const p = planktonData[i];
      const px = p.x + Math.sin(elapsed * p.speed + p.phase) * 1.4;
      const py = p.y + Math.cos(elapsed * p.speed * 0.7 + p.phase) * 1.1;
      reusableScale.setScalar(p.scale * (0.8 + 0.28 * Math.sin(elapsed * 2.2 + p.phase)));
      reusableMatrix.makeTranslation(px, py, p.z);
      reusableMatrix.scale(reusableScale);
      planktonMesh.setMatrixAt(i, reusableMatrix);
    }
    planktonMesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    root.removeFromParent();
    disposeObject3D(root);
    root.clear();
  }

  return { root, update, dispose };
}

function createSoftGodRayGeometry(topRadius: number, bottomRadius: number, height: number): BufferGeometry {
  const geo = new CylinderGeometry(topRadius, bottomRadius, height, 12, 8, true);
  const pos = geo.attributes.position as BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const halfH = height * 0.5;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    // 0 at top -> 1 at bottom
    const v = MathUtils.clamp((halfH - y) / height, 0, 1);
    // Soft bell-curve fade: 0 at very top & bottom, brightest in upper sunlit third
    const fade = Math.sin(v * Math.PI) * (1 - v * 0.55);
    colors[i * 3] = fade;
    colors[i * 3 + 1] = fade;
    colors[i * 3 + 2] = fade;
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  return geo;
}

function createScallopedBellGeometry(radius: number, lappets: number): BufferGeometry {
  const geo = new SphereGeometry(radius, 42, 20, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const pos = geo.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const angle = Math.atan2(z, x);
    const horizR = Math.hypot(x, z);
    const rimFrac = MathUtils.clamp(1 - y / radius, 0, 1);
    const flute = 1 + Math.sin(angle * lappets) * 0.045 * Math.pow(rimFrac, 1.8);
    const flare = 1 + Math.sin(rimFrac * Math.PI) * 0.06;
    const ny = y * 0.68 - 6.5 + Math.sin(angle * lappets) * 0.9 * Math.pow(rimFrac, 2.4);
    const scaleR = flute * flare;
    const nx = horizR > 0.001 ? x * scaleR : x;
    const nz = horizR > 0.001 ? z * scaleR : z;
    pos.setXYZ(i, nx, ny, nz);
  }
  geo.computeVertexNormals();
  return geo;
}

function createRuffledRibbonGeometry(
  curve: CatmullRomCurve3,
  lengthSegments: number,
  halfWidth: number,
  seedOffset: number,
): BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const up = new Vector3(0, 1, 0);

  for (let i = 0; i <= lengthSegments; i += 1) {
    const t = i / lengthSegments;
    const p = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const side = new Vector3().crossVectors(tangent, up).normalize();
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    const normal = new Vector3().crossVectors(side, tangent).normalize();

    const taper = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85) * (1 - t * 0.62) + 0.14;
    const w = halfWidth * taper;
    const ruffle = Math.sin(t * 28 + seedOffset * 2.1) * 1.1 * taper;

    const left = p.clone().addScaledVector(side, -w).addScaledVector(normal, ruffle);
    const right = p.clone().addScaledVector(side, w).addScaledVector(normal, -ruffle);
    positions.push(left.x, left.y, left.z, right.x, right.y, right.z);

    if (i < lengthSegments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function mergeSimpleGeometries(geometries: BufferGeometry[]): BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geometries) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vertOffset = 0;
  let idxOffset = 0;

  for (const g of geometries) {
    const posAttr = g.attributes.position;
    if (!g.attributes.normal) g.computeVertexNormals();
    const normAttr = g.attributes.normal;
    const count = posAttr.count;

    for (let i = 0; i < count; i += 1) {
      const v3 = (vertOffset + i) * 3;
      positions[v3] = posAttr.getX(i);
      positions[v3 + 1] = posAttr.getY(i);
      positions[v3 + 2] = posAttr.getZ(i);
      normals[v3] = normAttr.getX(i);
      normals[v3 + 1] = normAttr.getY(i);
      normals[v3 + 2] = normAttr.getZ(i);
    }

    if (g.index) {
      for (let i = 0; i < g.index.count; i += 1) {
        indices[idxOffset + i] = g.index.getX(i) + vertOffset;
      }
      idxOffset += g.index.count;
    } else {
      for (let i = 0; i < count; i += 1) {
        indices[idxOffset + i] = vertOffset + i;
      }
      idxOffset += count;
    }

    vertOffset += count;
    g.dispose();
  }

  const merged = new BufferGeometry();
  merged.setAttribute('position', new BufferAttribute(positions, 3));
  merged.setAttribute('normal', new BufferAttribute(normals, 3));
  merged.setIndex(new BufferAttribute(indices, 1));
  return merged;
}
