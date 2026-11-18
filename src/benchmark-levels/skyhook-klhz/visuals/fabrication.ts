// Build painted metal assemblies into one draw call per moving part.
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphOnCells } from '../../../engine/glyphs';

export type Point = [number, number, number];
export type Paint = number;
const box = new BoxGeometry();
const drum = new CylinderGeometry(1, 1, 1, 12);
const axes = new Vector3(0, 1, 0);
const lit = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.66, metalness: 0.16 });
const unlit = new MeshBasicMaterial({ vertexColors: true });
export class Assembly {
  private pieces: BufferGeometry[] = [];
  private part(source: BufferGeometry, p: Point, s: Point, color: Paint, q: Quaternion) {
    const geo = source.index ? source.toNonIndexed() : source.clone();
    geo.deleteAttribute('uv');
    geo.applyMatrix4(new Matrix4().compose(new Vector3(...p), q, new Vector3(...s)));
    const rgb = new Color(color);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    this.pieces.push(geo);
  }
  box(p: Point, s: Point, color: Paint, rx = 0, ry = 0, rz = 0) {
    this.part(box, p, s, color, new Quaternion().setFromEuler(new Euler(rx, ry, rz)));
  }
  drum(p: Point, radius: number, length: number, color: Paint, rx = Math.PI / 2, rz = 0) {
    this.part(drum, p, [radius, length, radius], color, new Quaternion().setFromEuler(new Euler(rx, 0, rz)));
  }
  rod(a: Point, b: Point, width: number, color: Paint, thickness = width) {
    const v = new Vector3(...b).sub(new Vector3(...a));
    const at = new Vector3(...a).addScaledVector(v, 0.5);
    this.part(
      box,
      at.toArray() as Point,
      [width, v.length(), thickness],
      color,
      new Quaternion().setFromUnitVectors(axes, v.normalize()),
    );
  }
  // Closed faceted sheet, including bevel-like folded ridges in the face.
  panel(outline: number[][], ridge: Point, depth: number, color: Paint) {
    const vertices: number[] = [];
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i],
        b = outline[(i + 1) % outline.length];
      vertices.push(
        ...ridge,
        ...a,
        ...b,
        a[0],
        a[1],
        a[2] - depth,
        b[0],
        b[1],
        b[2] - depth,
        ...b,
        a[0],
        a[1],
        a[2] - depth,
        ...b,
        ...a,
      );
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    g.computeVertexNormals();
    this.part(g, [0, 0, 0], [1, 1, 1], color, new Quaternion());
    g.dispose();
  }
  stencil(word: string, center: Point, pitch: number, color: Paint) {
    for (const [i, ch] of [...word].entries()) {
      if (ch === ' ') continue;
      for (const { x, y } of glyphOnCells(ch))
        this.box(
          [center[0] + (i * 6 + x - (word.length * 6 - 2) / 2) * pitch, center[1] + (3 - y) * pitch, center[2]],
          [pitch * 0.94, pitch * 0.94, pitch * 0.14],
          color,
        );
    }
  }
  mesh(basic = false) {
    const merged = mergeGeometries(this.pieces)!;
    this.pieces.forEach((g) => g.dispose());
    this.pieces = [];
    return new Mesh(merged, basic ? unlit : lit);
  }
}
