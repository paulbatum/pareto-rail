import {
  BackSide,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Vector3,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
} from 'three';
import { randomStream } from './yard';

let atlas: DataTexture | undefined;
function paintSky() {
  const width = 1536,
    height = 768,
    pixels = new Uint8Array(width * height * 4);
  const random = randomStream(91351);
  const noise = Float32Array.from({ length: 256 * 256 }, random);
  function value(x: number, y: number) {
    const i = Math.floor(x),
      j = Math.floor(y);
    let a = x - i,
      b = y - j;
    a = a * a * (3 - 2 * a);
    b = b * b * (3 - 2 * b);
    const k = (j & 255) * 256,
      l = ((j + 1) & 255) * 256;
    const c = noise[k + (i & 255)] * (1 - a) + noise[k + ((i + 1) & 255)] * a;
    return c + (noise[l + (i & 255)] * (1 - a) + noise[l + ((i + 1) & 255)] * a - c) * b;
  }
  function clouds(x: number, y: number) {
    let a = 0.53,
      sum = 0;
    for (let i = 0; i < 6; i++) {
      sum += a * value(x, y);
      const nx = x * 1.73 - y * 1.12 + 3.41;
      y = x * 1.12 + y * 1.73 + 9.85;
      x = nx;
      a *= 0.49;
    }
    return sum;
  }
  const lon = Array.from({ length: width }, (_, i) => (i / width) * Math.PI * 2);
  const sin = lon.map(Math.sin),
    cos = lon.map(Math.cos);
  for (let j = 0; j < height; j++) {
    const lat = (j / height - 0.5) * Math.PI,
      y = Math.sin(lat),
      flat = Math.cos(lat);
    for (let i = 0; i < width; i++) {
      const x = -cos[i] * flat,
        z = sin[i] * flat;
      const u = x * 3.4 + z * 1.72,
        v = y * 4.3 - z * 0.77;
      const swirl = clouds(u * 0.75 + 31, v * 0.85 + 6);
      const f = clouds(u * 1.5 + swirl * 2.8, v * 1.55 + swirl * 3.7);
      const fine = clouds(u * 3.2 + f * 4.3 + 8, v * 3.35 - swirl * 5.4);
      const latitude = y - 0.2 - 0.37 * x - 0.105 * Math.sin(z * 5 + x * 3) - 0.55 * (swirl - 0.5);
      const mist = Math.exp(-latitude * latitude * 4.6);
      const ridge = latitude + (f - 0.52) * 0.59 + (fine - 0.5) * 0.15;
      const band = Math.exp(-Math.abs(ridge) * 7);
      const filaments = Math.exp(-Math.abs(ridge + 0.036) * 31) * Math.max(0, (fine - 0.29) * 2.3);
      const dust = Math.min(1, Math.max(0, (0.56 - fine) * 4)) * Math.exp(-Math.abs(ridge - 0.079) * 12);
      const gold =
        (0.56 + 0.44 * Math.sin(x * 3.2 - z * 1.9 + 1.2)) * Math.exp(-Math.abs(ridge + 0.022) * 5.8);
      const fog = mist * (0.23 + 0.85 * fine);
      const grain = random() * 2.8;
      const red =
        13 + 61 * fog + band * (57 + 59 * fine) + filaments * (36 + 72 * gold) + gold * 68 - dust * 50;
      const green =
        11 + 13 * fog + band * (6 + 22 * fine) + filaments * (19 + 81 * gold) + gold * 83 - dust * 25;
      const blue = 30 + 69 * fog + band * (24 + 24 * fine) + filaments * 31 - gold * 37 - dust * 31;
      const k = (i + j * width) * 4;
      pixels[k] = Math.min(255, red + grain);
      pixels[k + 1] = Math.min(255, green + grain);
      pixels[k + 2] = Math.min(255, blue + grain);
      pixels[k + 3] = 255;
    }
  }
  const texture = new DataTexture(pixels, width, height);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function starfield() {
  const positions: number[] = [],
    colors: number[] = [],
    r = randomStream(99172);
  const dir = new Vector3(),
    right = new Vector3(),
    up = new Vector3(),
    north = new Vector3(0, 1, 0),
    corner = new Vector3(),
    tint = new Color();
  for (let i = 0; i < 10800; i++) {
    const angle = r() * Math.PI * 2,
      y = r() * 2 - 1,
      rad = Math.sqrt(1 - y * y);
    dir.set(Math.cos(angle) * rad, y, Math.sin(angle) * rad);
    right.crossVectors(dir, north).normalize();
    up.crossVectors(right, dir);
    const strength = r() ** 4,
      scale = 1.9 + 4.2 * strength;
    tint
      .setHex(i % 4 === 0 ? 0xffcfa9 : i % 3 === 0 ? 0xabbfff : 0xe4ebff)
      .multiplyScalar(0.44 + 2.2 * strength);
    for (const [x, y] of [
      [0, 1],
      [-1, 0],
      [0, -1],
      [0, -1],
      [1, 0],
      [0, 1],
    ]) {
      corner
        .copy(dir)
        .multiplyScalar(3050)
        .addScaledVector(right, x * scale)
        .addScaledVector(up, y * scale * (strength > 0.975 ? 1.7 : 1.0));
      positions.push(corner.x, corner.y, corner.z);
      colors.push(tint.r, tint.g, tint.b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const mesh = new Mesh(
    g,
    new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, depthWrite: false, fog: false }),
  );
  mesh.renderOrder = -99;
  return mesh;
}
function crescent() {
  const g = new SphereGeometry(362, 144, 80);
  const normals = g.getAttribute('normal'),
    colors: number[] = [],
    n = new Vector3(),
    tint = new Color();
  const outward = new Vector3(-0.4, 0.29, -0.869425).normalize();
  const light = new Vector3(1, 0.62, -0.49).normalize();
  for (let i = 0; i < normals.count; i++) {
    n.fromBufferAttribute(normals, i);
    const glow = Math.max(0, n.dot(light));
    const latitude = n.y * 7.3 - 0.66 * n.x;
    const bands =
      0.5 + 0.25 * Math.sin(latitude * 5.4 + Math.sin(n.x * 9)) + 0.14 * Math.sin(11 * latitude + n.z * 2.3);
    const rim = Math.pow(1 - Math.max(0, -n.dot(outward)), 5);
    tint.setRGB(
      0.012 + 0.5 * glow * (0.47 + 0.53 * bands) + 0.39 * rim * glow,
      0.009 + 0.24 * glow * bands + 0.14 * rim * glow,
      0.026 + 0.15 * glow * bands + 0.055 * rim,
    );
    colors.push(tint.r, tint.g, tint.b);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const moon = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, fog: false }));
  moon.position.copy(outward).multiplyScalar(2530);
  return moon;
}
export function skyDome() {
  atlas ??= paintSky();
  const group = new Group();
  const mesh = new Mesh(
    new SphereGeometry(3200, 48, 28),
    new MeshBasicMaterial({ map: atlas, side: BackSide, depthWrite: false, fog: false }),
  );
  mesh.renderOrder = -100;
  group.add(mesh, starfield(), crescent());
  return group;
}
