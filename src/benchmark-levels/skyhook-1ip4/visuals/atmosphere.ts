import {
  BackSide, BufferGeometry, Float32BufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry,
  Points, PointsMaterial, SphereGeometry, Vector3, type Color, type PerspectiveCamera,
} from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { float, Fn, If, mix, mx_fractal_noise_float, mx_noise_float, positionLocal, pow, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import { mulberry32 } from '../../../engine/rng';

export type AtmosphereColors = {
  zenith: Color; nadir: Color; cloudLit: Color; cloudShade: Color;
  ocean: Color; land: Color; rim: Color; haze: Color;
  ice: number; rain: number;
};

export function createAtmosphere(colors: AtmosphereColors) {
  const root = new Object3D();
  root.name = 'Troposphere to orbital limb';
  const zenith = uniform(colors.zenith);
  const nadir = uniform(colors.nadir);
  const cloudLit = uniform(colors.cloudLit);
  const cloudShade = uniform(colors.cloudShade);
  const weather = uniform(1);
  const sunlight = uniform(0);
  const orbit = uniform(0);
  const cloudMotion = uniform(0);

  const direction = positionLocal.normalize();
  const altitude = smoothstep(-.62, .54, direction.y);
  const gradient = mix(nadir, zenith, altitude);
  const sun = direction.dot(vec3(-.52, .31, -.795).normalize()).max(0);
  const halo = pow(sun, 9).mul(sunlight).mul(.3).add(pow(sun, 72).mul(sunlight).mul(.28));
  const sky = mix(gradient, uniform(colors.haze), halo);

  const cloudUV = vec3(direction.x.mul(2.5), direction.y.mul(5.8), direction.z.mul(2).add(cloudMotion));
  const body = mx_fractal_noise_float(cloudUV, 4, 2.05, .53);
  const fold = mx_noise_float(cloudUV.mul(5.6)).mul(.12);
  const cloudField = body.add(fold).add(direction.y.mul(-.53));
  const vapor = smoothstep(-.22, .61, cloudField);
  const cloudEdge = smoothstep(-.24, .36, body.sub(mx_noise_float(cloudUV.add(vec3(-.28, .23, 0))).mul(.37)));
  const skyWithClouds = mix(sky, mix(cloudShade, cloudLit, cloudEdge), vapor.mul(weather));

  const planetCenter = vec3(.32, -.72, -1).normalize();
  const planetAngle = direction.dot(planetCenter);
  const planetDisk = smoothstep(.858, .8595, planetAngle);
  const tangent = direction.sub(planetCenter.mul(planetAngle));
  const discUV = tangent.mul(2.28);
  const sphereDepth = float(1).sub(tangent.dot(tangent).mul(3.77)).max(0).sqrt();
  const globe = discUV.add(planetCenter.mul(sphereDepth));
  const terrain = mx_fractal_noise_float(globe.mul(2.7).add(vec3(13, -4, 3)), 5, 2.38, .46);
  const continents = smoothstep(.055, .15, terrain);
  const texturedLand = mix(uniform(colors.land), uniform(colors.ocean), smoothstep(.09, .49, terrain).mul(.37));
  const seas = mix(uniform(colors.ocean), texturedLand, continents);
  const twisting = mx_fractal_noise_float(globe.mul(vec3(7.1, 10.9, 8.4)).add(vec3(0, 4, 1)), 4, 2.17, .55);
  const cloudBands = twisting.add(mx_noise_float(globe.mul(2.2)).mul(.48));
  const globeClouds = smoothstep(-.065, .62, cloudBands).mul(.88);
  const globeLight = sphereDepth.mul(.73).add(tangent.x.mul(-.54)).add(.34).clamp(.2, 1);
  const paintedGlobe = mix(seas, uniform(colors.cloudLit), globeClouds).mul(globeLight);
  const sharpLimb = smoothstep(.8595, .875, planetAngle).oneMinus();
  const airglow = smoothstep(.827, .859, planetAngle).mul(smoothstep(.859, .876, planetAngle).oneMinus());
  const globeColor = mix(paintedGlobe, uniform(colors.rim), sharpLimb.mul(.85));
  const rim = uniform(colors.rim);
  const orbitalSky = Fn(() => {
    const result = sky.toVar('skyhookSky');
    If(weather.greaterThan(.002), () => {
      result.assign(skyWithClouds);
    });
    If(orbit.greaterThan(.002).and(planetAngle.greaterThan(.827)), () => {
      result.addAssign(rim.mul(airglow.mul(orbit).mul(.29)));
      If(planetAngle.greaterThan(.858), () => {
        result.assign(mix(result, globeColor, planetDisk.mul(orbit)));
      });
    });
    return result;
  })();

  const skyMaterial = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  skyMaterial.colorNode = orbitalSky;
  const dome = new Mesh(new SphereGeometry(360, 32, 16), skyMaterial);
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  root.add(dome);

  const rand = mulberry32(197811);
  const globeDirection = new Vector3(.32, -.72, -1).normalize();
  const starPositions: number[] = [];
  const starColors: number[] = [];
  for (let i = 0; i < 3200; i += 1) {
    const point = new Vector3((rand() - .5) * 2, (rand() - .5) * 2, (rand() - .5) * 2);
    if (point.lengthSq() < .01 || point.lengthSq() > 1) continue;
    point.normalize();
    if (point.dot(globeDirection) > .854) continue;
    const magnitude = .16 + rand() ** 4 * .83;
    point.multiplyScalar(345);
    starPositions.push(...point);
    starColors.push(magnitude * (.78 + rand() * .22), magnitude * (.83 + rand() * .15), magnitude);
  }
  const starGeometry = new BufferGeometry();
  starGeometry.setAttribute('position', new Float32BufferAttribute(starPositions, 3));
  starGeometry.setAttribute('color', new Float32BufferAttribute(starColors, 3));
  const starMaterial = new PointsMaterial({ vertexColors: true, size: 1.16, sizeAttenuation: false, depthWrite: false, transparent: true, fog: false });
  const stars = new Points(starGeometry, starMaterial);
  stars.renderOrder = -96;
  root.add(stars);

  const vaporStrength = uniform(0);
  const vaporTint = uniform(colors.cloudLit.clone());
  const vaporUv = uv().sub(.5).mul(2);
  const vaporShape = vaporUv.mul(vec2(.85, 1.15)).length();
  const vaporTexture = mx_fractal_noise_float(vec3(vaporUv.mul(vec2(2.4, 3.5)), cloudMotion.mul(.25)), 3, 2.3, .51);
  const cloudMaterial = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  cloudMaterial.colorNode = mix(cloudShade, vaporTint, smoothstep(-.4, .7, vaporTexture));
  cloudMaterial.opacityNode = smoothstep(.12, .96, vaporShape.add(vaporTexture.mul(.36))).oneMinus().mul(vaporStrength);
  // Wide, broken ribbons give the cloud deck actual depth and parallax.
  const cloudGeometry = new PlaneGeometry(1, 1);
  const ribbons = Array.from({ length: 12 }, (_, index) => {
    const mesh = new Mesh(cloudGeometry, cloudMaterial);
    const x = (index % 2 ? 1 : -1) * (9 + rand() * 51);
    mesh.scale.set(45 + rand() * 62, 8 + rand() * 26, 1);
    mesh.rotation.z = (rand() - .5) * .65;
    root.add(mesh);
    return { mesh, x, y: (rand() - .53) * 81, z: rand() * 140 };
  });

  const forkPositions: number[] = [];
  function stepFork(start: Vector3, bottom: number, branches: boolean) {
    const point = start.clone();
    while (point.y > bottom) {
      const next = point.clone().add(new Vector3((rand() - .47) * 7.4, -3 - rand() * 5, rand() * 2 - 1));
      forkPositions.push(...point, ...next);
      if (branches && rand() < .29) stepFork(next, next.y - 7 - rand() * 11, false);
      point.copy(next);
    }
  }
  stepFork(new Vector3(-36, 56, -78), -21, true);
  const forkGeometry = new BufferGeometry();
  forkGeometry.setAttribute('position', new Float32BufferAttribute(forkPositions, 3));
  const forkMaterial = new LineBasicMaterial({ color: 0xcddded, transparent: true, depthWrite: false, fog: false });
  const fork = new LineSegments(forkGeometry, forkMaterial);
  root.add(fork);

  const streakGeometry = new PlaneGeometry(1, 1);
  const rainMaterial = new MeshBasicMaterial({ color: colors.rain, transparent: true, depthWrite: false, fog: false });
  const iceMaterial = new MeshBasicMaterial({ color: colors.ice, transparent: true, depthWrite: false, fog: false });
  const rain = new InstancedMesh(streakGeometry, rainMaterial, 155);
  const ice = new InstancedMesh(streakGeometry, iceMaterial, 75);
  rain.frustumCulled = ice.frustumCulled = false;
  root.add(rain, ice);
  const flakes = Array.from({ length: rain.count }, () => ({
    x: (rand() - .5) * 85, y: (rand() - .5) * 56, z: rand() * 104, scale: .45 + rand(), wind: rand(),
  }));
  const dummy = new Object3D();

  function streaks(mesh: InstancedMesh, camera: PerspectiveCamera, seconds: number, isIce: boolean, speed: number) {
    for (let i = 0; i < mesh.count; i += 1) {
      const f = flakes[i];
      const drift = seconds * (isIce ? 4.1 : 12.8) * (.78 + f.wind);
      const z = camera.position.z - 2 - ((f.z - drift + 10000 * 104) % 104);
      const x = f.x + Math.sin(seconds * .39 + f.z) * (isIce ? 3 : 10);
      dummy.position.set(x, f.y, z);
      const length = isIce ? .18 + f.scale * speed * .36 : .65 + f.scale * speed * 1.1;
      const tumble = f.wind * .8 - .4;
      dummy.rotation.set(isIce ? .15 : .62, .18, tumble + Math.atan2(x, -z + camera.position.z) * .67);
      dummy.scale.set(isIce ? .047 : .027, length, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return {
    root,
    zenith, nadir, cloudLit, cloudShade, weather, sunlight, orbit, vaporStrength,
    update(camera: PerspectiveCamera, seconds: number, distance: number, speed: number, upperAir: number, stop: number, strike: { opacity: number; x: number; bend: number }) {
      dome.position.copy(camera.position);
      stars.position.copy(camera.position);
      starMaterial.opacity = orbit.value * .84;
      stars.visible = starMaterial.opacity > .01;
      cloudMotion.value = distance * .0027;
      fork.visible = strike.opacity > .01;
      forkMaterial.opacity = strike.opacity;
      fork.position.set(strike.x, 0, camera.position.z - 17);
      fork.rotation.z = strike.bend;
      vaporTint.value.copy(cloudLit.value);
      for (const { mesh, x, y, z } of ribbons) {
        mesh.visible = vaporStrength.value > .007;
        mesh.position.set(x + Math.sin(seconds * .49 + z) * 15, y, camera.position.z - ((z - distance + 14000) % 140) - 6);
      }
      rainMaterial.opacity = weather.value * (1 - upperAir) * .53 * stop;
      iceMaterial.opacity = upperAir * .57 * stop;
      rain.visible = rainMaterial.opacity > .02;
      ice.visible = iceMaterial.opacity > .02;
      if (rain.visible) streaks(rain, camera, seconds, false, speed);
      if (ice.visible) streaks(ice, camera, seconds, true, speed);
    },
  };
}
