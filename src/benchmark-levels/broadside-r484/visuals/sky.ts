import { BackSide, BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { float, mix, mx_noise_float, positionLocal, smoothstep, uniform, vec3 } from 'three/tsl';
import { additiveMaterialParameters } from '../../../engine/visual-kit';
import type { Rng } from '../../../engine/rng';
import type { FloatUniform } from './ships';

// The backdrop: a nebula that owns a third of the sky, and the stars around
// it. Both ride the camera, so they sit at infinity however far the rail
// travels. Colours and the nebula's bearing come from the spine.

export type NebulaLook = {
  direction: { x: number; y: number; z: number };
  core: Color;
  cloud: Color;
  deep: Color;
  space: Color;
};

export type Sky = {
  group: Group;
  /** 0..1.5: lifts the nebula on beats and the finale. */
  glow: FloatUniform;
  update(cameraPosition: Vector3): void;
};

const SKY_RADIUS = 1800;

export function createSky(look: NebulaLook, rng: Rng): Sky {
  const group = new Group();
  const glow = uniform(0);

  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, depthTest: false, fog: false });
  const dir = positionLocal.normalize();
  const axis = vec3(look.direction.x, look.direction.y, look.direction.z).normalize();
  const toward = dir.dot(axis);

  // Domain-warped billows: big structure, then filaments, then grain.
  const warp = vec3(
    mx_noise_float(dir.mul(1.7).add(vec3(3.1, 0, 0))),
    mx_noise_float(dir.mul(1.7).add(vec3(0, 5.2, 0))),
    mx_noise_float(dir.mul(1.7).add(vec3(0, 0, 7.9))),
  );
  const p = dir.add(warp.mul(0.42));
  const billow = mx_noise_float(p.mul(2.3)).mul(0.55)
    .add(mx_noise_float(p.mul(5.1).add(11.0)).mul(0.28))
    .add(mx_noise_float(p.mul(11.7).add(23.0)).mul(0.17))
    .mul(0.5)
    .add(0.5);
  const filament = float(1).sub(mx_noise_float(p.mul(4.2).add(41.0)).abs()).pow(3.5);

  // The body of the nebula fans out around its axis; wisps reach most of the
  // way round the sky so no hull is ever backed by plain black.
  const body = smoothstep(float(-0.15), float(0.92), toward);
  const reach = smoothstep(float(-0.85), float(0.4), toward);
  const density = body.mul(billow.mul(1.25).sub(0.12).clamp(0, 1)).add(reach.mul(billow.pow(3)).mul(0.22));
  const heart = smoothstep(float(0.72), float(0.995), toward);

  const cloud = vec3(look.cloud.r, look.cloud.g, look.cloud.b);
  const core = vec3(look.core.r, look.core.g, look.core.b);
  const deep = vec3(look.deep.r, look.deep.g, look.deep.b);
  const space = vec3(look.space.r, look.space.g, look.space.b);

  // Magenta cloud, gold where it is dense or near the heart, dust lanes cut in.
  const hot = smoothstep(float(0.5), float(0.95), billow).mul(body).add(heart.mul(0.8)).clamp(0, 1);
  const dust = smoothstep(float(0.2), float(0.5), mx_noise_float(p.mul(3.4).add(71.0)).mul(0.5).add(0.5)).mul(0.75).add(0.25);
  let color = mix(deep, cloud, density.clamp(0, 1)).mul(density.mul(0.82).add(0.1));
  color = mix(color, core.mul(0.92), hot.mul(density.clamp(0, 1)).mul(0.9));
  color = color.mul(dust).add(mix(cloud, core, heart).mul(filament).mul(body).mul(0.34));
  color = color.add(core.mul(heart.pow(3)).mul(0.22));
  color = color.mul(glow.mul(0.14).add(1)).mul(0.6).add(space);
  material.colorNode = color;

  const dome = new Mesh(new SphereGeometry(SKY_RADIUS, 64, 40), material);
  dome.frustumCulled = false;
  dome.renderOrder = -20;
  dome.userData.raildIgnoreOcclusion = true;
  dome.raycast = () => {};
  group.add(dome);

  group.add(createStars(rng));

  return {
    group,
    glow,
    update(cameraPosition) {
      group.position.copy(cameraPosition);
    },
  };
}

// Stars are small quads on the dome, not points: WebGPU points are a single
// pixel, and these need to hold up at any resolution with bloom off.
function createStars(rng: Rng) {
  const COUNT = 1500;
  const positions: number[] = [];
  const colors: number[] = [];
  const center = new Vector3();
  const u = new Vector3();
  const v = new Vector3();
  const corner = new Vector3();
  const tints = [new Color(0.9, 0.95, 1), new Color(1, 0.86, 0.7), new Color(0.8, 0.82, 1), new Color(1, 0.75, 0.9)];
  for (let i = 0; i < COUNT; i += 1) {
    const z = rng() * 2 - 1;
    const angle = rng() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    center.set(Math.cos(angle) * r, Math.sin(angle) * r, z).multiplyScalar(SKY_RADIUS * 0.96);
    u.crossVectors(center, Math.abs(center.y) > SKY_RADIUS * 0.8 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).normalize();
    v.crossVectors(center, u).normalize();
    const bright = rng() < 0.06;
    const size = bright ? 3.4 + rng() * 2.4 : 1.2 + rng() * 1.6;
    const tint = tints[Math.floor(rng() * tints.length)];
    const intensity = bright ? 1.5 + rng() * 1.2 : 0.25 + rng() * 0.6;
    // A diamond: four triangles around the centre, bright in the middle.
    const rim = [u.clone().multiplyScalar(size), v.clone().multiplyScalar(size), u.clone().multiplyScalar(-size), v.clone().multiplyScalar(-size)];
    for (let k = 0; k < 4; k += 1) {
      positions.push(center.x, center.y, center.z);
      colors.push(tint.r * intensity, tint.g * intensity, tint.b * intensity);
      for (const edge of [rim[k], rim[(k + 1) % 4]]) {
        corner.copy(center).add(edge);
        positions.push(corner.x, corner.y, corner.z);
        colors.push(0, 0, 0);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const material = new MeshBasicMaterial(additiveMaterialParameters({ vertexColors: true, side: 2 as const, fog: false }));
  const stars = new Mesh(geometry, material);
  stars.frustumCulled = false;
  stars.renderOrder = -19;
  stars.userData.raildIgnoreOcclusion = true;
  stars.raycast = () => {};
  return stars;
}
