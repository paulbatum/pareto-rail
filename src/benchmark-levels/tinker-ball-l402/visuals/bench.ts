import { CanvasTexture, Color, CylinderGeometry, DirectionalLight, FogExp2, Group, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Scene, SRGBColorSpace, Vector3, type BufferGeometry } from 'three';
import { duration, pathPoint, track } from '../gameplay';
import { amber, brass, Craft, cream, enamel, ink, mint, paints, plum, red, supply, teal, type Supply, type XYZ } from './craft';

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const benchWidth = 210, benchDepth = 190;
function makeTop() {
  const canvas = document.createElement('canvas');
  canvas.width = 3072;
  canvas.height = 2560;
  const ctx = canvas.getContext('2d')!;
  const rnd = random(861);
  const w = canvas.width, h = canvas.height;
  const colors = ['#bc8350', '#c9935d', '#c08a59', '#c79460', '#c88e54', '#bd8552'];
  for (let j = 0; j < 9; j++) {
    const y = j * h / 9, band = h / 9;
    ctx.fillStyle = colors[j % colors.length];
    ctx.fillRect(0, y, w, band + 1);
    const knots = Array.from({ length: 4 }, () => ({ x: rnd() * w, y: y + rnd() * band, r: 70 + rnd() * 100 }));
    for (let n = 0; n < 150; n++) {
      const mid = y + rnd() * band;
      const start = rnd() * w - 500;
      const len = 25 + rnd() ** 2 * 1350;
      ctx.beginPath();
      for (let x = start; x <= start + len; x += 6) {
        let yy = mid + 2 * Math.sin(x * .011 + mid * .06) + 3 * Math.sin(x * .003 + mid * .1);
        for (const k of knots) yy += Math.sign(mid - k.y) * 14 * Math.exp(-Math.abs(mid - k.y) / 28 - ((x - k.x) / k.r) ** 2);
        if (x === start) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.strokeStyle = rnd() > .38 ? `rgba(99,49,28,${.07 + rnd() * .18})` : `rgba(255,222,158,${.1 + rnd() * .22})`;
      ctx.lineWidth = .7 + rnd() * 2.5;
      ctx.stroke();
    }
    for (const k of knots) for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(k.x, k.y, i * 8.9, i * 1.8, -.04, 0, Math.PI * 2);
      ctx.strokeStyle = '#93613f66';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = '#74472d75';
    ctx.fillRect(0, y, w, 1.8);
    ctx.fillStyle = '#f1c794a8';
    ctx.fillRect(0, y + 2, w, 1.3);
  }
  const px = (x: number) => (x / benchWidth + .5) * w, py = (z: number) => (z / benchDepth + .5) * h;
  // Broken, doubled graphite marks and thumbnail-sized cuts in the varnish.
  for (let i = 0; i < 850; i++) {
    const x = rnd() * w, y = rnd() * h, dx = rnd() * 48 - 24, dy = rnd() * 22 - 11;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.strokeStyle = '#76472e65';
    ctx.stroke();
  }
  for (let i = 0; i < 280; i++) {
    const t = rnd() * 55;
    const { center, right, unit } = track(t);
    center.addScaledVector(right, (rnd() - .5) * 30 * unit);
    const x = px(center.x), y = py(center.z), rad = (1 + rnd() * 3) * Math.sqrt(unit);
    ctx.fillStyle = ['#276f69', '#b6503c', '#e6c187', '#5e5060'][i % 4] + '99';
    ctx.beginPath();
    ctx.ellipse(x, y, rad, rad * (.4 + rnd() * .5), rnd() * 5, 0, 7);
    ctx.fill();
  }
  // The same engraved scale continues around the whole piece of furniture.
  for (let n = -100; n <= 100; n++) {
    const x = px(n);
    ctx.fillStyle = '#794c32';
    ctx.fillRect(x, h - 45, 2, n % 5 === 0 ? 35 : 15);
  }
  // Bake the broad pools and raking shadows of the two articulated lamps into
  // the varnish, retaining fine grain through the transitions.
  ctx.fillStyle = 'rgba(78,49,47,.14)';
  ctx.fillRect(0, 0, w, h);
  for (const [x, z, r] of [[-58, 38, 46], [37, 4, 69]]) {
    const glow = ctx.createRadialGradient(px(x), py(z), 0, px(x), py(z), r * w / benchWidth);
    glow.addColorStop(0, 'rgba(255,204,116,.28)');
    glow.addColorStop(.62, 'rgba(255,200,111,.12)');
    glow.addColorStop(1, 'rgba(255,198,105,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const floor = new Mesh(new PlaneGeometry(benchWidth, benchDepth), new MeshStandardMaterial({ map: texture, roughness: .86 }));
  floor.rotation.x = -Math.PI / 2;
  return floor;
}
function label(text: string, sub: string, color: string, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 272;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4dbab';
  g.fillRect(0, 0, 768, 272);
  g.fillStyle = color;
  g.fillRect(10, 10, 748, 252);
  g.strokeStyle = '#f4dbab';
  g.lineWidth = 3;
  g.strokeRect(23, 24, 722, 224);
  g.fillStyle = '#ffe3ad';
  g.textAlign = 'center';
  g.font = 'bold 82px sans-serif';
  g.fillText(text, 384, 135, 665);
  g.fillRect(168, 158, 432, 3);
  g.font = 'bold 31px monospace';
  g.fillText(sub, 384, 211, 645);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: tex, roughness: 1 }));
}
// Screen-printed cutting mat. Major divisions, cutting scars and diagonal angle
// guides give the middle of the table a scale reference visible from either end.
function cuttingMat() {
  const c = document.createElement('canvas');
  c.width = 1536;
  c.height = 1120;
  const g = c.getContext('2d')!, rnd = random(551);
  g.fillStyle = '#397d74';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#bed5ac';
  g.lineWidth = 3;
  g.strokeRect(18, 18, 1500, 1084);
  for (let x = 48; x <= 1488; x += 24) {
    g.strokeStyle = x % 120 === 48 ? '#a6c5a5' : '#63988a';
    g.lineWidth = x % 120 === 48 ? 1.7 : .8;
    g.beginPath();
    g.moveTo(x, 44);
    g.lineTo(x, 1068);
    g.stroke();
  }
  for (let y = 48; y <= 1068; y += 24) {
    g.strokeStyle = y % 120 === 48 ? '#a6c5a5' : '#63988a';
    g.lineWidth = y % 120 === 48 ? 1.7 : .8;
    g.beginPath();
    g.moveTo(48, y);
    g.lineTo(1488, y);
    g.stroke();
  }
  g.setLineDash([12, 8]);
  g.strokeStyle = '#bfd3a6';
  g.beginPath();
  g.moveTo(48, 1032);
  g.lineTo(1032, 48);
  g.moveTo(1488, 1032);
  g.lineTo(504, 48);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = '#e0dcb4';
  g.font = 'bold 20px monospace';
  for (let i = 0; i <= 12; i++) {
    g.fillText(String(i * 5), 45 + i * 120, 41);
    g.fillText(String(i * 5), 45 + i * 120, 1094);
  }
  g.fillStyle = '#27665f';
  g.fillRect(90, 865, 485, 130);
  g.strokeStyle = '#c8c99c';
  g.strokeRect(97, 872, 471, 116);
  g.fillStyle = '#e4deb3';
  g.font = 'bold 55px sans-serif';
  g.fillText('CUTTING MAT', 118, 932);
  g.font = '22px monospace';
  g.fillText('No. 24    /    SELF-HEALING', 121, 967);
  for (let i = 0; i < 160; i++) {
    const x = rnd() * 1500, y = rnd() * 1080;
    g.strokeStyle = i % 2 ? '#194d491f' : '#dbf6d92a';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + rnd() * 135 - 68, y + rnd() * 130 - 65);
    g.stroke();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  const m = new Mesh(new PlaneGeometry(81, 56), new MeshStandardMaterial({ map: tex, roughness: .88 }));
  m.rotation.order = 'YXZ';
  m.rotation.set(-Math.PI / 2, -.17, 0, 'YXZ');
  m.position.set(-19, .034, -49);
  m.name = 'cutting mat';
  return m;
}
function scissors() {
  const b = new Craft();
  for (const sign of [-1, 1]) {
    b.ring(teal, [sign * .71, 1.6, 0], [.68, 1.01, 1.5], [0, 0, sign * .19]);
    b.rod(teal, [sign * .44, 1, 0], [0, 0, 0], .15);
    b.rod(0xb7c8c3, [0, .1, 0], [-sign * .61, -2.8, 0], .14);
    b.rod(cream, [0, 0, .12], [-sign * .61, -2.8, .12], .043);
  }
  b.orb(brass, [0, 0, .16], [.24, .24, .14]);
  return b.end();
}
function lamp() {
  const b = new Craft();
  b.disc(teal, [0, 1, 0], [8, 2, 6]).disc(ink, [0, .3, 0], [8.2, .5, 6.2]);
  for (const x of [-.85, .85]) { b.rod(teal, [x, 2, 0], [x - 6, 24, 0], .53).rod(mint, [x - 6, 24.5, 0], [x + 9, 35, 0], .46); }
  for (const [x, y] of [[0, 3], [-6, 24], [9, 35]]) b.disc(brass, [x, y, 0], [1.45, 2.6, 1.45], [1.57, 0, 0]);
  const hood = new CylinderGeometry(2.5, 8, 7, 36, 1, true);
  b.put(hood, teal, [10, 31, 0], [1, 1, 1], [0, 0, .35]).ring(brass, [11.2, 27.75, 0], [8, 8, 5], [Math.PI / 2, .35, 0]).disc(cream, [11.2, 27.8, 0], [7.86, .22, 7.86], [0, 0, .35]).orb(0xffefba, [11.5, 27.5, 0], [2.4, 1.55, 2.4]);
  return b.end();
}
export function buildBench(scene: Scene) {
  const root = new Group();
  scene.add(root);
  scene.background = new Color(0xcabab0);
  scene.fog = new FogExp2(0xc6c9be, .0057);
  root.add(new HemisphereLight(0xfff2d9, 0xab887c, 1.21));
  const light = new DirectionalLight(0xffdfa4, 2.25);
  light.position.set(-32, 58, 25);
  root.add(light);
  const rim = new DirectionalLight(0xb8e0dd, 1.1);
  rim.position.set(40, 21, -40);
  root.add(rim);
  root.add(makeTop(), cuttingMat());
  const batches = new Map<BufferGeometry, Object3D[]>();
  const add = (g: BufferGeometry, p: XYZ, s: XYZ = [1, 1, 1], r: XYZ = [0, 0, 0]) => {
    const o = new Object3D();
    o.position.set(...p);
    o.rotation.set(...r);
    o.scale.set(...s);
    o.updateMatrix();
    const batch = batches.get(g) ?? [];
    batch.push(o);
    batches.set(g, batch);
  };
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 128;
  const sc = shadowCanvas.getContext('2d')!;
  const grad = sc.createRadialGradient(64, 64, 1, 64, 64, 64);
  grad.addColorStop(0, 'rgba(76,40,30,.57)');
  grad.addColorStop(.56, 'rgba(76,40,30,.33)');
  grad.addColorStop(1, 'rgba(76,40,30,0)');
  sc.fillStyle = grad;
  sc.fillRect(0, 0, 128, 128);
  const shadeMat = new MeshBasicMaterial({ map: new CanvasTexture(shadowCanvas), transparent: true, depthWrite: false });
  const shadowMats: Object3D[] = [];
  const shade = (x: number, z: number, rx: number, rz: number) => {
    const o = new Object3D();
    o.rotation.x = -Math.PI / 2;
    o.scale.set(rx, rz, 1);
    o.position.set(x, .055, z);
    o.updateMatrix();
    shadowMats.push(o);
  };
  const rnd = random(14719);
  const routeSamples = Array.from({ length: 121 }, (_, i) => track(i * .5));
  function clear(x: number, z: number, r: number) { return routeSamples.every(({ center, unit }) => Math.hypot(x - center.x, z - center.z) > unit * 10 + r); }
  const small: Supply[] = ['button', 'bead', 'pin', 'clip'];
  const big: Supply[] = ['eraser', 'spool', 'pot', 'pencil', 'ruler', 'block', 'jar'];
  for (let i = 0; i < 290; i++) {
    const t = rnd() * duration;
    const { center, right, unit } = track(t);
    const dist = unit * (5 + rnd() * 19) * (i % 2 ? 1 : -1);
    center.addScaledVector(right, dist);
    if (Math.abs(center.x) > 100 || Math.abs(center.z) > 91 || center.distanceTo(pathPoint(59)) < 13) continue;
    const type = t < 18 ? small[i % 4] : big[i % 7], k = (.46 + rnd() * 1.2) * unit;
    const tall = ['spool', 'pot', 'block', 'jar'].includes(type);
    if (tall && !clear(center.x, center.z, k)) continue;
    const y = type === 'bead' ? .72 : tall ? .87 : type === 'eraser' ? .37 : type === 'button' ? .15 : .17;
    add(supply(type, paints[i % 5]), [center.x, k * y, center.z], [k, k, k], [(type === 'pencil' || type === 'ruler' || type === 'pin') ? 1.55 : 0, rnd() * 6.28, 0]);
    shade(center.x + k * .35, center.z - k * .25, k * 3, k * 2.5);
  }
  // Landmark tins and bobbins have consistent physical dimensions whichever side one approaches from.
  for (const [x, z, k, c] of [[-77, 43, 5, red], [-42, 36, 4.2, teal], [-79, 23, 5, amber], [-34, -23, 6, plum], [24, -76, 7, red], [96, -73, 7, teal], [-4, 51, 6, mint], [44, 65, 7, amber]]) {
    add(supply('spool', c), [x, k * .88, z], [k, k, k]);
    shade(x + k * .65, z - k * .4, k * 4.2, k * 2.6);
  }
  const architecture = new Craft();
  architecture.box(0x9b603d, [0, -3.1, 0], [210, 6, 190]);
  // A shallow pigeonhole cabinet surrounds the back and sides of the bench.
  function cabinet(width: number) {
    const b = new Craft();
    b.box(0x52827e, [0, 26, 0], [width, 67, 2]);
    for (let i = 0; i < width / 26; i++) {
      const x = -width / 2 + 13 + 26 * i;
      b.box(0x316662, [x, 11, 1.3], [24.8, 16, 1.2]).box(0xf1d9a9, [x, 11, 2], [8.8, 2.7, .3]).box(brass, [x, 8.6, 2.8], [4, .8, 1]);
    }
    b.box(0xcb9969, [0, 22, 3.2], [width, 1.4, 8]);
    for (let x = -width / 2 + 4; x < width / 2; x += 5)for (let y = 27; y < 55; y += 5)b.disc(0x3a6562, [x, y, 1.04], [.38, .15, .38], [1.57, 0, 0]);
    return b.end();
  }
  add(cabinet(224), [0, 0, -101]);
  add(cabinet(204), [-116, 0, 0], [1, 1, 1], [0, Math.PI / 2, 0]);
  add(cabinet(204), [116, 0, 0], [1, 1, 1], [0, -Math.PI / 2, 0]);
  add(cabinet(224), [0, 0, 107], [1, 1, 1], [0, Math.PI, 0]);
  for (let i = 0; i < 26; i++) {
    const k = 2.6 + rnd() * 2.8;
    add(supply(i % 3 ? 'pot' : 'spool', paints[i % 5]), [-103 + i * 8, 23.3 + k * .87, -98], [k, k, k]);
  }
  const shears = scissors();
  add(shears, [-22, 40, -98], [4.4, 4.4, 4.4], [0, 0, -.23]);
  add(shears, [-112, 41, 0], [3.8, 3.8, 3.8], [0, 1.57, -.3]);
  add(shears, [109, 40, 15], [5, 5, 5], [0, -1.57, .24]);
  // A pot of sharpened pencils breaks the cabinet skyline, with a distinct
  // ferrule, eraser and bare wood tip on every pencil.
  for (const [x, z, k] of [[-88, -61, 5.4], [56, 75, 6.2], [15, -85, 4.5]]) {
    add(supply('jar', teal), [x, k * 1.25, z], [k, k, k]);
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4;
      add(supply('pencil', paints[i % 5]), [x + k * .55 * Math.sin(a), k * (2.7 + i % 3 * .15), z + k * .55 * Math.cos(a)], [k * .7, k * 1.7, k * .7], [.16 * Math.sin(a), a, Math.PI + .14 * Math.cos(a)]);
    }
    shade(x + k, z - k, k * 5, k * 3);
  }
  const deskLamp = lamp();
  add(deskLamp, [-84, 0, -14], [1.25, 1.25, 1.25], [0, -.28, 0]);
  add(deskLamp, [81, 0, 58], [1.35, 1.35, 1.35], [0, 2.7, 0]);
  shade(-80, -18, 38, 17);
  shade(84, 54, 41, 19);
  function carton(x: number, z: number, w: number, h: number, d: number, c: number, word: string, sub: string, angle: number) {
    const b = new Craft();
    b.box(c, [0, h / 2, 0], [w, h, d]).box(cream, [0, h * .91, 0], [w * 1.025, h * .14, d * 1.035]).box(c, [0, h * 1.005, 0], [w * 1.035, h * .065, d * 1.045]);
    const g = new Group();
    g.name = word;
    g.position.set(x, 0, z);
    g.rotation.y = angle;
    g.add(new Mesh(b.end(), enamel));
    const sign = label(word, sub, c === teal ? '#216962' : '#a04732', w * .84, h * .64);
    sign.position.set(0, h * .47, d * .503);
    g.add(sign);
    root.add(g);
    shade(x + w * .12, z - d * .14, w * 1.4, d * 1.65);
  }
  carton(-40, 22, 14, 7, 7, red, 'NOTIONS', 'BRASS  /  No. 08', .14);
  carton(-28, -70, 27, 13, 12, teal, 'BOBBINS', 'COTTON  /  12 PCS', .13);
  carton(74, 33, 29, 12, 13, red, 'ODD ENDS', 'WORKSHOP STOCK', -1.35);
  // The carton on the opening vista sits beside the rail.
  root.add(new Mesh(architecture.end(), enamel));
  for (const [g, items] of batches) {
    const m = new InstancedMesh(g, enamel, items.length);
    m.name = g.name || `workbench fixture at ${items[0].position.x.toFixed(1)}, ${items[0].position.z.toFixed(1)}`;
    items.forEach((o, i) => m.setMatrixAt(i, o.matrix));
    root.add(m);
  }
  const shadows = new InstancedMesh(new PlaneGeometry(1, 1), shadeMat, shadowMats.length);
  shadowMats.forEach((o, i) => shadows.setMatrixAt(i, o.matrix));
  root.add(shadows);
  return { root, shadeMat };
}
