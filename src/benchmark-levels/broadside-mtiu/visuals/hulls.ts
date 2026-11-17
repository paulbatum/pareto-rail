import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ShipMark } from '../battle-plan';
import { allied, hostile, ice, type ShipPalette } from './palette';

class Fabrication {
  private readonly parts: BufferGeometry[] = [];

  block(x: number, y: number, z: number, w: number, h: number, d: number, color: number, angle = 0) {
    if (w <= 0 || h <= 0 || d <= 0) return;
    const box = new BoxGeometry(w, h, d).rotateY(angle).translate(x, y, z);
    const faceLight = [0.75, 0.84, 1, 0.55, 0.85, 0.71];
    const tint = new Color(color);
    const colors = faceLight.flatMap((shade) => Array.from({ length: 4 }, () => [tint.r * shade, tint.g * shade, tint.b * shade]).flat());
    box.setAttribute('color', new Float32BufferAttribute(colors, 3));
    this.add(box);
  }

  barrel(x: number, y: number, z: number, radius: number, length: number, color: number, intensity = 1) {
    const part = new CylinderGeometry(radius, radius * 0.78, length, 8).rotateX(Math.PI / 2).translate(x, y, z);
    const tint = new Color(color).multiplyScalar(intensity);
    part.setAttribute('color', new Float32BufferAttribute(
      Array.from({ length: part.attributes.position.count }, () => [tint.r, tint.g, tint.b]).flat(), 3,
    ));
    this.add(part);
  }

  shell(rings: Array<[z: number, left: number, right: number, y: number, h: number]>, palette: ShipPalette, plating = false) {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const color = new Color();
    const octagon = ([z, left, right, y, h]: typeof rings[number]) => {
      const inset = (right - left) * 0.16;
      return [
        [left + inset, y + h, z], [right - inset, y + h, z],
        [right, y + h * 0.48, z], [right, y - h * 0.48, z],
        [right - inset, y - h, z], [left + inset, y - h, z],
        [left, y - h * 0.48, z], [left, y + h * 0.48, z],
      ];
    };
    function surface(vertices: number[][], rgb: number, shade: number) {
      const a = positions.length / 3;
      color.setHex(rgb).multiplyScalar(shade);
      for (const v of vertices) { positions.push(...v); colors.push(color.r, color.g, color.b); }
      for (let i = 1; i < vertices.length - 1; i++) indices.push(a, a + i, a + i + 1);
    }
    const faceColors = [
      palette.top, palette.bevel, palette.flank, palette.shadow, palette.shadow,
      palette.shadow, palette.flank, palette.bevel,
    ];
    const sections = rings.map(octagon);
    for (let i = 0; i < sections.length - 1; i++) {
      for (let j = 0; j < 8; j++) {
        const k = (j + 1) % 8;
        const a = sections[i][j];
        const b = sections[i + 1][j];
        const c = sections[i + 1][k];
        const d = sections[i][k];
        surface([a, b, c, d], faceColors[j], 0.92 + (i % 3) * 0.055);
        if (!plating) continue;
        const count = Math.max(2, Math.floor((b[2] - a[2]) / 15));
        const outer = [1, 2, 3].includes(j) ? 1 : [5, 6, 7].includes(j) ? -1 : 0;
        const vertical = [7, 0, 1].includes(j) ? 1 : [3, 4, 5].includes(j) ? -1 : 0;
        const sample = (u: number, v: number, lift: number) => [
          (a[0] + (b[0] - a[0]) * u) * (1 - v) + (d[0] + (c[0] - d[0]) * u) * v + outer * lift,
          (a[1] + (b[1] - a[1]) * u) * (1 - v) + (d[1] + (c[1] - d[1]) * u) * v + vertical * lift,
          a[2] + (b[2] - a[2]) * u,
        ];
        const panel = (u: number, v: number, w: number, h: number, rgb: number, shade: number, lift: number) => {
          surface([sample(u,v,lift), sample(u+w,v,lift), sample(u+w,v+h,lift), sample(u,v+h,lift)], rgb, shade);
        };
        for (let n = 0; n < count; n++) {
          const u = (n + 0.12) / count;
          const sway = (n * 11 + i * 7 + j * 3) % 13;
          const primary = (0.66 + sway / 24) * (vertical === -1 ? 0.54 : 0.89);
          panel(u, 0.12, (0.74 + sway % 3 * 0.028) / count, n % 4 === 1 ? 0.33 : 0.48, faceColors[j], primary, 0.22);
          panel(u + 0.13 / count, 0.66, 0.68 / count, 0.24, palette.panels[sway % 5], vertical === -1 ? 0.20 : 0.42, 0.28);
          if ((j === 2 || j === 6 || j === 4) && n % 3 !== 1) {
            panel(u + 0.08 / count, 0.37, 0.53 / count, 0.041, n % 5 === 0 ? palette.light : palette.stripe, n % 5 === 0 ? 1.16 : 0.5, 0.33);
            if (n % 5 === 0) panel(u + 0.15 / count, 0.47, 0.12 / count, 0.023, palette.core, 1.25, 0.34);
          }
        }
      }
    }
    surface(sections[0], palette.bevel, 0.55);
    surface(sections[sections.length - 1].slice().reverse(), palette.flank, 1);
    const hull = new BufferGeometry();
    hull.setAttribute('position', new Float32BufferAttribute(positions, 3));
    hull.setAttribute('color', new Float32BufferAttribute(colors, 3));
    hull.setIndex(indices);
    hull.computeVertexNormals();
    this.add(hull);
  }

