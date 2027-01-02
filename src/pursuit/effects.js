// Partikel ringan (asap, percikan, debu, api nitro) dengan satu draw call per jenis.
import * as THREE from 'three';

const VERTEX = `
attribute float size;
attribute float alpha;
attribute vec3 tone;
varying float vAlpha;
varying vec3 vTone;
uniform float scale;
void main() {
  vAlpha = alpha;
  vTone = tone;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(256.0, size * scale / max(0.5, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = `
varying float vAlpha;
varying vec3 vTone;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5 || vAlpha <= 0.0) discard;
  gl_FragColor = vec4(vTone, vAlpha * smoothstep(0.5, 0.12, d));
  #include <colorspace_fragment>
}`;

const color = new THREE.Color();

export class Particles {
  constructor(capacity, { additive = false, gravity = 0, drag = 1.5 } = {}) {
    this.capacity = capacity;
    this.gravity = gravity;
    this.drag = drag;
    this.next = 0;
    this.alive = 0;
    const geometry = new THREE.BufferGeometry();
    const attribute = (size) => new THREE.BufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', attribute(3));
    geometry.setAttribute('tone', attribute(3));
    geometry.setAttribute('size', attribute(1));
    geometry.setAttribute('alpha', attribute(1));
    this.geometry = geometry;
    this.items = Array.from({ length: capacity }, () => ({ life: 0 }));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { scale: { value: 400 } }
    });
    this.object = new THREE.Points(geometry, this.material);
    this.object.frustumCulled = false;
  }

  emit(x, y, z, { vx = 0, vy = 0, vz = 0, spread = 0, life = 0.8, size = 1, grow = 0, hex = 0xffffff, alpha = 0.8 } = {}) {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    const p = this.items[i];
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx + (Math.random() - 0.5) * spread;
    p.vy = vy + (Math.random() - 0.5) * spread * 0.6;
    p.vz = vz + (Math.random() - 0.5) * spread;
    p.max = p.life = life * (0.7 + Math.random() * 0.6);
    p.size = size * (0.7 + Math.random() * 0.6);
    p.grow = grow;
    p.alpha = alpha;
    color.setHex(hex);
    this.geometry.attributes.tone.setXYZ(i, color.r, color.g, color.b);
    this.geometry.attributes.tone.needsUpdate = true;
    this.alive = this.capacity;
  }

  burst(x, y, z, count, options) {
    for (let i = 0; i < count; i++) this.emit(x, y, z, options);
  }

  update(dt, viewportHeight) {
    this.material.uniforms.scale.value = viewportHeight * 0.75;
    if (!this.alive) return;
    const { position, size, alpha } = this.geometry.attributes;
    let alive = 0;
    const keep = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.capacity; i++) {
      const p = this.items[i];
      if (p.life <= 0) {
        alpha.array[i] = 0;
        continue;
      }
      alive++;
      p.life -= dt;
      p.vx *= keep;
      p.vz *= keep;
      p.vy = p.vy * keep + this.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      position.setXYZ(i, p.x, p.y, p.z);
      size.array[i] = p.size + p.grow * (p.max - p.life);
      alpha.array[i] = Math.max(0, p.alpha * Math.min(1, (p.life / p.max) * 2));
    }
    this.alive = alive;
    position.needsUpdate = true;
    size.needsUpdate = true;
    alpha.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
