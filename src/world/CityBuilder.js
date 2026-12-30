// Membangun seluruh kota: jalan, marka, kanal + jembatan, terowongan, 36 blok, dan properti jalan.
import * as THREE from 'three';
import {
  GeometryBatcher, createWorldMaterials, createRandom, canvasTexture,
  box, slab, colorize, facadeWalls, gableRoof, signPlane, createStartMaterials
} from './BuildingFactory.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  LINES, WIDTHS, SIDEWALK, CANAL, TUNNEL, halfRoad, corridorHalf, heightAt, bridgeProfile, nearestRoadPose
} from './RoadSystem.js';
import { CollisionWorld } from './CollisionWorld.js';
import { buildWorldBounds, isOutOfBounds, BOUND } from './WorldBounds.js';

// Baris pertama adalah sisi selatan (z negatif).
const LAYOUT = [
  ['house', 'house', 'parking', 'office', 'park', 'house'],
  ['house', 'gas', 'office', 'parking', 'shops', 'house'],
  ['shops', 'park', 'downtown', 'downtown', 'gas', 'office'],
  ['office', 'shops', 'downtown', 'downtown', 'office', 'house'],
  ['canal', 'canal', 'canal', 'canal', 'canal', 'canal'],
  ['house', 'house', 'shops', 'shops', 'house', 'park']
];
const SKYLINE_CHUNK = 9;
const RAMP0 = CANAL.z - CANAL.ramp;
const RAMP1 = CANAL.z + CANAL.ramp;
const WATER0 = CANAL.z - CANAL.half;
const WATER1 = CANAL.z + CANAL.half;

const chunkAxis = (v) => Math.min(2, Math.max(0, Math.floor((v + 300) / 200)));
const chunkOf = (x, z) =>
  Math.abs(x) > 310 || Math.abs(z) > 310 ? SKYLINE_CHUNK : chunkAxis(x) * 3 + chunkAxis(z);
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 16));

// Bidang jalan yang mengikuti profil ketinggian; UV memakai koordinat dunia.
function ribbon(x0, x1, z0, z1, segments, lift, alongZ = true) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pts = alongZ
      ? [[x0, z0 + (z1 - z0) * t], [x1, z0 + (z1 - z0) * t]]
      : [[x0 + (x1 - x0) * t, z1], [x0 + (x1 - x0) * t, z0]];
    for (const [x, z] of pts) {
      positions.push(x, lift(x, z), z);
      uvs.push(x / 10, z / 10);
    }
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return colorize(geometry, '#ffffff');
}

// Dinding vertikal dua sisi di sepanjang Z, dari bottom(z) sampai top(z).
function sideWall(x, z0, z1, bottom, top, color, segments) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const z = z0 + ((z1 - z0) * i) / segments;
    positions.push(x, bottom(z), z, x, top(z), z);
    uvs.push(i, 0, i, 1);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return colorize(geometry, color);
}

export class CityBuilder {
  constructor() {
    this.group = new THREE.Group();
    this.collision = Object.assign(new CollisionWorld(heightAt), { isOutOfBounds, nearestRoadPose });
    this.random = createRandom(2026);
    this.batcher = new GeometryBatcher(chunkOf);
    this.chunks = [];
    for (let i = 0; i < 10; i++) {
      const group = new THREE.Group();
      const detail = new THREE.Group();
      group.add(detail);
      this.group.add(group);
      this.chunks.push({
        group,
        detail,
        x: i === SKYLINE_CHUNK ? 0 : Math.floor(i / 3) * 200 - 200,
        z: i === SKYLINE_CHUNK ? 0 : (i % 3) * 200 - 200
      });
    }
    this.instances = new Map();
    this.nightMeshes = [];
    this.renderDistance = 340;
    this.showDetail = true;
    this.built = false;
    const across = (p) => [{ x: -295, z: p }, { x: 295, z: p }];
    this.minimap = {
      water: [[{ x: -300, z: WATER0 }, { x: 300, z: WATER0 }, { x: 300, z: WATER1 }, { x: -300, z: WATER1 }]],
      roads: LINES.flatMap((p, i) => [
        { points: [{ x: p, z: -295 }, { x: p, z: 295 }], width: WIDTHS[i] },
        { points: across(p), width: WIDTHS[i] }
      ]),
      finish: { x: 0, z: -48 },
      scale: 1
    };
  }

  fogRange(renderDistance) {
    return { near: renderDistance * 0.35, far: renderDistance };
  }

  applyTime() {}

  ambientAt() {
    return null;
  }

  areaAt() {
    return null;
  }

  async build(onProgress = () => {}) {
    const steps = [
      ['Menyiapkan material kota', () => this.createMaterials()],
      ['Membangun jalan', () => this.buildRoads()],
      ['Mengecat marka jalan', () => this.buildMarkings()],
      ['Membangun jembatan', () => this.buildCanal()],
      ['Menggali terowongan', () => this.buildTunnel()]
    ];
    for (let bz = 0; bz < 6; bz++) {
      steps.push([`Mendirikan gedung (${bz + 1}/6)`, () => {
        for (let bx = 0; bx < 6; bx++) this.buildBlock(bx, bz);
      }]);
    }
    steps.push(
      ['Memasang lampu jalan', () => this.buildStreetFurniture()],
      ['Memasang garis start', () => this.buildStartLine()],
      ['Menambah cakrawala', () => this.buildSkyline()],
      ['Membuat batas kota', () => buildWorldBounds(this.batcher, this.collision)],
      ['Menyatukan kota', () => this.finalize()]
    );
    for (let i = 0; i < steps.length; i++) {
      onProgress(i / steps.length, steps[i][0]);
      await nextFrame();
      steps[i][1]();
    }
    this.built = true;
    onProgress(1, 'Kota siap');
  }

