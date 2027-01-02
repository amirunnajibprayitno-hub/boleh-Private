// Isi satu petak peta 250 m: tanah, jalan dan marka, struktur, bangunan, dan benda berulang.
import * as THREE from 'three';
import { SIGN_TEXTS } from '../BuildingFactory.js';
import { linear } from './MeshWriter.js';
import { naturalHeight, waterDistance, districtAt, noise, smooth } from './terrain.js';

export const CHUNK = 250;
const GRID = 25;
const SURFACE = 0.04;
const PAINT = 0.065;
const WHITE = 0xe9e9e4;
const YELLOW = 0xe8b41c;
const CONCRETE = 0xc3c6ca;
const CONCRETE_DARK = 0x8f9297;

const GROUND = {
  downtown: 0x83868b, residential: 0x7f9a5e, industrial: 0x877e6e, park: 0x5a9940,
  harbor: 0x76756f, rice: 0x77954a, outskirts: 0x53793b, rural: 0x829a50
};

// base: [lebar trotoar/bahu di tiap sisi, warna]
const STYLE = {
  highway: { surface: 'road', base: [1.2, 0x8e9096], double: true, edges: true, lanes: [4, 8] },
  avenue: { surface: 'road', base: [3.5, 0xb4b6bb], double: true, edges: true, lanes: [3, 6], zebra: true },
  street: { surface: 'road', base: [2.5, 0xb4b6bb], center: [3, 4, YELLOW], zebra: true },
  local: { surface: 'road', base: [1.5, 0xa9aba6], center: [2, 5, WHITE] },
  ramp: { surface: 'road', base: [0.6, 0x8e9096], edges: true },
  rural: { surface: 'road', base: [1.2, 0x8f7a56], center: [3, 6, WHITE] },
  yard: { surface: 'yard', base: [0.6, 0x8b8a86], center: [3, 9, WHITE] },
  alley: { color: 0x75747a },
  pier: { color: 0xa9a8a2 },
  path: { color: 0xc7b48f }
};

export const hash = (x, z) => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

// Arah samping tiap titik jalan (dipakai semua pita jalan agar sambungannya rapat).
export function prepareRoads(graph) {
  for (const e of graph.edges) {
    const dirs = [];
    for (let i = 0; i < e.pts.length - 1; i++) {
      const a = e.pts[i];
      const b = e.pts[i + 1];
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      dirs.push([(b.x - a.x) / length, (b.z - a.z) / length]);
    }
    e.side = e.pts.map((p, i) => {
      const before = dirs[i - 1] ?? dirs[i];
      const after = dirs[i] ?? dirs[i - 1];
      let tx = before[0] + after[0];
      let tz = before[1] + after[1];
      const length = Math.hypot(tx, tz) || 1;
      tx /= length;
      tz /= length;
      const miter = 1 / Math.max(0.55, tx * after[0] + tz * after[1]);
      return [tz * miter, -tx * miter];
    });
  }
  for (const node of graph.nodes) node.half = Math.max(...node.edges.map((i) => graph.edges[i].width / 2));
}

// ---------- Tanah ----------
// Tanah tidak boleh menyembul menembus jalan di atasnya.
export function groundY(world, graph, x, z) {
  let y = world.terrain(x, z);
  for (const seg of graph.segmentsAt(x, z)) {
    const hit = graph.project(seg, x, z);
    if (hit.dist > seg.e.width / 2 + 7) continue;
    y = Math.min(y, hit.y - (seg.e.elevated ? 0.3 : 0.16));
  }
  return y;
}

export function groundColor(x, z, y) {
  const water = waterDistance(x, z);
  const hex = water < 0.5 ? 0x6b604a : water < 8 ? 0xc2b38c : GROUND[districtAt(x, z)];
  const [r, g, b] = linear(hex);
  const shade = 0.82 + noise(x / 41, z / 41) * 0.36;
  const high = smooth(14, 48, y) * 0.35; // puncak bukit tampak lebih kering
  return [(r + (0.17 - r) * high) * shade, (g + (0.19 - g) * high) * shade, (b + (0.08 - b) * high) * shade];
}

