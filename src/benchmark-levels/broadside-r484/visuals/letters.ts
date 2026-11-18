import { BoxGeometry, BufferGeometry, Color, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphOnCells } from '../../../engine/glyphs';
import { additiveMaterialParameters } from '../../../engine/visual-kit';

// Signal plates: 5×7 glyphs laid out of small hull tiles, the way a flight
// deck spells an order in lamps. Fill carries legibility with bloom off; the
// edge light is the only part that glows. Colours come from the spine.

export type LetterColors = {
  /** The dark board the tiles sit on: it is what keeps a glyph legible against the nebula. */
  board: Color;
  fill: Color;
  edge: Color;
  lockedFill: Color;
  lockedEdge: Color;
  deniedFill: Color;
  deniedEdge: Color;
};

const CELL = 0.33;
const tile = new BoxGeometry(0.27, 0.27, 0.1);
const tileEdges = new EdgesGeometry(tile);
const board = new BoxGeometry(CELL * 5 + 0.3, CELL * 7 + 0.3, 0.06).translate(0, 0, -0.09);
const boardEdges = new EdgesGeometry(board);

type LetterMaterials = { fill: MeshBasicMaterial; edge: LineBasicMaterial; colors: LetterColors };

export function createLetterMesh(character: string, colors: LetterColors) {
  const group = new Group();
  const fills: BufferGeometry[] = [];
  const lines: BufferGeometry[] = [];
  const cells = glyphOnCells(character);
  for (const cell of cells) {
    const matrix = new Matrix4().makeTranslation((cell.x - 2) * CELL, (3 - cell.y) * CELL, 0);
    fills.push(tile.clone().applyMatrix4(matrix));
    lines.push(tileEdges.clone().applyMatrix4(matrix));
  }
  const fill = new MeshBasicMaterial({ color: colors.fill.clone() });
  const edge = new LineBasicMaterial(additiveMaterialParameters({ color: colors.edge.clone() }));
  group.add(new Mesh(board, new MeshBasicMaterial({ color: colors.board.clone() })));
  lines.push(boardEdges.clone());
  if (fills.length > 0) {
    group.add(new Mesh(mergeGeometries(fills, false), fill));
    group.add(new LineSegments(mergeGeometries(lines, false), edge));
  }
  for (const geometry of [...fills, ...lines]) geometry.dispose();
  group.userData.isLetter = true;
  group.userData.letter = character.toUpperCase();
  group.userData.accent = colors.edge.clone();
  group.userData.letterMaterials = { fill, edge, colors } satisfies LetterMaterials;
  return group;
}

export function setLetterState(group: Group, state: 'idle' | 'locked' | 'denied') {
  const materials = group.userData.letterMaterials as LetterMaterials | undefined;
  if (!materials) return;
  const { colors } = materials;
  materials.fill.color.copy(state === 'locked' ? colors.lockedFill : state === 'denied' ? colors.deniedFill : colors.fill);
  materials.edge.color.copy(state === 'locked' ? colors.lockedEdge : state === 'denied' ? colors.deniedEdge : colors.edge);
}
