import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  FogExp2,
  Group,
  Points,
  PointsMaterial,
  type PerspectiveCamera,
  type Scene,
} from 'three';
import { point, Tissue, tau, rng } from './tissue';

export function createWater(scene: Scene, camera: PerspectiveCamera) {
  const random = rng(401),
    water = new Tissue(),
    shafts = new Tissue();
  const sun = point(-0.32, 0.82, -0.44).normalize();
  const dir = (u: number, t: number) =>
    point(
      Math.cos(u * tau) * Math.sin(t * Math.PI),
      -Math.cos(t * Math.PI),
      Math.sin(u * tau) * Math.sin(t * Math.PI),
    );
  const deep = new Color(0x031635),
    middle = new Color(0x0f567a),
    surface = new Color(0x6bc8cb);
  water.sheet(
    132,
    72,
    (u, t) => dir(u, t).multiplyScalar(435),
    (u, t) => {
      const d = dir(u, t),
        y = d.y,
        glare = Math.max(0, d.dot(sun));
      const c = deep
        .clone()
        .lerp(middle, Math.max(0, 0.3 + y * 0.67))
        .lerp(surface, Math.max(0, y) ** 1.6 * 0.65);
      const ripple = Math.sin(26 * d.x + 6 * Math.sin(d.z * 6)) * Math.cos(d.z * 36 + d.x * 9);
      c.lerp(new Color(0xc7ffee), glare ** 18 * (0.43 + 0.18 * ripple));
      c.addScalar(glare ** 170 * 0.44);
      return c;
    },
  );
  const dome = water.mesh();
  dome.material.fog = false;
  dome.material.depthWrite = false;
  dome.renderOrder = -20;
  scene.add(dome);
  scene.fog = new FogExp2(0x124673, 0.0105);
  // Feathered ribbons of sunlight are brightest near the surface and dissolve below.
  for (let i = 0; i < 50; i++) {
    const x = (random() - 0.5) * 310,
      z = random() * 310 - 180,
      width = 1 + random() ** 2 * 11,
      tilt = 22 + random() * 5;
    shafts.sheet(
      6,
      8,
      (u, t) => point(x + tilt * t + width * (u - 0.5) * (1 + t), 80 - 178 * t, z + 46 * t),
      (u, t) => new Color(0.12, 0.44, 0.36).multiplyScalar(Math.sin(Math.PI * u) ** 2 * (1 - t) ** 2),
    );
  }
  const light = shafts.mesh(0.075);
  light.material.blending = AdditiveBlending;
  light.material.fog = false;
  light.renderOrder = -3;
  scene.add(light);
  const snow = new BufferGeometry(),
    pts: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < 3100; i++) {
    pts.push((random() - 0.5) * 250, random() * 140 - 70, random() * 280 - 150);
    const c = new Color(0x90e2dc).multiplyScalar(0.17 + random() * 0.65);
    colors.push(c.r, c.g, c.b);
  }
  snow.setAttribute('position', new Float32BufferAttribute(pts, 3));
  snow.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const plankton = new Points(
    snow,
    new PointsMaterial({
      size: 0.085,
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    }),
  );
  scene.add(plankton);
  // Small distant silver fish give the crown an independent scale cue.
  const schools: Group[] = [];
  for (let k = 0; k < 3; k++) {
    const fish = new Tissue(),
      group = new Group();
    for (let i = 0; i < 45; i++) {
      const x = (random() - 0.5) * 24,
        y = (random() - 0.5) * 6 + Math.sin(x * 0.13) * 2,
        z = (random() - 0.5) * 5;
      fish.pearl(x, y, z, 0.52, 0.13, 0.15, 0x65a4ab, 6, 3);
      fish.sheet(
        1,
        1,
        (u, t) => point(x - 0.37 - 0.5 * t, y + (u - 0.5) * 0.52 * t, z),
        () => 0x528e9e,
      );
    }
    group.add(fish.mesh());
    scene.add(group);
    group.name = 'Silver school';
    schools.push(group);
  }
  return (t: number, freedom: number) => {
    dome.position.copy(camera.position);
    plankton.position.set(Math.sin(t * 0.15) * 1.2, (t * 0.1) % 13, Math.cos(t * 0.15));
    light.position.x = Math.sin(t * 0.19) * 1.3;
    for (let k = 0; k < schools.length; k++)
      schools[k].position.set(-67 + 57 * k + 7 * Math.sin(t * 0.17 + k), 6 + k * 8, -130 + k * 48);
    (scene.fog as FogExp2).density = 0.0105 - freedom * 0.0084;
  };
}
