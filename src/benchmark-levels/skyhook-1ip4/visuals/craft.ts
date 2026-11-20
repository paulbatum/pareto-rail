import { Group, MathUtils } from 'three';
import { hardwareBatch } from './geometry';
import type { Hardware } from './palette';

export function createKite(h: Hardware) {
  const b = hardwareBatch();
  b.plate(h.frame, [[-3.6, -.25], [-2.7, .63], [-1.32, .8], [0, .10], [1.32, .8], [2.7, .63], [3.6, -.25], [1.35, -.07], [0, -.80], [-1.35, -.07]], .21);
  for (const s of [-1, 1]) {
    b.plate(h.ceramic, [[s * .26, -.26], [s * 1.34, .70], [s * 2.60, .53], [s * 3.27, -.16], [s * 1.28, .04]], .15, [0, 0, .14], [.21 * s, .24 * s, 0]);
    b.plate(h.orange, [[s * 2.12, .55], [s * 2.58, .50], [s * 3.15, -.13], [s * 2.62, -.07]], .032, [0, 0, .28]);
    b.box(h.steel, [.18, .14, .86], [s * 1.64, .23, .04], [0, s * .24, 0]);
    b.round(h.iceLamp, .085, .045, [s * 1.64, .23, .52], undefined, 6);
  }
  b.plate(h.shaded, [[-.37, -.41], [-.29, .36], [0, .69], [.29, .36], [.37, -.41], [0, -.8]], .78, [0, 0, .08]);
  b.round(h.orange, .3, .29, [0, -.05, .57], undefined, 8);
  b.round(h.lamp, .11, .055, [0, -.05, .74], undefined, 8);
  return b.finish('Wind kite');
}

export function createCutter(h: Hardware) {
  const b = hardwareBatch();
  b.plate(h.frame, [[-1.12, 1.52], [-.52, 2.34], [.52, 2.34], [1.12, 1.52], [1.06, -.67], [.47, -1.29], [-.47, -1.29], [-1.06, -.67]], 1.46);
  b.plate(h.shell, [[-.92, 1.4], [-.40, 2.1], [.40, 2.1], [.92, 1.4], [.90, -.04], [-.90, -.04]], .21, [0, 0, .82]);
  b.box(h.orange, [1.88, .31, .30], [0, .31, .85]);
  for (const s of [-1, 1]) {
    b.plate(h.darkOrange, [[s * .8, -.14], [s * 1.85, .36], [s * 1.88, -.97], [s * 1.31, -2.17], [s * .60, -2.43], [s * 1.08, -1.27]], .7);
    b.plate(h.orange, [[s * 1.17, -.42], [s * 1.72, -.16], [s * 1.72, -.97], [s * 1.25, -1.94], [s * .82, -2.1], [s * 1.27, -1.12]], .25, [0, 0, .38]);
    b.box(h.rubber, [.24, .72, .35], [s * .54, .72, .94]);
    b.box(h.iceLamp, [.10, .38, .035], [s * .54, .71, 1.14]);
  }
  b.round(h.steel, .49, .43, [0, -.55, .79], undefined, 8);
  b.round(h.redLamp, .23, .06, [0, -.55, 1.05], undefined, 8);
  b.label(h.blackInk, 'C', .105, [0, 1.25, .95]);
  return b.finish('Panel cutter');
}

export function createSentry(h: Hardware) {
  const b = hardwareBatch();
  for (let i = 0; i < 3; i += 1) {
    const angle = i * Math.PI * 2 / 3;
    const x = Math.sin(angle);
    const y = Math.cos(angle);
    b.box(h.frame, [.54, 2.56, .52], [x * 1.5, y * 1.5, -.23], [0, 0, -angle]);
    b.plate(h.shell, [[-.62, -.55], [-.72, .58], [-.38, 1.05], [.38, 1.05], [.72, .58], [.62, -.55]], .57, [x * 2.28, y * 2.28, .09], [0, 0, -angle]);
    b.box(h.orange, [.91, .20, .14], [x * 2.89, y * 2.89, .43], [0, 0, -angle]);
    b.box(h.solar, [.74, .46, .13], [x * 2.33, y * 2.33, .43], [0, 0, -angle]);
    b.round(h.steel, .17, .22, [x * 3.38, y * 3.38, -.06], [0, 0, -angle], 6);
  }
  b.round(h.frame, 1.18, 1.05, [0, 0, 0], undefined, 9);
  b.round(h.steel, .81, .32, [0, 0, .65], undefined, 9);
  b.round(h.rubber, .60, .18, [0, 0, .83], undefined, 12);
  b.round(h.lamp, .34, .093, [0, 0, .9], undefined, 8);
  return b.finish('Reaction wheel sentry');
}

