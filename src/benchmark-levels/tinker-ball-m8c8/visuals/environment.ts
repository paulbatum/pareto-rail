import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  FogExp2,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  float,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import { sampleRailFrame } from '../../../engine/rail';
import { createAdditiveBasicMaterial } from '../../../engine/visual-kit';
import { createTinkerBallRail, SPILL_CENTER, SPOTLESS_EXIT } from '../gameplay';
import {
  BIRCH_WOOD,
  CORAL_RED,
  CREAM_WHITE,
  CUTTING_GRID,
  CUTTING_MAT,
  GLUE_AMBER,
  GLUE_RING,
  GLUE_TAR,
  KRAFT_TAN,
  LAMP_BRASS,
  LAMP_BULB,
  LAMP_ENAMEL,
  MINT_GREEN,
  SCRATCH_CREAM,
  SKY_TEAL,
  STUDIO_DUSK,
  SUN_YELLOW,
  WOOD_DARK,
  WOOD_LIGHT,
  WOOD_MID,
  hdr,
  mulberry32,
  sharedBasicMaterial,
  sharedStandardMaterial,
} from './palette';
import { createSupplyMesh, type SupplyKind } from './supplies';

export const beatPulseUniform = uniform(0);
export const spotlessUniform = uniform(0);

export type TinkerEnvironment = {
  root: Group;
  spillGroup: Group;
  spillPuddle: Mesh;
  spillRipple: Mesh;
  spillVortex: Group;
  spotlessGlow: Mesh;
  lampBulbMat: MeshBasicMaterial;
  update(dt: number, elapsed: number, beatPulse: number, spillCleanProgress: number): void;
  dispose(): void;
};

function markIgnoreOcclusion(object: Group | Mesh | LineSegments) {
  object.userData.raildIgnoreOcclusion = true;
  object.traverse((child) => {
    child.userData.raildIgnoreOcclusion = true;
  });
}

export function createEnvironment(scene: Scene): TinkerEnvironment {
  scene.background = STUDIO_DUSK.clone();
  scene.fog = new FogExp2(0x281a11, 0.0029);

  const root = new Group();
  const rng = mulberry32(842107);
  const curve = createTinkerBallRail();

  // ---- Warm desk-lamp studio lighting ---------------------------------------
  const ambient = new AmbientLight(0xffe6cc, 0.62);
  const hemi = new HemisphereLight(0xfff1d6, 0x452b1a, 1.35);
  const keyLight = new DirectionalLight(0xffe3b0, 2.35);
  keyLight.position.set(115, 165, -95);
  const rimLight = new DirectionalLight(0x9bd7e8, 0.72);
  rimLight.position.set(-140, 75, 130);
  root.add(ambient, hemi, keyLight, rimLight);

  // ---- Giant oak worktable (Y = 0) with procedural TSL woodgrain & light pool
  const tableMesh = createWorktableSurface();
  markIgnoreOcclusion(tableMesh);
  root.add(tableMesh);

  // Chunky wooden table apron rim around edges
  const tableEdge = createTableEdges();
  markIgnoreOcclusion(tableEdge);
  root.add(tableEdge);

  // ---- Self-healing teal cutting mat under Act 0 (South-West Notions corner)
  const cuttingMat = createCuttingMat();
  markIgnoreOcclusion(cuttingMat);
  root.add(cuttingMat);

  // ---- Scratches become roads: carved gouges & pencil guidelines along rail!
  const scratchRoads = createScratchRoad(curve);
  markIgnoreOcclusion(scratchRoads);
  root.add(scratchRoads);

  // ---- Towering articulated brass & enamel desk lamp overlooking the table
  const { lampGroup, lampBulbMat } = createDeskLamp();
  markIgnoreOcclusion(lampGroup);
  root.add(lampGroup);

  // ---- Distant studio shelf backdrop along the far North/West rim
  const studioWall = createStudioBackdrop();
  markIgnoreOcclusion(studioWall);
  root.add(studioWall);

  // ---- Peripheral craft clutter (strictly outside rail clearance so 0% occlusion!)
  const clutter = createTableClutter(curve, rng);
  markIgnoreOcclusion(clutter);
  root.add(clutter);

  // ---- Central Glue Spill Boss Puddle & Recycled Supply Vortex at (0, 0, 0)
  const { spillGroup, spillPuddle, spillRipple, spillVortex, spotlessGlow } = createCentralSpill();
  markIgnoreOcclusion(spillGroup);
  markIgnoreOcclusion(spotlessGlow);
  root.add(spillGroup, spotlessGlow);

  scene.add(root);

  let cleanSmoothed = 0;

  return {
    root,
    spillGroup,
    spillPuddle,
    spillRipple,
    spillVortex,
    spotlessGlow,
    lampBulbMat,
    update(dt, elapsed, beatPulse, spillCleanProgress) {
      beatPulseUniform.value = beatPulse;
      cleanSmoothed += (spillCleanProgress - cleanSmoothed) * Math.min(1, dt * 3.6);
      spotlessUniform.value = cleanSmoothed;

      // Swirling central glue spill shrinks and vanishes cleanly as it gets cleaned!
      const remain = Math.max(0.001, 1 - cleanSmoothed);
      spillPuddle.scale.set(remain, 1, remain);
      spillPuddle.rotation.y = elapsed * 0.22;

      const rippleScale = remain * (1.0 + Math.sin(elapsed * 3.8) * 0.06 + beatPulse * 0.08);
      spillRipple.scale.set(rippleScale, rippleScale, 1);
      spillRipple.visible = remain > 0.05;
      spillPuddle.visible = remain > 0.04;

      spillVortex.rotation.y = elapsed * (0.42 + cleanSmoothed * 0.7);
      spillVortex.scale.setScalar(remain);
      spillVortex.visible = remain > 0.06;

      // Gleaming spotless wood patch blooms warmly once the spill breaks!
      const glowAlpha = Math.max(0, (cleanSmoothed - 0.15) / 0.85);
      (spotlessGlow.material as MeshBasicMaterial).opacity = glowAlpha * (0.28 + beatPulse * 0.1);
      spotlessGlow.visible = glowAlpha > 0.01;

      // Warm desk-lamp bulb gently breathes with the pop beat
      lampBulbMat.color.copy(hdr(LAMP_BULB, 1.35 + beatPulse * 0.28));
    },
    dispose() {
      root.removeFromParent();
      // Geometries created specifically for environment meshes
      root.traverse((obj) => {
        if ((obj as Mesh).isMesh || (obj as LineSegments).isLineSegments) {
          const m = obj as Mesh;
          // Only dispose non-shared geometries owned by environment builders
          if (m.userData.envOwnedGeo) m.geometry.dispose();
          if (m.userData.envOwnedMat && !Array.isArray(m.material)) m.material.dispose();
        }
      });
    },
  };
}