  createMaterials() {
    this.materials = createWorldMaterials();
    const m = this.materials;
    m.signalNS = new THREE.MeshBasicMaterial({ color: 0x2cff6a });
    m.signalEW = new THREE.MeshBasicMaterial({ color: 0xff3326 });
    Object.assign(m, createStartMaterials());
    const speedSign = (label, ring, fill, ink) => new THREE.MeshStandardMaterial({
      roughness: 0.5,
      side: THREE.DoubleSide,
      transparent: false,
      alphaTest: 0.5,
      map: canvasTexture(64, 64, (ctx) => {
        ctx.clearRect(0, 0, 64, 64);
        ctx.fillStyle = ring;
        ctx.beginPath();
        ctx.arc(32, 32, 31, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(32, 32, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ink;
        ctx.font = `bold ${label.length > 2 ? 17 : 28}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 32, 34);
      }, { repeat: false })
    });
    m.signSpeed = speedSign('60', '#c8141c', '#ffffff', '#111111');
    m.signStop = speedSign('STOP', '#ffffff', '#c8141c', '#ffffff');
  }

  // --- Instancing -----------------------------------------------------------
  instance(key, x, z, matrix, color = null, detail = false) {
    const id = `${chunkOf(x, z)}|${detail ? 1 : 0}|${key}`;
    if (!this.instances.has(id)) this.instances.set(id, []);
    this.instances.get(id).push({ matrix, color });
  }

  matrix(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ'));
    return m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  }

  tree(x, z, scale = 1) {
    const r = this.random;
    const y = heightAt(x, z);
    const s = scale * (0.85 + r() * 0.4);
    const green = new THREE.Color().setHSL(0.27 + r() * 0.07, 0.45 + r() * 0.2, 0.24 + r() * 0.1);
    this.instance('trunk', x, z, this.matrix(x, y + 1.3 * s, z, s, s, s));
    this.instance('leaves', x, z, this.matrix(x, y + 3.6 * s, z, s, s * (0.9 + r() * 0.35), s, 0, r() * 6), green);
    this.collision.addCircle(x, z, 0.4 * s, 4);
  }

  // Bangunan berdinding tekstur dengan atap datar dan collision.
  building(x, z, w, h, d, style, tint, { y = 0, solid = true, roof = '#4a4d52' } = {}) {
    this.batcher.add(style, facadeWalls(w, h, d, x, y, z, tint), x, z);
    this.batcher.add('paint', slab(w, d, x, y + h, z, roof), x, z);
    this.batcher.add('paint', box(w + 0.4, 0.5, 0.4, x, y + h + 0.1, z + d / 2, '#777b82'), x, z);
    this.batcher.add('paint', box(w + 0.4, 0.5, 0.4, x, y + h + 0.1, z - d / 2, '#777b82'), x, z);
    this.batcher.add('paint', box(0.4, 0.5, d, x + w / 2, y + h + 0.1, z, '#777b82'), x, z);
    this.batcher.add('paint', box(0.4, 0.5, d, x - w / 2, y + h + 0.1, z, '#777b82'), x, z);
    if (solid) this.collision.addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y + h);
  }

  pick(list) {
    return list[Math.floor(this.random() * list.length)];
  }

  // --- Jalan ----------------------------------------------------------------
  buildRoads() {
    const b = this.batcher;
    const end = LINES[6] + halfRoad(6);
    const breaks = [-end, -100, 100, RAMP0];
    for (let z = RAMP0 + 3; z <= RAMP1; z += 3) breaks.push(z);
    breaks.push(200, end);

    LINES.forEach((X, i) => {
      const h = halfRoad(i);
      for (let k = 0; k < breaks.length - 1; k++) {
        const z0 = breaks[k];
        const z1 = breaks[k + 1];
        b.add('asphalt', ribbon(X - h, X + h, z0, z1, 1, (x, z) => bridgeProfile(z) + 0.012), X, (z0 + z1) / 2);
      }
    });

    LINES.forEach((Z, j) => {
      for (let i = 0; i < 6; i++) {
        const x0 = LINES[i] + halfRoad(i);
        const x1 = LINES[i + 1] - halfRoad(i + 1);
        b.add('asphalt', ribbon(x0, x1, Z - halfRoad(j), Z + halfRoad(j), 1, () => 0.012, false), (x0 + x1) / 2, Z);
      }
    });

    // Trotoar dengan tepi (curb).
    const walk = '#a4a7ad';
    const curb = '#d5d7da';
    LINES.forEach((X, i) => {
      for (const side of [-1, 1]) {
        const inner = X + side * halfRoad(i);
        const outer = X + side * corridorHalf(i);
        for (let j = 0; j < 6; j++) {
          const z0 = LINES[j] + halfRoad(j);
          const z1 = LINES[j + 1] - halfRoad(j + 1);
          const onBridge = z0 < CANAL.z && z1 > CANAL.z;
          const segments = onBridge ? Math.ceil((z1 - z0) / 2) : 1;
          const piece = ribbon(Math.min(inner, outer), Math.max(inner, outer), z0, z1, segments, (x, z) => bridgeProfile(z) + 0.06);
          b.add('paint', colorize(piece, walk), X, (z0 + z1) / 2);
          const edge = ribbon(inner - 0.18, inner + 0.18, z0, z1, segments, (x, z) => bridgeProfile(z) + 0.075);
          b.add('paint', colorize(edge, curb), X, (z0 + z1) / 2);
        }
      }
    });
    LINES.forEach((Z, j) => {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const x0 = LINES[i] + corridorHalf(i);
          const x1 = LINES[i + 1] - corridorHalf(i + 1);
          const cz = Z + side * (halfRoad(j) + SIDEWALK / 2);
          b.add('paint', slab(x1 - x0, SIDEWALK, (x0 + x1) / 2, 0.06, cz, walk), (x0 + x1) / 2, cz);
          b.add('paint', slab(x1 - x0 + 6, 0.36, (x0 + x1) / 2, 0.075, Z + side * halfRoad(j), curb), (x0 + x1) / 2, cz);
        }
      }
    });
  }

  // axis 'z' = jalan utara-selatan. `s` posisi sepanjang jalan, `o` geser menyamping.
  mark(axis, line, s, o, length, width, color = 'white') {
    const x = axis === 'z' ? line + o : s;
    const z = axis === 'z' ? s : line + o;
    let pitch = 0;
    let y = 0.028;
    if (axis === 'z') {
      y += bridgeProfile(z);
      pitch = -Math.atan2(bridgeProfile(z + length / 2) - bridgeProfile(z - length / 2), length);
    }
    const sx = axis === 'z' ? width : length;
    const sz = axis === 'z' ? length : width;
    this.instance(`mark-${color}`, x, z, this.matrix(x, y, z, sx, 0.012, sz, pitch));
  }

  line(axis, line, from, to, offset, width, color, dash = 0, gap = 0) {
    const onBridge = axis === 'z' && from < RAMP1 && to > RAMP0;
    const piece = dash || (onBridge ? 3 : to - from);
    const step = piece + (dash ? gap : 0);
    for (let s = from; s < to - 0.5; s += step) {
      const len = Math.min(piece, to - s);
      this.mark(axis, line, s + len / 2, offset, len, width, color);
    }
  }

  buildMarkings() {
    for (const axis of ['z', 'x']) {
      LINES.forEach((pos, i) => {
        const main = WIDTHS[i] > 14;
        const h = halfRoad(i);
        for (let j = 0; j < 6; j++) {
          const from = LINES[j] + halfRoad(j);
          const to = LINES[j + 1] - halfRoad(j + 1);
          if (main) {
            this.line(axis, pos, from + 7, to - 7, -0.25, 0.16, 'yellow');
            this.line(axis, pos, from + 7, to - 7, 0.25, 0.16, 'yellow');
            this.line(axis, pos, from + 8, to - 8, -h / 2, 0.16, 'white', 3, 5);
            this.line(axis, pos, from + 8, to - 8, h / 2, 0.16, 'white', 3, 5);
          } else {
            this.line(axis, pos, from + 7, to - 7, 0, 0.18, 'yellow', 3, 4);
          }
          this.line(axis, pos, from + 0.2, to - 0.2, -h + 0.55, 0.14, 'white');
          this.line(axis, pos, from + 0.2, to - 0.2, h - 0.55, 0.14, 'white');
          // Zebra cross dan garis henti di kedua ujung.
          for (let o = -h + 1.4; o <= h - 1.4; o += 1.5) {
            this.mark(axis, pos, from + 2.6, o, 3, 0.7);
            this.mark(axis, pos, to - 2.6, o, 3, 0.7);
          }
          const laneSide = axis === 'z' ? 1 : -1;
          this.mark(axis, pos, from + 5.4, (laneSide * h) / 2, 0.45, h - 1);
          this.mark(axis, pos, to - 5.4, (-laneSide * h) / 2, 0.45, h - 1);
        }
      });
    }
  }

  // --- Kanal dan jembatan -----------------------------------------------------
  buildCanal() {
    const b = this.batcher;
    const rail = '#d3141c';
    for (let x = -200; x <= 200; x += 200) {
      b.add('paint', slab(200, CANAL.half * 2, x, -1.5, CANAL.z, '#1f5f80'), x, CANAL.z);
      b.add('paint', box(200, 2, 0.6, x, -1, WATER0, '#77716a'), x, WATER0);
      b.add('paint', box(200, 2, 0.6, x, -1, WATER1, '#77716a'), x, WATER1);
    }

    // Pagar tepi kanal di antara jembatan.
    let start = -BOUND;
    const spans = [];
    LINES.forEach((X, i) => {
      spans.push([start, X - corridorHalf(i) - 1]);
      start = X + corridorHalf(i) + 1;
    });
    spans.push([start, BOUND]);
    for (const [x0, x1] of spans) {
      if (x1 - x0 < 1) continue;
      const cx = (x0 + x1) / 2;
      for (const z of [WATER0 - 0.5, WATER1 + 0.5]) {
        this.collision.addBox(x0, x1, z - 0.9, z + 0.9, 1.3);
        b.add('paint', box(x1 - x0, 0.45, 0.8, cx, 0.22, z, '#b9b4aa'), cx, z);
        b.add('paint', box(x1 - x0, 0.14, 0.14, cx, 1.1, z, '#3c4046'), cx, z);
        for (let x = x0 + 1; x < x1; x += 4) b.add('paint', box(0.14, 0.8, 0.14, x, 0.75, z, '#3c4046'), x, z);
      }
    }

    LINES.forEach((X, i) => {
      const c = corridorHalf(i);
      const top = (z) => bridgeProfile(z) + 0.05;
      for (const side of [-1, 1]) {
        const x = X + side * (c + 0.25);
        b.add('paint', sideWall(x, RAMP0, WATER0, () => 0, top, '#8f8a83', 9), x, CANAL.z);
        b.add('paint', sideWall(x, WATER1, RAMP1, () => 0, top, '#8f8a83', 9), x, CANAL.z);
        b.add('paint', sideWall(x, WATER0, WATER1, (z) => bridgeProfile(z) - 1, top, '#6f6b66', 12), x, CANAL.z);
        for (let z = RAMP0; z < RAMP1 - 0.1; z += 3) {
          const zc = z + 1.5;
          const h = bridgeProfile(zc);
          const bar = new THREE.BoxGeometry(0.28, 0.22, 3.05);
          bar.rotateX(-Math.atan2(bridgeProfile(z + 3) - bridgeProfile(z), 3));
          bar.translate(x, h + 1.15, zc);
          b.add('paint', colorize(bar, rail), x, zc);
          b.add('paint', box(0.22, 1.2, 0.22, x, bridgeProfile(z) + 0.6, z, '#e8e8e8'), x, z);
        }
        this.collision.addBox(
          side > 0 ? X + c : X - c - 1, side > 0 ? X + c + 1 : X - c, RAMP0, RAMP1, 4.6
        );
        b.add('paint', box(1.4, 5, 1.4, X + side * (c - 2), -0.4, CANAL.z, '#6f6b66'), X, CANAL.z);
      }
    });
  }

  buildTunnel() {
    const b = this.batcher;
    const { x, z0, z1, height } = TUNNEL;
    const length = z1 - z0;
    const cz = (z0 + z1) / 2;
    // Dinding barat dan timur.
    b.add('paint', box(2.5, height, length, x - 11.25, height / 2, cz, '#a59a86'), x, cz);
    b.add('paint', box(1.5, height, length, x + 10.75, height / 2, cz, '#a59a86'), x, cz);
    this.collision.addBox(x - 13, x - 10, z0, z1, height + 1);
    this.collision.addBox(x + 10, x + 11.5, z0, z1, height + 1);
    b.add('paint', box(24, 1, length, x - 0.75, height + 0.5, cz, '#6c6760'), x, cz);
    for (const wx of [x - 9.95, x + 9.95]) {
      b.add('paint', box(0.1, 0.5, length, wx, 1.1, cz, '#d3141c'), x, cz);
      b.add('paint', box(0.1, 0.25, length, wx, 1.7, cz, '#f2f2f2'), x, cz);
    }
    for (let z = z0 + 5; z < z1; z += 8) {
      for (const lx of [-4.5, 4.5]) b.add('glow', box(0.7, 0.18, 3, x + lx, height - 0.1, z, '#ffffff'), x, z);
    }
    for (const z of [z0, z1]) {
      b.add('paint', box(24, 2.2, 1, x - 0.75, height + 0.8, z, '#3a3d43'), x, z);
      b.add('paint', box(24, 0.35, 1.1, x - 0.75, height + 1.9, z, '#ff7a18'), x, z);
    }
  }

  // --- Blok kota --------------------------------------------------------------
  buildBlock(bx, bz) {
    const x0 = LINES[bx] + corridorHalf(bx);
    const x1 = LINES[bx + 1] - corridorHalf(bx + 1);
    const z0 = LINES[bz] + corridorHalf(bz);
    const z1 = LINES[bz + 1] - corridorHalf(bz + 1);
    const type = LAYOUT[bz][bx];
    const area = { x0, x1, z0, z1, w: x1 - x0, d: z1 - z0, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
    if (type === 'canal') {
      this.blockCanal(area);
      return;
    }
    const ground = { downtown: '#8c9097', office: '#94979c', house: '#5f8f48', shops: '#97938c', park: '#4f8a40' }[type];
    if (ground) this.batcher.add('paint', slab(area.w, area.d, area.cx, 0, area.cz, ground), area.cx, area.cz);
    else this.batcher.add('asphalt', slab(area.w, area.d, area.cx, 0.005, area.cz, '#d0d0d0'), area.cx, area.cz);
    this[`block_${type}`](area);
  }

  block_downtown({ x0, z0, w, d }) {
    const r = this.random;
    const lw = w / 2;
    const ld = d / 2;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const x = x0 + lw * (i + 0.5);
        const z = z0 + ld * (j + 0.5);
        const pw = lw - 8;
        const pd = ld - 8;
        this.building(x, z, pw, 8, pd, 'band', this.pick(['#f1e7d6', '#d8dde4', '#c9d3df']));
        const h = 38 + r() * 70;
        const tw = pw * (0.62 + r() * 0.2);
        const td = pd * (0.62 + r() * 0.2);
        const tint = this.pick(['#bfe0ff', '#c5fff0', '#ffe2bd', '#e6ecf5', '#9fc0ff']);
        this.building(x, z, tw, h, td, 'glass', tint, { y: 8, solid: false });
        if (r() < 0.5) this.building(x, z, tw * 0.6, 12, td * 0.6, 'glass', tint, { y: 8 + h, solid: false });
        else this.batcher.add('paint', box(0.5, 14, 0.5, x, 15 + h, z, '#c8ccd2'), x, z, true);
        this.batcher.add('paint', box(4, 2, 3, x + tw / 4, h + 9, z - td / 4, '#80858d'), x, z, true);
      }
    }
    for (let k = 1; k < 4; k++) {
      this.tree(x0 + (w * k) / 4, z0 + d / 2, 0.8);
      if (k !== 2) this.tree(x0 + w / 2, z0 + (d * k) / 4, 0.8);
    }
  }

  block_office({ x0, z0, w, d }) {
    const r = this.random;
    const lw = w / 2;
    const ld = d / 2;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const x = x0 + lw * (i + 0.5);
        const z = z0 + ld * (j + 0.5);
        const h = 14 + r() * 24;
        const style = this.pick(['office', 'band', 'office', 'brick']);
        const tint = style === 'brick'
          ? this.pick(['#c97b5a', '#b86a50', '#d99b74'])
          : this.pick(['#f3e3c3', '#e5e9ee', '#cfe0d4', '#d9c9f0', '#f7d1bd']);
        this.building(x, z, lw - 10, h, ld - 10, style, tint);
        this.batcher.add('paint', box(5, 1.8, 4, x + 4, h + 0.9, z - 3, '#868b92'), x, z, true);
        this.batcher.add('paint', box(5, 3.2, 0.5, x, 1.6, z + (ld - 10) / 2 + 0.1, '#1b2430'), x, z);
      }
    }
    for (let k = 1; k < 6; k += 2) this.tree(x0 + (w * k) / 6, z0 + d / 2, 0.85);
  }

  block_house({ x0, z0, w, d }) {
    const r = this.random;
    const lw = w / 3;
    const ld = d / 3;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const x = x0 + lw * (i + 0.5);
        const z = z0 + ld * (j + 0.5);
        if (i === 1 && j === 1) {
          this.tree(x - 5, z - 4);
          this.tree(x + 5, z + 4);
          this.tree(x + 4, z - 6, 0.8);
          continue;
        }
        const hw = 10 + r() * 3;
        const hd = 8 + r() * 2;
        const h = r() < 0.35 ? 3.4 : 6;
        const tint = this.pick(['#fff2cf', '#ffd9c4', '#d6ecff', '#e1f5d5', '#ffffff', '#f5d0e0']);
        const roof = this.pick(['#9c3b2e', '#6e4632', '#3f4650', '#b5562f', '#2f5d50']);
        this.batcher.add('house', facadeWalls(hw, h, hd, x, 0, z, tint), x, z);
        this.batcher.add('paint', gableRoof(hw + 1.2, 3, hd + 1, x, h, z, roof), x, z);
        this.collision.addBox(x - hw / 2, x + hw / 2, z - hd / 2, z + hd / 2, h + 2);
        const front = j === 2 ? 1 : -1;
        this.batcher.add('paint', box(1.6, 2.5, 0.25, x, 1.25, z + (front * hd) / 2, '#5b3a24'), x, z);
        this.batcher.add('paint', box(0.9, 2, 0.9, x + hw / 4, h + 2.2, z, '#8a5a48'), x, z, true);
        this.batcher.add('paint', slab(2.2, (ld - hd) / 2, x, 0.02, z + front * (hd / 2 + (ld - hd) / 4), '#c9c2b4'), x, z);
        this.batcher.add('paint', box(3.4, 0.35, 0.9, x - hw / 4 - 0.4, 0.18, z + front * (hd / 2 + 0.7), '#c2487a'), x, z, true);
        if (r() < 0.5) this.tree(x + hw / 2 + 2.6, z + front * (hd / 2 - 1), 0.75);
      }
    }
  }

  block_shops({ x0, z0, z1, w, d, cx, cz }) {
    const count = 4;
    const sw = (w - 6) / count;
    for (const front of [-1, 1]) {
      const depth = 13;
      const z = front < 0 ? z0 + 4 + depth / 2 : z1 - 4 - depth / 2;
      for (let i = 0; i < count; i++) {
        const x = x0 + 3 + sw * (i + 0.5);
        const h = 6 + Math.floor(this.random() * 2) * 3;
        const face = z + (front * depth) / 2;
        const color = this.pick(['#f0c9a0', '#e7e2d8', '#c9dbe8', '#e9b7a8', '#cfe3bd']);
        this.building(x, z, sw - 0.6, h, depth, 'office', color);
        this.batcher.add('paint', box(sw - 2.4, 2.8, 0.3, x, 1.5, face, '#1d3346'), x, z);
        this.batcher.add('paint', box(sw - 1.2, 0.2, 1.8, x, 3.2, face + front * 0.8, this.pick(['#c8141c', '#ff7a18', '#1d4e89', '#1f7a4d'])), x, z);
        const sign = signPlane(this.pick([0, 1, 2, 3, 5]), Math.min(9, sw - 2), 1.7);
        if (front < 0) sign.rotateY(Math.PI);
        sign.translate(x, 4.4, face + front * 0.12);
        this.batcher.add('sign', colorize(sign, '#ffffff'), x, z);
      }
    }
    // Deretan parkir di tengah.
    for (let k = 0; k < 7; k++) {
      const x = x0 + 8 + k * ((w - 16) / 6);
      this.mark('x', cz, x - 3, 0, 0.18, 6);
      if (this.random() < 0.45) this.parkedCar(x, cz, 0);
    }
    if (d > 40) {
      this.tree(x0 + 2, cz);
      this.tree(cx * 2 - x0 - 2, cz);
    }
  }

  parkedCar(x, z, rotation) {
    const color = this.pick(['#d9dde2', '#2b2e34', '#8f969f', '#9c1f24', '#1f4f8f', '#d7a11f', '#2d6a4f']);
    const body = [
      box(1.95, 0.6, 4.3, 0, 0.62, 0, color),
      box(1.75, 0.55, 2.2, 0, 1.18, -0.25, '#1b2633'),
      box(1.7, 0.08, 1.5, 0, 1.49, -0.3, color)
    ];
    for (const sx of [-0.95, 0.95]) {
      for (const sz of [-1.35, 1.35]) {
        const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 10);
        wheel.rotateZ(Math.PI / 2);
        wheel.translate(sx, 0.36, sz);
        body.push(colorize(wheel, '#111214'));
      }
    }
    for (const g of body) {
      g.rotateY(rotation);
      g.translate(x, 0, z);
      this.batcher.add('paint', g, x, z);
    }
    const turned = Math.abs(Math.sin(rotation)) > 0.5;
    const hx = turned ? 2.15 : 0.98;
    const hz = turned ? 0.98 : 2.15;
    this.collision.addBox(x - hx, x + hx, z - hz, z + hz, 1.6);
  }

  block_parking({ x0, x1, z0, w, d }) {
    for (let row = 0; row < 3; row++) {
      const z = z0 + 10 + row * ((d - 20) / 2);
      const slots = Math.floor((w - 16) / 3.4);
      for (let i = 0; i <= slots; i++) {
        const x = x0 + 8 + i * 3.4;
        this.mark('x', z, x - 1.7, 0, 0.14, 5.4);
        if (i < slots && this.random() < 0.5) this.parkedCar(x, z, 0);
      }
    }
    this.building(x1 - 5, z0 + 4, 5, 3.4, 4, 'band', '#ffd9a8');
  }

  block_gas({ x0, z0, z1, w, cx, cz }) {
    const b = this.batcher;
    for (const sx of [-13, 13]) {
      for (const sz of [-6, 6]) {
        b.add('paint', box(0.7, 6, 0.7, cx + sx, 3, cz + sz, '#e8e8e8'), cx, cz);
        this.collision.addCircle(cx + sx, cz + sz, 0.5, 6);
      }
    }
    b.add('paint', box(32, 0.7, 18, cx, 6.35, cz, '#f4f4f4'), cx, cz);
    b.add('paint', box(32.2, 0.3, 18.2, cx, 6.1, cz, '#c8141c'), cx, cz);
    for (const sx of [-13, -5, 5, 13]) b.add('glow', box(3, 0.1, 1, cx + sx, 5.92, cz, '#ffffff'), cx, cz);
    for (const sx of [-6, 6]) {
      b.add('paint', box(1.8, 0.25, 8, cx + sx, 0.12, cz, '#bfc3c9'), cx, cz);
      for (const sz of [-2.2, 2.2]) {
        b.add('paint', box(1, 1.9, 0.8, cx + sx, 1.2, cz + sz, '#c8141c'), cx, cz);
        b.add('paint', box(1.05, 0.5, 0.5, cx + sx, 1.6, cz + sz, '#101418'), cx, cz);
      }
      this.collision.addBox(cx + sx - 0.9, cx + sx + 0.9, cz - 4, cz + 4, 2.2);
    }
    for (const front of [-1, 1]) {
      const sign = signPlane(4, 14, 1.6);
      if (front < 0) sign.rotateY(Math.PI);
      sign.translate(cx, 6.35, cz + front * 9.15);
      b.add('sign', colorize(sign, '#ffffff'), cx, cz);
    }
    this.building(cx, z1 - 10, Math.min(28, w - 20), 5, 10, 'band', '#ffe3c2');
    b.add('paint', box(0.6, 9, 0.6, x0 + 4, 4.5, z0 + 4, '#d0d3d8'), cx, cz);
    const price = signPlane(4, 6, 1.8);
    price.translate(x0 + 4, 9.6, z0 + 4);
    b.add('sign', colorize(price, '#ffffff'), cx, cz);
    const back = signPlane(4, 6, 1.8);
    back.rotateY(Math.PI);
    back.translate(x0 + 4, 9.6, z0 + 3.96);
    b.add('sign', colorize(back, '#ffffff'), cx, cz);
    this.collision.addCircle(x0 + 4, z0 + 4, 0.45, 9);
  }

  block_park({ x0, x1, z0, z1, w, d, cx, cz }) {
    const b = this.batcher;
    b.add('paint', slab(w, 5, cx, 0.02, cz, '#d7cdb8'), cx, cz);
    b.add('paint', slab(5, d, cx, 0.025, cz, '#d7cdb8'), cx, cz);
    const ring = new THREE.CylinderGeometry(7, 7.4, 0.8, 24, 1, true);
    ring.translate(cx, 0.4, cz);
    b.add('paint', colorize(ring, '#cfd2d6'), cx, cz);
    const water = new THREE.CircleGeometry(6.9, 24);
    water.rotateX(-Math.PI / 2);
    water.translate(cx, 0.6, cz);
    b.add('paint', colorize(water, '#3f9ec4'), cx, cz);
    const pillar = new THREE.CylinderGeometry(0.6, 1, 2.6, 10);
    pillar.translate(cx, 1.3, cz);
    b.add('paint', colorize(pillar, '#cfd2d6'), cx, cz);
    const spray = new THREE.ConeGeometry(1.6, 2.6, 10, 1, true);
    spray.translate(cx, 3.7, cz);
    b.add('paint', colorize(spray, '#cdefff'), cx, cz, true);
    this.collision.addCircle(cx, cz, 7.2, 1.2);

    for (const [sx, sz] of [[-12, -4], [12, -4], [-12, 4], [12, 4]]) {
      b.add('paint', box(3, 0.2, 0.9, cx + sx, 0.55, cz + sz, '#8a5a35'), cx, cz);
      b.add('paint', box(3, 0.7, 0.15, cx + sx, 0.95, cz + sz + (sz < 0 ? -0.4 : 0.4), '#8a5a35'), cx, cz);
      this.collision.addBox(cx + sx - 1.5, cx + sx + 1.5, cz + sz - 0.5, cz + sz + 0.5, 1.2);
    }
    for (let i = 0; i < 34; i++) {
      const x = x0 + 4 + this.random() * (w - 8);
      const z = z0 + 4 + this.random() * (d - 8);
      if (Math.abs(x - cx) < 6 || Math.abs(z - cz) < 7 || Math.hypot(x - cx, z - cz) < 13) continue;
      this.tree(x, z, 1.1);
    }
    for (let i = 0; i < 18; i++) {
      const x = x0 + 3 + this.random() * (x1 - x0 - 6);
      const z = z0 + 3 + this.random() * (z1 - z0 - 6);
      if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
      b.add('paint', box(1.6, 0.25, 1.6, x, 0.12, z, this.pick(['#e2456b', '#f2c42c', '#a35ad6'])), x, z, true);
    }
  }

  blockCanal({ x0, x1, z0, z1, w, cx }) {
    for (const [a, c, cafe] of [[z0, WATER0, true], [WATER1, z1, false]]) {
      const mid = (a + c) / 2;
      this.batcher.add('paint', slab(w, c - a, cx, 0, mid, '#5f8f48'), cx, mid);
      for (let x = x0 + 8; x < x1 - 4; x += 11) this.tree(x, cafe ? c - 6 : a + 6, 0.9);
      for (let k = 0; k < 3; k++) {
        const x = x0 + w * (0.2 + k * 0.3);
        const z = cafe ? a + 7 : c - 7;
        this.building(x, z, 12, 5 + this.random() * 4, 8, 'brick', this.pick(['#e6a06f', '#d9c29a', '#c98a7a']));
        const awning = box(12, 0.25, 2, x, 3, z + (cafe ? 4.8 : -4.8), this.pick(['#c8141c', '#ff7a18', '#1f7a4d']));
        this.batcher.add('paint', awning, x, z);
      }
    }
  }

  // --- Lampu jalan, rambu, lampu lalu lintas ------------------------------------
  buildStreetFurniture() {
    const lamp = (x, z, towardX, towardZ) => {
      const y = heightAt(x, z);
      const ry = Math.atan2(towardX, towardZ);
      this.instance('pole', x, z, this.matrix(x, y + 3.4, z, 1, 1, 1, 0, ry));
      this.instance('lamp', x, z, this.matrix(x + towardX * 1.8, y + 6.65, z + towardZ * 1.8, 1, 1, 1, 0, ry));
      if (y < 0.3) this.instance('pool', x, z, this.matrix(x + towardX * 2.6, 0.09, z + towardZ * 2.6));
      this.collision.addCircle(x, z, 0.25, y + 7);
    };
    for (let i = 0; i < 7; i++) {
      for (let j = 0; j < 6; j++) {
        const from = LINES[j];
        const off = halfRoad(i) + 1.4;
        const inTunnel = i === 0 && from < TUNNEL.z1 && from + 96 > TUNNEL.z0;
        for (const [t, side] of [[0.22, -1], [0.4, 1], [0.6, -1], [0.78, 1]]) {
          const s = from + 96 * t;
          // Jalan utara-selatan.
          if (!inTunnel) lamp(LINES[i] + side * off, s, -side, 0);
          // Jalan barat-timur.
          lamp(s, LINES[i] + side * off, 0, -side);
        }
      }
    }

    for (let i = 1; i < 6; i++) {
      for (let j = 1; j < 6; j++) {
        const x = LINES[i] - halfRoad(i) - 1.2;
        const z = LINES[j] - halfRoad(j) - 1.2;
        this.batcher.add('paint', box(0.1, 2.7, 0.1, x, 1.35, z, '#8b9098'), x, z);
        this.instance((i + j) % 2 ? 'sign-speed' : 'sign-stop', x, z, this.matrix(x, 3, z, 1, 1, 1, 0, Math.PI));
        this.collision.addCircle(x, z, 0.15, 3);
      }
    }

    for (const i of [0, 3, 6]) {
      for (const j of [0, 3, 6]) {
        if (i === 0 && j === 3) continue;
        for (const [sx, sz] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const x = LINES[i] + sx * (halfRoad(i) + 0.8);
          const z = LINES[j] + sz * (halfRoad(j) + 0.8);
          const northSouth = sx === sz;
          this.batcher.add('paint', box(0.22, 5, 0.22, x, 2.5, z, '#2b2e33'), x, z);
          this.batcher.add('paint', box(0.6, 1.3, 0.6, x, 5.4, z, '#15171a'), x, z);
          this.batcher.add(northSouth ? 'signalNS' : 'signalEW', box(0.66, 0.34, 0.66, x, 5.4, z, '#ffffff'), x, z);
          this.collision.addCircle(x, z, 0.2, 6);
        }
      }
    }
  }

  buildStartLine() {
    const z = -48;
    const c = corridorHalf(3);
    const line = new THREE.PlaneGeometry(halfRoad(3) * 2, 2);
    line.rotateX(-Math.PI / 2);
    line.translate(0, 0.045, z);
    this.batcher.add('checker', colorize(line, '#ffffff'), 0, z);
    for (const side of [-1, 1]) {
      const x = side * (c - 0.6);
      this.batcher.add('paint', box(0.6, 7, 0.6, x, 3.5, z, '#d0d3d8'), x, z);
      this.collision.addCircle(x, z, 0.45, 7);
    }
    this.batcher.add('paint', box(2 * c, 1.7, 0.4, 0, 7.2, z, '#101114'), 0, z);
    for (const front of [-1, 1]) {
      const banner = new THREE.PlaneGeometry(2 * c - 1, 1.5);
      if (front < 0) banner.rotateY(Math.PI);
      banner.translate(0, 7.2, z + front * 0.22);
      this.batcher.add('banner', colorize(banner, '#ffffff'), 0, z);
    }
  }

  buildSkyline() {
    for (let i = 0; i < 72; i++) {
      const angle = (i / 72) * Math.PI * 2;
      const radius = 350 + this.random() * 70;
      const sx = Math.cos(angle);
      const sz = Math.sin(angle);
      const scale = radius / Math.max(Math.abs(sx), Math.abs(sz));
      const x = sx * scale;
      const z = sz * scale;
      const w = 18 + this.random() * 20;
      const h = 20 + this.random() * 75;
      this.batcher.add(this.pick(['glass', 'band', 'office']), facadeWalls(w, h, w, x, -2, z, this.pick(['#cfe0f5', '#e8e0d4', '#b9d6e8'])), x, z);
      this.batcher.add('paint', slab(w, w, x, h - 2, z, '#4a4d52'), x, z);
    }
  }

  // --- Penyelesaian -------------------------------------------------------------
  finalize() {
    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 2400),
      new THREE.MeshStandardMaterial({ color: 0x4d5a45, roughness: 1 })
    );
    base.rotation.x = -Math.PI / 2;
    base.position.y = -2.4;
    this.group.add(base);

    const poolTexture = canvasTexture(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      g.addColorStop(0, 'rgba(255,214,140,0.55)');
      g.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }, { repeat: false });
    const pool = new THREE.PlaneGeometry(14, 14);
    pool.rotateX(-Math.PI / 2);
    const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const signFace = new THREE.PlaneGeometry(1.2, 1.2);
    const post = new THREE.CylinderGeometry(0.1, 0.16, 6.8, 6).toNonIndexed();
    const arm = new THREE.BoxGeometry(0.12, 0.12, 1.8).toNonIndexed();
    arm.translate(0, 3.35, 0.9);
    const lampPost = mergeGeometries([post, arm]);
    const kinds = {
      'mark-white': { geometry: unit, material: std(0xe8e8e8) },
      'mark-yellow': { geometry: unit, material: std(0xf2b418) },
      trunk: { geometry: new THREE.CylinderGeometry(0.22, 0.32, 2.6, 6), material: std(0x6b4a32), shadow: true },
      leaves: { geometry: new THREE.IcosahedronGeometry(1.9, 1), material: std(0xffffff, { flatShading: true }), shadow: true },
      pole: { geometry: lampPost, material: std(0x4b5058, { metalness: 0.6 }), shadow: true },
      lamp: { geometry: new THREE.BoxGeometry(0.42, 0.18, 0.8), material: this.materials.glow },
      pool: {
        geometry: pool,
        material: new THREE.MeshBasicMaterial({
          map: poolTexture, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
        }),
        night: true
      },
      'sign-speed': { geometry: signFace, material: this.materials.signSpeed },
      'sign-stop': { geometry: signFace, material: this.materials.signStop }
    };
    for (const [id, list] of this.instances) {
      const [chunk, detail, key] = id.split('|');
      const kind = kinds[key];
      const mesh = new THREE.InstancedMesh(kind.geometry, kind.material, list.length);
      list.forEach((item, i) => {
        mesh.setMatrixAt(i, item.matrix);
        if (item.color) mesh.setColorAt(i, item.color);
      });
      mesh.castShadow = !!kind.shadow;
      mesh.receiveShadow = key.startsWith('mark');
      mesh.computeBoundingSphere();
      if (kind.night) {
        mesh.visible = false;
        this.nightMeshes.push(mesh);
      }
      const target = this.chunks[Number(chunk)];
      (detail === '1' ? target.detail : target.group).add(mesh);
    }
    this.instances.clear();
    this.batcher.build(this.materials, this.chunks);
    this.group.updateMatrixWorld(true);
  }

  setNight(night) {
    if (!this.built) return;
    for (const style of ['glass', 'band', 'office', 'brick', 'house']) {
      this.materials[style].emissiveIntensity = night ? 0.9 : 0;
    }
    this.materials.sign.emissiveIntensity = night ? 0.75 : 0.05;
    this.materials.glow.emissiveIntensity = night ? 1.8 : 0.35;
    for (const mesh of this.nightMeshes) mesh.visible = night;
  }

  setQuality({ renderDistance, detail }) {
    this.renderDistance = renderDistance;
    this.showDetail = detail;
  }

  // Render distance per chunk dan siklus lampu lalu lintas.
  update(x, z, time) {
    if (!this.built) return;
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      if (i === SKYLINE_CHUNK) {
        chunk.group.visible = this.showDetail;
        continue;
      }
      const dist = Math.hypot(Math.max(0, Math.abs(chunk.x - x) - 100), Math.max(0, Math.abs(chunk.z - z) - 100));
      chunk.group.visible = dist < this.renderDistance;
      chunk.detail.visible = this.showDetail && dist < this.renderDistance * 0.6;
    }
    const phase = Math.floor(time / 7) % 2 === 0;
    this.materials.signalNS.color.setHex(phase ? 0x2cff6a : 0xff3326);
    this.materials.signalEW.color.setHex(phase ? 0xff3326 : 0x2cff6a);
  }
}
