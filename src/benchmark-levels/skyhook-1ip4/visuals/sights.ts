import { BoxGeometry, Group, Mesh, MeshBasicMaterial, type Object3D } from 'three';
import { TOTAL_GRIP } from '../timing';
import { hardwareBatch } from './geometry';
import { AMBER, INK, PAPER, RED, type Hardware } from './palette';

export function createLetter(h: Hardware, letter: string) {
  const b = hardwareBatch();
  b.plate(h.frame, [[-1.03, -.85], [-1.03, .97], [-.72, 1.29], [.75, 1.29], [1.03, 1.01], [1.03, -.96], [.74, -1.25], [-.79, -1.25]], .36);
  b.plate(h.shell, [[-.94, -.86], [-.94, .92], [-.68, 1.19], [.69, 1.19], [.94, .96], [.94, -.92], [.70, -1.15], [-.73, -1.15]], .12, [0, 0, .202]);
  b.box(h.orange, [1.61, .181, .065], [0, -.94, .29]);
  b.box(h.steel, [1.13, .058, .05], [0, .98, .28]);
  b.box(h.frame, [.12, .12, .05], [-.77, .83, .28]);
  b.box(h.frame, [.12, .12, .05], [.77, -.71, .28]);
  b.label(h.blackInk, letter, .210, [0, .045, .274]);
  return b.finish('Enamel command tile');
}

export function createSightKit() {
  const block = new BoxGeometry(1, 1, 1);
  const material = (color: number, alwaysOnTop = false) => new MeshBasicMaterial({
    color, depthTest: !alwaysOnTop, depthWrite: false, fog: false, transparent: true,
  });
  const light = material(PAPER, true);
  const dark = material(INK, true);
  const hot = material(AMBER, true);
  const warning = material(RED, true);
  const idle = material(PAPER, true);
  idle.opacity = .90;

  function tile(group: Group, paint: MeshBasicMaterial, x: number, y: number, w: number, h: number, depth = 0, angle = 0) {
    const mesh = new Mesh(block, paint);
    mesh.position.set(x, y, depth);
    mesh.scale.set(w, h, .021);
    mesh.rotation.z = angle;
    mesh.renderOrder = depth > 0 ? 40 : 39;
    group.add(mesh);
    return mesh;
  }

  function corners(paint: MeshBasicMaterial, size: number, length: number, weight: number, backing = true) {
    const group = new Group();
    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) {
        if (backing) {
          tile(group, dark, x * (size - length / 2), y * size, length + weight, weight * 2.35);
          tile(group, dark, x * size, y * (size - length / 2), weight * 2.35, length + weight);
        }
        tile(group, paint, x * (size - length / 2), y * size, length, weight, .045);
        tile(group, paint, x * size, y * (size - length / 2), weight, length, .045);
      }
    }
    return group;
  }

  return {
    makeTargetSight(letter: boolean, threat: boolean, boss: boolean) {
      const root = new Group();
      const acquire = corners(hot, 1, .37, .060);
      const standby = corners(threat ? warning : idle, 1, .24, .044);
      const denied = corners(warning, 1, .63, .082);
      const center = new Group();
      if (!letter) {
        tile(center, dark, 0, 0, .211, .211, 0, Math.PI / 4);
        tile(center, threat ? warning : idle, 0, 0, .114, .114, .052, Math.PI / 4);
      }
      const count = boss ? TOTAL_GRIP : 2;
      const pips = Array.from({ length: count }, (_, i) => {
        return tile(center, hot, (i - (count - 1) / 2) * .16, -1.17, .116, .045, .052);
      });
      root.add(standby, acquire, denied, center);
      acquire.visible = denied.visible = false;
      return { root, standby, acquire, denied, pips };
    },
    createReticle() {
      const root = new Group();
      const focus = corners(light, .36, .16, .042);
      const charge = corners(hot, .49, .21, .055);
      const pins = new Group();
      for (let i = 0; i < 6; i += 1) {
        const x = (i - 2.5) * .137;
        tile(root, dark, x, -.67, .120, .105);
        tile(pins, hot, x, -.67, .082, .056, .045);
      }
      tile(root, dark, 0, 0, .125, .125, 0, Math.PI / 4);
      tile(root, light, 0, 0, .063, .063, .045, Math.PI / 4);
      root.add(focus, charge, pins);
      root.userData = { focus, charge, pins };
      return root;
    },
    setReticleActive(root: Object3D, active: boolean, count: number) {
      const { focus, charge, pins } = root.userData as { focus: Group; charge: Group; pins: Group };
      focus.visible = !active;
      charge.visible = active;
      charge.scale.setScalar(1 - count * .049);
      charge.rotation.z = count * .055;
      pins.children.forEach((pip, i) => { pip.visible = i < count; });
    },
    dispose() {
      block.dispose();
      for (const paint of [light, dark, hot, warning, idle]) paint.dispose();
    },
  };
}
