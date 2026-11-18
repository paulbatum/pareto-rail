// A continuous painted skydome. The three cloud banks have different wind,
// scale, and occlusion; the last bank becomes the weather on the globe.
import { Mesh, PlaneGeometry } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  clamp,
  color,
  cos,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  mx_fractal_noise_float,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
type Scalar = Node<'float'>;
const fb = (x: Scalar, y: Scalar, z: number, octaves = 4) =>
  mx_fractal_noise_float(vec3(x, y, z), octaves, 2.07, 0.49);

export function makeSky() {
  const age = uniform(0),
    wind = uniform(0);
  const x = uv().x.sub(0.5).mul(5.4),
    y = uv().y.sub(0.5).mul(2.8);
  const daylight = smoothstep(8, 15.4, age),
    thin = smoothstep(19, 41, age);
  const grad = clamp(y.mul(0.72).add(0.5), 0, 1);
  const low = mix(color(0xb8c9c9), color(0x364a60), grad);
  const blue = mix(color(0xd7e9eb), color(0x2678ae), grad);
  const dusk = mix(color(0x727cac), color(0x172955), grad);
  const night = mix(color(0x0c1628), color(0x01030a), grad);
  let sky = mix(mix(mix(low, blue, daylight), dusk, smoothstep(19, 30, age)), night, smoothstep(28, 39, age));
  const sun = length(vec2(x.sub(0.74), y.sub(0.32).add(smoothstep(19, 31, age).mul(0.84))));
  sky = sky.add(
    vec3(0.46, 0.37, 0.22)
      .mul(exp(sun.mul(-5)))
      .mul(float(1).sub(smoothstep(24, 32, age))),
  );
  sky = mix(sky, color(0xffecc7), smoothstep(0.068, 0.061, sun).mul(float(1).sub(smoothstep(24, 32, age))));
  // Weather systems on a spherical limb. Compression toward the horizon
  // makes the same cloud curls read at continental scale.
  const curvature = mix(0.03, 0.19, thin);
  const limb = y
    .add(pow(abs(x.add(0.37)), 2).mul(curvature))
    .add(x.mul(0.07))
    .add(mix(0.22, 0.235, thin));
  const depth = max(limb.negate(), 0);
  const lat = pow(depth.add(0.0001), 0.56).mul(8);
  const lon = x.mul(4.2).add(age.mul(0.013));
  const terrain = fb(lon.mul(0.82), lat.mul(0.86), 8, 6);
  const coast = smoothstep(0.04, 0.065, terrain);
  const shoal = exp(abs(terrain.sub(0.053)).mul(-27));
  const sea = mix(color(0x153857), color(0x528f9b), shoal.mul(0.8));
  const land = mix(color(0x426053), color(0xb6a283), smoothstep(0.07, 0.55, terrain));
  // One low pressure spiral over the coast. Coherent rotation here leaves
  // the neighbouring clear water and small cumulus fields recognizable.
  const px = lon.sub(1.48),
    py = lat.sub(2.63);
  const spin = exp(px.mul(px).add(py.mul(py)).mul(-0.72)).mul(3.5);
  const wx = px.mul(cos(spin)).sub(py.mul(sin(spin)));
  const wy = px.mul(sin(spin)).add(py.mul(cos(spin)));
  const vapor = fb(wx.mul(1.62), wy.mul(2.7).add(wx.mul(0.49)), 21, 6);
  const field = smoothstep(0.005, 0.42, vapor);
  const cloudTop = mix(color(0x96b3bd), color(0xfcfbf3), smoothstep(-0.02, 0.48, vapor));
  let globe = mix(mix(sea, land, coast), cloudTop, field);
  globe = mix(globe, color(0x9ebdc8), exp(depth.mul(-13)).mul(0.68));
  const clearSky = sky;
  sky = Fn(() => {
    const result = clearSky.toVar();
    If(limb.lessThan(0.001), () => {
      result.assign(mix(result, globe, smoothstep(0.001, -0.002, limb)));
    });
    return result;
  })();
  const rim = exp(abs(limb).mul(-98)).mul(thin);
  sky = sky.add(vec3(0.15, 0.43, 0.58).mul(rim));
  const halo = exp(max(limb, 0).mul(-23))
    .mul(smoothstep(-0.003, 0.003, limb))
    .mul(thin);
  sky = sky.add(vec3(0.024, 0.08, 0.15).mul(halo));

  function bank(base: Scalar, scale: number, seed: number, near: boolean) {
    const dx = x
      .mul(scale)
      .add(wind.mul(near ? 0.027 : 0.012))
      .add(seed);
    const dy = y.mul(scale * 1.8).add(age.mul(0.022));
    const n = fb(dx, dy, seed, 5);
    const shape = base.add(n.mul(near ? 0.49 : 0.31));
    const mask = smoothstep(-0.032, 0.032, shape);
    const relief = fb(dx.add(0.05), dy.add(0.13), seed, 4).sub(n);
    const light = clamp(relief.mul(3.1).add(n.mul(0.53)).add(0.46), 0, 1);
    const grey = mix(color(near ? 0x24394b : 0x546575), color(0xc4ced0), light);
    const sunlit = mix(color(0x678da9), color(0xfff1d5), light);
    const crest = exp(abs(shape).mul(-22)).mul(0.15);
    return { color: mix(grey, sunlit, daylight).add(vec3(crest, crest.mul(0.88), crest.mul(0.69))), mask };
  }
  const clearing = float(1).sub(smoothstep(17, 34, age));
  const peep = smoothstep(0.85, 0.23, abs(x.sub(0.48))).mul(float(1).sub(smoothstep(6, 12, age)));
  const beyondClouds = sky;
  // At launch only, the break in the weather looks down into foothills.
  const foothill = fb(x.mul(3.8), float(0.36), 19).mul(0.075).sub(0.23).sub(age.mul(0.015));
  sky = mix(
    sky,
    mix(color(0x4e6469), color(0x95a7a8), clamp(y.add(0.54).mul(3.3), 0, 1)),
    smoothstep(0.004, -0.004, y.sub(foothill)).mul(peep),
  );
  const horizon = bank(y.negate().sub(0.11).sub(age.mul(0.003)), 2.15, 3, false);
  sky = mix(sky, horizon.color, horizon.mask.mul(clearing).mul(float(1).sub(peep.mul(0.91))));
  // An oblique opening in the cloud wall frames the terminus of the tether.
  const sides = abs(x.sub(0.19)).mul(0.32);
  const front = bank(y.negate().sub(0.37).sub(peep.mul(0.48)).add(sides).sub(age.mul(0.012)), 2.9, 37, true);
  sky = mix(sky, front.color, front.mask.mul(clearing));
  const ceiling = bank(y.sub(0.3).add(x.mul(0.24)).sub(daylight.mul(1.6)), 2.55, 9, true);
  sky = mix(sky, ceiling.color.mul(0.88), ceiling.mask.mul(clearing));
  // Do not evaluate the three banks of fractal noise once above the deck.
  const cloudscape = sky;
  sky = Fn(() => {
    const result = beyondClouds.toVar();
    If(age.lessThan(34), () => {
      result.assign(cloudscape);
    });
    return result;
  })();
  const cells = vec2(x, y).mul(145);
  const h = fract(sin(dot(floor(cells), vec2(17.137, 63.71))).mul(13846.43));
  const star = smoothstep(0.21, 0.015, length(fract(cells).sub(0.5))).mul(smoothstep(0.976, 1, h));
  sky = sky.add(
    vec3(0.77, 0.84, 1)
      .mul(star)
      .mul(smoothstep(22, 39, age))
      .mul(smoothstep(0.012, 0.18, limb)),
  );
  const mat = new MeshBasicNodeMaterial();
  mat.colorNode = sky;
  mat.depthWrite = false;
  mat.depthTest = false;
  mat.fog = false;
  const mesh = new Mesh(new PlaneGeometry(5.4, 2.8), mat);
  mesh.renderOrder = -1000;
  return { mesh, age, wind };
}