export function writeGround(writer, world, graph, x0, z0) {
  const step = CHUNK / GRID;
  const size = GRID + 3; // satu lingkar tambahan supaya normal antar petak mulus
  const heights = new Float32Array(size * size);
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size; j++) heights[i * size + j] = groundY(world, graph, x0 + (i - 1) * step, z0 + (j - 1) * step);
  }
  const base = writer.count;
  for (let i = 0; i <= GRID; i++) {
    for (let j = 0; j <= GRID; j++) {
      const x = x0 + i * step;
      const z = z0 + j * step;
      const k = (i + 1) * size + (j + 1);
      const nx = (heights[k - size] - heights[k + size]) / (2 * step);
      const nz = (heights[k - 1] - heights[k + 1]) / (2 * step);
      const length = Math.hypot(nx, 1, nz);
      writer.vertex(x, heights[k], z, nx / length, 1 / length, nz / length, x / 10, z / 10, groundColor(x, z, heights[k]));
    }
  }
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      const a = base + i * (GRID + 1) + j;
      const c = a + GRID + 1;
      writer.index.push(a, a + 1, c + 1, a, c + 1, c);
    }
  }
}

// ---------- Jalan ----------
function at(e, i, s, offset, lift) {
  const a = e.pts[i];
  const b = e.pts[i + 1];
  const na = e.side[i];
  const nb = e.side[i + 1];
  const t = (s - e.cum[i]) / (e.cum[i + 1] - e.cum[i] || 1);
  return [
    a.x + (b.x - a.x) * t + (na[0] + (nb[0] - na[0]) * t) * offset,
    a.y + (b.y - a.y) * t + lift,
    a.z + (b.z - a.z) * t + (na[1] + (nb[1] - na[1]) * t) * offset
  ];
}

// Pita datar dari s0 ke s1, antara dua geseran samping (from < to).
function strip(writer, e, i, s0, s1, from, to, lift, color) {
  writer.quad(at(e, i, s0, from, lift), at(e, i, s1, from, lift), at(e, i, s1, to, lift), at(e, i, s0, to, lift), color);
}

function markings(writer, graph, e, i, style) {
  const s0 = e.cum[i];
  const s1 = e.cum[i + 1];
  const nodeA = graph.nodes[e.a];
  const nodeB = graph.nodes[e.b];
  const trimA = nodeA.edges.length >= 3 ? nodeA.half + 2.5 : 0;
  const trimB = nodeB.edges.length >= 3 ? nodeB.half + 2.5 : 0;
  const end = e.length - trimB;
  const from = Math.max(s0, trimA);
  const to = Math.min(s1, end);
  const half = e.width / 2;
  const solid = (offset, color) => {
    if (to > from) strip(writer, e, i, from, to, offset - 0.09, offset + 0.09, PAINT, linear(color));
  };
  const dashed = (offset, dash, gap, color) => {
    const step = dash + gap;
    for (let s = trimA + Math.max(0, Math.ceil((s0 - trimA) / step)) * step; s < s1 && s < end; s += step) {
      strip(writer, e, i, s, Math.min(s + dash, s1, end), offset - 0.09, offset + 0.09, PAINT, linear(color));
    }
  };
  if (style.double) {
    solid(0.3, YELLOW);
    solid(-0.3, YELLOW);
  }
  if (style.edges) {
    solid(half - 0.55, WHITE);
    solid(-half + 0.55, WHITE);
  }
  if (style.lanes) {
    dashed(e.width / 4, style.lanes[0], style.lanes[1], WHITE);
    dashed(-e.width / 4, style.lanes[0], style.lanes[1], WHITE);
  }
  if (style.center) dashed(0, style.center[0], style.center[1], style.center[2]);
  // Zebra cross di persimpangan pusat kota.
  if (style.zebra && districtAt(e.pts[i].x, e.pts[i].z) === 'downtown') {
    for (const [s, active] of [[trimA - 1.3, trimA > 0], [end + 1.3, trimB > 0]]) {
      if (!active || s < s0 || s >= s1) continue;
      for (let o = -half + 0.9; o < half - 0.6; o += 1.5) strip(writer, e, i, s - 1.1, s + 1.1, o - 0.3, o + 0.3, PAINT, linear(WHITE));
    }
  }
}

// Sisi dan bawah jalan layang / jembatan / tanggul.
function deckSides(writer, e, i, offset, drop) {
  const s0 = e.cum[i];
  const s1 = e.cum[i + 1];
  const color = linear(CONCRETE_DARK);
  writer.quad(at(e, i, s1, offset, -drop), at(e, i, s0, offset, -drop), at(e, i, s0, offset, 0.016), at(e, i, s1, offset, 0.016), color);
  writer.quad(at(e, i, s0, -offset, -drop), at(e, i, s1, -offset, -drop), at(e, i, s1, -offset, 0.016), at(e, i, s0, -offset, 0.016), color);
  if (e.elevated) {
    writer.quad(at(e, i, s0, -offset, -drop), at(e, i, s0, offset, -drop), at(e, i, s1, offset, -drop), at(e, i, s1, -offset, -drop), color);
  }
}