  merge(material: MeshBasicMaterial) {
    const geometry = mergeGeometries(this.parts);
    for (const part of this.parts) part.dispose();
    return new Mesh(geometry, material);
  }

  private add(geometry: BufferGeometry) {
    geometry.deleteAttribute('uv');
    this.parts.push(geometry);
  }
}

export type Hull = {
  root: Group; sections: Group[]; battery: Array<[number, number, number]>;
};

export function buildHull(mark: ShipMark, material: MeshBasicMaterial): Hull {
  const root = new Group();
  root.name = mark.role ?? `${mark.side} cruiser`;
  root.position.set(mark.x, mark.y, mark.z);
  root.rotation.set(0, mark.yaw, mark.roll, 'YXZ');
  const palette = mark.side === 'allied' ? allied : hostile;
  const flagship = mark.role === 'flagship';
  const L = mark.length;
  const W = mark.width;
  const H = mark.height;
  const battery: Hull['battery'] = [];
  const sections: Group[] = [];

  if (flagship) {
    for (const side of [-1, 1]) {
      for (let part = 0; part < 3; part++) {
        const frame = new Fabrication();
        const z = (part - 1) * L / 3;
        const ext = part === 1 ? 69 : part === 0 ? 57 : 66;
        const nose = part === 0 ? 34 : ext;
        const edge = (outer: number): [number, number] => side < 0 ? [-outer, -13] : [13, outer];
        frame.shell([
          [z - L / 6 + 2, ...edge(nose), 0, part === 0 ? 13 : 22],
          [z - L / 6 + 23, ...edge(ext), -1, 26],
          [z + L / 6 - 25, ...edge(ext - 5), -1, 24],
          [z + L / 6 - 2, ...edge(ext - 8), 0, 20],
        ], palette, true);
        for (let j = 0; j < 16; j++) {
          const p = z - L / 6 + 27 + j * 11.4;
          const rib = j % 4 === 0;
          frame.block(side * 14.3, 0, p, rib ? 3.8 : 2.3, rib ? 39 : 28, rib ? 3.4 : 1.2, palette.bevel);
          frame.block(side * 13.1, rib ? -2.5 : -8, p, 0.7, rib ? 6 : 1.4, rib ? 1.9 : 1.2, rib ? palette.light : palette.stripe);
          frame.block(side * 33, 22, p, 21 + (j % 3) * 4, 2.5, 8.6, palette.panels[j % 5]);
          frame.block(side * (ext - 11), 8.9, p, 9, 1.5, 6.1, j % 3 === 0 ? palette.light : palette.stripe);
          frame.block(side * 17.1, 16, p, 5, 2.8, 8.9, palette.radiator);
          frame.block(side * 12.75, 6.8, p, 0.56, 8.9, 7.6, palette.panels[j % 5]);
          frame.block(side * 12.39, 9.5, p, 0.25, 0.5, 6.3, j % 4 === 0 ? palette.light : palette.radiator);
          frame.block(side * 12.7, -4.7, p, 0.88, 0.7, 9.8, palette.bevel);
          frame.block(side * (ext - 3.9), -6.5, p, 3.1, 2.2, 7.2, palette.flank);
        }
        frame.block(side * 12.8, -10.3, z, 1.8, 0.8, L / 3 - 11, palette.light);
        frame.block(side * 15, 18, z, 2, 0.42, L / 3 - 8, palette.stripe);
        const chunk = new Group();
        const armor = frame.merge(material);
        armor.name = `Flagship armor ${side < 0 ? 'port' : 'starboard'} ${part + 1}`;
        chunk.add(armor);
        sections.push(chunk);
        root.add(chunk);
      }
    }
    const spine = new Fabrication();
    spine.block(0, -14, 0, 37, 5, L - 18, palette.shadow);
    for (let j = 0; j < 38; j++) {
      const z = -L * 0.46 + j * L / 41;
      spine.block(0, -11, z, 25, 1, 5.6, palette.panels[j % 5]);
      spine.block(0, -10.45, z, 3.8, 0.32, 0.8, j % 3 === 0 ? palette.light : palette.bevel);
      spine.block(-8, -10.65, z + 3, 2, 0.36, 5, palette.stripe);
      spine.block(8, -10.65, z + 3, 2, 0.36, 5, palette.stripe);
    }
    root.add(spine.merge(material));
    return { root, sections, battery };
  }

  const body = new Fabrication();
  const hullW = W * 0.5;
  const hullH = H * 0.5;
  const friend = mark.side === 'allied';
  body.shell([
    [-L * 0.50, -hullW * 0.09, hullW * 0.09, -H * 0.14, H * 0.06],
    [-L * 0.40, -hullW * 0.51, hullW * 0.51, -H * 0.12, H * 0.20],
    [-L * 0.22, -hullW * 0.92, hullW * 0.92, -H * 0.10, H * 0.30],
    [ L * 0.18, -hullW, hullW, -H * 0.10, H * 0.34],
    [ L * 0.37, -hullW * 0.78, hullW * 0.78, -H * 0.11, H * 0.31],
    [ L * 0.48, -hullW * 0.63, hullW * 0.63, -H * 0.09, H * 0.24],
  ], palette, true);
  const deckHalfWidth = W * (mark.role === 'launch' ? 0.22 : 0.16);
  body.shell([
    [-L * 0.42, -W * 0.065, W * 0.065, H * 0.08, H * 0.06],
    [-L * 0.29, -deckHalfWidth, deckHalfWidth, H * 0.17, H * 0.18],
    [ L * 0.26, -deckHalfWidth, deckHalfWidth, H * 0.22, H * 0.13],
    [ L * 0.37, -W * 0.12, W * 0.12, H * 0.15, H * 0.13],
  ], palette);
  for (const side of [-1, 1]) {
    const x = side * W * (friend ? 0.4 : 0.38);
    const wing = W * (friend ? 0.16 : 0.23);
    body.shell([
      [-L * 0.37, x - wing * 0.12, x + wing * 0.12, H * -0.04, H * 0.04],
      [-L * 0.10, x - wing * 0.46, x + wing * 0.46, H * -0.07, H * 0.19],
      [ L * 0.28, x - wing * 0.55, x + wing * 0.55, H * -0.07, H * 0.24],
      [ L * 0.51, x - wing * 0.45, x + wing * 0.45, H * -0.07, H * 0.16],
    ], palette);
    for (let j = 0; j < 20; j++) {
      const z = (-0.21 + j * 0.031) * L;
      body.block(x, H * 0.12, z, wing * 0.9, H * (0.028 + (j % 4) * 0.012), L * 0.024, palette.panels[(j + (side + 1)) % 5]);
      body.block(x + side * wing * 0.45, -H * 0.041, z, W * 0.029, H * 0.048, L * 0.016, j % 3 === 0 ? palette.light : palette.radiator);
      body.block(x + side * wing * 0.43, -H * 0.126, z, W * 0.023, H * 0.037, L * 0.014, j % 4 < 2 ? palette.light : palette.stripe);
      body.block(side * (W * 0.22), -H * 0.357, z, W * 0.12, H * 0.04, L * 0.014, palette.panels[j % 5]);
      if (j % 3 === 0) {
        const at = x + side * wing * 0.29;
        body.block(at, H * 0.15, z, W * 0.087, H * 0.105, L * 0.022, palette.flank);
        body.block(at + side * W * 0.07, H * 0.193, z, W * 0.17, H * 0.04, L * 0.007, palette.bevel);
        body.block(at + side * W * 0.13, H * 0.196, z, W * 0.027, H * 0.049, L * 0.008, palette.light);
        battery.push([at + side * W * 0.14, H * 0.196, z]);
      }
    }
    body.block(x, H * 0.042, L * 0.505, wing * 0.94, H * 0.20, L * 0.047, palette.radiator);
    body.barrel(x, H * 0.038, L * 0.531, Math.min(wing * 0.38, H * 0.15), L * 0.012, palette.light, 2.3);
    body.barrel(x, H * 0.038, L * 0.539, Math.min(wing * 0.23, H * 0.082), L * 0.007, palette.core, 3);
  }

  if (mark.role === 'launch') {
    body.block(0, H * 0.35, -L * 0.045, 23, 0.6, L * 0.69, palette.radiator);
    for (let i = 0; i < 23; i++) {
      const z = L * 0.28 - 10.1 * i;
      for (const side of [-1, 1]) {
        body.block(side * 11, H * 0.361, z, 0.6, 0.3, i % 5 === 0 ? 5.9 : 2.4, i % 5 === 0 ? ice : palette.stripe);
        body.block(side * 5.7, H * 0.364, z, 3.5, 0.15, 0.35, i % 4 === 0 ? palette.bevel : palette.flank, side * -0.38);
        if (i % 4 === 0) {
          body.block(side * 16, H * 0.355, z + 2, 5.4, 1.8, 4.4, palette.panels[i % 5]);
          body.block(side * 16, H * 0.38, z + 0.8, 3.1, 0.25, 0.5, ice);
        }
      }
    }
    body.block(0, H * 0.363, -28, 0.38, 0.25, L * 0.6, palette.stripe);
  } else {
    const carrier = mark.role === 'carrier';
    if (carrier) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const z = L * (-0.17 + i * 0.135);
          const x = side * W * 0.43;
          body.block(x, -H * 0.12, z, W * 0.26, H * 0.31, L * 0.105, palette.bevel);
          body.block(x + side * W * 0.134, -H * 0.13, z, W * 0.04, H * 0.22, L * 0.093, palette.radiator);
          body.block(x + side * W * 0.157, -H * 0.247, z, W * 0.023, H * 0.031, L * 0.096, palette.light);
          body.block(x + side * W * 0.156, -H * 0.02, z, W * 0.035, H * 0.046, L * 0.075, palette.stripe);
        }
      }
    }
    const bridgeZ = L * (friend ? 0.24 : 0.14);
    body.shell([
      [bridgeZ - L * 0.09, -W * 0.11, W * 0.11, H * 0.39, H * 0.08],
      [bridgeZ - L * 0.04, -W * 0.12, W * 0.12, H * 0.46, H * 0.17],
      [bridgeZ + L * 0.065, -W * 0.08, W * 0.08, H * 0.45, H * 0.20],
    ], palette);
    body.block(0, H * 0.66, bridgeZ, W * 0.2, H * 0.04, L * 0.08, palette.radiator);
    body.block(0, H * 0.61, bridgeZ - L * 0.04, W * 0.17, H * 0.027, L * 0.008, palette.light);
    for (let i = 0; i < 5; i++) {
      const x = W * (i - 2) * 0.04;
      body.block(x, H * 0.73, bridgeZ, W * 0.013, H * (0.19 + (i % 2) * 0.15), L * 0.006, palette.panels[i]);
    }
  }
  body.barrel(0, -H * 0.10, L * 0.49, hullH * 0.32, L * 0.05, palette.radiator);
  body.barrel(0, -H * 0.10, L * 0.518, hullH * 0.23, L * 0.01, palette.light, 2.2);
  const armor = body.merge(material);
  armor.name = root.name;
  root.add(armor);
  return { root, sections, battery };
}
