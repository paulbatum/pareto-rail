import {
  BoxGeometry, Color, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Quaternion, RingGeometry, Vector3,
  type PerspectiveCamera,
} from 'three';
import { mulberry32 } from '../../../engine/rng';
import { createTransientEffectPool } from '../../../engine/visual-kit';
import { AMBER, ORANGE, PAPER } from './palette';

export function createEffects() {
  const root = new Group();
  root.name = 'Spark, spall and optical pulses';
  const rng = mulberry32(702104);
  const fragmentGeometry = new BoxGeometry(1, 1, 1);
  const fragmentMaterial = new MeshBasicMaterial({ color: 0xffffff, fog: false, depthWrite: false });
  const cloud = new InstancedMesh(fragmentGeometry, fragmentMaterial, 256);
  cloud.frustumCulled = false;
  cloud.count = 0;
  root.add(cloud);
  const dummy = new Object3D();
  const particleColor = new Color();
  const pools = createTransientEffectPool<{
    position: Vector3; velocity: Vector3; age: number; life: number; radius: number; color: Color; hot: boolean;
  }>({
    update(flake, _u, dt) {
      flake.position.addScaledVector(flake.velocity, dt);
      flake.velocity.multiplyScalar(Math.exp(-dt * .9));
    },
  });
  const ringGeometry = new RingGeometry(.939, 1, 36);
  const rings = createTransientEffectPool<{
    mesh: Mesh<typeof ringGeometry, MeshBasicMaterial>; age: number; life: number;
    start: number; reach: number; opacity: number;
  }, PerspectiveCamera>({
    update(effect, u, _dt, camera) {
      effect.mesh.quaternion.copy(camera.quaternion);
      effect.mesh.scale.setScalar(effect.start + effect.reach * (1 - (1 - u) ** 2));
      effect.mesh.material.opacity = (1 - u) ** 1.5 * effect.opacity;
    },
    dispose({ mesh }) {
      mesh.removeFromParent();
      mesh.material.dispose();
    },
  });
  const streaks = createTransientEffectPool<{
    mesh: Mesh<BoxGeometry, MeshBasicMaterial>; age: number; life: number;
  }>({
    update({ mesh }, u) { mesh.material.opacity = (1 - u) * .76; },
    dispose({ mesh }) {
      mesh.removeFromParent();
      mesh.material.dispose();
    },
  });
  const flashPalette = {
    metal: new Color(ORANGE), bright: new Color(1.65, 1.02, .58), paper: new Color(PAPER),
  };
  const beamAxis = new Vector3(0, 0, 1);
  const beamAim = new Vector3();
  const beamOrient = new Quaternion();

  return {
    root,
    pulse(position: Vector3, color: number, start: number, reach: number, life: number, opacity: number) {
      const mesh = new Mesh(ringGeometry, new MeshBasicMaterial({ color, transparent: true, depthWrite: false, fog: false, opacity }));
      mesh.position.copy(position);
      mesh.scale.setScalar(start);
      root.add(mesh);
      rings.add({ mesh, age: 0, life, start, reach, opacity });
    },
    burst(position: Vector3, power: number, quantity: number, linger = 1) {
      const count = Math.min(quantity, cloud.instanceMatrix.count - pools.size);
      for (let i = 0; i < count; i += 1) {
        const hot = i % 3 !== 0;
        const velocity = new Vector3((rng() - .5) * 2, (rng() - .5) * 2, (rng() - .42) * 1.7)
          .multiplyScalar(power * (rng() * .73 + .27));
        pools.add({
          position: position.clone(), velocity, age: 0, life: (.22 + rng() * .45) * linger,
          radius: (.035 + rng() * .080) * Math.sqrt(power * .19),
          color: hot ? flashPalette.bright : i % 2 ? flashPalette.metal : flashPalette.paper, hot,
        });
      }
    },
    fire(origin: Vector3, target: Vector3, size: number) {
      beamAim.copy(target).sub(origin).normalize();
      const mesh = new Mesh(fragmentGeometry, new MeshBasicMaterial({ color: size === 6 ? 0xffedd1 : AMBER, fog: false, transparent: true, depthWrite: false }));
      mesh.position.copy(origin).addScaledVector(beamAim, 1.55);
      mesh.quaternion.copy(beamOrient.setFromUnitVectors(beamAxis, beamAim));
      mesh.scale.set(.042, .042, 3.1);
      root.add(mesh);
      streaks.add({ mesh, age: 0, life: .14 });
    },
    update(dt: number, camera: PerspectiveCamera) {
      pools.update(dt, undefined);
      rings.update(dt, camera);
      streaks.update(dt, undefined);
      let index = 0;
      for (const particle of pools.values()) {
        const fade = 1 - particle.age / particle.life;
        dummy.position.copy(particle.position);
        dummy.rotation.setFromVector3(particle.velocity);
        dummy.scale.setScalar(particle.radius * Math.sqrt(fade));
        dummy.scale.z *= particle.hot ? 4.25 : 1.65;
        dummy.updateMatrix();
        cloud.setMatrixAt(index, dummy.matrix);
        cloud.setColorAt(index, particleColor.copy(particle.color).multiplyScalar(.38 + fade * .62));
        index += 1;
      }
      cloud.count = index;
      cloud.instanceMatrix.needsUpdate = true;
      if (cloud.instanceColor) cloud.instanceColor.needsUpdate = true;
    },
    reset(camera: PerspectiveCamera) {
      pools.clear(undefined);
      rings.clear(camera);
      streaks.clear(undefined);
      cloud.count = 0;
    },
    dispose() {
      cloud.dispose();
      fragmentGeometry.dispose();
      fragmentMaterial.dispose();
      ringGeometry.dispose();
    },
  };
}
