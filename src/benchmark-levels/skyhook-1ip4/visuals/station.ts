import { Group, MathUtils } from 'three';
import { RAIL_LENGTH, TETHER_X, TETHER_Y } from '../timing';
import { hardwareBatch } from './geometry';
import type { Hardware } from './palette';

export function createClimber(h: Hardware) {
  const b = hardwareBatch();
  b.box(h.frame, [8.5, .80, 7.08], [.31, -3.20, -4.8]);
  b.box(h.shaded, [7.95, .19, 5.9], [.31, -2.76, -4.86]);
  b.box(h.shell, [5.3, .26, 2.48], [.05, -2.55, -6.31], [.12, 0, 0]);
  b.box(h.rubber, [3.83, .13, 1.72], [.05, -2.35, -5.68], [.26, 0, 0]);
  b.box(h.steel, [3.59, .055, 1.41], [.05, -2.26, -5.69], [.26, 0, 0]);
  b.box(h.orange, [3.4, .10, .26], [.05, -2.4, -7.38]);
  b.box(h.shaded, [3.24, .34, .64], [.05, -2.48, -7.96], [-.19, 0, 0]);
  b.box(h.blackInk, [2.38, .46, .09], [.05, -2.28, -8.13], [-.21, 0, 0]);
  b.label(h.marking, 'SKYHOOK', .050, [.05, -2.25, -8.055]);
  b.box(h.lamp, [.12, .05, .05], [1.39, -2.28, -8.12]);
  b.box(h.lamp, [.12, .05, .05], [-1.29, -2.28, -8.12]);
  for (const s of [-1, 1]) {
    b.box(h.ceramic, [1.78, .51, 5.31], [s * 3.18, -2.67, -5.27], [.045, 0, 0]);
    b.box(h.frame, [1.14, .60, 2.1], [s * 3.16, -1.96, -5.42], [.12, 0, 0]);
    b.box(h.steel, [.71, .28, 2.4], [s * 3.16, -1.69, -5.06], [.16, 0, 0]);
    b.box(h.frame, [.48, .43, 3.0], [s * 3.16, -1.67, -5.88], [.22, 0, 0]);
    b.round(h.steel, .19, 1.18, [s * 3.16, -1.55, -7.49]);
    b.round(h.rubber, .18, .31, [s * 3.16, -1.55, -8.02]);
    b.box(h.orange, [.94, .21, .91], [s * 3.23, -2.36, -7.22]);
    b.box(h.lamp, [.30, .07, .104], [s * 3.14, -2.17, -6.24]);
    for (let i = 0; i < 5; i += 1) b.box(h.rubber, [.73, .07, .092], [s * 2.57, -2.24, -5.03 + i * .18]);
  }
  b.box(h.frame, [1.32, .85, 2.40], [TETHER_X, TETHER_Y + .25, -7.18]);
  return b.finish('Climber service deck');
}