export function writeRoads(writer, graph, cell) {
  const paint = writer('paint');
  for (const { e, i } of cell.segments) {
    const style = STYLE[e.type];
    const s0 = e.cum[i];
    const s1 = e.cum[i + 1];
    if (s1 - s0 < 0.05) continue;
    const half = e.width / 2;
    const a = e.pts[i];
    const b = e.pts[i + 1];
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    if (style.surface) {
      strip(paint, e, i, s0, s1, -half - style.base[0], half + style.base[0], 0.016, linear(style.base[1]));
      strip(writer(style.surface), e, i, s0, s1, -half, half, SURFACE, [1, 1, 1]);
      markings(writer('mark'), graph, e, i, style);
    } else {
      const color = e.type === 'path' && districtAt(mx, mz) === 'rice' ? 0x9b7c53 : style.color;
      strip(paint, e, i, s0, s1, -half, half, SURFACE - 0.012, linear(color));
    }
    const overWater = waterDistance(mx, mz) < 1.5;
    const above = (a.y + b.y) / 2 - (overWater ? -3 : naturalHeight(mx, mz));
    if (above > (e.elevated ? 0.6 : 1)) {
      deckSides(paint, e, i, half + (style.base?.[0] ?? 0), e.elevated ? 0.9 : Math.min(above + 0.2, 2.4));
      // Tiang jembatan di atas air.
      if (overWater && !e.elevated && Math.floor(s0 / 22) !== Math.floor(s1 / 22)) {
        paint.box(mx, (a.y + b.y) / 2 - 3, mz, e.width, 3.2, 1.6, Math.atan2(b.x - a.x, b.z - a.z), linear(CONCRETE_DARK));
      }
    }
  }

  // Cakram di simpul menutup celah sambungan dan persimpangan.
  for (const node of cell.nodes) {
    if (node.edges.length < 2) continue;
    const roads = node.edges.map((i) => graph.edges[i]);
    const paved = roads.filter((e) => STYLE[e.type].surface);
    const main = paved[0] ?? roads[0];
    const style = STYLE[main.type];
    const radius = Math.max(...(paved.length ? paved : roads).map((e) => e.width / 2));
    const target = style.surface ? writer(style.surface) : paint;
    const color = style.surface ? [1, 1, 1] : linear(style.color);
    const y = node.y + (style.surface ? SURFACE - 0.004 : SURFACE - 0.016);
    disc(target, node.x, y, node.z, radius, color);
    if (paved.length) {
      const widest = Math.max(...paved.map((e) => e.width / 2 + STYLE[e.type].base[0]));
      if (node.edges.length === 2) disc(paint, node.x, node.y + 0.01, node.z, widest, linear(style.base[1]));
    }
  }
}

function disc(writer, x, y, z, radius, color) {
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    const b = ((k + 1) / 14) * Math.PI * 2;
    writer.triangle([x, y, z], [x + Math.cos(b) * radius, y, z + Math.sin(b) * radius],
      [x + Math.cos(a) * radius, y, z + Math.sin(a) * radius], color);
  }
}

// ---------- Terowongan, pagar, tiang, ramp, lampu lalu lintas, sawah ----------
const COVER = [-40, -30, -18, -10, 0, 10, 18, 30, 40];

function coverPoint(world, graph, p, offset) {
  const x = p.x + Math.cos(p.yaw) * offset;
  const z = p.z - Math.sin(p.yaw) * offset;
  const y = Math.abs(offset) >= 40 ? groundY(world, graph, x, z) : Math.max(naturalHeight(x, z), p.y + 7.6);
  return [x, y, z];
}

