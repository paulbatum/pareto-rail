import {
  Color, DoubleSide, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, OctahedronGeometry, RingGeometry,
  Vector3, type PerspectiveCamera, type Scene,
} from 'three';
import { mulberry32 } from '../../../engine/rng';
import { createTransientEffectPool } from '../../../engine/visual-kit';

type Options = {
  color: number;
  radius: number;
  life: number;
  count: number;
  speed: number;
  inward?: boolean;
};

export function createEffects(scene: Scene, camera: PerspectiveCamera) {
  const root = new Group();
  const seed = mulberry32(144);
  const shard = new OctahedronGeometry(1, 0);
  const ring = new RingGeometry(0.88, 1, 40);
  const transform = new Object3D();
  scene.add(root);
  const pool = createTransientEffectPool<{
    age: number;
    life: number;
    group: Group;
    halo: Mesh;
    material: MeshBasicMaterial;
    particles: InstancedMesh | undefined;
    shards: { direction: Vector3; size: number; twist: number }[];
    options: Options;
  }>({
    update(effect, t) {
      const { halo, shards, material, options, particles } = effect;
      halo.quaternion.copy(camera.quaternion);
      halo.scale.setScalar(options.radius * (options.inward ? 1.5 - t : 0.48 + t * 1.5));
      material.opacity = (1 - t) ** 1.35 * 0.88;
      if (!particles) return;
      shards.forEach(({ direction, size, twist }, index) => {
        transform.position.copy(direction).multiplyScalar(options.radius * 0.28 + options.speed * (1 - (1 - t) ** 2));
        transform.position.y += t * t * 0.33;
        transform.scale.set(size * (1 - t), size * (1 - t), size * (2.2 - t));
        transform.rotation.set(t * 3 + twist, twist, twist + t * 4);
        transform.updateMatrix();
        particles.setMatrixAt(index, transform.matrix);
      });
      particles.instanceMatrix.needsUpdate = true;
    },
    dispose(effect) {
      effect.group.removeFromParent();
      effect.material.dispose();
      effect.particles?.dispose();
    },
  });

  return {
    bloom(position: Vector3, options: Options) {
      const group = new Group();
      group.position.copy(position);
      root.add(group);
      const material = new MeshBasicMaterial({
        color: new Color(options.color).multiplyScalar(1.36), transparent: true, depthWrite: false,
        side: DoubleSide, forceSinglePass: true, opacity: 0.8,
      });
      const halo = new Mesh(ring, material);
      halo.quaternion.copy(camera.quaternion);
      halo.scale.setScalar(options.radius * 0.48);
      group.add(halo);
      const particles = options.count > 0 ? new InstancedMesh(shard, material, options.count) : undefined;
      if (particles) {
        particles.frustumCulled = false;
        group.add(particles);
      }
      const shards = Array.from({ length: options.count }, () => {
        const direction = new Vector3(seed() - 0.5, seed() - 0.5, (seed() - 0.5) * 0.56)
          .normalize().multiplyScalar(0.44 + seed() * 0.82).applyQuaternion(camera.quaternion);
        const size = (0.044 + seed() * 0.099) * Math.sqrt(options.radius);
        return { direction, size, twist: seed() * 4 };
      });
      pool.add({ age: 0, life: options.life, group, halo, material, particles, shards, options });
    },
    update(dt: number) { pool.update(dt, undefined); },
    clear() { pool.clear(undefined); },
    dispose() {
      pool.clear(undefined);
      root.removeFromParent();
      shard.dispose();
      ring.dispose();
    },
  };
}