export function createTether(h: Hardware, anchorOffsets: readonly number[]) {
  const root = new Group();
  const b = hardwareBatch();
  const length = RAIL_LENGTH + 36;
  for (const offset of [-.53, .53]) {
    b.box(h.steel, [.135, .28, length], [TETHER_X + offset, TETHER_Y, -length / 2 + 9]);
    b.box(h.shaded, [.045, .08, length], [TETHER_X + offset - .038, TETHER_Y + .16, -length / 2 + 9]);
  }
  b.box(h.frame, [.56, .11, length], [TETHER_X, TETHER_Y - .09, -length / 2 + 9]);
  root.add(b.finish('Tether rails'));
  const shoe = hardwareBatch();
  shoe.box(h.frame, [1.8, .43, .58]);
  shoe.box(h.shaded, [1.3, .16, .73], [0, .25, 0]);
  shoe.box(h.orange, [.62, .06, .81], [0, .349, 0]);
  shoe.box(h.rubber, [.71, .10, .14], [0, .17, .46]);
  const block = shoe.finish('Tether splice');
  const splices = Array.from({ length: 22 }, () => {
    const instance = block.clone();
    instance.position.set(TETHER_X, TETHER_Y, 0);
    root.add(instance);
    return instance;
  });

  const collar = hardwareBatch();
  for (const s of [-1, 1]) {
    collar.box(h.frame, [.72, 11.55, 2.13], [s * 10.95, -.8, 0], [0, 0, s * -.045]);
    collar.box(h.shell, [.67, 9.35, .19], [s * 10.95, -.77, 1.14], [0, 0, s * -.045]);
    collar.box(h.orange, [.72, 1.18, .20], [s * 10.82, 2.60, 1.24], [0, 0, s * -.045]);
    collar.box(h.orange, [.72, .94, .20], [s * 11.10, -3.93, 1.24], [0, 0, s * -.045]);
    collar.box(h.steel, [2.10, .43, 1.64], [s * 9.6, 5.53, 0], [0, 0, s * .55]);
    collar.box(h.iceLamp, [.40, .085, .06], [s * 10.87, 1.57, 1.26]);
  }
  collar.box(h.steel, [20.9, .36, 1.84], [0, 6.32, 0]);
  collar.box(h.shaded, [20.9, .28, 1.84], [0, -6.17, 0]);
  collar.box(h.frame, [3.35, 2.02, 3.25], [TETHER_X, -4.98, 0]);
  collar.label(h.blackInk, 'LIFT', .17, [0, 6.36, .99]);
  const collarTemplate = collar.finish('Atmospheric anchor collar');
  for (const z of anchorOffsets) {
    const frame = collarTemplate.clone();
    frame.position.z = z;
    root.add(frame);
  }
  return {
    root,
    update(z: number) {
      const next = Math.floor(z / 9) * 9 + 9;
      splices.forEach((splice, index) => {
        splice.position.z = next - index * 9;
        splice.visible = splice.position.z > -RAIL_LENGTH - 14;
      });
    },
  };
}

