import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BIRCH_WOOD,
  BUBBLE_PINK,
  CORAL_RED,
  CREAM_WHITE,
  GLASS_TINT,
  KRAFT_TAN,
  LAMP_BRASS,
  LAVENDER,
  MINT_GREEN,
  SILVER_METAL,
  SKY_TEAL,
  SUN_YELLOW,
  SUPPLY_COLORS,
  TANGERINE,
  WOOD_DARK,
  sharedStandardMaterial,
} from './palette';

export type SupplyKind =
  | 'button'
  | 'bead'
  | 'pin'
  | 'paperclip'
  | 'spool'
  | 'eraser'
  | 'paintpot'
  | 'block'
  | 'pencil'
  | 'ruler'
  | 'clothespin'
  | 'cardboard'
  | 'jar';

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  const normalized = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(normalized, false);
  for (const g of parts) g.dispose();
  for (const g of normalized) if (!parts.includes(g)) g.dispose();
  return merged;
}

function buildButtonBodyGeo() {
  const disk = new CylinderGeometry(0.42, 0.42, 0.1, 14);
  const rim = new TorusGeometry(0.36, 0.06, 8, 16);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, 0.03, 0);
  return mergeParts([disk, rim]);
}

function buildButtonHolesGeo() {
  const parts: BufferGeometry[] = [];
  for (const [hx, hz] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) {
    const hole = new CylinderGeometry(0.055, 0.055, 0.12, 6);
    hole.translate(hx, 0, hz);
    parts.push(hole);
  }
  return mergeParts(parts);
}

function buildPaperclipGeo() {
  const leftBar = new CylinderGeometry(0.032, 0.032, 0.68, 6);
  leftBar.translate(-0.18, 0, 0);
  const rightBar = new CylinderGeometry(0.032, 0.032, 0.68, 6);
  rightBar.translate(0.18, 0, 0);
  const innerBar = new CylinderGeometry(0.032, 0.032, 0.48, 6);
  innerBar.translate(0.04, -0.06, 0);
  const topLoop = new TorusGeometry(0.18, 0.032, 6, 12, Math.PI);
  topLoop.translate(0, 0.34, 0);
  const botLoop = new TorusGeometry(0.18, 0.032, 6, 12, Math.PI);
  botLoop.rotateZ(Math.PI);
  botLoop.translate(0, -0.34, 0);
  return mergeParts([leftBar, rightBar, innerBar, topLoop, botLoop]);
}

function buildSpoolFlangesGeo() {
  const topF = new CylinderGeometry(0.46, 0.46, 0.12, 14);
  topF.translate(0, 0.4, 0);
  const botF = new CylinderGeometry(0.46, 0.46, 0.12, 14);
  botF.translate(0, -0.4, 0);
  return mergeParts([topF, botF]);
}

function buildRulerTicksGeo() {
  const parts: BufferGeometry[] = [];
  for (let i = -5; i <= 5; i += 1) {
    const tick = new BoxGeometry(0.04, 0.125, 0.22);
    tick.translate(i * 0.28, 0.01, -0.14);
    parts.push(tick);
  }
  return mergeParts(parts);
}

function buildClothespinWoodGeo() {
  const upper = new BoxGeometry(1.15, 0.15, 0.24);
  upper.rotateZ(-0.09);
  upper.translate(0, 0.12, 0);
  const lower = new BoxGeometry(1.15, 0.15, 0.24);
  lower.rotateZ(0.09);
  lower.translate(0, -0.12, 0);
  return mergeParts([upper, lower]);
}

function buildCardboardRibsGeo() {
  const parts: BufferGeometry[] = [];
  for (const rz of [-0.32, 0, 0.32]) {
    const rib = new BoxGeometry(1.42, 0.15, 0.07);
    rib.translate(0, 0, rz);
    parts.push(rib);
  }
  return mergeParts(parts);
}

function buildJarGlassGeo() {
  const body = new CylinderGeometry(0.62, 0.58, 1.32, 14);
  const neck = new CylinderGeometry(0.46, 0.52, 0.2, 12);
  neck.translate(0, 0.72, 0);
  return mergeParts([body, neck]);
}

function buildJarPearlsGeo() {
  const parts: BufferGeometry[] = [];
  const coords = [[-0.16, -0.22, 0.1], [0.18, -0.12, -0.12], [0.02, 0.12, 0.12]];
  for (const [x, y, z] of coords) {
    const p = new OctahedronGeometry(0.24, 0);
    p.applyMatrix4(new Matrix4().makeTranslation(x, y, z));
    parts.push(p);
  }
  return mergeParts(parts);
}