function writeTunnel(writer, world, graph, cell) {
  const paint = writer('paint');
  const stone = linear(0x8d8a82);
  for (const { p, next, start, end } of cell.tunnel) {
    const s = Math.sin(p.yaw);
    const c = Math.cos(p.yaw);
    for (const side of [-1, 1]) {
      const o = side * (p.width / 2 + 1);
      paint.box(p.x + c * o, p.y + 3.5, p.z - s * o, 0.8, 7, 6.3, p.yaw, linear(0xb9b6ad));
    }
    paint.box(p.x, p.y + 7.3, p.z, p.width + 2.8, 0.6, 6.3, p.yaw, linear(0x77746e), true);
    writer('glow').box(p.x, p.y + 6.9, p.z, 1.4, 0.1, 0.6, p.yaw, [1, 1, 1], true);
    if (next) {
      for (let j = 0; j < COVER.length - 1; j++) {
        const a = coverPoint(world, graph, p, COVER[j]);
        const b = coverPoint(world, graph, next, COVER[j]);
        const d = coverPoint(world, graph, next, COVER[j + 1]);
        const e = coverPoint(world, graph, p, COVER[j + 1]);
        paint.quad(a, b, d, e, groundColor(a[0], a[2], a[1]));
      }
    }
    // Mulut terowongan: dinding batu dari atas bukaan sampai permukaan bukit.
    if (start || end) {
      const face = writer('paintDouble');
      for (let j = 0; j < COVER.length - 1; j++) {
        const a = coverPoint(world, graph, p, COVER[j]);
        const b = coverPoint(world, graph, p, COVER[j + 1]);
        const open = Math.abs(COVER[j]) <= 10 && Math.abs(COVER[j + 1]) <= 10;
        const floor = open ? p.y + 7 : p.y - 0.3;
        face.quad([a[0], floor, a[2]], [b[0], floor, b[2]], [b[0], Math.max(floor, b[1]), b[2]], [a[0], Math.max(floor, a[1]), a[2]], stone);
      }
    }
  }
}

export function writeStructures(writer, world, graph, cell) {
  const paint = writer('paint');
  for (const b of cell.barriers) paint.box(b.x, b.y + 0.45, b.z, 0.4, 0.9, b.len, b.yaw, linear(CONCRETE));
  for (const p of cell.pillars) {
    paint.box(p.x, (p.y + p.top) / 2, p.z, 2.4, p.top - p.y + 0.2, 1.6, p.yaw, linear(CONCRETE_DARK));
    paint.box(p.x, p.top - 0.2, p.z, 5, 0.7, 1.9, p.yaw, linear(CONCRETE_DARK), true);
  }
  writeTunnel(writer, world, graph, cell);

  for (const r of cell.ramps) {
    const P = paint.frame(r.x, r.base, r.z, r.yaw);
    const x = r.width / 2;
    const z = r.length / 2;
    const h = r.height;
    paint.quad(P(-x, 0.02, -z), P(-x, h, z), P(x, h, z), P(x, 0.02, -z), linear(0xe08a1e));
    paint.quad(P(-x, -0.2, z), P(x, -0.2, z), P(x, h, z), P(-x, h, z), linear(0x3a3c41));
    paint.triangle(P(x, 0, -z), P(x, h, z), P(x, -0.1, z), linear(0x4a4c52));
    paint.triangle(P(-x, 0, -z), P(-x, -0.1, z), P(-x, h, z), linear(0x4a4c52));
    for (const o of [-x + 0.5, x - 0.5]) {
      paint.quad(P(o - 0.22, 0.06, -z), P(o - 0.22, h + 0.04, z), P(o + 0.22, h + 0.04, z), P(o + 0.22, 0.06, -z), linear(WHITE));
    }
  }

  for (const s of cell.signals) {
    paint.box(s.x, s.y + 2.4, s.z, 0.18, 4.8, 0.18, 0, linear(0x45484f));
    paint.box(s.x, s.y + 5.15, s.z, 0.45, 1.15, 0.45, 0, linear(0x1c1e22));
    writer(s.axis ? 'redLight' : 'greenLight').box(s.x, s.y + (s.axis ? 5.5 : 4.8), s.z, 0.5, 0.26, 0.5, 0, [1, 1, 1]);
  }

  for (const p of cell.paddies) writePaddy(writer, world, graph, p);
  for (const lot of cell.lots) writeLot(writer('mark'), world, graph, lot);
}

