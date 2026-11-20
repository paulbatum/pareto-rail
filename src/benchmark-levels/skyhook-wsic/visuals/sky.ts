import {
  BackSide,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  attribute,
  exp,
  float,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  positionLocal,
  smoothstep,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { additiveMaterialParameters } from '../../../engine/visual-kit';
import type { Rng } from '../../../engine/rng';

// Leaf: the sky dome (gradient, storm ceiling, cloud deck / planet, limb) and
// the star field. Every colour and amount arrives through SkyUniforms; this
// file decides nothing about when the sky looks like what.
//
// "Up" is -Z here: the tether runs along the rail.

export type SkyColors = {
  ocean: Color;
  cloud: Color;
  cloudShadow: Color;
  limbGlow: Color;
};

export function createSkyUniforms() {
  return {
    zenith: uniform(new Vector3()),
    horizon: uniform(new Vector3()),
    /** Colour below the horizon while there is no ground to see. */
    murk: uniform(new Vector3()),
    /** Sine of the horizon's elevation (≤ 0). */
    limb: uniform(0),
    limbGlow: uniform(0),
    planet: uniform(0),
    overcast: uniform(1),
    /** Metres above the cloud deck (drives the pattern scale below us). */
    altitude: uniform(1),
    /** Metres below the cloud deck (drives the ceiling pattern above us). */
    ceiling: uniform(600),
    storm: uniform(1),
    drift: uniform(0),
    flash: uniform(0),
    flashSide: uniform(1),
    surfaceLight: uniform(1),
    /** Fine cloud texture amount; fades as the pattern shrinks toward pixel size. */
    detail: uniform(1),
  };
}

export type SkyUniforms = ReturnType<typeof createSkyUniforms>;

export function createSkyDome(u: SkyUniforms, colors: SkyColors) {
  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, depthTest: false, fog: false });

  const dir = positionLocal.normalize();
  const up = dir.z.negate();
  const horizontal = vec2(dir.x, dir.y);

  // --- sky gradient -------------------------------------------------------------
  const above = up.sub(u.limb);
  const span = above.div(float(1).sub(u.limb)).clamp(0, 1);
  let sky = mix(u.horizon, u.zenith, span.pow(0.55));
  // The thin line of air on the limb once the sky has gone black.
  const glow = exp(above.max(0).mul(-26)).mul(0.9).add(exp(above.max(0).mul(-6)).mul(0.22));
  sky = sky.add(vec3(colors.limbGlow.r, colors.limbGlow.g, colors.limbGlow.b).mul(glow).mul(u.limbGlow));

  // --- the storm ceiling ----------------------------------------------------------
  // While we are under the deck its underside is a noise sheet above us; as
  // the remaining distance shrinks the billows swell outward from the zenith.
  const ceilingPoint = horizontal.div(up.max(0.09)).mul(u.ceiling).mul(1 / 110);
  const billows = mx_fractal_noise_float(vec3(ceilingPoint, u.drift), 3, 2.1, 0.5);
  sky = sky.mul(float(1).add(billows.mul(0.55).mul(u.storm)));
  // Lightning lights the cloud from inside, on one side of the sky.
  const side = smoothstep(float(-0.35), float(0.75), dir.x.mul(u.flashSide));
  const sheet = billows.mul(0.6).add(0.75).max(0);
  sky = sky.add(vec3(0.62, 0.68, 0.82).mul(u.flash).mul(side).mul(sheet));

  // --- the cloud deck from above, becoming the planet ---------------------------------
  const below = u.limb.sub(up);
  // A flat deck would run to infinity at the horizon; a planet does not. The
  // offset keeps the pattern finite (and un-aliased) right up to the limb.
  const ground = horizontal.div(below.max(0).add(0.1)).mul(u.altitude);
  const systems = mx_fractal_noise_float(vec3(ground.mul(1 / 1500), 3.1), 3, 2.05, 0.52);
  const detailFade = smoothstep(float(0.03), float(0.3), below).mul(u.detail);
  const detail = mx_noise_float(vec3(ground.mul(1 / 240), 7.7)).mul(0.35).mul(detailFade);
  const cover = smoothstep(float(-0.3), float(0.4), systems.add(detail).add(u.overcast.mul(1.4)));
  const ocean = vec3(colors.ocean.r, colors.ocean.g, colors.ocean.b);
  const cloud = vec3(colors.cloud.r, colors.cloud.g, colors.cloud.b);
  // Cloud tops are lumpy: sunlit crowns, blue-shadowed troughs.
  const relief = smoothstep(float(-0.55), float(0.5), systems.mul(0.9).add(detail.mul(2.4)));
  const cloudShade = mix(vec3(colors.cloudShadow.r, colors.cloudShadow.g, colors.cloudShadow.b), cloud, relief);
  let surface = mix(ocean, cloudShade, cover).mul(u.surfaceLight);
  const haze = exp(below.max(0).mul(-7));
  surface = mix(surface, u.horizon, haze.mul(0.9));
  const underside = mix(u.murk, surface, u.planet);

  material.colorNode = mix(sky, underside, smoothstep(float(0), float(0.004), below));

  const dome = new Mesh(new SphereGeometry(1900, 48, 32), material);
  dome.renderOrder = -1000;
  dome.frustumCulled = false;
  dome.name = 'sky-dome';
  dome.userData.raildIgnoreOcclusion = true;
  return dome;
}