export function createTug(h: Hardware) {
  const b = hardwareBatch();
  b.box(h.frame, [5.0, 1.49, 1.38], [0, 0, -.19]);
  b.plate(h.ceramic, [[-1.19, -.68], [-.99, .83], [-.36, 1.16], [.36, 1.16], [.99, .83], [1.19, -.68]], 1.56);
  b.plate(h.blackInk, [[-.78, .17], [-.64, .65], [.64, .65], [.78, .17]], .15, [0, 0, .84]);
  b.box(h.orange, [1.55, .22, .16], [0, -.35, .8]);
  for (const s of [-1, 1]) {
    b.round(h.steel, .86, 2.13, [s * 2.13, 0, -.16], undefined, 8);
    b.round(h.frame, .73, .43, [s * 2.13, 0, .97], undefined, 8);
    b.round(h.iceLamp, .39, .112, [s * 2.13, 0, 1.22], undefined, 8);
    b.box(h.shell, [.47, .53, 1.49], [s * 2.64, .6, -.19], [0, 0, s * -.27]);
    b.box(h.orange, [.43, .34, .26], [s * 2.64, .57, .65]);
    b.box(h.frame, [.40, .36, .97], [s * 2.92, -.3, -.4]);
  }
  return b.finish('Orbital pusher tug');
}

export function createSlug(h: Hardware) {
  const b = hardwareBatch();
  b.round(h.darkOrange, .36, .86, [0, 0, 0], undefined, 6, .18);
  b.round(h.lamp, .246, .12, [0, 0, .44], undefined, 6);
  b.box(h.orange, [.87, .14, .40]);
  b.box(h.orange, [.14, .87, .40]);
  return b.finish('Sentry slug');
}