function writeLot(writer, world, graph, lot) {
  const y = groundY(world, graph, lot.x, lot.z) + 0.03;
  const flat = (x0, z0, x1, z1, lift, color) =>
    writer.quad([x0, y + lift, z0], [x0, y + lift, z1], [x1, y + lift, z1], [x1, y + lift, z0], linear(color));
  if (lot.kind === 'parking') {
    flat(lot.x - 11.5, lot.z - 10.5, lot.x + 11.5, lot.z + 10.5, 0, 0x55585e);
    for (const row of [-6.5, 6.5]) {
      for (let i = -3.5; i <= 3.5; i++) flat(lot.x + i * 3.1 - 0.07, lot.z + row - 2.4, lot.x + i * 3.1 + 0.07, lot.z + row + 2.4, 0.015, WHITE);
    }
    return;
  }
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const x = lot.x - 11 + i * 5.5;
      const z = lot.z - 11 + j * 5.5;
      flat(x, z, x + 5.5, z + 5.5, 0, (i + j) % 2 ? 0xab9a86 : 0xc9c0b2);
    }
  }
  flat(lot.x - 3, lot.z - 3, lot.x + 3, lot.z + 3, 0.015, 0x6b4f34);
  flat(lot.x - 2.4, lot.z - 2.4, lot.x + 2.4, lot.z + 2.4, 0.03, 0x4f8f3a);
}

function writePaddy(writer, world, graph, p) {
  const field = writer('paddy');
  const paint = writer('paint');
  const water = writer('water');
  const [r, g, b] = linear(p.color);
  const y = groundY(world, graph, p.x, p.z) + 0.09 + Math.max(0, p.rise);
  const nx = 4;
  const nz = 3;
  const x0 = p.x - p.w / 2;
  const z0 = p.z - p.d / 2;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const ax = x0 + (p.w * i) / nx;
      const bx = x0 + (p.w * (i + 1)) / nx;
      const az = z0 + (p.d * j) / nz;
      const bz = z0 + (p.d * (j + 1)) / nz;
      const k = 0.86 + hash(ax, az) * 0.3;
      field.quad([ax, y, az], [ax, y, bz], [bx, y, bz], [bx, y, az], [r * k, g * k, b * k],
        [[ax / 6, az / 6], [ax / 6, bz / 6], [bx / 6, bz / 6], [bx / 6, az / 6]]);
    }
  }
  const dike = linear(0x8a7048);
  paint.box(p.x, y, p.z - p.d / 2 - 0.3, p.w + 1.2, 0.34, 0.7, 0, dike);
  paint.box(p.x, y, p.z + p.d / 2 + 0.3, p.w + 1.2, 0.34, 0.7, 0, dike);
  paint.box(p.x - p.w / 2 - 0.3, y, p.z, 0.7, 0.34, p.d, 0, dike);
  paint.box(p.x + p.w / 2 + 0.3, y, p.z, 0.7, 0.34, p.d, 0, dike);
  // Saluran irigasi di sebagian pematang.
  if (hash(p.x, p.z) < 0.3) {
    const a = p.z + p.d / 2 + 0.9;
    water.quad([x0, y + 0.02, a], [x0, y + 0.02, a + 1.3], [x0 + p.w, y + 0.02, a + 1.3], [x0 + p.w, y + 0.02, a], [1, 1, 1]);
  }
}

// ---------- Bangunan ----------
export function writeBuildings(writer, graph, cell) {
  const paint = writer('paint');
  for (const b of cell.buildings) {
    const tint = linear(b.color);
    const base = b.y - 0.8; // pondasi sedikit tertanam agar tidak melayang di lereng
    const height = b.h + 0.8;
    const top = base + height;
    const x = b.d / 2;
    const z = b.w / 2;
    writer(b.style).walls(b.x, base, b.z, b.d, height, b.w, b.yaw, tint);
    const P = paint.frame(b.x, top, b.z, b.yaw);
    const roofColor = b.kind === 'house' ? linear(b.roof) : linear(0x565a61);
    if (b.kind === 'house') {
      const e = 0.45;
      const rise = 1.7;
      paint.quad(P(x + e, -0.1, z + e), P(x + e, -0.1, -z - e), P(0, rise, -z - e), P(0, rise, z + e), roofColor);
      paint.quad(P(-x - e, -0.1, -z - e), P(-x - e, -0.1, z + e), P(0, rise, z + e), P(0, rise, -z - e), roofColor);
      paint.triangle(P(-x, 0, z), P(x, 0, z), P(0, rise, z), tint);
      paint.triangle(P(x, 0, -z), P(-x, 0, -z), P(0, rise, -z), tint);
    } else {
      paint.quad(P(-x, 0, -z), P(-x, 0, z), P(x, 0, z), P(x, 0, -z), roofColor);
      const trim = linear(0x787d86);
      paint.box(b.x, top + 0.2, b.z, b.d + 0.4, 0.5, 0.4, b.yaw, trim);
      const side = Math.cos(b.yaw);
      const forward = Math.sin(b.yaw);
      for (const k of [-1, 1]) {
        paint.box(b.x + forward * z * k, top + 0.2, b.z + side * z * k, b.d + 0.4, 0.5, 0.4, b.yaw, trim);
        paint.box(b.x + side * x * k, top + 0.2, b.z - forward * x * k, 0.4, 0.5, b.w, b.yaw, trim);
      }
      // Mahkota bertingkat agar siluet menara tidak seragam.
      if (b.kind === 'tower' && b.h > 62) {
        const crown = 5 + hash(b.x, b.z) * 9;
        writer(b.style).walls(b.x, top, b.z, b.d * 0.6, crown, b.w * 0.6, b.yaw, tint);
        paint.box(b.x, top + crown + 0.3, b.z, b.d * 0.62, 0.6, b.w * 0.62, b.yaw, roofColor);
        if (b.h > 95) paint.box(b.x, top + crown + 7, b.z, 0.4, 13, 0.4, b.yaw, linear(0xc8322b));
      } else if (b.h > 14) {
        paint.box(b.x, top + 0.9, b.z, b.d * 0.3, 1.8, b.w * 0.25, b.yaw, linear(0x9a9ea6));
      }
    }
    if (b.kind === 'shop') shopSign(writer('sign'), graph, b);
  }
}

