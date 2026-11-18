import { Group, Mesh, MeshBasicMaterial, Object3D, RingGeometry, type BufferGeometry } from 'three';
import { amber, brass, Craft, cream, enamel, ink, item, mint, paints, plum, red, supply, teal, type Supply, type XYZ } from './craft';
const body = new Craft().orb(ink, [0, 0, 0], [.94, .9, .76]).orb(0x362d40, [-.53, -.37, .05], [.53, .56, .52]).orb(ink, [.48, -.49, -.03], [.47, .49, .57]).orb(0x666272, [-.29, .52, .47], [.22, .088, .09], [0, 0, .48]).end();
const eyes = new Craft();
for (const s of [-1, 1]) eyes.orb(cream, [s * .34, .085, .705], [.265, .29, .135], [0, 0, s * .21]).orb(ink, [s * .3, .055, .829], [.115, .163, .043]).orb(0xfff7db, [s * .3 - .03, .115, .867], [.043, .049, .015]);
const eyeMesh = eyes.end();
const goldRing = new Craft().ring(brass, [0, 0, 0], [1, 1, .54]).end();
const letterTiles = new Map<string, BufferGeometry>();
function letterMesh(ch: string) {
  let g = letterTiles.get(ch);
  if (!g) {
    const b = new Craft();
    b.box(ink, [.035, -.07, -.065], [1.98, 2.49, .33]).box(teal, [0, 0, 0], [1.94, 2.45, .3]).box(cream, [0, 0, .16], [1.72, 2.23, .035]);
    b.text(ch, ink, 0, 0, .2, .235);
    for (const x of [-.77, .77]) for (const y of [-1.02, 1.02]) b.orb(brass, [x, y, .205], [.065, .065, .024]);
    g = b.end();
    letterTiles.set(ch, g);
  }
  return new Mesh(g, enamel);
}
export function createEnemyMesh(kind: string, letter?: string) {
  const group = new Group();
  const materialParts: Mesh[] = [];
  const movers: Array<(phase: number, stage: number, reform: number) => void> = [];
  const clip = new Mesh(goldRing, enamel);
  clip.visible = false;
  clip.position.z = 1.06;
  group.add(clip);
  group.userData.lock = clip;
  if (kind === 'letter') {
    group.add(letterMesh(letter ?? 'A'));
    clip.scale.set(1.28, 1.55, 1);
    clip.position.z = .25;
    return group;
  }
  group.add(new Mesh(body, enamel), new Mesh(eyeMesh, enamel));
  const part = (s: Supply, c: number, p: XYZ, k: XYZ, r: XYZ = [0, 0, 0]) => {
    const m = item(s, c);
    m.position.set(...p);
    m.rotation.set(...r);
    m.scale.set(...k);
    materialParts.push(m);
    group.add(m);
    return m;
  };
  const coat = kind === 'bobbin' ? teal : kind === 'pegwing' ? red : amber;
  if (kind === 'buttonbug' || kind === 'bobbin') {
    const wheel = kind === 'bobbin' ? 'spool' : 'button';
    for (const side of [-1, 1]) {
      const m = part(wheel, side < 0 ? coat : mint, [side * .94, -.14, .02], [.88, .83, .88], [0, 0, side * -1.12]);
      movers.push(t => {
        m.rotation.x = t * .65 * side;
        m.rotation.z = side * (-1.12 + .22 * Math.sin(t));
      });
      for (const z of [-.4, .35]) {
        const foot = part(kind === 'bobbin' ? 'eraser' : 'pin', side < 0 ? red : teal, [side * .89, -.57, z], [.52, .56, .52], [0, 0, -side * .91]);
        movers.push(t => { foot.rotation.z = side * (-.91 + .36 * Math.sin(t * 2 + z * 4)); });
      }
    }
    part('bead', red, [0, .81, -.16], [.48, .45, .48]);
  } else if (kind === 'pinwheel') {
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const p = part(i % 2 ? 'clip' : 'pin', i % 2 ? brass : red, [0, 0, -.16], [.69, .8, .69]);
      movers.push(t => {
        const ang = a + t * .72;
        p.position.set(Math.sin(ang) * 1.12, Math.cos(ang) * 1.12, -.18);
        p.rotation.set(i % 2 ? 1.57 : 0, 0, -ang);
      });
    }
  } else if (kind === 'caliper') {
    for (const side of [-1, 1]) {
      const leg = part(side < 0 ? 'pencil' : 'ruler', teal, [side * .86, -.55, -.05], [.84, .93, .86], [0, 0, side * .48]);
      movers.push(t => {
        leg.rotation.z = side * (.48 + .22 * Math.sin(t * 1.22 + side));
        leg.position.y = -.49 + .23 * Math.sin(t * 1.22 + side);
      });
    }
    part('button', red, [0, .67, -.05], [.8, .8, .8], [.35, 0, 0]);
  } else if (kind === 'pegwing') {
    for (const s of [-1, 1]) {
      const wing = part('wing', red, [s * .57, .26, -.2], [1.35, 1.3, 1.35], [.04, s < 0 ? Math.PI : 0, 0]);
      movers.push(t => { wing.rotation.z = s * (.15 + .62 * Math.sin(t * 1.75)); });
    }
    const beak = part('peg', amber, [0, -.3, .82], [.74, .8, .8], [0, 1.57, .1]);
    movers.push(t => { beak.rotation.x = .2 * Math.sin(t * 2); });
  } else if (kind === 'potbelly') {
    part('pot', red, [0, -.36, -.28], [1.15, 1.25, 1.1]);
    for (const s of [-1, 1]) {
      const fist = part('block', s < 0 ? teal : amber, [s * 1.08, -.43, .07], [.64, .64, .64]);
      movers.push(t => {
        fist.rotation.z = s * .32 * Math.sin(t);
        fist.position.y = -.34 + .38 * Math.cos(t);
      });
    }
  } else if (kind === 'spill') {
    for (let i = 0; i < 9; i++) {
      const angle = i * 2 * Math.PI / 9;
      const types: Supply[] = ['ruler', 'jar', 'wing', 'block', 'pencil', 'spool', 'ruler', 'pot', 'peg'];
      const m = part(types[i], paints[i % 5], [0, 0, 0], [.85, .85, .85]);
      movers.push((t, stage, reform) => {
        const a = angle + t * (.095 + stage * .035);
        const radius = 1.58 + (1 - reform) * 2.4 + .15 * Math.cos(a * 3);
        m.position.set(radius * Math.cos(a), radius * .7 * Math.sin(a), -.4 + .5 * Math.sin(2 * a));
        m.rotation.set(.22 * Math.cos(a), a * .65, a - 1.57);
        m.scale.setScalar(.76 + .16 * stage);
      });
    }
    // Strands stretch between the shell and its travelling puddle. Once a
    // shell breaks, a different set of stolen objects winds onto the arms.
    const dripGeometry = new Craft().orb(ink, [0, 0, 0], [1, 1, 1]).end();
    for (let i = 0; i < 5; i++) {
      const a = i * 1.257;
      const strand = new Mesh(dripGeometry, enamel);
      group.add(strand);
      movers.push(t => {
        strand.position.set(Math.cos(a + t * .042) * .85, -.91, Math.sin(a) * .34);
        strand.scale.set(.19 + .06 * Math.sin(t * .4 + i), .69, .23);
        strand.rotation.z = .45 * Math.cos(a + t * .042);
      });
    }
    const puddle = new Mesh(dripGeometry, enamel);
    puddle.scale.set(2.2, .16, 1.14);
    puddle.position.y = -1.47;
    group.add(puddle);
    let worn = 0;
    const layers: Supply[][] = [['ruler', 'jar', 'wing', 'block', 'pencil', 'spool', 'ruler', 'pot', 'peg'], ['spool', 'pencil', 'ruler', 'button', 'eraser', 'block', 'peg', 'jar', 'pin'], ['jar', 'wing', 'ruler', 'pot', 'peg', 'ruler', 'block', 'wing', 'pencil']];
    movers.push((_t, stage) => {
      if (stage === worn) return;
      worn = stage;
      for (let i = 0; i < 9; i++)materialParts[i].geometry = supply(layers[stage][i], paints[(i + stage * 2) % 5]);
    });
    const crown = part('button', brass, [0, 1.02, -.02], [.83, .85, .83], [.45, 0, 0]);
    movers.push(t => { crown.rotation.z = .22 * Math.sin(t); });
  }
  group.userData.parts = materialParts;
  group.userData.pose = (t: number, stage: number, reform: number, open: boolean) => {
    for (const pose of movers) pose(t, stage, reform);
    const eyesObj = group.children[2];
    eyesObj.scale.y = open ? 1 : .32;
    clip.rotation.z = t * .12;
  };
  return group;
}
export function setEnemyLocked(m: Object3D, locked: boolean, n = 1) {
  const clip = m.userData.lock as Mesh;
  clip.visible = locked;
  clip.scale.setScalar(m.userData.raildEnemyLetter ? 1.44 : 1.02 + .055 * n);
}
export function setEnemyDenied(m: Object3D) {
  m.userData.deny = .38;
  const clip = m.userData.lock as Mesh;
  clip.visible = true;
  clip.material = rejectMat;
}
const rejectMat = new MeshBasicMaterial({ color: 0xff4a37 });
export function recoverDenied(mesh: Object3D, dt: number) {
  if (mesh.userData.deny > 0) {
    mesh.userData.deny -= dt;
    const clip = mesh.userData.lock as Mesh;
    clip.scale.setScalar(1.3 + .12 * Math.sin(mesh.userData.deny * 50));
    if (mesh.userData.deny <= 0) {
      clip.material = enamel;
      clip.visible = false;
    }
  }
}
const shot = new Craft().orb(0xffef9a, [0, 0, 0], [.115, .115, .3]).ring(teal, [0, 0, .05], [.16, .16, .22]).end();
export function createProjectileMesh() { return new Mesh(shot, enamel); }
const sightShape = new Craft();
for (let i = 0; i < 4; i++) {
  const a = i * Math.PI / 2;
  const x = Math.cos(a), y = Math.sin(a);
  sightShape.box(ink, [x * 1.24, y * 1.24, 0], [.55, .16, .06], [0, 0, a]).box(cream, [x * 1.24, y * 1.24, .045], [.45, .072, .02], [0, 0, a]);
}
sightShape.orb(cream, [0, 0, 0], [.055, .055, .025]);
const sight = sightShape.end(), chargeMat = new MeshBasicMaterial({ color: 0xffbb46 }), chargeGeo = new RingGeometry(.95, 1.03, 40);
export function createReticle() {
  const root = new Group();
  root.add(new Mesh(sight, new MeshBasicMaterial({ vertexColors: true })), new Mesh(chargeGeo, chargeMat));
  return root;
}
export function setReticleActive(m: Object3D, active: boolean, n: number) {
  m.children[1].visible = active;
  m.children[1].scale.setScalar(1.17 - .055 * n);
  m.children[0].rotation.z = n * Math.PI / 12;
}
