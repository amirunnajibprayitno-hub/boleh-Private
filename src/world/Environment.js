// Langit, kabut, matahari/bulan, bayangan, dan pantulan lingkungan untuk empat waktu.
import * as THREE from 'three';

export const TIME_PRESETS = {
  pagi: {
    top: 0x5c8fd6, horizon: 0xffd3a6, fog: 0xe6cbb0, sun: 0xffd29a, intensity: 2.1,
    dir: [0.8, 0.45, 0.35], sky: 0xcfe0ff, ground: 0x7a6a55, hemi: 1.1, env: 0.75, exposure: 1, night: false
  },
  siang: {
    top: 0x2f74d0, horizon: 0xc3dcf2, fog: 0xbcd2e8, sun: 0xfff3df, intensity: 2.7,
    dir: [0.35, 0.85, 0.25], sky: 0xd8ebff, ground: 0x6f6a60, hemi: 1.15, env: 0.9, exposure: 1, night: false
  },
  sore: {
    top: 0x34437a, horizon: 0xff9157, fog: 0xc98566, sun: 0xff9a50, intensity: 2.4,
    dir: [-0.82, 0.32, 0.2], sky: 0xffc9a0, ground: 0x5a4438, hemi: 0.9, env: 0.65, exposure: 1.02, night: false
  },
  malam: {
    top: 0x04060d, horizon: 0x18213d, fog: 0x0c1122, sun: 0x93adff, intensity: 0.55,
    dir: [-0.35, 0.75, -0.4], sky: 0x6c7fc4, ground: 0x2a2620, hemi: 0.9, env: 0.34, exposure: 1.18, night: true
  }
};

function createSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      sunColor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top;
      uniform vec3 horizon;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 color = mix(horizon, top, pow(h, 0.55));
        float d = max(dot(normalize(vDir), sunDir), 0.0);
        color += sunColor * (pow(d, 900.0) * 3.0 + pow(d, 12.0) * 0.18);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

export class Environment {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.skyMaterial = createSkyMaterial();
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 16), this.skyMaterial);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    scene.add(this.sky);

    const stars = new Float32Array(600 * 3);
    for (let i = 0; i < 600; i++) {
      const a = Math.random() * Math.PI * 2;
      const y = 0.12 + Math.random() * 0.88;
      const r = Math.sqrt(1 - y * y);
      stars.set([Math.cos(a) * r * 800, y * 800, Math.sin(a) * r * 800], i * 3);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(stars, 3));
    this.stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
      color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, depthWrite: false
    }));
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 1);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.15);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sunDir = new THREE.Vector3(0, 1, 0);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -55;
    cam.right = cam.top = 55;
    cam.near = 10;
    cam.far = 320;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    scene.add(this.hemi, this.ambient, this.sun, this.sun.target);

    scene.fog = new THREE.Fog(0xffffff, 80, 340);
    this.renderDistance = 340;
    this.envTargets = new Map();
    this.night = false;
  }

  // Peta pantulan kecil dari langit + panel terang agar cat mobil tampak mengilap.
  environmentMap(name, preset) {
    if (this.envTargets.has(name)) return this.envTargets.get(name).texture;
    const scene = new THREE.Scene();
    const material = this.skyMaterial.clone();
    material.uniforms.top.value.setHex(preset.top);
    material.uniforms.horizon.value.setHex(preset.horizon);
    material.uniforms.sunColor.value.setHex(preset.sun);
    material.uniforms.sunDir.value.fromArray(preset.dir).normalize();
    const skyGeometry = new THREE.SphereGeometry(50, 24, 16);
    scene.add(new THREE.Mesh(skyGeometry, material));
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(48, 24),
      new THREE.MeshBasicMaterial({ color: preset.night ? 0x0a0a0e : 0x55534f })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -4;
    scene.add(floor);
    const panel = new THREE.MeshBasicMaterial({ color: preset.night ? 0x7a6a48 : 0xffffff });
    for (const [x, z] of [[18, 6], [-18, -8], [4, -20]]) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(6, 14, 6), panel);
      mesh.position.set(x, 8, z);
      scene.add(mesh);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const target = pmrem.fromScene(scene, 0.04);
    pmrem.dispose();
    scene.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    this.envTargets.set(name, target);
    return target.texture;
  }

  // Isi render target hilang bersama konteks WebGL, jadi dibuat ulang.
  invalidate() {
    this.envTargets.forEach((target) => target.dispose());
    this.envTargets.clear();
  }

  setTime(name) {
    const p = TIME_PRESETS[name] ?? TIME_PRESETS.siang;
    const u = this.skyMaterial.uniforms;
    u.top.value.setHex(p.top);
    u.horizon.value.setHex(p.horizon);
    u.sunColor.value.setHex(p.sun);
    this.sunDir.fromArray(p.dir).normalize();
    u.sunDir.value.copy(this.sunDir);
    this.scene.fog.color.setHex(p.fog);
    this.sun.color.setHex(p.sun);
    this.sun.intensity = p.intensity;
    this.hemi.color.setHex(p.sky);
    this.hemi.groundColor.setHex(p.ground);
    this.hemi.intensity = p.hemi;
    this.stars.visible = p.night;
    this.scene.environment = this.environmentMap(name, p);
    this.scene.environmentIntensity = p.env;
    this.renderer.toneMappingExposure = p.exposure;
    this.night = p.night;
    return p.night;
  }

  setQuality({ renderDistance, shadows, shadowSize }) {
    this.renderDistance = renderDistance;
    const fog = this.fogRange?.(renderDistance) ?? { near: renderDistance * 0.35, far: renderDistance };
    this.scene.fog.near = fog.near;
    this.scene.fog.far = fog.far;
    this.sun.castShadow = shadows;
    if (shadows && this.sun.shadow.mapSize.x !== shadowSize) {
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  // Bayangan mengikuti mobil; posisi dibulatkan agar tidak berkedip.
  follow(x, z, camera, y = 0) {
    const sx = Math.round(x * 2) / 2;
    const sz = Math.round(z * 2) / 2;
    this.sun.target.position.set(sx, y, sz);
    this.sun.position.set(sx, y, sz).addScaledVector(this.sunDir, 150);
    this.sky.position.copy(camera.position);
    this.stars.position.copy(camera.position);
  }
}
