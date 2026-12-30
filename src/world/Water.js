// Permukaan danau: shader ringan (tanpa render refleksi kedua) dengan gradasi kedalaman,
// gelombang, pantulan langit + siluet gunung prosedural, kilau matahari, dan buih tepi.
import * as THREE from 'three';

const AREA = { minX: -285, maxX: 265, minZ: -265, maxZ: 360 };

export function createWater(heightAt) {
  const size = 192;
  const depth = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = AREA.minX + ((AREA.maxX - AREA.minX) * (i + 0.5)) / size;
      const z = AREA.minZ + ((AREA.maxZ - AREA.minZ) * (j + 0.5)) / size;
      depth[j * size + i] = Math.round(Math.min(1, Math.max(0, -heightAt(x, z) / 11)) * 255);
    }
  }
  const depthMap = new THREE.DataTexture(depth, size, size, THREE.RedFormat);
  depthMap.magFilter = depthMap.minFilter = THREE.LinearFilter;
  depthMap.needsUpdate = true;

  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      time: { value: 0 },
      detail: { value: 1 },
      shallow: { value: new THREE.Color(0x2fb8b0) },
      deep: { value: new THREE.Color(0x0b4a78) },
      skyTop: { value: new THREE.Color(0x2f74d0) },
      skyHorizon: { value: new THREE.Color(0xc3dcf2) },
      mountain: { value: new THREE.Color(0x21412f) },
      sunColor: { value: new THREE.Color(0xfff3df) },
      sunDir: { value: new THREE.Vector3(0.35, 0.85, 0.25).normalize() },
      light: { value: 1 }
    }
  ]);
  uniforms.depthMap = { value: depthMap };

  const material = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float time, detail, light;
      uniform vec3 shallow, deep, skyTop, skyHorizon, mountain, sunColor, sunDir;
      uniform sampler2D depthMap;
      varying vec3 vWorld;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vWorld.xz;
        vec2 uv = (p - vec2(${AREA.minX.toFixed(1)}, ${AREA.minZ.toFixed(1)})) /
                  vec2(${(AREA.maxX - AREA.minX).toFixed(1)}, ${(AREA.maxZ - AREA.minZ).toFixed(1)});
        float d = texture2D(depthMap, uv).r;
        float far = 1.0 / (1.0 + length(cameraPosition - vWorld) * 0.012);
        vec2 slope = vec2(
          sin(p.x * 0.13 + time * 0.9) + 0.6 * sin((p.x + p.y) * 0.29 - time * 1.4),
          sin(p.y * 0.11 - time * 0.8) + 0.6 * sin((p.x - p.y) * 0.23 + time * 1.1)
        );
        slope += detail * far * 1.6 * vec2(
          sin(p.x * 0.83 + p.y * 0.41 + time * 2.3), sin(p.y * 0.97 - p.x * 0.37 - time * 2.0));
        // Gelombang diredam di kejauhan supaya tidak muncul pola bercak (aliasing).
        slope *= clamp(far * 1.5 - 0.1, 0.12, 1.0);
        vec3 n = normalize(vec3(slope.x * 0.025, 1.0, slope.y * 0.025));
        vec3 view = normalize(cameraPosition - vWorld);
        vec3 r = reflect(-view, n);
        float fresnel = 0.08 + 0.6 * pow(1.0 - max(dot(view, n), 0.0), 3.0);
        vec3 body = mix(shallow, deep, smoothstep(0.02, 0.75, d)) * light;
        vec3 sky = mix(skyHorizon, skyTop, pow(clamp(r.y, 0.0, 1.0), 0.55));
        float az = atan(r.z, r.x);
        float ridge = 0.13 + 0.06 * sin(az * 3.0) + 0.035 * sin(az * 7.0 + 1.3) + 0.018 * sin(az * 19.0);
        vec3 mirrored = mix(mix(mountain, skyHorizon, 0.3 * light), sky, smoothstep(ridge - 0.08, ridge + 0.04, r.y));
        vec3 color = mix(body, mirrored, fresnel);
        color += sunColor * pow(max(dot(r, sunDir), 0.0), 260.0) * 2.2;
        float foam = (1.0 - smoothstep(0.0, 0.09, d)) * (0.55 + 0.45 * sin(time * 1.6 + (p.x + p.y) * 0.35));
        color = mix(color, vec3(0.92) * light, clamp(foam, 0.0, 1.0) * 0.5);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });

  const geometry = new THREE.PlaneGeometry(AREA.maxX - AREA.minX, AREA.maxZ - AREA.minZ);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set((AREA.minX + AREA.maxX) / 2, 0, (AREA.minZ + AREA.maxZ) / 2);

  return {
    mesh,
    update(time) {
      material.uniforms.time.value = time;
    },
    setDetail(on) {
      material.uniforms.detail.value = on ? 1 : 0;
    },
    applyTime(preset) {
      const u = material.uniforms;
      u.skyTop.value.setHex(preset.top);
      u.skyHorizon.value.setHex(preset.horizon);
      u.sunColor.value.setHex(preset.sun);
      u.sunDir.value.fromArray(preset.dir).normalize();
      u.light.value = preset.night ? 0.22 : Math.min(1, 0.45 + preset.intensity * 0.22);
      u.mountain.value.setHex(preset.night ? 0x070d12 : 0x21412f);
    }
  };
}
