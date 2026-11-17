import { CatmullRomCurve3, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { duration, markers } from './timing';

// One control point per bar. The curve controls both the flight line and its speed.
const waypoints = [
  [0, 7, 66], [1, 10, -18], [10, 24, -146], [-31, 43, -264],
  [5, 6, -388], [66, -34, -512], [92, -12, -652], [92, -11, -808],
  [93, -9, -987], [87, -4, -1174], [53, 24, -1334], [-10, -12, -1478],
  [-42, -31, -1622], [-51, -34, -1780], [-42, -29, -1932], [-15, -9, -2078],
  [6, 6, -2163], [54, 33, -2253], [84, 42, -2370], [81, 28, -2481],
  [77, 9, -2593], [83, 6, -2704], [96, 7, -2814], [101, 8, -2984],
  [105, 17, -3189], [1, 9, -3221], [0, 3, -3057], [0, 3, -2900],
  [0, 4, -2770], [-88, 108, -2580], [-385, 326, -3080],
  // The extra point gives the runner a view down the engagement at REPLAY.
  [63, -23, -2077],
];

export const rail = new CatmullRomCurve3(waypoints.map(([x, y, z]) => new Vector3(x, y, z)), false, 'catmullrom');
rail.arcLengthDivisions = 2400;
const distances = rail.getLengths();
const segments = distances.length - 1;
export const railProgress = (time: number) => {
  const index = MathUtils.clamp(time, 0, duration) / (duration + 2) * segments;
  return MathUtils.lerp(distances[Math.floor(index)], distances[Math.ceil(index)], index % 1) / distances[segments];
};

const ahead = new Vector3();
const authored = new PerspectiveCamera();
const deckPreview = new Vector3(1, 7.6, 67);
const wideFocus = new Vector3(13, -18, -1760);
const trenchFocus = new Vector3(0, 2, -2680);
const edgeLook = new Quaternion();
const original = new PerspectiveCamera();

export function updateFlightCamera(camera: PerspectiveCamera, time: number, progress: number, baseFov: number, orientation: Quaternion) {
  original.position.copy(camera.position);
  rail.getPointAt(Math.min(1, progress + 0.025), ahead);
  original.lookAt(ahead);
  edgeLook.copy(original.quaternion).invert().multiply(camera.quaternion);
  const pitch = MathUtils.smoothstep(time, 0.2, 1.75);
  camera.position.lerp(rail.getPointAt(railProgress(time)), pitch);
  // Keep the nose stable through the attack runs, then lead the reversal.
  rail.getPointAt(railProgress(Math.min(time + 0.64, duration)), ahead);
  const watchKeel = MathUtils.smoothstep(time, 22, 23.5) * (1 - MathUtils.smoothstep(time, 27, 29));
  const watchFlagship = MathUtils.smoothstep(time, 35.8, 37) * (1 - MathUtils.smoothstep(time, 43, 44.5));
  ahead.x -= watchFlagship * 7;
  ahead.y += watchKeel * 4;
  const roll = (Math.sin((time - 4) * 1.61) * 0.25 + Math.sin(time * 0.89) * 0.12)
    * MathUtils.smoothstep(time, 2.7, 4) * (1 - MathUtils.smoothstep(time, 10, 13))
    + Math.sin((time - 18.5) * 0.87) * 0.30 * MathUtils.smoothstep(time, 18.5, 20.5)
    * (1 - MathUtils.smoothstep(time, 25, 28))
    + Math.sin((time - 45) * 0.84) * 0.42 * MathUtils.smoothstep(time, 44, 46)
    * (1 - MathUtils.smoothstep(time, 50.2, 52));
  if (time >= 49.7 && time < 52.8) {
    ahead.lerp(trenchFocus, MathUtils.smoothstep(time, 49.7, 50.7) * (1 - MathUtils.smoothstep(time, 52, 52.8)));
  }
  const wide = MathUtils.smoothstep(time, markers.withdrawal - 0.15, markers.withdrawal + 1.8);
  ahead.lerp(wideFocus, wide);
  const settle = MathUtils.smoothstep(time, 59.15, duration);
  if (settle > 0) ahead.lerp(rail.getPointAt(Math.min(1, progress + 0.025)), settle);
  authored.position.copy(camera.position);
  authored.lookAt(ahead);
  authored.rotateZ(roll);
  // Preserve the shared pointer-edge look around the authored flight orientation.
  orientation.copy(authored.quaternion);
  if (time < 1) {
    orientation.copy(camera.quaternion).slerp(authored.quaternion, pitch);
    camera.quaternion.copy(orientation);
  } else camera.quaternion.copy(orientation).multiply(edgeLook);
  const acceleration = MathUtils.smoothstep(time, 0.5, 3.5) * (1 - MathUtils.smoothstep(time, 4.3, 7.5))
    + MathUtils.smoothstep(time, 10, 13) * (1 - MathUtils.smoothstep(time, 17.5, 20));
  camera.fov = baseFov + acceleration * 7 - 4 * MathUtils.smoothstep(time, 29.5, 32) * (1 - MathUtils.smoothstep(time, 33.5, 36))
    + wide * 8;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

export function updateDeckCamera(camera: PerspectiveCamera, time: number, baseFov: number) {
  camera.position.copy(deckPreview);
  camera.position.x += Math.sin(time * 0.52) * 0.7;
  camera.position.y += Math.sin(time * 0.78) * 0.35;
  ahead.set(Math.sin(time * 0.38) * 1.8, 10.5, -130);
  camera.lookAt(ahead);
  camera.fov = baseFov;
  camera.updateProjectionMatrix();
}
