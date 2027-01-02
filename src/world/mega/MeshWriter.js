// Penampung vertex mentah: jauh lebih ringan daripada membuat ribuan geometri lalu menggabungkannya,
// sehingga satu petak peta bisa dibangun sambil bermain tanpa tersendat.
import * as THREE from 'three';

const colors = new Map();
const tmp = new THREE.Color();

// Warna heksadesimal ke linear (ruang warna yang dipakai atribut vertex).
export function linear(hex) {
  let value = colors.get(hex);
  if (!value) {
    tmp.setHex(hex);
    colors.set(hex, (value = [tmp.r, tmp.g, tmp.b]));
  }
  return value;
}

export class MeshWriter {
  constructor() {
    this.position = [];
    this.normal = [];
    this.uv = [];
    this.color = [];
    this.index = [];
  }

  get count() {
    return this.position.length / 3;
  }

  vertex(x, y, z, nx, ny, nz, u, v, color) {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.uv.push(u, v);
    this.color.push(color[0], color[1], color[2]);
  }

  // Empat sudut berlawanan arah jarum jam dilihat dari sisi depan. Tanpa `uvs`, UV mengikuti dunia.
  quad(a, b, c, d, color, uvs = null) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const vz = d[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const base = this.count;
    const points = [a, b, c, d];
    for (let i = 0; i < 4; i++) {
      const p = points[i];
      this.vertex(p[0], p[1], p[2], nx, ny, nz, uvs ? uvs[i][0] : p[0] / 10, uvs ? uvs[i][1] : p[2] / 10, color);
    }
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  triangle(a, b, c, color) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const base = this.count;
    for (const p of [a, b, c]) this.vertex(p[0], p[1], p[2], nx, ny, nz, p[0] / 10, p[2] / 10, color);
    this.index.push(base, base + 1, base + 2);
  }

  // Sumbu lokal: z searah `yaw`, x ke samping kiri arah itu.
  frame(cx, cy, cz, yaw) {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    return (x, y, z) => [cx + c * x + s * z, cy + y, cz - s * x + c * z];
  }

  box(cx, cy, cz, sx, sy, sz, yaw, color, bottom = false) {
    const P = this.frame(cx, cy, cz, yaw);
    const x = sx / 2;
    const y = sy / 2;
    const z = sz / 2;
    this.quad(P(-x, y, -z), P(-x, y, z), P(x, y, z), P(x, y, -z), color);
    this.quad(P(-x, -y, z), P(x, -y, z), P(x, y, z), P(-x, y, z), color);
    this.quad(P(x, -y, -z), P(-x, -y, -z), P(-x, y, -z), P(x, y, -z), color);
    this.quad(P(x, -y, z), P(x, -y, -z), P(x, y, -z), P(x, y, z), color);
    this.quad(P(-x, -y, -z), P(-x, -y, z), P(-x, y, z), P(-x, y, -z), color);
    if (bottom) this.quad(P(-x, -y, -z), P(x, -y, -z), P(x, -y, z), P(-x, -y, z), color);
  }

  // Empat dinding bertekstur jendela (1 ubin = 12 m), sama seperti fasad di peta kota.
  walls(cx, y, cz, sx, h, sz, yaw, color) {
    const P = this.frame(cx, y, cz, yaw);
    const x = sx / 2;
    const z = sz / 2;
    const v = Math.max(1, Math.round(h / 3)) / 4;
    const face = (a, b, length) => {
      const u = Math.max(1, Math.round(length / 3)) / 4;
      this.quad(P(a[0], 0, a[1]), P(b[0], 0, b[1]), P(b[0], h, b[1]), P(a[0], h, a[1]), color,
        [[0, 0], [u, 0], [u, v], [0, v]]);
    };
    face([-x, z], [x, z], sx);
    face([x, z], [x, -z], sz);
    face([x, -z], [-x, -z], sx);
    face([-x, -z], [-x, z], sz);
  }

  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
