import {
  AdditiveBlending,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphOnCells } from '../../../engine/glyphs';

// Leaf: START/REPLAY glyphs. Each letter is carried by a small jellyfish —
// a dark translucent bell-disc with a glowing margin and three trailing
// wisps — and spelled on it in a 5×7 grid of photophores. The dots are solid
// and bright on a dark plate, so the word reads with bloom off; the spine
// supplies the colours for resting, locked, and denied.

export type LetterPalette = {
  dot: Color;
  dotLocked: Color;
  dotDenied: Color;
  plate: Color;
  rim: Color;
  rimLocked: Color;
};

const CELL = 0.35;
const dotGeometry = new SphereGeometry(0.145, 8, 6);
const plateGeometry = new CircleGeometry(1, 28);
const rimGeometry = new RingGeometry(0.955, 1, 40);
const wispsGeometry = mergeGeometries(([[-0.5, 0.75], [0, 1.0], [0.5, 0.75]] as const).map(([x, length]) =>
  new ConeGeometry(0.07, length, 4)
    .applyMatrix4(new Matrix4().makeRotationZ(Math.PI))
    .applyMatrix4(new Matrix4().makeTranslation(x, -length / 2 + Math.abs(x) * 0.25, 0))));

type LetterParts = {
  dots: MeshBasicMaterial;
  plate: MeshBasicMaterial;
  rim: MeshBasicMaterial;
  wisps: Mesh;
  palette: LetterPalette;
};

export function createLetterMesh(character: string, palette: LetterPalette) {
  const group = new Group();
  const cells = glyphOnCells(character);
  const width = 4 * CELL;
  const height = 6 * CELL;

  const dotGeometries: BufferGeometry[] = cells.map((cell) =>
    dotGeometry.clone().applyMatrix4(new Matrix4().makeTranslation(cell.x * CELL - width / 2, height / 2 - cell.y * CELL, 0.06)));
  const dots = new MeshBasicMaterial({ color: palette.dot.clone(), fog: false });
  if (dotGeometries.length > 0) {
    group.add(new Mesh(mergeGeometries(dotGeometries), dots));
    for (const geometry of dotGeometries) geometry.dispose();
  }

  // The bell: a dark oval the glyph sits on, so it holds against bright water.
  const plate = new MeshBasicMaterial({ color: palette.plate.clone(), transparent: true, opacity: 0.86, fog: false, depthWrite: false });
  const plateMesh = new Mesh(plateGeometry, plate);
  plateMesh.scale.set(1.22, 1.5, 1);
  plateMesh.position.z = -0.02;
  group.add(plateMesh);

  const rim = new MeshBasicMaterial({ color: palette.rim.clone(), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide });
  const rimMesh = new Mesh(rimGeometry, rim);
  rimMesh.scale.set(1.25, 1.53, 1);
  group.add(rimMesh);

  // Three wisps trailing below.
  const wisps = new Mesh(wispsGeometry, rim);
  wisps.position.y = -1.5;
  group.add(wisps);

  group.userData.isLetter = true;
  group.userData.letter = character.toUpperCase();
  group.userData.letterParts = { dots, plate, rim, wisps, palette } satisfies LetterParts;
  return group;
}

/** Per-frame look: resting, locked (sunlit), or denied (sick). `pulse` is 0..1 on the beat. */
export function styleLetter(group: Group, state: { locked: boolean; denied: number; pulse: number; time: number }) {
  const parts = group.userData.letterParts as LetterParts | undefined;
  if (!parts) return;
  const { palette } = parts;
  if (state.denied > 0) {
    parts.dots.color.copy(palette.dot).lerp(palette.dotDenied, Math.min(1, state.denied * 1.6));
    parts.rim.color.copy(palette.dotDenied).multiplyScalar(0.6 + state.denied);
  } else if (state.locked) {
    parts.dots.color.copy(palette.dotLocked);
    parts.rim.color.copy(palette.rimLocked).multiplyScalar(1.1 + state.pulse * 0.4);
  } else {
    parts.dots.color.copy(palette.dot).multiplyScalar(0.92 + state.pulse * 0.16);
    parts.rim.color.copy(palette.rim).multiplyScalar(0.8 + state.pulse * 0.35);
  }
  parts.wisps.rotation.z = Math.sin(state.time * 2.1 + group.id) * 0.16;
}
