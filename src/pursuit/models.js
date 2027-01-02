// Model prosedural kendaraan pengejar, lalu lintas, dan item jatuh (geometri bersama, warna per vertex).
// Bisa diganti model GLB nanti: cukup ubah pembuat di berkas ini.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshWriter, linear } from '../world/mega/MeshWriter.js';
import { UNITS } from './config.js';

const GLASS = 0x17202c;
const DARK = 0x14161a;
const RIM = 0x9aa1ab;
const cache = new Map();
const cached = (key, build) => cache.get(key) ?? cache.set(key, build()).get(key);

// Geometri Three.js diberi warna seragam agar bisa digabung dengan hasil MeshWriter.
function tint(geometry, hex) {
  const [r, g, b] = linear(hex);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

class Builder {
  constructor() {
    this.body = new MeshWriter();
    this.glow = new MeshWriter();
    this.extra = [];
    this.glowExtra = [];
  }

  box(x, y, z, w, h, d, color) {
    this.body.box(x, y, z, w, h, d, 0, linear(color), true);
  }

  lamp(x, y, z, w, h, d, color) {
    this.glow.box(x, y, z, w, h, d, 0, linear(color), true);
  }

  wheel(x, z, radius = 0.36, width = 0.3) {
    const tire = tint(new THREE.CylinderGeometry(radius, radius, width, 12), DARK);
    tire.rotateZ(Math.PI / 2);
    tire.translate(x, radius, z);
    const rim = tint(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.02, 8), RIM);
    rim.rotateZ(Math.PI / 2);
    rim.translate(x, radius, z);
    this.extra.push(tire, rim);
  }

  shape(geometry, color, glow = false) {
    (glow ? this.glowExtra : this.extra).push(tint(geometry, color));
  }

  // Bidang miring (hidung baji): dari (y0, z0) ke (y1, z1) selebar `w`.
  slope(w, y0, z0, y1, z1, color) {
    const x = w / 2;
    this.body.quad([-x, y0, z0], [x, y0, z0], [x, y1, z1], [-x, y1, z1], linear(color));
  }

  finish() {
    const merge = (writer, extra) => {
      const parts = [...extra];
      if (writer.count) parts.unshift(writer.geometry());
      if (!parts.length) return null;
      const merged = mergeGeometries(parts);
      parts.forEach((g) => g.dispose());
      return merged;
    };
    return { body: merge(this.body, this.extra), glow: merge(this.glow, this.glowExtra) };
  }
}

function headTail(b, w, y, front, rear) {
  for (const side of [-1, 1]) {
    b.lamp(side * (w / 2 - 0.35), y, front, 0.42, 0.14, 0.04, 0xfff4d6);
    b.lamp(side * (w / 2 - 0.32), y, rear, 0.4, 0.14, 0.04, 0xff2a1f);
  }
}

