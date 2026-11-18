import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three';

export const tau = Math.PI * 2;
export const point = (x: number, y: number, z: number) => new Vector3(x, y, z);
export type Pigment = Color | number;
const tint = (c: Pigment) => (c instanceof Color ? c : new Color(c));

// A sheet can be a membrane, one face of a fin, or the unrolled wall of a filament.
// Baking the pigments and joining the patches keeps a whole organ to one draw.
export class Tissue {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  sheet(
    columns: number,
    rows: number,
    sample: (u: number, t: number) => Vector3,
    pigment: (u: number, t: number) => Pigment,
  ) {
    const start = this.positions.length / 3;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= columns; i++) {
        const u = i / columns,
          t = j / rows,
          p = sample(u, t),
          c = tint(pigment(u, t));
        this.positions.push(p.x, p.y, p.z);
        this.colors.push(c.r, c.g, c.b);
        if (i && j) {
          const k = start + j * (columns + 1) + i;
          this.indices.push(k - columns - 2, k - columns - 1, k, k - columns - 2, k, k - 1);
        }
      }
  }
  cord(
    path: (t: number) => Vector3,
    radius: (t: number) => number,
    pigment: (t: number) => Pigment,
    steps = 18,
    sides = 5,
  ) {
    const rings = Array.from({ length: steps + 1 }, (_, j) => {
      const t = j / steps,
        p = path(t);
      const tangent = path(Math.min(1, t + 0.002))
        .sub(path(Math.max(0, t - 0.002)))
        .normalize();
      const axis = Math.abs(tangent.x) > 0.91 ? point(0, 0, 1) : point(1, 0, 0);
      const a = axis.cross(tangent).normalize(),
        b = tangent.clone().cross(a);
      return { p, a, b };
    });
    this.sheet(
      sides,
      steps,
      (u, t) => {
        const { p, a, b } = rings[Math.round(t * steps)],
          r = radius(t);
        return p
          .clone()
          .addScaledVector(a, r * Math.cos(u * tau))
          .addScaledVector(b, r * Math.sin(u * tau));
      },
      (u, t) =>
        tint(pigment(t))
          .clone()
          .multiplyScalar(0.74 + 0.26 * Math.cos(u * tau - 0.7)),
    );
  }
  pearl(x: number, y: number, z: number, rx: number, ry: number, rz: number, c: Pigment, n = 12, m = 8) {
    this.sheet(
      n,
      m,
      (u, t) => {
        const a = u * tau,
          s = Math.sin(t * Math.PI);
        return point(x + rx * s * Math.cos(a), y - ry * Math.cos(t * Math.PI), z + rz * s * Math.sin(a));
      },
      (u, t) =>
        tint(c)
          .clone()
          .multiplyScalar(0.58 + 0.32 * t + 0.38 * Math.max(0, Math.sin(u * tau)) * Math.sin(t * Math.PI)),
    );
  }
  mesh(opacity = 1) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    const mat = new MeshBasicMaterial({
      vertexColors: true,
      side: DoubleSide,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity === 1,
    });
    mat.forceSinglePass = true;
    return new Mesh(g, mat);
  }
}
export function rng(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