/** Stars as camera-facing quads on a far shell; `brightness` fades them in with altitude. */
export function createStarField(rng: Rng, count: number, limb: SkyUniforms['limb']) {
  const brightness = uniform(0);
  const material = new MeshBasicNodeMaterial(additiveMaterialParameters({ side: DoubleSide, fog: false }));
  const tint = attribute<'vec3'>('starColor', 'vec3');
  // Stars only exist above the limb; the band just over it is washed by air.
  const starUp = attribute<'float'>('starUp', 'float');
  material.colorNode = tint.mul(brightness).mul(smoothstep(limb.add(0.015), limb.add(0.14), starUp));

  const mesh = new InstancedMesh(new PlaneGeometry(1, 1), material, count);
  const colors = new Float32Array(count * 3);
  const ups = new Float32Array(count);
  const matrix = new Matrix4();
  const position = new Vector3();
  const quaternion = new Quaternion();
  const scale = new Vector3();
  const origin = new Vector3();
  const lookAt = new Matrix4();
  const worldUp = new Vector3(0, 1, 0);
  for (let i = 0; i < count; i += 1) {
    // Mostly the upper hemisphere (-Z); the rest is hidden by the planet.
    const z = -(rng() * 1.5 - 0.5);
    ups[i] = -z;
    const angle = rng() * Math.PI * 2;
    const ring = Math.sqrt(Math.max(0, 1 - z * z));
    position.set(Math.cos(angle) * ring, Math.sin(angle) * ring, z).multiplyScalar(1700);
    lookAt.lookAt(position, origin, worldUp);
    quaternion.setFromRotationMatrix(lookAt);
    const magnitude = rng();
    const size = magnitude > 0.94 ? 9 : magnitude > 0.7 ? 5.5 : 3.6;
    scale.setScalar(size);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
    const heat = rng();
    const intensity = magnitude > 0.94 ? 2.4 : 0.35 + magnitude * 0.75;
    colors[i * 3] = (0.8 + heat * 0.2) * intensity;
    colors[i * 3 + 1] = (0.84 + (1 - Math.abs(heat - 0.5) * 2) * 0.12) * intensity;
    colors[i * 3 + 2] = (1.0 - heat * 0.25) * intensity;
  }
  mesh.geometry.setAttribute('starColor', new InstancedBufferAttribute(colors, 3));
  mesh.geometry.setAttribute('starUp', new InstancedBufferAttribute(ups, 1));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.renderOrder = -990;
  mesh.frustumCulled = false;
  mesh.name = 'stars';
  mesh.userData.raildIgnoreOcclusion = true;
  const group = new Group();
  group.add(mesh);
  return { group, brightness };
}
