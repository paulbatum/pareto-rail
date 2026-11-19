import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphOnCells } from '../../../engine/glyphs';
import {
  BIRCH_WOOD,
  CORAL_RED,
  CREAM_WHITE,
  DENY_CRIMSON,
  LAMP_BRASS,
  LOCK_GOLD,
  MINT_GREEN,
  SKY_TEAL,
  SUN_YELLOW,
  TANGERINE,
  WOOD_DARK,
  hdr,
  sharedStandardMaterial,
} from './palette';

const CELL = 0.34;
const cellBoxGeo = new BoxGeometry(0.28, 0.28, 0.24);
const cellCapGeo = new CylinderGeometry(0.11, 0.12, 0.08, 10);
cellCapGeo.rotateX(Math.PI / 2);

const plaqueGeo = new BoxGeometry(2.15, 2.85, 0.2);
const plaqueFrameGeo = new BoxGeometry(2.3, 3.0, 0.12);
const cornerPinGeo = new SphereGeometry(0.09, 8, 6);

const LETTER_COLORS: Record<string, Color> = {
  S: CORAL_RED,
  T: SUN_YELLOW,
  A: SKY_TEAL,
  R: MINT_GREEN,
  E: TANGERINE,
  P: CORAL_RED,
  L: SKY_TEAL,
  Y: SUN_YELLOW,
  '!': TANGERINE,
};

const cachedGlyphGeos = new Map<string, { cells: BufferGeometry; caps: BufferGeometry }>();

function getGlyphGeometry(char: string) {
  const key = char.toUpperCase();
  const cached = cachedGlyphGeos.get(key);
  if (cached) return cached;

  const cells = glyphOnCells(key);
  const effective = cells.length > 0 ? cells : glyphOnCells('A');
  const boxList: BufferGeometry[] = [];
  const capList: BufferGeometry[] = [];
  const w = 4 * CELL;
  const h = 6 * CELL;

  for (const { x, y } of effective) {
    const ox = x * CELL - w / 2;
    const oy = h / 2 - y * CELL;
    const matBox = new Matrix4().makeTranslation(ox, oy, 0.14);
    boxList.push(cellBoxGeo.clone().applyMatrix4(matBox));
    const matCap = new Matrix4().makeTranslation(ox, oy, 0.28);
    capList.push(cellCapGeo.clone().applyMatrix4(matCap));
  }

  const mergedCells = mergeGeometries(boxList);
  const mergedCaps = mergeGeometries(capList);
  for (const g of boxList) g.dispose();
  for (const g of capList) g.dispose();

  const entry = { cells: mergedCells, caps: mergedCaps };
  cachedGlyphGeos.set(key, entry);
  return entry;
}

export type LetterVisualHandles = {
  pegMat: MeshStandardMaterial;
  capMat: MeshBasicMaterial;
  frameMat: MeshStandardMaterial;
  baseColor: Color;
  denyTimer: number;
};

export function createLetterMesh(char: string): Group {
  const key = char.toUpperCase();
  const baseColor = (LETTER_COLORS[key] ?? CORAL_RED).clone();
  const group = new Group();
  const { cells, caps } = getGlyphGeometry(key);

  const plaqueMat = sharedStandardMaterial('letter-plaque-cream', {
    color: CREAM_WHITE,
    roughness: 0.62,
    metalness: 0.02,
  });
  const pinMat = sharedStandardMaterial('letter-brass-pin', {
    color: LAMP_BRASS,
    roughness: 0.28,
    metalness: 0.72,
  });

  const frameMat = new MeshStandardMaterial({
    color: WOOD_DARK.clone(),
    roughness: 0.72,
    metalness: 0.05,
  });
  const pegMat = new MeshStandardMaterial({
    color: baseColor.clone(),
    emissive: baseColor.clone().multiplyScalar(0.12),
    roughness: 0.36,
    metalness: 0.06,
  });
  const capMat = new MeshBasicMaterial({
    color: baseColor.clone().lerp(CREAM_WHITE, 0.14),
  });

  const frame = new Mesh(plaqueFrameGeo, frameMat);
  frame.position.z = -0.05;
  const plaque = new Mesh(plaqueGeo, plaqueMat);
  const cellMesh = new Mesh(cells, pegMat);
  const capMesh = new Mesh(caps, capMat);
  group.add(frame, plaque, cellMesh, capMesh);

  for (const [cx, cy] of [
    [-0.92, 1.26],
    [0.92, 1.26],
    [-0.92, -1.26],
    [0.92, -1.26],
  ]) {
    const pin = new Mesh(cornerPinGeo, pinMat);
    pin.position.set(cx, cy, 0.14);
    group.add(pin);
  }

  // Dark backing bevel so letter tiles read cleanly against bright wood
  const backing = new Mesh(
    plaqueFrameGeo,
    sharedStandardMaterial('letter-back-wood', { color: WOOD_DARK, roughness: 0.85, metalness: 0 }),
  );
  backing.position.z = -0.11;
  group.add(backing);

  const handles: LetterVisualHandles = {
    pegMat,
    capMat,
    frameMat,
    baseColor,
    denyTimer: 0,
  };

  group.userData.isLetter = true;
  group.userData.letter = key;
  group.userData.letterHandles = handles;
  group.userData.accent = baseColor;
  return group;
}

export function setLetterLocked(group: Group, locked: boolean) {
  const handles = group.userData.letterHandles as LetterVisualHandles | undefined;
  if (!handles) return;
  if (locked) {
    handles.pegMat.color.copy(LOCK_GOLD);
    handles.pegMat.emissive.copy(LOCK_GOLD).multiplyScalar(0.65);
    handles.capMat.color.copy(hdr(LOCK_GOLD, 1.45));
    handles.frameMat.color.copy(LOCK_GOLD);
    group.scale.setScalar(1.08);
  } else {
    handles.pegMat.color.copy(handles.baseColor);
    handles.pegMat.emissive.copy(handles.baseColor).multiplyScalar(0.12);
    handles.capMat.color.copy(handles.baseColor).lerp(CREAM_WHITE, 0.14);
    handles.frameMat.color.copy(WOOD_DARK);
    group.scale.setScalar(1.0);
  }
}

export function setLetterDenied(group: Group) {
  const handles = group.userData.letterHandles as LetterVisualHandles | undefined;
  if (!handles) return;
  handles.denyTimer = 0.35;
  handles.pegMat.color.copy(DENY_CRIMSON);
  handles.pegMat.emissive.copy(DENY_CRIMSON).multiplyScalar(0.75);
  handles.capMat.color.copy(hdr(DENY_CRIMSON, 1.4));
  handles.frameMat.color.copy(DENY_CRIMSON);
}

export function updateLetterDeny(group: Group, dt: number) {
  const handles = group.userData.letterHandles as LetterVisualHandles | undefined;
  if (!handles || handles.denyTimer <= 0) return;
  handles.denyTimer = Math.max(0, handles.denyTimer - dt);
  if (handles.denyTimer === 0) {
    setLetterLocked(group, false);
    group.rotation.z = 0;
  } else {
    group.rotation.z = Math.sin(handles.denyTimer * 48) * 0.16;
  }
}

export function letterBurstOrigin(group: Group): Vector3 {
  return group.position.clone();
}