function buildBlockFacesGeo() {
  const fz = new BoxGeometry(0.54, 0.54, 0.79);
  const fx = new BoxGeometry(0.79, 0.54, 0.54);
  return mergeParts([fz, fx]);
}

function buildPencilTipGeo() {
  const cone = new ConeGeometry(0.11, 0.34, 6);
  cone.translate(0, 1.27, 0);
  const ferrule = new CylinderGeometry(0.118, 0.118, 0.22, 8);
  ferrule.translate(0, -1.18, 0);
  return mergeParts([cone, ferrule]);
}

// Pre-merged unit geometries (allocated once, 1–3 draw calls per craft supply!)
const geo = {
  buttonBody: buildButtonBodyGeo(),
  buttonHoles: buildButtonHolesGeo(),
  beadBody: new IcosahedronGeometry(0.32, 1),
  beadCollar: new TorusGeometry(0.24, 0.045, 6, 12),
  pinShaft: new CylinderGeometry(0.028, 0.012, 0.95, 6),
  pinHead: new SphereGeometry(0.18, 10, 8),
  paperclip: buildPaperclipGeo(),
  spoolFlanges: buildSpoolFlangesGeo(),
  spoolThread: new CylinderGeometry(0.34, 0.34, 0.72, 14),
  eraserPink: new BoxGeometry(0.76, 0.28, 0.46),
  eraserBlue: new BoxGeometry(0.38, 0.28, 0.46),
  potBody: new CylinderGeometry(0.38, 0.34, 0.62, 12),
  potPaint: new CylinderGeometry(0.33, 0.33, 0.16, 12),
  blockWood: new BoxGeometry(0.76, 0.76, 0.76),
  blockFaces: buildBlockFacesGeo(),
  pencilShaft: new CylinderGeometry(0.11, 0.11, 2.2, 6),
  pencilTip: buildPencilTipGeo(),
  pencilEraser: new CylinderGeometry(0.108, 0.108, 0.24, 8),
  rulerBoard: new BoxGeometry(3.2, 0.11, 0.56),
  rulerStripe: new BoxGeometry(3.0, 0.125, 0.12),
  rulerTicks: buildRulerTicksGeo(),
  pinWood: buildClothespinWoodGeo(),
  pinSpring: new CylinderGeometry(0.13, 0.13, 0.28, 10),
  cardboardSheet: new BoxGeometry(1.45, 0.12, 0.96),
  cardboardRibs: buildCardboardRibsGeo(),
  cardboardTape: new BoxGeometry(0.34, 0.14, 0.98),
  jarGlass: buildJarGlassGeo(),
  jarLid: new CylinderGeometry(0.5, 0.5, 0.22, 12),
  jarPearls: buildJarPearlsGeo(),
};

function colorMat(color: Color, tag: string, roughness = 0.38, metalness = 0.06) {
  return sharedStandardMaterial(`supply-${tag}-${color.getHexString()}`, {
    color,
    roughness,
    metalness,
  });
}

function woodMat() {
  return sharedStandardMaterial('supply-birch', { color: BIRCH_WOOD, roughness: 0.72, metalness: 0.02 });
}

function darkWoodMat() {
  return sharedStandardMaterial('supply-darkwood', { color: WOOD_DARK, roughness: 0.78, metalness: 0.02 });
}

function kraftMat() {
  return sharedStandardMaterial('supply-kraft', { color: KRAFT_TAN, roughness: 0.84, metalness: 0.0 });
}

function metalMat() {
  return sharedStandardMaterial('supply-silver', { color: SILVER_METAL, roughness: 0.26, metalness: 0.72 });
}

function brassMat() {
  return sharedStandardMaterial('supply-brass', { color: LAMP_BRASS, roughness: 0.32, metalness: 0.68 });
}

function creamMat() {
  return sharedStandardMaterial('supply-cream', { color: CREAM_WHITE, roughness: 0.5, metalness: 0.04 });
}

function glassMat() {
  return sharedStandardMaterial('supply-glass', {
    color: GLASS_TINT,
    roughness: 0.14,
    metalness: 0.1,
    transparent: true,
    opacity: 0.62,
  });
}

export function pickSupplyColor(seedIndex: number): Color {
  return SUPPLY_COLORS[Math.abs(seedIndex) % SUPPLY_COLORS.length];
}