// Papan nama toko menghadap jalan terdekat.
function shopSign(writer, graph, b) {
  const road = graph.nearest(b.x, b.z, null, 60);
  if (!road) return;
  const side = (road.x - b.x) * Math.cos(b.yaw) - (road.z - b.z) * Math.sin(b.yaw) >= 0 ? 1 : -1;
  const P = writer.frame(b.x, b.y, b.z, b.yaw);
  const x = side * (b.d / 2 + 0.08);
  const half = Math.min(b.w * 0.42, 4);
  const index = Math.floor(hash(b.x, b.z) * SIGN_TEXTS.length);
  const v0 = (SIGN_TEXTS.length - 1 - index) / SIGN_TEXTS.length;
  const v1 = v0 + 1 / SIGN_TEXTS.length;
  const uvs = [[0, v0], [1, v0], [1, v1], [0, v1]];
  writer.quad(P(x, 3, half * side), P(x, 3, -half * side), P(x, 4.3, -half * side), P(x, 4.3, half * side), [1, 1, 1], uvs);
}

// ---------- Benda berulang ----------
const dummy = new THREE.Object3D();
const tone = new THREE.Color();

function instanced(geometry, material, items, place, color = null, shadow = false) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  items.forEach((item, i) => {
    dummy.position.set(item.x, item.y, item.z);
    dummy.rotation.set(0, item.yaw ?? 0, 0);
    dummy.scale.set(1, 1, 1);
    place?.(item);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (color) mesh.setColorAt(i, color(item));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  mesh.matrixAutoUpdate = false;
  mesh.computeBoundingSphere();
  return mesh;
}

export function createInstances(cell, models, materials, detail) {
  const meshes = [];
  const push = (mesh) => mesh && meshes.push(mesh);
  for (const kind of ['broad', 'pine', 'palm']) {
    push(instanced(models[kind], materials.paint, cell.trees.filter((t) => t.kind === kind), (t) => {
      dummy.rotation.y = hash(t.x, t.z) * 6.28;
      dummy.scale.setScalar(t.s);
    }, (t) => tone.setScalar(0.82 + hash(t.z, t.x) * 0.36), true));
  }
  if (detail) {
    push(instanced(models.pole, materials.paint, cell.lamps, null));
    push(instanced(models.bulb, materials.glow, cell.lamps, null));
  } else push(instanced(models.pole, materials.paint, cell.lamps, null));
  const props = (kind) => cell.props.filter((p) => p.kind === kind);
  push(instanced(models.car, materials.paint, props('car'), null, (p) => tone.setHex(p.color), true));
  push(instanced(models.truck, materials.paint, props('truck'), null, (p) => tone.setHex(p.color), true));
  push(instanced(models.container, materials.paint, props('container'), (p) => {
    dummy.position.y += p.level * 2.6;
  }, (p) => tone.setHex(p.color), true));
  push(instanced(models.hut, materials.paint, props('hut'), null, null, true));
  push(instanced(models.stack, materials.paint, props('stack'), (p) => dummy.scale.set(1.5, p.h, 1.5), null, true));
  return meshes;
}
