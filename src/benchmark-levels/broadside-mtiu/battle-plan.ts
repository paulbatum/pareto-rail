export const FLAGSHIP_Z = -2837;

export const defenseMounts = [
  { x: -49, y: -25, z: -1672 }, { x: -28, y: -22, z: -1742 },
  { x: -62, y: -22, z: -1829 }, { x: -35, y: -25, z: -1886 },
] as const;

export const shieldMounts = [
  { x: 54, y: 27, z: -2560 }, { x: 59, y: -6, z: -2660 },
  { x: 67, y: 19, z: -2772 },
] as const;

export const coreMounts = [
  { x: -5, y: 5, z: -2956 }, { x: 7, y: 0, z: -2893 }, { x: -4, y: 4, z: -2795 },
] as const;

export type ShipMark = {
  side: 'allied' | 'hostile';
  x: number; y: number; z: number;
  length: number; width: number; height: number; yaw: number; roll: number;
  role?: 'launch' | 'broadside' | 'keel' | 'flagship' | 'carrier';
};

export const ships: ShipMark[] = [
  { side: 'allied', x: 0, y: -13, z: 34, length: 335, width: 78, height: 37, yaw: 0, roll: 0, role: 'launch' },
  { side: 'allied', x: 151, y: 29, z: -977, length: 714, width: 79, height: 64, yaw: -0.022, roll: -0.17, role: 'broadside' },
  { side: 'hostile', x: -48, y: 9, z: -1755, length: 475, width: 89, height: 56, yaw: Math.PI, roll: 0.05, role: 'keel' },
  { side: 'hostile', x: 0, y: 0, z: FLAGSHIP_Z, length: 649, width: 142, height: 54, yaw: Math.PI, roll: 0, role: 'flagship' },
  { side: 'hostile', x: -122, y: 83, z: -480, length: 334, width: 51, height: 36, yaw: 2.74, roll: -0.32, role: 'carrier' },
  { side: 'allied', x: 158, y: 67, z: -309, length: 367, width: 54, height: 40, yaw: -0.25, roll: 0.21 },
  { side: 'hostile', x: 240, y: -113, z: -742, length: 457, width: 55, height: 34, yaw: 2.21, roll: -0.3 },
  { side: 'hostile', x: -160, y: -23, z: -872, length: 380, width: 56, height: 47, yaw: 3.05, roll: 0.19 },
  { side: 'allied', x: -206, y: -110, z: -1120, length: 488, width: 64, height: 46, yaw: 0.24, roll: 0.3 },
  { side: 'hostile', x: -245, y: 133, z: -1260, length: 586, width: 92, height: 55, yaw: 2.35, roll: 0.26 },
  { side: 'allied', x: 229, y: -95, z: -1366, length: 449, width: 81, height: 36, yaw: -0.32, roll: 0.23 },
  { side: 'hostile', x: 191, y: 120, z: -1582, length: 466, width: 77, height: 60, yaw: 3.40, roll: -0.64 },
  { side: 'allied', x: -178, y: 102, z: -1517, length: 417, width: 67, height: 45, yaw: 0.39, roll: 0.15 },
  { side: 'allied', x: 198, y: 3, z: -1970, length: 553, width: 69, height: 43, yaw: 0.62, roll: -0.24 },
  { side: 'hostile', x: 257, y: -97, z: -1968, length: 510, width: 66, height: 47, yaw: 3.93, roll: -0.36 },
  { side: 'hostile', x: -192, y: 37, z: -2260, length: 485, width: 96, height: 65, yaw: 2.88, roll: 0.22, role: 'carrier' },
  { side: 'allied', x: -226, y: -113, z: -2086, length: 460, width: 58, height: 58, yaw: -0.30, roll: -0.26 },
  { side: 'hostile', x: 241, y: 121, z: -2505, length: 560, width: 77, height: 56, yaw: 3.15, roll: 0.16 },
  { side: 'allied', x: -351, y: 69, z: -602, length: 480, width: 55, height: 37, yaw: 0.53, roll: -0.34 },
  { side: 'hostile', x: -334, y: -110, z: -1633, length: 650, width: 90, height: 40, yaw: 3.63, roll: -0.22 },
  { side: 'hostile', x: -257, y: -112, z: -2674, length: 514, width: 71, height: 46, yaw: 2.81, roll: -0.2 },
];