export function createSupplyMesh(kind: SupplyKind, colorIndex = 0, scale = 1): Group {
  const group = new Group();
  const accent = pickSupplyColor(colorIndex);

  switch (kind) {
    case 'button': {
      const body = new Mesh(geo.buttonBody, colorMat(accent, 'gloss', 0.25, 0.08));
      const holes = new Mesh(geo.buttonHoles, darkWoodMat());
      group.add(body, holes);
      break;
    }

    case 'bead': {
      const body = new Mesh(geo.beadBody, colorMat(accent, 'bead', 0.16, 0.18));
      const collar = new Mesh(geo.beadCollar, brassMat());
      collar.rotation.x = Math.PI / 2;
      group.add(body, collar);
      break;
    }

    case 'pin': {
      const shaft = new Mesh(geo.pinShaft, metalMat());
      const head = new Mesh(geo.pinHead, colorMat(accent, 'gloss', 0.2, 0.1));
      head.position.y = 0.52;
      group.add(shaft, head);
      break;
    }

    case 'paperclip': {
      const m = colorIndex % 3 === 0 ? metalMat() : colorMat(accent, 'clip', 0.3, 0.45);
      group.add(new Mesh(geo.paperclip, m));
      break;
    }

    case 'spool': {
      const flanges = new Mesh(geo.spoolFlanges, woodMat());
      const thread = new Mesh(geo.spoolThread, colorMat(accent, 'yarn', 0.78, 0.02));
      group.add(flanges, thread);
      break;
    }

    case 'eraser': {
      const pink = new Mesh(geo.eraserPink, colorMat(BUBBLE_PINK, 'rubber', 0.82, 0));
      pink.position.x = -0.14;
      const blue = new Mesh(geo.eraserBlue, colorMat(SKY_TEAL, 'rubber', 0.82, 0));
      blue.position.x = 0.41;
      group.add(pink, blue);
      break;
    }

    case 'paintpot': {
      const body = new Mesh(geo.potBody, creamMat());
      const paint = new Mesh(geo.potPaint, colorMat(accent, 'paint', 0.22, 0.05));
      paint.position.y = 0.3;
      group.add(body, paint);
      break;
    }

    case 'block': {
      const cube = new Mesh(geo.blockWood, woodMat());
      const faces = new Mesh(geo.blockFaces, colorMat(accent, 'block', 0.52, 0.04));
      group.add(cube, faces);
      break;
    }

    case 'pencil': {
      const shaftColor = colorIndex % 2 === 0 ? SUN_YELLOW : TANGERINE;
      const shaft = new Mesh(geo.pencilShaft, colorMat(shaftColor, 'pencil', 0.45, 0.04));
      const tip = new Mesh(geo.pencilTip, brassMat());
      const eraser = new Mesh(geo.pencilEraser, colorMat(BUBBLE_PINK, 'rubber', 0.8, 0));
      eraser.position.y = -1.36;
      group.add(shaft, tip, eraser);
      break;
    }

    case 'ruler': {
      const board = new Mesh(geo.rulerBoard, woodMat());
      const stripe = new Mesh(geo.rulerStripe, colorMat(SUN_YELLOW, 'ruler', 0.5, 0.05));
      stripe.position.z = 0.16;
      const ticks = new Mesh(geo.rulerTicks, darkWoodMat());
      group.add(board, stripe, ticks);
      break;
    }

    case 'clothespin': {
      const prongs = new Mesh(geo.pinWood, woodMat());
      const spring = new Mesh(geo.pinSpring, metalMat());
      spring.rotation.x = Math.PI / 2;
      spring.position.set(-0.08, 0, 0);
      group.add(prongs, spring);
      break;
    }

    case 'cardboard': {
      const sheet = new Mesh(geo.cardboardSheet, kraftMat());
      const tape = new Mesh(geo.cardboardTape, colorMat(accent === CORAL_RED ? CREAM_WHITE : accent, 'tape', 0.65, 0));
      tape.position.x = -0.18;
      const ribs = new Mesh(geo.cardboardRibs, darkWoodMat());
      group.add(sheet, tape, ribs);
      break;
    }

    case 'jar': {
      const body = new Mesh(geo.jarGlass, glassMat());
      const lid = new Mesh(geo.jarLid, brassMat());
      lid.position.y = 0.88;
      const pearls = new Mesh(geo.jarPearls, colorMat(accent === MINT_GREEN ? LAVENDER : accent, 'bead', 0.2, 0.12));
      group.add(body, lid, pearls);
      break;
    }
  }

  if (scale !== 1) group.scale.setScalar(scale);
  return group;
}
