import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glyphOnCells } from '../../../engine/glyphs';

export const ink = 0x242331, brass = 0xe9ad4f, cream = 0xffe6ae, teal = 0x167f7b, red = 0xd95843, mint = 0x79cbb9, amber = 0xecaa37, plum = 0x805b86;
export const paints = [teal, red, amber, mint, plum];
export const enamel = new MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .055 });
const cube = new BoxGeometry(), tube = new CylinderGeometry(1, 1, 1, 24), hex = new CylinderGeometry(1, 1, 1, 6), point = new CylinderGeometry(.001, 1, 1, 12), sphere = new SphereGeometry(1, 16, 12), hoop = new TorusGeometry(1, .085, 6, 28);
const mat = new Matrix4(), pos = new Vector3(), size = new Vector3(), rot = new Quaternion(), euler = new Euler();
export type XYZ = [number, number, number];
export class Craft {
  private parts: BufferGeometry[] = [];
  put(g: BufferGeometry, color: number | null, p: XYZ, s: XYZ = [1, 1, 1], r: XYZ = [0, 0, 0]) {
    const part = g.index ? g.toNonIndexed() : g.clone();
    part.deleteAttribute('uv');
    mat.compose(pos.set(...p), rot.setFromEuler(euler.set(...r)), size.set(...s));
    part.applyMatrix4(mat);
    if (color !== null) {
      const c = new Color(color);
      const data = new Float32Array(part.attributes.position.count * 3);
      for (let i = 0; i < data.length; i += 3) {
        data[i] = c.r;
        data[i + 1] = c.g;
        data[i + 2] = c.b;
      }
      part.setAttribute('color', new Float32BufferAttribute(data, 3));
    }
    this.parts.push(part);
    return this;
  }
  box(c: number, p: XYZ, s: XYZ, r?: XYZ) { return this.put(cube, c, p, s, r); }
  disc(c: number, p: XYZ, s: XYZ, r?: XYZ) { return this.put(tube, c, p, s, r); }
  orb(c: number, p: XYZ, s: XYZ, r?: XYZ) { return this.put(sphere, c, p, s, r); }
  ring(c: number, p: XYZ, s: XYZ, r?: XYZ) { return this.put(hoop, c, p, s, r); }
  rod(c: number, a: XYZ, b: XYZ, width: number) {
    const va = new Vector3(...a), vb = new Vector3(...b), delta = vb.clone().sub(va);
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), delta.clone().normalize());
    const r = new Euler().setFromQuaternion(q);
    return this.disc(c, va.lerp(vb, .5).toArray() as XYZ, [width, delta.length(), width], [r.x, r.y, r.z]);
  }
  text(word: string, c: number, x: number, y: number, z: number, pixel: number) {
    for (let i = 0; i < word.length; i++)for (const cell of glyphOnCells(word[i])) this.box(c, [x + ((i - (word.length - 1) / 2) * 6 + cell.x - 2) * pixel, y + (3 - cell.y) * pixel, z], [pixel * 1.02, pixel * 1.02, pixel * .23]);
    return this;
  }
  end() {
    const g = mergeGeometries(this.parts)!;
    this.parts.forEach(v => v.dispose());
    return g;
  }
}
const cache = new Map<string, BufferGeometry>();
export type Supply = 'button' | 'bead' | 'pin' | 'clip' | 'pencil' | 'ruler' | 'spool' | 'eraser' | 'block' | 'pot' | 'jar' | 'wing' | 'peg';
export function supply(type: Supply, c: number) {
  const key = type + c;
  const existing = cache.get(key);
  if (existing) return existing;
  const b = new Craft();
  const flat: XYZ = [Math.PI / 2, 0, 0];
  switch (type) {
    case 'button':
      b.disc(c, [0, 0, 0], [1, .28, 1]).ring(c, [0, .16, 0], [.88, .88, .44], flat).disc(c, [0, .145, 0], [.73, .025, .73]);
      for (const x of [-.22, .22]) for (const z of [-.22, .22]) b.disc(ink, [x, .164, z], [.12, .012, .12]);
      break;
    case 'bead':
      b.orb(c, [0, 0, 0], [.74, .73, .74]).disc(ink, [0, .69, 0], [.2, .035, .2]).ring(brass, [0, .7, 0], [.21, .21, .2], flat);
      break;
    case 'pin':
      b.orb(c, [0, 1.05, 0], [.38, .38, .38]).disc(0x9daeb2, [0, -.05, 0], [.065, 2.1, .065]).put(point, 0x839094, [0, -1.22, 0], [.065, .26, .065], [Math.PI, 0, 0]);
      break;
    case 'clip':
      {
        const pts: XYZ[] = [[-.4, 0, -.5], [-.4, 0, 1], [-.26, 0, 1.24], [.18, 0, 1.25], [.39, 0, 1.06], [.39, 0, -1], [.18, 0, -1.2], [-.14, 0, -1.2], [-.26, 0, -1], [-.26, 0, .55], [-.08, 0, .74], [.13, 0, .55], [.13, 0, -.7]];
        for (let i = 1; i < pts.length; i++)b.rod(c, pts[i - 1], pts[i], .083);
        break;
      }
    case 'pencil':
      b.put(hex, c, [0, 0, 0], [.2, 2.5, .2]).put(point, cream, [0, -1.5, 0], [.2, .5, .2], [Math.PI, 0, 0]).put(point, ink, [0, -1.74, 0], [.066, .15, .066], [Math.PI, 0, 0]).disc(0xc2bcb1, [0, 1.27, 0], [.21, .3, .21]).disc(red, [0, 1.52, 0], [.2, .22, .2]);
      break;
    case 'ruler':
      b.box(0xe2b370, [0, 0, 0], [.57, 3.1, .16]);
      for (let i = 0; i < 13; i++)b.box(ink, [i % 3 === 0 ? -.11 : -.17, 1.4 - i * .23, .083], [i % 3 === 0 ? .34 : .19, .035, .015]);
      break;
    case 'spool':
      b.disc(c, [0, 0, 0], [.73, 1.42, .73]);
      for (const h of [-.78, .78]) b.disc(0xedbf83, [0, h, 0], [.94, .18, .94]);
      for (let i = 0; i < 7; i++)b.ring(c, [0, -.6 + i * .2, 0], [.727, .727, .8], [1.57, 0, .03 * Math.sin(i)]);
      b.disc(ink, [0, .88, 0], [.23, .025, .23]);
      break;
    case 'eraser':
      b.box(c, [0, 0, 0], [1.85, .68, .78]).box(cream, [.08, 0, 0], [.98, .715, .81]).box(teal, [.1, 0, .414], [.68, .12, .01]);
      break;
    case 'block':
      b.box(c, [0, 0, 0], [1.49, 1.49, 1.49]).box(cream, [0, 0, .75], [1.23, 1.23, .025]).text('B', c, 0, 0, .77, .13);
      break;
    case 'pot': case 'jar':
      {
        const tall = type === 'jar' ? 1.4 : 1;
        b.disc(c, [0, 0, 0], [.79, 1.55 * tall, .79]).disc(cream, [0, .03, 0], [.805, .87 * tall, .805]).disc(ink, [0, .84 * tall, 0], [.81, .24, .81]);
        b.disc(c, [0, .99 * tall, 0], [.68, .09, .68]);
        b.orb(c, [0, .05, .8], [.27, .29, .033]);
        for (let i = 0; i < 16; i++) {
          const a = i * Math.PI / 8;
          b.box(0xb59167, [.805 * Math.sin(a), .84 * tall, .805 * Math.cos(a)], [.06, .15, .035], [0, a, 0]);
        }
        break;
      }
    case 'wing':
      { // Two bent panels, an exposed kraft edge and a printed vermilion stripe.
        b.box(0xbd8053, [.49, 0, 0], [1.03, .16, .96], [0, -.13, .13]).box(0xf1c48b, [1.4, .27, -.13], [.96, .145, .76], [0, .19, .48]).box(c, [1.44, .37, -.13], [.26, .16, .77], [0, .19, .48]);
        for (let i = 0; i < 9; i++)b.box(ink, [.09 + i * .104, .018 + i * .013, .478 + i * .014], [.04, .062, .017]);
        break;
      }
    case 'peg':
      b.box(0xd59357, [0, .06, 0], [2.45, .28, .46], [0, 0, .12]).box(cream, [0, -.17, 0], [2.45, .23, .46], [0, 0, -.13]).ring(ink, [-.12, 0, .24], [.22, .22, .8]).box(ink, [-.14, 0, 0], [.13, .55, .49]);
      break;
  }
  const geo = b.end();
  geo.name = type;
  cache.set(key, geo);
  return geo;
}
export function item(type: Supply, c: number) {
  const m = new Mesh(supply(type, c), enamel);
  m.userData.supply = type;
  return m;
}