export function createGrapnel(h: Hardware) {
  const root = new Group();
  root.name = 'Grapnel tether service crawler';
  const frame = hardwareBatch();
  frame.plate(h.frame, [[-4.9, -2.36], [-4.8, 1.70], [-2.44, 3.24], [2.44, 3.24], [4.8, 1.70], [4.9, -2.36], [2.65, -3.5], [-2.65, -3.5]], 3.7, [0, 0, -1]);
  frame.box(h.rubber, [3.45, 5.1, 5.75], [0, -1.90, -1.6]);
  frame.round(h.darkOrange, 2.53, 2.3, [0, 0, .25], undefined, 12);
  frame.round(h.steel, 1.81, 1.1, [0, 0, 1.50], undefined, 12);
  frame.round(h.rubber, 1.49, .29, [0, 0, 2.12], undefined, 12);
  frame.round(h.redLamp, 1.03, .24, [0, 0, 2.27], undefined, 10);
  frame.round(h.lamp, .51, .17, [0, 0, 2.43], undefined, 8);
  frame.label(h.marking, 'GRAPNEL', .139, [0, 2.58, 1.06]);
  for (const s of [-1, 1]) {
    frame.box(h.shaded, [1.52, .59, 3.36], [s * 3.18, 2.2, -.2]);
    frame.round(h.steel, .88, 4.4, [s * 3.72, -1.6, -.45], undefined, 10);
    frame.round(h.rubber, .62, .40, [s * 3.72, -1.6, 1.8], undefined, 10);
    frame.round(h.lamp, .28, .075, [s * 3.72, -1.6, 2.04], undefined, 8);
    for (let i = 0; i < 5; i += 1) {
      frame.box(h.steel, [.95, .18, 1.53], [s * 4.18, .15 + i * .29, 1.12]);
      frame.box(h.rubber, [.65, .13, .13], [s * 3.95, .15 + i * .29, 1.91]);
    }
    frame.box(h.frame, [.82, 3.14, 1.02], [s * 1.1, -3.55, .15], [0, 0, s * .19]);
    frame.round(h.orange, .55, .55, [s * .65, -4.5, .69], undefined, 9);
  }
  root.add(frame.finish('Drive block and winch'));

  const jaws = [-1, 1].map((s) => {
    const b = hardwareBatch();
    b.plate(h.shell, [[0, -2.63], [0, 1.85], [1.88, 2.45], [3.43, 1.15], [3.37, -1.42], [1.82, -2.97]].map(([x, y]) => [s * x, y]), .64);
    b.plate(h.orange, [[.04, -.67], [.04, .75], [3.39, .73], [3.38, -.34]].map(([x, y]) => [s * x, y]), .16, [0, 0, .40]);
    b.label(h.blackInk, s < 0 ? '07' : 'AX', .139, [s * 1.44, .1, .505]);
    for (let i = 0; i < 4; i += 1) b.box(h.steel, [1.42, .12, .15], [s * 2.10, -1.15 - .24 * i, .4], [0, 0, s * .17]);
    const panel = b.finish('Retracting armor');
    panel.position.set(s * .095, 0, 2.64);
    root.add(panel);
    return panel;
  });
  const legs = [0, 1, 2, 3].flatMap((index) => [-1, 1].map((side) => {
    const arm = hardwareBatch();
    arm.box(h.frame, [3.7, .74, 1.27], [side * 1.55, 0, 0]);
    arm.box(h.steel, [3.16, .24, .36], [side * 1.30, -.44, .36]);
    arm.box(h.shaded, [2.55, .13, .36], [side * 1.31, .45, .28]);
    arm.round(h.darkOrange, .80, 1.28, [side * 3.24, 0, .24], undefined, 8);
    arm.round(h.orange, .50, .22, [side * 3.24, 0, .98], undefined, 8);
    const shoulder = arm.finish('Walking shoulder');
    shoulder.position.set(side * 3.01, 1.89 - (index % 2) * 3.0, -Math.floor(index / 2) * 3.2 - .25);
    root.add(shoulder);
    const wrist = hardwareBatch();
    wrist.plate(h.orange, [[side * -.32, .22], [side * .18, .47], [side * 2.4, -.41], [side * 3.02, -1.55], [side * 2.42, -1.91], [side * 1.8, -.98]], .87);
    wrist.box(h.blackInk, [.68, .25, 1.03], [side * 2.35, -1.20, .10], [0, 0, side * -1]);
    wrist.box(h.steel, [.58, .31, .74], [side * 2.65, -1.62, .25], [0, 0, side * -1.08]);
    const claw = wrist.finish('Walking claw');
    claw.position.x = side * 3.22;
    shoulder.add(claw);
    return { shoulder, claw, index, side };
  }));
  return {
    root,
    update(gait: number, stage: number, exposed: boolean, dt: number) {
      const amount = stage === 2 ? 2.76 : stage === 1 ? 1.70 : exposed ? 1.05 : 0;
      for (const [index, jaw] of jaws.entries()) {
        const sign = index === 0 ? -1 : 1;
        jaw.position.x = MathUtils.damp(jaw.position.x, sign * (.095 + amount), 5, dt);
        jaw.rotation.y = sign * (Math.abs(jaw.position.x) - .095) * -.175;
      }
      for (const { shoulder, claw, index, side } of legs) {
        const cycle = gait + index * Math.PI * .66 + side * .94;
        const stride = Math.sin(cycle);
        shoulder.rotation.z = side * (.20 + (index % 2) * -.55 + stride * .21);
        shoulder.rotation.y = side * (.28 + Math.cos(cycle) * .26);
        claw.rotation.z = side * (-.34 + stride * .34);
        claw.rotation.y = side * .26;
      }
    },
  };
}