function createWorktableSurface(): Mesh {
  const geo = new PlaneGeometry(420, 420, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const mat = new MeshStandardNodeMaterial();
  mat.roughness = 0.76;
  mat.metalness = 0.04;

  // Procedural oak planks + grain + warm desk-lamp light pool + spotless glow!
  const wx = positionWorld.x;
  const wz = positionWorld.z;
  const plankIndex = wz.mul(0.055).floor();
  const grain = mx_noise_float(vec3(wx.mul(0.022), plankIndex.mul(1.7), wz.mul(0.28)))
    .mul(0.5)
    .add(0.5);
  const fineGrain = mx_noise_float(vec3(wx.mul(0.08), float(0.4), wz.mul(0.75)))
    .mul(0.5)
    .add(0.5);
  const plankSeam = smoothstep(float(0.95), float(0.995), wz.mul(0.055).fract());

  const woodBase = mix(
    vec3(WOOD_MID.r * 0.86, WOOD_MID.g * 0.84, WOOD_MID.b * 0.82),
    vec3(WOOD_LIGHT.r * 1.06, WOOD_LIGHT.g * 1.02, WOOD_LIGHT.b * 0.96),
    grain.mul(0.68).add(fineGrain.mul(0.32)),
  );
  const woodWithSeams = mix(woodBase, vec3(WOOD_DARK.r * 0.8, WOOD_DARK.g * 0.78, WOOD_DARK.b * 0.76), plankSeam.mul(0.75));

  // Warm overhead desk-lamp spotlight pool centered slightly NE of spill
  const dxLamp = wx.sub(28);
  const dzLamp = wz.sub(-22);
  const lampDist = dxLamp.mul(dxLamp).add(dzLamp.mul(dzLamp)).sqrt();
  const lampFalloff = float(1).sub(smoothstep(float(35), float(210), lampDist));
  const litWood = mix(woodWithSeams.mul(0.46), woodWithSeams.mul(1.16), lampFalloff);

  // Gleaming freshly-buffed spotless patch along (0,0,0) -> SPOTLESS_EXIT
  const dxSpot = wx.sub(SPOTLESS_EXIT.x * 0.45);
  const dzSpot = wz.sub(SPOTLESS_EXIT.z * 0.45);
  const spotDist = dxSpot.mul(dxSpot).add(dzSpot.mul(dzSpot)).sqrt();
  const spotMask = float(1).sub(smoothstep(float(14), float(46), spotDist));
  const buffedWood = mix(
    litWood,
    vec3(SCRATCH_CREAM.r, SCRATCH_CREAM.g, SCRATCH_CREAM.b).mul(1.06),
    spotMask.mul(spotlessUniform).mul(0.48),
  );

  mat.colorNode = buffedWood;

  const mesh = new Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.userData.envOwnedGeo = true;
  mesh.userData.envOwnedMat = true;
  return mesh;
}

function createTableEdges(): Group {
  const group = new Group();
  const apronMat = sharedStandardMaterial('table-apron', { color: WOOD_DARK, roughness: 0.85, metalness: 0.04 });
  const rimGeoNS = new BoxGeometry(430, 12, 8);
  const rimGeoEW = new BoxGeometry(8, 12, 430);

  const north = new Mesh(rimGeoNS, apronMat);
  north.position.set(0, -5.5, -210);
  north.userData.envOwnedGeo = true;
  const south = new Mesh(rimGeoNS, apronMat);
  south.position.set(0, -5.5, 210);
  const east = new Mesh(rimGeoEW, apronMat);
  east.position.set(210, -5.5, 0);
  east.userData.envOwnedGeo = true;
  const west = new Mesh(rimGeoEW, apronMat);
  west.position.set(-210, -5.5, 0);

  group.add(north, south, east, west);
  return group;
}

function createCuttingMat(): Group {
  const group = new Group();
  const matW = 148;
  const matH = 92;
  const matGeo = new PlaneGeometry(matW, matH);
  matGeo.rotateX(-Math.PI / 2);
  const matSurface = new Mesh(
    matGeo,
    sharedStandardMaterial('cutting-mat-surface', { color: CUTTING_MAT, roughness: 0.88, metalness: 0.02 }),
  );
  matSurface.position.set(-62, 0.03, 114);
  matSurface.rotation.y = 0.08;
  matSurface.userData.envOwnedGeo = true;
  group.add(matSurface);

  // Crisp inch-grid lines over the cutting mat
  const linePos: number[] = [];
  const halfW = matW / 2 - 4;
  const halfH = matH / 2 - 4;
  for (let x = -halfW; x <= halfW; x += 8) {
    linePos.push(x, 0.05, -halfH, x, 0.05, halfH);
  }
  for (let z = -halfH; z <= halfH; z += 8) {
    linePos.push(-halfW, 0.05, z, halfW, 0.05, z);
  }
  const gridGeo = new BufferGeometry();
  gridGeo.setAttribute('position', new Float32BufferAttribute(linePos, 3));
  const gridMat = new LineBasicMaterial({ color: CUTTING_GRID, transparent: true, opacity: 0.38 });
  const grid = new LineSegments(gridGeo, gridMat);
  grid.position.copy(matSurface.position);
  grid.rotation.y = matSurface.rotation.y;
  grid.userData.envOwnedGeo = true;
  grid.userData.envOwnedMat = true;
  group.add(grid);

  return group;
}

function createScratchRoad(curve: CatmullRomCurve3): Group {
  const group = new Group();
  const samples = 240;
  const leftLine: number[] = [];
  const rightLine: number[] = [];
  const centerScratch: number[] = [];

  for (let i = 0; i < samples; i += 1) {
    const u0 = i / samples;
    const u1 = (i + 1) / samples;
    const f0 = sampleRailFrame(curve, u0);
    const f1 = sampleRailFrame(curve, u1);

    // Scratch lane widens organically as the ball scales up from marble -> melon!
    const width0 = 2.6 + u0 * 7.8;
    const width1 = 2.6 + u1 * 7.8;

    const p0x = f0.position.x;
    const p0z = f0.position.z;
    const p1x = f1.position.x;
    const p1z = f1.position.z;

    // Right vector projected flat onto tabletop Y=0
    const rx0 = f0.right.x;
    const rz0 = f0.right.z;
    const rx1 = f1.right.x;
    const rz1 = f1.right.z;

    leftLine.push(p0x - rx0 * width0, 0.06, p0z - rz0 * width0, p1x - rx1 * width1, 0.06, p1z - rz1 * width1);
    rightLine.push(p0x + rx0 * width0, 0.06, p0z + rz0 * width0, p1x + rx1 * width1, 0.06, p1z + rz1 * width1);

    // Dashed central wood-scratch guideline + cross ruler-ticks every 4th segment
    if (i % 2 === 0) {
      centerScratch.push(p0x, 0.07, p0z, p1x, 0.07, p1z);
    }
    if (i % 5 === 0) {
      const tickW = width0 * 0.24;
      centerScratch.push(
        p0x - rx0 * (width0 - tickW), 0.07, p0z - rz0 * (width0 - tickW),
        p0x - rx0 * width0, 0.07, p0z - rz0 * width0,
        p0x + rx0 * (width0 - tickW), 0.07, p0z + rz0 * (width0 - tickW),
        p0x + rx0 * width0, 0.07, p0z + rz0 * width0,
      );
    }
  }

  const edgeGeo = new BufferGeometry();
  edgeGeo.setAttribute('position', new Float32BufferAttribute([...leftLine, ...rightLine], 3));
  const edgeMat = new LineBasicMaterial({ color: SCRATCH_CREAM, transparent: true, opacity: 0.62 });
  const edges = new LineSegments(edgeGeo, edgeMat);
  edges.userData.envOwnedGeo = true;
  edges.userData.envOwnedMat = true;

  const midGeo = new BufferGeometry();
  midGeo.setAttribute('position', new Float32BufferAttribute(centerScratch, 3));
  const midMat = new LineBasicMaterial({ color: hdr(SUN_YELLOW, 1.05), transparent: true, opacity: 0.45 });
  const mids = new LineSegments(midGeo, midMat);
  mids.userData.envOwnedGeo = true;
  mids.userData.envOwnedMat = true;

  group.add(edges, mids);
  return group;
}

function createDeskLamp() {
  const lampGroup = new Group();
  // Positioned at far North-East corner towering over the entire worktable
  lampGroup.position.set(148, 0, -148);
  lampGroup.rotation.y = Math.PI * 0.75;

  const brassMat = sharedStandardMaterial('lamp-brass', { color: LAMP_BRASS, roughness: 0.28, metalness: 0.78 });
  const enamelMat = sharedStandardMaterial('lamp-enamel', { color: LAMP_ENAMEL, roughness: 0.34, metalness: 0.16 });

  const baseGeo = new CylinderGeometry(22, 26, 7, 20);
  const base = new Mesh(baseGeo, enamelMat);
  base.position.y = 3.5;
  base.userData.envOwnedGeo = true;

  const lowerArmGeo = new CylinderGeometry(2.6, 3.0, 96, 10);
  const lowerArm = new Mesh(lowerArmGeo, brassMat);
  lowerArm.position.set(0, 48, -14);
  lowerArm.rotation.x = -0.28;
  lowerArm.userData.envOwnedGeo = true;

  const elbowGeo = new SphereGeometry(5.2, 12, 10);
  const elbow = new Mesh(elbowGeo, brassMat);
  elbow.position.set(0, 92, -28);
  elbow.userData.envOwnedGeo = true;

  const upperArmGeo = new CylinderGeometry(2.2, 2.5, 92, 10);
  const upperArm = new Mesh(upperArmGeo, brassMat);
  upperArm.position.set(0, 114, 12);
  upperArm.rotation.x = 1.08;
  upperArm.userData.envOwnedGeo = true;

  const shadeGeo = new ConeGeometry(28, 30, 20, 1, true);
  const shade = new Mesh(shadeGeo, new MeshStandardMaterial({
    color: LAMP_ENAMEL,
    roughness: 0.32,
    metalness: 0.18,
    side: DoubleSide,
  }));
  shade.position.set(0, 122, 54);
  shade.rotation.x = 0.55;
  shade.userData.envOwnedGeo = true;
  shade.userData.envOwnedMat = true;

  const lampBulbMat = new MeshBasicMaterial({ color: hdr(LAMP_BULB, 1.45) });
  const bulbGeo = new SphereGeometry(9.5, 14, 10);
  const bulb = new Mesh(bulbGeo, lampBulbMat);
  bulb.position.set(0, 114, 58);
  bulb.userData.envOwnedGeo = true;
  bulb.userData.envOwnedMat = true;

  // Soft warm volumetric light beam falling onto the center of the table
  const coneGeo = new ConeGeometry(92, 138, 22, 1, true);
  const coneMat = createAdditiveBasicMaterial({ color: new Color(0x473014), opacity: 0.14, side: DoubleSide });
  const lightCone = new Mesh(coneGeo, coneMat);
  lightCone.position.set(0, 56, 86);
  lightCone.rotation.x = 0.42;
  lightCone.userData.envOwnedGeo = true;
  lightCone.userData.envOwnedMat = true;

  lampGroup.add(base, lowerArm, elbow, upperArm, shade, bulb, lightCone);
  return { lampGroup, lampBulbMat };
}

function createStudioBackdrop(): Group {
  const group = new Group();
  const shelfMat = sharedStandardMaterial('studio-shelf', { color: 0x4b301d, roughness: 0.86, metalness: 0.04 });
  const wallMat = sharedStandardMaterial('studio-wall', { color: 0x3a2518, roughness: 0.92, metalness: 0.0 });
  const trimMat = sharedStandardMaterial('studio-trim', { color: 0x5c3b24, roughness: 0.84, metalness: 0.04 });
  const bookColors = [CORAL_RED, SKY_TEAL, SUN_YELLOW, MINT_GREEN, KRAFT_TAN];

  // 360° cozy sunlit workshop studio perimeter walls (removes any flat black void!)
  const wallGeoNS = new BoxGeometry(460, 150, 4);
  const wallGeoEW = new BoxGeometry(4, 150, 460);
  const wallN = new Mesh(wallGeoNS, wallMat);
  wallN.position.set(0, 72, -222);
  wallN.userData.envOwnedGeo = true;
  const wallS = new Mesh(wallGeoNS, wallMat);
  wallS.position.set(0, 72, 222);
  const wallE = new Mesh(wallGeoEW, wallMat);
  wallE.position.set(222, 72, 0);
  wallE.userData.envOwnedGeo = true;
  const wallW = new Mesh(wallGeoEW, wallMat);
  wallW.position.set(-222, 72, 0);
  group.add(wallN, wallS, wallE, wallW);

  // Warm sunlit studio window on the East/South-East wall (visible right from the Start Screen!)
  const winGlowMat = sharedBasicMaterial('studio-win-glow', new Color(0x8a5b2d), 0.72);
  const winPaneGeo = new PlaneGeometry(118, 68);
  const winEast = new Mesh(winPaneGeo, winGlowMat);
  winEast.position.set(218, 64, 68);
  winEast.rotation.y = -Math.PI / 2;
  winEast.userData.envOwnedGeo = true;
  group.add(winEast);

  // Wooden window mullions casting warm craft-room rhythm
  const mullionVGeo = new BoxGeometry(4, 72, 4);
  const mullionHGeo = new BoxGeometry(4, 4, 124);
  for (const dz of [-58, 0, 58]) {
    const mv = new Mesh(mullionVGeo, trimMat);
    mv.position.set(217, 64, 68 + dz);
    if (dz === -58) mv.userData.envOwnedGeo = true;
    group.add(mv);
  }
  for (const dy of [-34, 0, 34]) {
    const mh = new Mesh(mullionHGeo, trimMat);
    mh.position.set(217, 64 + dy, 68);
    if (dy === -34) mh.userData.envOwnedGeo = true;
    group.add(mh);
  }

  // East pegboard tool display (giant wooden T-square & masking-tape rings!)
  const pegboardGeo = new BoxGeometry(3, 62, 108);
  const pegboard = new Mesh(pegboardGeo, sharedStandardMaterial('studio-pegboard', { color: KRAFT_TAN.clone().multiplyScalar(0.52), roughness: 0.88 }));
  pegboard.position.set(217, 56, -78);
  pegboard.userData.envOwnedGeo = true;
  group.add(pegboard);

  const tapeRingGeo = new TorusGeometry(11, 2.8, 8, 18);
  for (let i = 0; i < 3; i += 1) {
    const ring = new Mesh(tapeRingGeo, sharedStandardMaterial(`peg-tape-${i}`, { color: i === 1 ? SKY_TEAL : CREAM_WHITE, roughness: 0.6 }));
    ring.rotation.y = Math.PI / 2;
    ring.position.set(214, 62, -106 + i * 28);
    if (i === 0) ring.userData.envOwnedGeo = true;
    group.add(ring);
  }

  // Giant distant North craft shelf & colorful art books
  const shelfGeo = new BoxGeometry(360, 8, 28);
  const shelfN = new Mesh(shelfGeo, shelfMat);
  shelfN.position.set(0, 62, -206);
  shelfN.userData.envOwnedGeo = true;
  group.add(shelfN);

  const bookGeo = new BoxGeometry(16, 44, 22);
  for (let i = -7; i <= 7; i += 1) {
    if (i === 2 || i === -3) continue;
    const hScale = 0.72 + ((i * 7 + 19) % 5) * 0.12;
    const col = bookColors[Math.abs(i) % bookColors.length];
    const book = new Mesh(bookGeo, sharedStandardMaterial(`shelf-book-${col.getHexString()}`, {
      color: col.clone().multiplyScalar(0.62),
      roughness: 0.82,
    }));
    book.scale.set(1, hScale, 1);
    book.position.set(i * 22, 66 + 22 * hScale, -204);
    book.rotation.z = (i % 3 === 0 ? 0.08 : -0.04);
    if (i === -7) book.userData.envOwnedGeo = true;
    group.add(book);
  }

  // Start-screen diorama framing props (flanking cleanly outside the START! corridor!)
  const startPencil = createSupplyMesh('pencil', 0, 5.5);
  startPencil.position.set(-84, 1.8, 92);
  startPencil.rotation.set(0.18, 0.45, Math.PI / 2 - 0.12);
  const startSpoolL = createSupplyMesh('spool', 0, 4.4);
  startSpoolL.position.set(-92, 2.2, 134);
  const startSpoolR = createSupplyMesh('spool', 3, 5.2);
  startSpoolR.position.set(-68, 2.6, 86);
  const startPot = createSupplyMesh('paintpot', 2, 4.2);
  startPot.position.set(-54, 1.5, 140);
  const startRuler = createSupplyMesh('ruler', 1, 7.2);
  startRuler.position.set(-48, 0.5, 92);
  startRuler.rotation.y = -0.32;
  group.add(startPencil, startSpoolL, startSpoolR, startPot, startRuler);

  return group;
}

function createTableClutter(curve: CatmullRomCurve3, rng: () => number): Group {
  const group = new Group();

  // Sample rail points once so we NEVER place a tall prop within the camera/enemy corridor!
  const railPts: Vector3[] = [];
  for (let i = 0; i <= 140; i += 1) {
    railPts.push(curve.getPointAt(i / 140));
  }

  const minRailDistSq = (x: number, z: number) => {
    let best = Infinity;
    for (let i = 0; i < railPts.length; i += 1) {
      const dx = x - railPts[i].x;
      const dz = z - railPts[i].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) best = d2;
    }
    return best;
  };

  // 1. Scale-telling tiny notions along Act 0 edges (buttons, beads, paperclips, pins)
  const tinyKinds: SupplyKind[] = ['button', 'bead', 'paperclip', 'pin'];
  for (let i = 0; i < 40; i += 1) {
    const u = (i / 40) * 0.34;
    const f = sampleRailFrame(curve, u);
    const side = i % 2 === 0 ? 1 : -1;
    const dist = 8.5 + rng() * 14;
    const x = f.position.x + f.right.x * side * dist;
    const z = f.position.z + f.right.z * side * dist;
    if (x * x + z * z < 26 * 26) continue;
    const kind = tinyKinds[i % tinyKinds.length];
    const m = createSupplyMesh(kind, i, 1.3 + rng() * 0.9);
    m.position.set(x, 0.35, z);
    m.rotation.set(kind === 'pin' ? Math.PI / 2 : 0, rng() * Math.PI * 2, kind === 'paperclip' ? Math.PI / 2 : 0);
    group.add(m);
  }

  // 2. Mid-scale workshop supplies (spools, erasers, paint pots, blocks, pencils) around East/North
  const midKinds: SupplyKind[] = ['spool', 'eraser', 'paintpot', 'block', 'pencil', 'clothespin'];
  for (let i = 0; i < 38; i += 1) {
    const angle = rng() * Math.PI * 2;
    const radius = 58 + rng() * 118;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (minRailDistSq(x, z) < 22 * 22) continue; // generous clearance!
    const kind = midKinds[i % midKinds.length];
    const sc = 3.2 + rng() * 2.8;
    const m = createSupplyMesh(kind, i * 3, sc);
    m.position.set(x, sc * 0.48, z);
    m.rotation.set(kind === 'pencil' ? Math.PI / 2 : 0, rng() * Math.PI * 2, 0);
    group.add(m);
  }

  // 3. Oversized landmark props around the far perimeter (giant jars, rulers, cardboard craft boxes, sketchbooks, mug!)
  const landmarkDefs: Array<{ x: number; z: number; kind: 'box' | 'sketchbook' | 'mug' | 'jar' | 'ruler' | 'spool'; rot: number; sc: number; col: number }> = [
    { x: -162, z: 144, kind: 'box', rot: 0.35, sc: 1.1, col: 0 },
    { x: -35, z: 168, kind: 'sketchbook', rot: -0.22, sc: 1.0, col: 1 },
    { x: 96, z: 148, kind: 'jar', rot: 0.5, sc: 12.5, col: 2 },
    { x: 166, z: 68, kind: 'mug', rot: -0.6, sc: 1.0, col: 0 },
    { x: 168, z: -48, kind: 'box', rot: 0.18, sc: 1.25, col: 3 },
    { x: 122, z: -158, kind: 'spool', rot: 0.4, sc: 13.5, col: 4 },
    { x: 24, z: -166, kind: 'sketchbook', rot: 0.12, sc: 1.15, col: 2 },
    { x: -88, z: -156, kind: 'jar', rot: 1.1, sc: 14.0, col: 5 },
    { x: -158, z: -98, kind: 'box', rot: -0.42, sc: 1.35, col: 1 },
    { x: -164, z: 16, kind: 'ruler', rot: 1.38, sc: 16.0, col: 0 },
    { x: 158, z: -12, kind: 'ruler', rot: 0.25, sc: 14.5, col: 2 },
    { x: -145, z: 64, kind: 'spool', rot: 0.8, sc: 10.5, col: 3 },
  ];

  const craftBoxGeo = new BoxGeometry(28, 22, 24);
  const sketchGeo = new BoxGeometry(38, 6, 28);
  const mugBodyGeo = new CylinderGeometry(11, 10, 22, 18);
  const mugHandleGeo = new TorusGeometry(6.5, 1.8, 8, 14);
  let ownedMarked = false;

  for (const lm of landmarkDefs) {
    if (lm.kind === 'jar' || lm.kind === 'ruler' || lm.kind === 'spool') {
      const m = createSupplyMesh(lm.kind, lm.col, lm.sc);
      m.position.set(lm.x, lm.kind === 'ruler' ? 1.2 : lm.sc * 0.65, lm.z);
      m.rotation.y = lm.rot;
      group.add(m);
    } else if (lm.kind === 'box') {
      const m = new Mesh(craftBoxGeo, sharedStandardMaterial('landmark-kraft', { color: KRAFT_TAN, roughness: 0.86 }));
      m.scale.setScalar(lm.sc);
      m.position.set(lm.x, 11 * lm.sc, lm.z);
      m.rotation.y = lm.rot;
      if (!ownedMarked) m.userData.envOwnedGeo = true;
      group.add(m);
    } else if (lm.kind === 'sketchbook') {
      const book = new Group();
      const cover = new Mesh(sketchGeo, sharedStandardMaterial('landmark-sketch-cover', { color: SKY_TEAL, roughness: 0.72 }));
      const pages = new Mesh(sketchGeo, sharedStandardMaterial('landmark-sketch-pages', { color: CREAM_WHITE, roughness: 0.8 }));
      pages.scale.set(0.96, 0.74, 0.96);
      pages.position.x = 0.8;
      if (!ownedMarked) cover.userData.envOwnedGeo = true;
      book.add(cover, pages);
      book.scale.setScalar(lm.sc);
      book.position.set(lm.x, 3 * lm.sc, lm.z);
      book.rotation.y = lm.rot;
      group.add(book);
    } else if (lm.kind === 'mug') {
      const mug = new Group();
      const body = new Mesh(mugBodyGeo, sharedStandardMaterial('landmark-mug', { color: CORAL_RED, roughness: 0.24, metalness: 0.08 }));
      const handle = new Mesh(mugHandleGeo, sharedStandardMaterial('landmark-mug', { color: CORAL_RED, roughness: 0.24, metalness: 0.08 }));
      handle.position.set(11.5, 0, 0);
      body.userData.envOwnedGeo = true;
      handle.userData.envOwnedGeo = true;
      mug.add(body, handle);
      mug.position.set(lm.x, 11, lm.z);
      mug.rotation.y = lm.rot;
      group.add(mug);
    }
    ownedMarked = true;
  }

  return group;
}

