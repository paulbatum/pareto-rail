import { Color, MeshBasicMaterial, MeshStandardMaterial } from 'three';

export const INK = 0x17232b;
export const PAPER = 0xf0eee1;
export const ORANGE = 0xc65f2d;
export const AMBER = 0xffcb86;
export const RED = 0xe75536;

export function createHardwarePalette() {
  const enamel = (color: number, metalness = .26, roughness = .57) => new MeshStandardMaterial({ color, metalness, roughness, flatShading: true });
  return {
    shell: enamel(0xdedfd5),
    ceramic: enamel(0xf6eee0, .08, .72),
    shaded: enamel(0x84929a),
    frame: enamel(0x25323b, .48),
    rubber: enamel(0x111921, .1),
    steel: enamel(0x778693, .57, .42),
    orange: enamel(ORANGE, .16),
    darkOrange: enamel(0x703c29, .32),
    solar: enamel(0x28425b, .37, .46),
    solarCell: enamel(0x3d566a, .40, .48),
    blackInk: new MeshBasicMaterial({ color: INK }),
    marking: new MeshBasicMaterial({ color: PAPER }),
    lamp: new MeshBasicMaterial({ color: new Color(1.38, .80, .42) }),
    redLamp: new MeshBasicMaterial({ color: new Color(1.22, .24, .095) }),
    iceLamp: new MeshBasicMaterial({ color: new Color(.74, 1.02, 1.13) }),
  };
}

export type Hardware = ReturnType<typeof createHardwarePalette>;