export function createDock(h: Hardware, entranceZ: number) {
  const root = new Group();
  root.name = 'Skyhook upper terminal';
  root.position.set(0, -.52, entranceZ);
  const station = hardwareBatch();
  // Set the berth wall beyond the runner's command tiles, including REPLAY.
  const end = -RAIL_LENGTH - 29 - root.position.z;
  const sides = 12;
  const inner = 10.05;
  for (let i = 0; i < sides; i += 1) {
    const angle = i / sides * Math.PI * 2;
    const x = Math.sin(angle);
    const y = Math.cos(angle);
    const a = -angle;
    station.box(h.frame, [6.5, 3.29, 15.0], [x * 12.12, y * 12.12, -4.65], [0, 0, a]);
    station.box(h.shell, [6.42, 2.95, 1.42], [x * 12.14, y * 12.14, 3.04], [0, 0, a]);
    station.box(h.orange, [5.85, .54, .29], [x * 11.35, y * 11.35, 3.81], [0, 0, a]);
    station.box(h.steel, [5.42, .77, 2.46], [x * 10.07, y * 10.07, 1.95], [0, 0, a]);
    station.box(h.lamp, [4.13, .115, .086], [x * 9.75, y * 9.75, 3.38], [0, 0, a]);
    for (let j = 0; j < 4; j += 1) {
      const across = (j - 1.5) * 1.22;
      station.box(h.rubber, [.92, .67, .15], [x * 12.69 + y * across, y * 12.69 - x * across, 3.81], [0, 0, a]);
    }

    const length = -end + 3;
    station.box(h.shaded, [5.52, .63, length], [x * 10.46, y * 10.46, -length / 2 + 1.2], [0, 0, a]);
    station.box(h.frame, [1.25, .30, length], [x * 10.13, y * 10.13, -length / 2 + 1], [0, 0, a]);
    for (let j = 0; j < Math.ceil(length / 7.6); j += 1) {
      const z = -4 - j * 7.6;
      station.box(h.rubber, [5.55, .49, 1.43], [x * inner, y * inner, z], [0, 0, a]);
      station.box(h.shell, [4.80, .35, .19], [x * 9.74, y * 9.74, z + .53], [0, 0, a]);
      if (i % 2 === 0) station.box(h.iceLamp, [.13, .09, 3.2], [x * 9.9, y * 9.9, z - 3.6], [0, 0, a]);
    }
    station.box(h.shell, [6.14, 2.06, 5.85], [x * 11.3, y * 11.3, -20.3], [0, 0, a]);
    station.box(h.orange, [5.92, .44, .21], [x * 11.30, y * 11.30, -17.23], [0, 0, a]);
  }
  for (const s of [-1, 1]) {
    station.box(h.shaded, [31, 2.1, 5], [s * 21.3, .93, -12]);
    station.box(h.frame, [2.6, 16.4, 5.85], [s * 37.3, .94, -11.2]);
    station.box(h.shell, [3.35, 2.10, 6.77], [s * 37.3, .95, -11.2]);
    for (const direction of [-1, 1]) {
      const center = .94 + direction * 11.7;
      station.box(h.frame, [17.4, 18.45, .83], [s * 46.5, center, -11.15], [0, s * .18, 0]);
      for (let column = 0; column < 6; column += 1) {
        for (let row = 0; row < 9; row += 1) {
          const x = s * (39.3 + column * 2.72);
          station.box((column + row) % 4 === 0 ? h.solarCell : h.solar, [2.59, 1.89, .27],
            [x, center + (row - 4) * 2.01, -10.62 - column * .52], [0, s * .18, 0]);
        }
      }
    }
    station.round(h.shell, 2.2, 11.2, [s * 16.7, 8.6, -12.9]);
    station.round(h.orange, 1.6, .61, [s * 16.7, 8.6, -6.8]);
    station.round(h.frame, .79, .16, [s * 16.7, 8.6, -6.42]);
  }
  station.box(h.frame, [13.8, 2.34, 3.55], [0, 12.46, 3.1]);
  station.label(h.marking, 'SKYHOOK', .277, [0, 12.67, 4.91]);

  station.box(h.frame, [21, 21, 2.6], [0, 0, end]);
  station.box(h.shell, [14.5, 13.2, .40], [0, 0, end + 1.35]);
  station.box(h.shaded, [13.4, 12.2, .47], [0, 0, end + 1.65]);
  station.box(h.frame, [9.65, 3.12, .35], [0, 4.74, end + 1.94]);
  station.box(h.orange, [9.5, .33, .15], [0, 2.94, end + 2.06]);
  station.label(h.marking, 'BAY 07', .22, [0, 4.64, end + 2.15]);
  for (const s of [-1, 1]) {
    station.box(h.iceLamp, [.27, 6.34, .12], [s * 5.49, 0, end + 1.9]);
    station.box(h.lamp, [.48, .18, .1], [s * 3.9, 2.54, end + 1.9]);
  }
  root.add(station.finish('Terminal frame, service tunnel, radiator wings'));

  const door = hardwareBatch();
  door.plate(h.frame, [[0, 9.79], [4.63, 8.38], [5.30, 3.10], [4.10, -2.18], [0, -1.40]], .90);
  door.plate(h.ceramic, [[.39, 9.25], [4.22, 7.98], [4.86, 3.18], [3.77, -1.59], [.39, -1.04]], .15, [0, 0, .47]);
  door.plate(h.orange, [[.47, 1.70], [4.61, 3.99], [4.47, 2.26], [.47, .35]], .12, [0, 0, .57]);
  for (let i = 0; i < 4; i += 1) door.box(h.rubber, [.79, .28, .08], [1.4 + i * .74, 4.0 + i * .39, .57], [0, 0, .51]);
  door.box(h.redLamp, [.45, .15, .095], [1.06, 3.12, .61]);
  const blade = door.finish('Terminal iris blade');
  const blades = Array.from({ length: 6 }, (_, i) => {
    const group = new Group();
    group.rotation.z = i * Math.PI / 3;
    const panel = blade.clone();
    panel.position.z = 1.32 + i * .057;
    group.add(panel);
    root.add(group);
    return panel;
  });
  return {
    root,
    open(amount: number) {
      const open = MathUtils.clamp(amount, 0, 1);
      for (const panel of blades) {
        panel.position.y = open * 9.4;
        panel.rotation.z = -.17 * open;
      }
    },
  };
}