const SHAPES = {
  sedan(b, body, accent) {
    b.box(0, 0.64, 0, 1.9, 0.5, 4.4, body);
    b.box(0, 0.68, -0.2, 1.93, 0.42, 1.9, accent);
    b.box(0, 1.15, -0.25, 1.7, 0.52, 2.1, GLASS);
    b.box(0, 1.45, -0.3, 1.66, 0.09, 1.7, accent);
    b.box(0, 0.48, 2.22, 1.92, 0.26, 0.14, DARK);
    b.box(0, 0.48, -2.22, 1.92, 0.26, 0.14, DARK);
    for (const x of [-0.86, 0.86]) for (const z of [-1.4, 1.4]) b.wheel(x, z);
    headTail(b, 1.9, 0.74, 2.22, -2.22);
    return { bar: [0.34, 1.57, -0.3], height: 1.6 };
  },
  hatch(b, body, accent) {
    b.box(0, 0.64, 0, 1.85, 0.5, 3.9, body);
    b.box(0, 0.74, 0, 1.88, 0.18, 3.5, accent);
    b.box(0, 1.17, -0.4, 1.72, 0.58, 2.3, GLASS);
    b.box(0, 1.5, -0.45, 1.68, 0.09, 2.05, body);
    for (const x of [-0.84, 0.84]) for (const z of [-1.3, 1.3]) b.wheel(x, z, 0.34);
    headTail(b, 1.85, 0.72, 1.97, -1.97);
    return { bar: [0.34, 1.63, -0.4], height: 1.65 };
  },
  suv(b, body, accent) {
    b.box(0, 0.86, 0, 2.02, 0.7, 4.6, body);
    b.box(0, 0.86, -0.3, 2.05, 0.28, 2.6, accent);
    b.box(0, 1.47, -0.5, 1.9, 0.54, 2.9, GLASS);
    b.box(0, 1.8, -0.55, 1.92, 0.14, 2.95, body);
    for (const x of [-0.6, 0, 0.6]) b.box(x, 0.86, 2.38, 0.09, 0.62, 0.09, DARK);
    b.box(0, 1.14, 2.38, 1.5, 0.09, 0.09, DARK);
    for (const x of [-0.92, 0.92]) for (const z of [-1.5, 1.5]) b.wheel(x, z, 0.45, 0.36);
    headTail(b, 2.02, 0.98, 2.32, -2.32);
    return { bar: [0.4, 1.94, -0.2], height: 1.9 };
  },
  sport(b, body, accent) {
    b.box(0, 0.56, 0, 1.98, 0.38, 4.5, body);
    b.box(0, 0.76, 1.35, 1.8, 0.06, 1.7, body);
    b.box(0, 0.795, 1.35, 0.44, 0.02, 1.72, accent);
    b.box(0, 0.94, -0.35, 1.6, 0.4, 1.8, GLASS);
    b.box(0, 1.17, -0.45, 1.5, 0.07, 1.15, body);
    b.box(0, 1.06, -2.12, 1.86, 0.07, 0.34, accent);
    for (const x of [-0.7, 0.7]) b.box(x, 0.9, -2.08, 0.08, 0.28, 0.16, DARK);
    for (const x of [-0.9, 0.9]) for (const z of [-1.45, 1.45]) b.wheel(x, z, 0.36, 0.34);
    headTail(b, 1.98, 0.64, 2.27, -2.27);
    return { bar: [0.3, 1.25, -0.4], height: 1.25 };
  },
  jeep(b, body, accent) {
    b.box(0, 0.86, 0, 1.95, 0.55, 3.9, body);
    b.box(0, 1.2, 1.3, 1.7, 0.2, 1.2, body);
    b.box(0, 1.47, 0.62, 1.86, 0.5, 0.08, GLASS);
    b.box(0, 1.74, 0.62, 1.9, 0.08, 0.1, accent);
    for (const x of [-0.9, 0.9]) {
      b.box(x, 1.5, -0.7, 0.1, 0.75, 0.1, accent);
      b.box(x, 1.18, -0.6, 0.12, 0.12, 2.4, accent);
    }
    b.box(0, 1.88, -0.7, 1.9, 0.1, 0.1, accent);
    b.box(-0.35, 1.3, -1.35, 0.7, 0.4, 0.6, accent);
    b.shape(new THREE.TorusGeometry(0.34, 0.13, 8, 14).translate(0.3, 1.1, -2.08), DARK);
    for (const x of [-0.95, 0.95]) for (const z of [-1.28, 1.28]) b.wheel(x, z, 0.5, 0.38);
    headTail(b, 1.9, 0.98, 1.97, -1.97);
    return { bar: [0.4, 2.0, -0.7], height: 2 };
  },
  apc(b, body, accent) {
    b.box(0, 1.08, -0.3, 2.3, 0.85, 4.4, body);
    b.slope(2.3, 0.66, 2.75, 1.5, 1.9, body);
    b.slope(2.3, 1.5, -2.5, 0.66, -2.75, body);
    b.box(0, 0.66, 2.3, 2.3, 0.18, 0.9, accent);
    b.box(0, 1.7, -0.5, 1.5, 0.45, 1.6, body);
    b.box(0, 1.72, 0.32, 1.1, 0.14, 0.06, GLASS);
    b.box(0, 1.75, 0.95, 0.16, 0.16, 1.3, accent);
    for (const x of [-1.16, 1.16]) {
      b.box(x, 1.18, -0.2, 0.06, 0.2, 3.6, accent);
      for (const z of [-1.75, 0, 1.75]) b.wheel(x, z, 0.5, 0.4);
    }
    headTail(b, 2.2, 1.05, 2.5, -2.6);
    return { bar: [0.45, 2.02, -0.6], height: 2.1 };
  },
  support(b, body, accent) {
    b.box(0, 1.5, 1.75, 2.2, 1.35, 1.65, body);
    b.box(0, 1.85, 2.59, 1.9, 0.5, 0.04, GLASS);
    b.box(0, 0.86, 0.1, 2.1, 0.3, 5.2, DARK);
    b.box(0, 1.75, -0.95, 2.28, 1.45, 3.2, accent);
    b.box(0, 2.52, -0.95, 1.9, 0.14, 3.2, accent);
    for (const x of [-1, 1]) for (const z of [-2, -0.7, 1.9]) b.wheel(x, z, 0.5, 0.38);
    headTail(b, 2.2, 1.05, 2.61, -2.57);
    return { bar: [0.5, 2.25, 1.75], height: 2.5 };
  },
  hover(b, body, accent) {
    b.shape(new THREE.SphereGeometry(1, 20, 12).scale(1.05, 0.4, 2.35).translate(0, 0.95, 0), body);
    b.shape(new THREE.SphereGeometry(1, 16, 8).scale(0.6, 0.34, 0.9).translate(0, 1.22, -0.1), 0x0b1f2a);
    for (const side of [-1, 1]) {
      b.shape(new THREE.CapsuleGeometry(0.28, 2.1, 4, 10).rotateX(Math.PI / 2).translate(side * 1.22, 0.8, -0.3), 0x2a1660);
      b.shape(new THREE.BoxGeometry(0.5, 0.1, 0.9).translate(side * 0.95, 0.84, -0.3), body);
      b.shape(new THREE.BoxGeometry(0.07, 0.07, 2.3).translate(side * 1.52, 0.8, -0.3), accent, true);
      b.shape(new THREE.CircleGeometry(0.24, 12).rotateY(Math.PI).translate(side * 1.22, 0.8, -1.65), accent, true);
    }
    b.shape(new THREE.TorusGeometry(0.85, 0.07, 6, 24).rotateX(Math.PI / 2).scale(1, 1, 1.9).translate(0, 0.62, 0), accent, true);
    headTail(b, 1.6, 0.98, 2.2, -2.25);
    return { bar: [0.4, 1.58, -0.2], height: 1.6 };
  }
};