function createCentralSpill() {
  const spillGroup = new Group();
  spillGroup.position.copy(SPILL_CENTER);

  // Glossy black adhesive spill puddle at the center of the worktable
  const puddleGeo = new CircleGeometry(17.5, 28);
  puddleGeo.rotateX(-Math.PI / 2);
  const puddleMat = new MeshStandardMaterial({
    color: GLUE_TAR,
    emissive: new Color(0x16061b),
    roughness: 0.08,
    metalness: 0.32,
  });
  const spillPuddle = new Mesh(puddleGeo, puddleMat);
  spillPuddle.position.y = 0.09;
  spillPuddle.userData.envOwnedGeo = true;
  spillPuddle.userData.envOwnedMat = true;

  // High-contrast sticky magenta-amber outer rim so the spill reads boldly even at bloom = 0
  const rippleGeo = new RingGeometry(16.6, 18.6, 32);
  const rippleMat = sharedBasicMaterial('spill-rim-ring', GLUE_RING, 0.85);
  rippleMat.side = DoubleSide;
  const spillRipple = new Mesh(rippleGeo, rippleMat);
  spillRipple.rotation.x = -Math.PI / 2;
  spillRipple.position.y = 0.12;
  spillRipple.userData.envOwnedGeo = true;

  // Swirling ring of stolen supplies recycled around the edge of the Central Glue Spill!
  const spillVortex = new Group();
  const vortexKinds: SupplyKind[] = ['ruler', 'jar', 'cardboard', 'spool', 'block', 'paintpot', 'clothespin', 'pencil', 'eraser', 'button'];
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    const r = 13.5 + (i % 3) * 2.2;
    const kind = vortexKinds[i % vortexKinds.length];
    const m = createSupplyMesh(kind, i, 1.55 + (i % 2) * 0.45);
    m.position.set(Math.cos(a) * r, 1.1 + (i % 3) * 0.75, Math.sin(a) * r);
    m.rotation.set(i * 0.4, a + 0.5, i * 0.3);
    spillVortex.add(m);
  }

  // Add subtle dark glue mound domes inside the puddle
  const moundGeo = new SphereGeometry(5.5, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const mound = new Mesh(moundGeo, sharedStandardMaterial('spill-mound', {
    color: GLUE_TAR,
    roughness: 0.1,
    metalness: 0.3,
  }));
  mound.scale.set(1.4, 0.48, 1.4);
  mound.position.y = 0.08;
  mound.userData.envOwnedGeo = true;
  spillPuddle.add(mound);

  spillGroup.add(spillPuddle, spillRipple, spillVortex);

  // Gleaming warm spotless sunlit wood patch revealed once the Central Glue Spill snaps clean!
  const spotGeo = new CircleGeometry(26, 32);
  spotGeo.rotateX(-Math.PI / 2);
  const spotMat = new MeshBasicMaterial({
    color: hdr(GLUE_AMBER.clone().lerp(CREAM_WHITE, 0.72), 1.15),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const spotlessGlow = new Mesh(spotGeo, spotMat);
  spotlessGlow.position.set(SPOTLESS_EXIT.x * 0.4, 0.08, SPOTLESS_EXIT.z * 0.4);
  spotlessGlow.visible = false;
  spotlessGlow.userData.envOwnedGeo = true;
  spotlessGlow.userData.envOwnedMat = true;

  // Little brass framing ruler lying cleanly next to the spotless exit
  const exitRuler = createSupplyMesh('ruler', 1, 4.2);
  exitRuler.position.set(SPOTLESS_EXIT.x + 14, 0.4, SPOTLESS_EXIT.z + 18);
  exitRuler.rotation.y = 0.4;
  const exitBlock = createSupplyMesh('block', 2, 3.4);
  exitBlock.position.set(SPOTLESS_EXIT.x + 18, 1.4, SPOTLESS_EXIT.z - 22);
  exitBlock.rotation.y = -0.6;
  const decoFrame = new Group();
  decoFrame.add(exitRuler, exitBlock);
  spotlessGlow.add(decoFrame);

  // Suppress unused import warning on BIRCH_WOOD
  void BIRCH_WOOD;

  return { spillGroup, spillPuddle, spillRipple, spillVortex, spotlessGlow };
}