const BARS = {
  police: [0xff2020, 0x2060ff],
  fbi: [0xff2020, 0x3a7bff],
  military: [0xffb000, 0xffe080],
  alien: [0x37f7c8, 0xc86bff]
};

export function pursuerModel(type) {
  return cached(`unit:${type}`, () => {
    const cfg = UNITS[type];
    const b = new Builder();
    const info = SHAPES[cfg.kind](b, cfg.color, cfg.accent);
    const { body, glow } = b.finish();
    const [x, y, z] = info.bar;
    const lamps = [-1, 1].map((side) => {
      const geometry = new THREE.BoxGeometry(cfg.family === 'alien' ? 0.3 : 0.52, 0.16, 0.3);
      geometry.translate(side * x, y, z);
      return geometry;
    });
    return { body, glow, lamps, colors: BARS[cfg.family], height: info.height };
  });
}

export function saucerModel() {
  return cached('saucer', () => {
    const cfg = UNITS.alienSaucer;
    const b = new Builder();
    b.shape(new THREE.CylinderGeometry(1.5, 3.3, 0.55, 24).translate(0, 0.28, 0), cfg.color);
    b.shape(new THREE.CylinderGeometry(3.3, 1.4, 0.5, 24).translate(0, -0.24, 0), 0x5b6478);
    b.shape(new THREE.SphereGeometry(1.25, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.5, 0), cfg.accent, true);
    b.shape(new THREE.TorusGeometry(3.3, 0.09, 6, 32).rotateX(Math.PI / 2), cfg.accent, true);
    b.shape(new THREE.CircleGeometry(1.1, 20).rotateX(Math.PI / 2).translate(0, -0.5, 0), 0xc86bff, true);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      b.shape(new THREE.SphereGeometry(0.17, 8, 6).translate(Math.sin(a) * 2.75, -0.2, Math.cos(a) * 2.75), i % 2 ? 0xc86bff : 0xffffff, true);
    }
    return b.finish();
  });
}

// Lalu lintas: badan putih diwarnai per instance; kaca dan roda tetap gelap.
export function trafficModel(kind) {
  return cached(`traffic:${kind}`, () => {
    const b = new Builder();
    const white = 0xffffff;
    if (kind === 'sedan') SHAPES.sedan(b, white, white);
    else if (kind === 'suv') SHAPES.suv(b, white, white);
    else if (kind === 'hatch') SHAPES.hatch(b, white, white);
    else if (kind === 'van') {
      b.box(0, 1.2, -0.2, 2.02, 1.45, 4.5, white);
      b.box(0, 0.86, 2.25, 2, 0.75, 0.5, white);
      b.box(0, 1.55, 2.07, 1.86, 0.55, 0.05, GLASS);
      for (const x of [-1.02, 1.02]) b.box(x, 1.55, 1.3, 0.02, 0.5, 1.1, GLASS);
      for (const x of [-0.9, 0.9]) for (const z of [-1.6, 1.6]) b.wheel(x, z, 0.38);
      headTail(b, 2, 0.85, 2.51, -2.47);
    } else if (kind === 'truck') {
      b.box(0, 1.35, 2.15, 2.2, 1.5, 1.7, white);
      b.box(0, 1.75, 3.01, 1.95, 0.55, 0.04, GLASS);
      b.box(0, 0.75, -0.2, 2, 0.28, 5.8, DARK);
      b.box(0, 1.95, -0.85, 2.35, 2, 4.1, 0xd8dade);
      for (const x of [-1, 1]) for (const z of [-2.1, 2.2]) b.wheel(x, z, 0.5, 0.4);
      headTail(b, 2.2, 0.95, 3.02, -2.92);
    } else {
      b.box(0, 1.6, 0, 2.5, 2.25, 9.4, white);
      b.box(0, 2.08, -0.2, 2.53, 0.75, 8.2, GLASS);
      b.box(0, 1.95, 4.71, 2.3, 1.2, 0.04, GLASS);
      b.box(0, 2.8, 0, 2.2, 0.16, 8.6, 0xd8dade);
      for (const x of [-1.16, 1.16]) for (const z of [-3.1, 3.2]) b.wheel(x, z, 0.52, 0.36);
      headTail(b, 2.5, 0.85, 4.72, -4.72);
    }
    return b.finish();
  });
}
