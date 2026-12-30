// Peta MOUNTAIN LAKE – ALPINE RACING PARADISE: medan, danau, jalan, dan area ikonik.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GeometryBatcher, createWorldMaterials, createStartMaterials, createRandom, canvasTexture, box, colorize } from './BuildingFactory.js';
import { HeightGrid, TERRAIN_CELL, TERRAIN_HALF, fbm, roadInfluence } from './MountainTerrain.js';
import { TrackWorld, TUNNEL_HEIGHT } from './TrackWorld.js';
import { createWater } from './Water.js';
import { buildForest, buildRocks, buildHorizon, buildWaterfall, buildMist, buildBirds } from './MountainScenery.js';
import { TRACK, LAKE, AREAS, WATERFALL, ROAD_HALF, lakeDistance, sampleAt } from '../../shared/mountainTrack.js';

const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 16));
const CHUNK_CELLS = 48;
const axisChunk = (v) => Math.min(3, Math.max(0, Math.floor((v + 480) / 240)));
const chunkOf = (x, z) => axisChunk(x) * 4 + axisChunk(z);
const N = TRACK.points.length;
const at = (i) => TRACK.points[((i % N) + N) % N];

// Titik dunia pada sampel `p`: `lateral` positif = kiri.
const offset = (p, lateral, dy = 0) => [p.x + p.dz * lateral, p.y + dy, p.z - p.dx * lateral];

function toGeometry(positions, uvs, indices, color) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return colorize(geometry, color);
}

// Pita di antara dua tepi (a di kiri b) dari sampel i0 sampai i1.
function strip(i0, i1, edgeA, edgeB, color = '#ffffff', doubleSided = false) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = i0; i <= i1; i++) {
    for (const edge of [edgeA, edgeB]) {
      const point = edge(at(i), i);
      positions.push(...point);
      uvs.push(point[0] / 10, point[2] / 10);
    }
  }
  for (let k = 0; k < i1 - i0; k++) {
    const o = k * 2;
    indices.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    if (doubleSided) indices.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  }
  return toGeometry(positions, uvs, indices, color);
}

// Balok dari titik a ke titik b.
function beam(a, b, thickness, color) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const geometry = new THREE.BoxGeometry(thickness, thickness, from.distanceTo(to));
  const matrix = new THREE.Matrix4().lookAt(from, to, new THREE.Vector3(0, 1, 0));
  geometry.applyMatrix4(matrix.setPosition(from.add(to).multiplyScalar(0.5)));
  return colorize(geometry, color);
}

function boardAtlas() {
  const rows = [...AREAS.map((a) => a.name), '<<<', '>>>'];
  const texture = canvasTexture(512, 64 * rows.length, (ctx) => {
    rows.forEach((text, i) => {
      const y = i * 64;
      const chevron = i >= AREAS.length;
      ctx.fillStyle = chevron ? '#ffd21f' : '#0f3b2e';
      ctx.fillRect(0, y, 512, 64);
      ctx.strokeStyle = chevron ? '#101114' : '#fff';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, y + 4, 504, 56);
      ctx.fillStyle = chevron ? '#101114' : '#fff';
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(chevron ? text.split('').join('  ') : text, 256, y + 34, 480);
    });
  }, { repeat: false });
  return { texture, rows: rows.length };
}

export class MountainBuilder {
  constructor() {
    this.group = new THREE.Group();
    this.batcher = new GeometryBatcher(chunkOf);
    this.random = createRandom(777);
    this.chunks = [];
    for (let i = 0; i < 16; i++) {
      const group = new THREE.Group();
      const detail = new THREE.Group();
      group.add(detail);
      this.group.add(group);
      this.chunks.push({ group, detail, x: Math.floor(i / 4) * 240 - 360, z: (i % 4) * 240 - 360 });
    }
    this.renderDistance = 340;
    this.showDetail = true;
    this.nightMeshes = [];
    this.built = false;
    this.collision = null;
    this.minimap = {
      water: [LAKE.map(([x, z]) => ({ x, z }))],
      roads: [{ points: TRACK.points, width: ROAD_HALF * 2, closed: true }],
      finish: TRACK.points[0],
      scale: 1.35
    };
  }

  async build(onProgress = () => {}) {
    const steps = [
      ['Membentuk pegunungan', () => this.buildTerrain()],
      ['Mengisi danau', () => this.buildLake()],
      ['Mengaspal jalan pegunungan', () => this.buildRoad()],
      ['Memasang pagar pengaman', () => this.buildGuardrails()],
      ['Membangun Sky Bridge', () => this.buildBridge()],
      ['Menggali terowongan', () => this.buildTunnel()],
      ['Menyiapkan area ikonik', () => this.buildAreas()],
      ['Menanam hutan pinus', () => buildForest(this.chunks, this.heights)],
      ['Menata bebatuan', () => buildRocks(this.chunks, this.heights)],
      ['Menambah puncak, air terjun, dan kabut', () => this.buildAtmosphere()],
      ['Menyatukan peta', () => this.batcher.build(this.materials, this.chunks)]
    ];
    for (let i = 0; i < steps.length; i++) {
      onProgress(i / steps.length, steps[i][0]);
      await nextFrame();
      steps[i][1]();
    }
    this.group.updateMatrixWorld(true);
    this.built = true;
    onProgress(1, 'Mountain Lake siap');
  }

  buildTerrain() {
    const heights = new HeightGrid();
    this.heights = heights;
    this.collision = new TrackWorld((x, z) => heights.at(x, z));

    const random = createRandom(5);
    const detail = canvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = '#ececec';
      ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5200; i++) {
        const v = 170 + Math.floor(random() * 85);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(random() * 256, random() * 256, 2 + random() * 3, 2 + random() * 3);
      }
    });
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.96, flatShading: true });
    this.rockTexture = detail;

    const cells = heights.size - 1;
    const color = new THREE.Color();
    const tone = (x, z) => fbm(x / 46, z / 46);
    for (let ci = 0; ci < cells; ci += CHUNK_CELLS) {
      for (let cj = 0; cj < cells; cj += CHUNK_CELLS) {
        const positions = [];
        const colors = [];
        const uvs = [];
        const indices = [];
        const span = CHUNK_CELLS + 1;
        for (let j = 0; j < span; j++) {
          for (let i = 0; i < span; i++) {
            const x = (ci + i) * TERRAIN_CELL - TERRAIN_HALF;
            const z = (cj + j) * TERRAIN_CELL - TERRAIN_HALF;
            const y = heights.value(ci + i, cj + j);
            positions.push(x, y, z);
            uvs.push(x / 26, z / 26);
            const sx = heights.value(ci + i + 1, cj + j) - heights.value(ci + i - 1, cj + j);
            const sz = heights.value(ci + i, cj + j + 1) - heights.value(ci + i, cj + j - 1);
            this.terrainColor(color, x, y, z, Math.hypot(sx, sz) / (2 * TERRAIN_CELL), tone(x, z));
            colors.push(color.r, color.g, color.b);
          }
        }
        for (let j = 0; j < CHUNK_CELLS; j++) {
          for (let i = 0; i < CHUNK_CELLS; i++) {
            const a = j * span + i;
            const b = a + 1;
            const c = a + span;
            indices.push(a, c, b, b, c, c + 1);
          }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, material);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
      }
    }
  }

  terrainColor(color, x, y, z, slope, tone) {
    if (y < 0.2) return color.set(tone > 0.5 ? '#46604f' : '#55664a');
    const lake = y < 3 ? lakeDistance(x, z) : 99;
    if (y < 1.7 && lake < 16) return color.set('#bcae88');
    const snowLine = 116 + (tone - 0.5) * 50;
    if (y > snowLine && slope < 1.7) return color.set('#eef2f7');
    if (slope > 0.95 || y > snowLine - 22) return color.set(tone > 0.52 ? '#85807a' : '#6c6862');
    const road = y < 70 ? roadInfluence(x, z) : null;
    if (road && road.distance < Math.max(road.point.halfL, road.point.halfR) + 4) {
      return color.set(tone > 0.5 ? '#8f8670' : '#837a62');
    }
    color.set(tone > 0.55 ? '#4a7a36' : tone > 0.42 ? '#5e8d3f' : '#769a47');
    if (fbm(x / 21 + 40, z / 21) > 0.68) color.set('#8a744f');
    if (slope > 0.6) color.lerp(new THREE.Color('#77726a'), (slope - 0.6) / 0.35);
    return color;
  }

  buildLake() {
    this.water = createWater((x, z) => this.heights.at(x, z));
    this.group.add(this.water.mesh);
    const bed = new THREE.Mesh(
      new THREE.PlaneGeometry(3200, 3200),
      new THREE.MeshStandardMaterial({ color: 0x33453a, roughness: 1 })
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -16;
    this.group.add(bed);
  }

  createMaterials() {
    this.materials = { ...createWorldMaterials(), ...createStartMaterials() };
    this.materials.rock = new THREE.MeshStandardMaterial({ vertexColors: true, map: this.rockTexture, roughness: 0.96, flatShading: true });
    const atlas = boardAtlas();
    this.boardRows = atlas.rows;
    this.materials.board = new THREE.MeshStandardMaterial({
      map: atlas.texture, emissiveMap: atlas.texture, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.6
    });
  }

  add(material, geometry, i, detail = false) {
    const p = at(i);
    this.batcher.add(material, geometry, p.x, p.z, detail);
  }

  buildRoad() {
    this.createMaterials();
    const STEP = 8;
    for (let i = 0; i < N; i += STEP) {
      const end = Math.min(N, i + STEP);
      const mid = i + 4;
      this.add('asphalt', strip(i, end, (p) => offset(p, p.halfL, 0.02), (p) => offset(p, -p.halfR, 0.02)), mid);
      const line = (lateral, width, color) =>
        this.add('paint', strip(i, end, (p) => offset(p, lateral + width, 0.05), (p) => offset(p, lateral, 0.05), color), mid);
      line(0.14, 0.16, '#f2b418');
      line(-0.3, 0.16, '#f2b418');
      line(ROAD_HALF - 0.6, 0.15, '#e8e8e8');
      line(-ROAD_HALF + 0.45, 0.15, '#e8e8e8');

      // Bahu kerikil yang turun sampai menyentuh medan, supaya jalan tidak tampak melayang.
      if (!at(mid).bridge && !at(mid).tunnel) {
        for (const side of [1, -1]) {
          const inner = (p) => offset(p, side > 0 ? p.halfL : -p.halfR, 0.01);
          const outer = (p) => {
            const point = offset(p, side > 0 ? p.halfL + 2.6 : -p.halfR - 2.6, 0);
            point[1] = Math.min(p.y - 0.3, this.heights.at(point[0], point[2]) - 0.3);
            return point;
          };
          this.add('paint', side > 0 ? strip(i, end, outer, inner, '#8b826d') : strip(i, end, inner, outer, '#8b826d'), mid);
        }
      }
    }
    for (let i = 0; i < N; i += 4) {
      for (const lateral of [4, -4.15]) {
        this.add('paint', strip(i, i + 2, (p) => offset(p, lateral + 0.15, 0.05), (p) => offset(p, lateral, 0.05), '#e8e8e8'), i);
      }
    }
  }

  buildGuardrails() {
    for (let i = 0; i < N; i++) {
      const p = at(i);
      if (p.tunnel) continue;
      const sharp = p.curvature > 0.018;
      const color = p.bridge ? '#d3141c' : sharp ? (Math.floor(i / 2) % 2 ? '#d3141c' : '#f2f2f2') : '#c6ccd4';
      for (const side of [1, -1]) {
        const lateral = (s) => (side > 0 ? s.halfL + 0.2 : -s.halfR - 0.2);
        this.add('paint', strip(i, i + 1, (s) => offset(s, lateral(s), 0.95), (s) => offset(s, lateral(s), 0.5), color, true), i);
        if (i % 2 === 0) {
          const [x, y, z] = offset(p, lateral(p) + side * 0.12, 0.45);
          this.add('paint', box(0.16, 1, 0.16, x, y, z, '#6d737c'), i);
        }
      }
    }
  }

  buildBridge() {
    const indices = [];
    for (let i = 0; i < N; i++) if (at(i).bridge) indices.push(i);
    const first = indices[0];
    const last = indices[indices.length - 1];
    const edge = (lateral, dy) => (p) => offset(p, lateral, dy);
    for (let i = first - 1; i <= last; i += 4) {
      const end = Math.min(last + 1, i + 4);
      for (const side of [1, -1]) {
        const x = side * (ROAD_HALF + 0.7);
        this.add('paint', strip(i, end, edge(x, 0.25), edge(x, -1.6), '#a4a9b1', true), i);
        this.add('paint', strip(i, end, edge(side * (ROAD_HALF + 0.7), 0.25), edge(side * ROAD_HALF, 0.25), '#c9ccd2', true), i);
      }
      this.add('paint', strip(i, end, edge(-ROAD_HALF - 0.7, -1.6), edge(ROAD_HALF + 0.7, -1.6), '#777c84', true), i);
    }
    // Tiang penopang sampai dasar.
    for (let i = first + 4; i < last - 2; i += 9) {
      const p = at(i);
      for (const side of [1, -1]) {
        const [x, , z] = offset(p, side * 5.5);
        const ground = Math.min(this.heights.at(x, z), 0) - 1;
        const height = p.y - 1.5 - ground;
        this.add('paint', box(2, height, 2, x, ground + height / 2, z, '#8d9299', Math.atan2(p.dx, p.dz)), i);
      }
    }
    // Dua menara gantung beserta kabel.
    const length = last - first;
    for (const fraction of [0.28, 0.72]) {
      const i = first + Math.round(length * fraction);
      const p = at(i);
      const yaw = Math.atan2(p.dx, p.dz);
      for (const side of [1, -1]) {
        const [x, , z] = offset(p, side * (ROAD_HALF + 1.6));
        const base = Math.min(this.heights.at(x, z), 0) - 1;
        const height = p.y + 30 - base;
        this.add('paint', box(1.5, height, 1.8, x, base + height / 2, z, '#c8141c', yaw), i);
        for (let k = 1; k <= 5; k++) {
          for (const dir of [-1, 1]) {
            const j = i + dir * k * 4;
            if (j < first || j > last) continue;
            this.add('paint', beam(offset(p, side * (ROAD_HALF + 1.6), 29.5 - (5 - k) * 1.6), offset(at(j), side * (ROAD_HALF + 0.8), 0.3), 0.16, '#e9ebef'), i);
          }
        }
      }
      for (const dy of [14, 28]) {
        this.add('paint', beam(offset(p, ROAD_HALF + 1.6, dy), offset(p, -ROAD_HALF - 1.6, dy), 1.1, '#c8141c'), i);
      }
    }
  }

  buildTunnel() {
    const indices = [];
    for (let i = 0; i < N; i++) if (at(i).tunnel) indices.push(i);
    const first = indices[0];
    const last = indices[indices.length - 1];
    const inner = [[9, -0.8], [9, TUNNEL_HEIGHT], [-9, TUNNEL_HEIGHT], [-9, -0.8]];
    const outer = [[25, -4], [20, 9], [11, 15], [0, 18], [-11, 15], [-20, 9], [-25, -4]];
    const bumpy = ([lateral, dy], i, k) => {
      const n = k === 0 || k === outer.length - 1 ? 0 : (fbm(i * 0.23 + k * 3.1, k * 1.7) - 0.5) * 9;
      return offset(at(i), lateral + n * 0.5 * Math.sign(lateral || 1), dy + n);
    };
    for (let i = first; i < last; i += 3) {
      const end = Math.min(last, i + 3);
      // Dinding dan langit-langit (menghadap ke dalam).
      this.add('paint', strip(i, end, (p) => offset(p, inner[0][0], inner[0][1]), (p) => offset(p, inner[1][0], inner[1][1]), '#a59a86', true), i);
      this.add('paint', strip(i, end, (p) => offset(p, inner[2][0], inner[2][1]), (p) => offset(p, inner[3][0], inner[3][1]), '#a59a86', true), i);
      this.add('paint', strip(i, end, (p) => offset(p, 9, TUNNEL_HEIGHT), (p) => offset(p, -9, TUNNEL_HEIGHT), '#5f5a53', true), i);
      for (let k = 0; k < outer.length - 1; k++) {
        const shade = ['#66625b', '#78736b', '#6d6860', '#726d65'][k % 4];
        this.add('rock', strip(i, end, (_, j) => bumpy(outer[k], j, k), (_, j) => bumpy(outer[k + 1], j, k + 1), shade, true), i);
      }
      for (const side of [-1, 1]) {
        this.add('paint', strip(i, end, (p) => offset(p, side * 8.9, 1.35), (p) => offset(p, side * 8.9, 0.9), '#d3141c', true), i);
      }
      for (const lateral of [4.5, -4.5]) {
        const [x, y, z] = offset(at(i + 1), lateral, TUNNEL_HEIGHT - 0.12);
        const p = at(i + 1);
        this.add('glow', box(0.6, 0.14, 2.8, x, y, z, '#ffffff', Math.atan2(p.dx, p.dz)), i);
      }
    }
    // Mulut terowongan: isi antara profil batu dan lubang jalan.
    for (const i of [first, last]) {
      const shape = new THREE.Shape(outer.map(([x, y], k) => {
        const n = k === 0 || k === outer.length - 1 ? 0 : (fbm(i * 0.23 + k * 3.1, k * 1.7) - 0.5) * 9;
        return new THREE.Vector2(x + n * 0.5 * Math.sign(x || 1), y + n);
      }));
      shape.holes.push(new THREE.Path(inner.map(([x, y]) => new THREE.Vector2(x, y))));
      const geometry = new THREE.ShapeGeometry(shape);
      const uv = geometry.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) / 12, uv.getY(k) / 12);
      const p = at(i);
      const basis = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(p.dz, 0, -p.dx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(p.dx, 0, p.dz));
      geometry.applyMatrix4(basis.setPosition(p.x, p.y, p.z));
      this.add('rock', colorize(geometry, '#8a847a'), i);
      // Bingkai dua sisi agar tetap tampak dari arah mana pun.
      const back = geometry.clone();
      back.setIndex([...back.index.array].reverse());
      back.computeVertexNormals();
      this.add('rock', back, i);
      // Bongkahan batu di sepanjang tepi luar supaya mulut terowongan tidak tampak seperti dinding datar.
      outer.forEach(([lateral, dy], k) => {
        const [nextLateral, nextDy] = outer[Math.min(outer.length - 1, k + 1)];
        for (const t of [0, 0.5]) {
          const x = lateral + (nextLateral - lateral) * t;
          const y = Math.max(1, dy + (nextDy - dy) * t);
          const rock = new THREE.DodecahedronGeometry(1.1 + this.random() * 1.5, 0);
          rock.scale(1 + this.random() * 0.8, 0.55 + this.random() * 0.6, 0.7 + this.random() * 0.5);
          rock.rotateX(this.random() * 0.8 - 0.4);
          rock.rotateY(this.random() * 3);
          rock.translate(...offset(p, x + (this.random() - 0.5) * 2.4, y + (this.random() - 0.5) * 2));
          this.add('rock', colorize(rock, this.random() > 0.5 ? '#77716a' : '#938c80'), i);
        }
      });
      // Portal beton: dua pilar, balok atas, dan garis peringatan.
      for (const side of [1, -1]) {
        this.add('paint', beam(offset(p, side * 9.7, -0.8), offset(p, side * 9.7, TUNNEL_HEIGHT + 1), 1.5, '#c4beb2'), i);
      }
      this.add('paint', beam(offset(p, 10.4, TUNNEL_HEIGHT + 0.9), offset(p, -10.4, TUNNEL_HEIGHT + 0.9), 1.7, '#c4beb2'), i);
      this.add('paint', beam(offset(p, 9, TUNNEL_HEIGHT + 0.05), offset(p, -9, TUNNEL_HEIGHT + 0.05), 0.35, '#ff7a18'), i);
    }
  }

  // Papan bertekstur atlas. `row` = baris atlas; menghadap pengemudi yang datang.
  board(row, i, lateral, width = 8, height = 1.5, lift = 3.4) {
    const p = at(i);
    const geometry = new THREE.PlaneGeometry(width, height);
    const uv = geometry.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, (this.boardRows - 1 - row + uv.getY(k)) / this.boardRows);
    const yaw = Math.atan2(p.dx, p.dz);
    geometry.rotateY(yaw + Math.PI);
    const [x, y, z] = offset(p, lateral, lift);
    geometry.translate(x, y, z);
    this.add('board', colorize(geometry, '#ffffff'), i);
    for (const side of [-1, 1]) {
      const along = (side * width) / 2.4;
      const px = x + p.dz * along;
      const pz = z - p.dx * along;
      this.add('paint', box(0.16, lift, 0.16, px + p.dx * 0.1, p.y + lift / 2, pz + p.dz * 0.1, '#5a6068'), i);
    }
  }

  nearestIndex(x, z) {
    let best = 0;
    TRACK.points.forEach((p, i) => {
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < (at(best).x - x) ** 2 + (at(best).z - z) ** 2) best = i;
    });
    return best;
  }

  buildAreas() {
    const statics = this.collision.statics;
    // Papan nama di awal tiap area.
    AREAS.forEach((area, row) => {
      const i = this.nearestIndex(area.x, area.z) - 14;
      const p = at(i);
      this.board(row, i, p.tunnel ? 0 : p.halfL + 3.6, 8, 1.5, p.tunnel ? 5.4 : 3.6);
    });
    // Rambu chevron di sisi luar tikungan tajam.
    let previous = -99;
    for (let i = 0; i < N; i++) {
      const p = at(i);
      if (p.curvature < 0.022 || i - previous < 5 || p.tunnel || p.bridge) continue;
      previous = i;
      const a = at(i - 2);
      const b = at(i + 2);
      const turnsLeft = a.dz * b.dx - a.dx * b.dz > 0;
      this.board(AREAS.length + (turnsLeft ? 0 : 1), i, turnsLeft ? -p.halfR - 2.2 : p.halfL + 2.2, 3.4, 1, 1.9);
    }

    // Garis start/finish.
    const start = at(0);
    const yaw = Math.atan2(start.dx, start.dz);
    const line = new THREE.PlaneGeometry(ROAD_HALF * 2, 2);
    line.rotateX(-Math.PI / 2);
    line.rotateY(yaw);
    line.translate(start.x, start.y + 0.07, start.z);
    this.add('checker', colorize(line, '#ffffff'), 0);
    for (const side of [-1, 1]) {
      const [x, y, z] = offset(start, side * (ROAD_HALF + 0.9), 3.6);
      this.add('paint', box(0.6, 7.4, 0.6, x, y, z, '#d0d3d8'), 0);
    }
    this.add('paint', beam(offset(start, ROAD_HALF + 0.9, 7.4), offset(start, -ROAD_HALF - 0.9, 7.4), 0.5, '#101114'), 0);
    for (const front of [-1, 1]) {
      const banner = new THREE.PlaneGeometry(ROAD_HALF * 2 + 1, 1.5);
      banner.rotateY(yaw + (front < 0 ? Math.PI : 0));
      banner.translate(start.x + start.dx * front * 0.3, start.y + 7.4, start.z + start.dz * front * 0.3);
      this.add('banner', colorize(banner, '#ffffff'), 0);
    }

    this.buildParking(statics);
    this.buildViewpoint(statics);
    this.buildLamps();
  }

  // Mobil parkir sederhana (dekorasi) dengan collider.
  parkedCar(i, lateral, color, statics) {
    const p = at(i);
    const yaw = Math.atan2(p.dx, p.dz) + Math.PI / 2;
    const [x, y, z] = offset(p, lateral);
    const profile = (points, width, tint) => {
      const shape = new THREE.Shape(points.map(([along, up]) => new THREE.Vector2(along, up)));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
      // Profil digambar di bidang (panjang, tinggi), lalu panjangnya diarahkan sepanjang sumbu Z mobil.
      geometry.translate(0, 0, -width / 2);
      geometry.rotateY(-Math.PI / 2);
      geometry.rotateY(yaw);
      geometry.translate(x, y, z);
      this.add('paint', colorize(geometry, tint), i);
    };
    profile([[-2.15, 0.35], [2.1, 0.35], [2.2, 0.75], [1.3, 1.0], [-1.7, 1.08], [-2.2, 0.9]], 1.9, color);
    profile([[-1.55, 1.02], [1.0, 1.0], [0.3, 1.55], [-0.9, 1.58]], 1.72, '#1d2a36');
    profile([[-0.95, 1.56], [0.35, 1.53], [0.15, 1.62], [-0.8, 1.65]], 1.76, color);
    for (const [dx, dz] of [[0.95, 1.35], [-0.95, 1.35], [0.95, -1.35], [-0.95, -1.35]]) {
      const wx = x + dx * Math.cos(yaw) + dz * Math.sin(yaw);
      const wz = z - dx * Math.sin(yaw) + dz * Math.cos(yaw);
      this.add('paint', box(0.35, 0.68, 0.68, wx, y + 0.34, wz, '#101215', yaw), i);
    }
    for (const along of [-1.2, 1.2]) statics.addCircle(x + Math.sin(yaw) * along, z + Math.cos(yaw) * along, 1, y + 1.7);
  }

  buildParking(statics) {
    const center = this.nearestIndex(-169, -261);
    const colors = ['#d3141c', '#f2f2f2', '#1554d8', '#f2bd00', '#2b2f36'];
    for (let k = -4; k <= 4; k++) {
      const i = center + k * 2;
      const p = at(i);
      const [x, y, z] = offset(p, -(p.halfR - 3.3), 0.06);
      this.add('paint', box(5, 0.02, 0.14, x, y, z, '#f4f4f4', Math.atan2(p.dx, p.dz)), i);
      if (k % 2 === 0) this.parkedCar(i + 1, -(p.halfR - 3.2), colors[(k + 4) / 2], statics);
    }
    // Kios dan bangku di ujung parkiran.
    const kiosk = center + 13;
    const [x, y, z] = offset(at(kiosk), -(ROAD_HALF + 8));
    const ground = this.heights.at(x, z);
    this.add('paint', box(6, 3.2, 4, x, ground + 1.6, z, '#b5794a'), kiosk);
    this.add('paint', box(7, 0.35, 5, x, ground + 3.4, z, '#7a2b22'), kiosk);
    this.add('glow', box(3, 1.1, 0.12, x, ground + 1.8, z - 2.05, '#ffffff'), kiosk);
    statics.addBox(x - 3, x + 3, z - 2, z + 2, y + 4);
  }

  buildViewpoint(statics) {
    const center = this.nearestIndex(242, 292);
    for (let k = -3; k <= 3; k += 2) {
      const i = center + k;
      const p = at(i);
      const yaw = Math.atan2(p.dx, p.dz);
      const [x, y, z] = offset(p, -(p.halfR - 1.4));
      this.add('paint', box(0.55, 0.14, 2.6, x, y + 0.55, z, '#8a5a35', yaw), i);
      this.add('paint', box(0.14, 0.6, 2.6, x - p.dz * 0.32, y + 0.95, z + p.dx * 0.32, '#8a5a35', yaw), i);
      statics.addCircle(x, z, 0.7, y + 1.4);
    }
    for (const k of [-5, 5]) {
      const i = center + k;
      const [x, y, z] = offset(at(i), -(at(i).halfR - 1.2));
      this.add('paint', box(0.16, 1.3, 0.16, x, y + 0.65, z, '#3c4046'), i);
      this.add('paint', box(0.35, 0.35, 0.9, x, y + 1.4, z, '#c8141c'), i);
      statics.addCircle(x, z, 0.35, y + 1.6);
    }
    const [x, y, z] = offset(at(center), -(at(center).halfR + 1.6));
    this.add('paint', box(0.18, 9, 0.18, x, y + 4.5, z, '#d0d3d8'), center);
    this.add('paint', box(3, 1.8, 0.08, x + 1.5, y + 8, z, '#d3141c'), center);
  }

  buildLamps() {
    const post = new THREE.CylinderGeometry(0.1, 0.16, 6.4, 6).toNonIndexed();
    post.translate(0, 3.2, 0);
    const arm = new THREE.BoxGeometry(0.12, 0.12, 1.9).toNonIndexed();
    arm.translate(0, 6.3, 0.9);
    const pole = mergeGeometries([post, arm]);
    const head = new THREE.BoxGeometry(0.4, 0.18, 0.75);
    head.translate(0, 6.2, 1.85);
    const poolTexture = canvasTexture(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      g.addColorStop(0, 'rgba(255,214,140,0.55)');
      g.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }, { repeat: false });
    const pool = new THREE.PlaneGeometry(13, 13);
    pool.rotateX(-Math.PI / 2);

    const spots = [];
    for (let i = 8, side = 1; i < N; i += 15, side = -side) {
      const p = at(i);
      if (!p.tunnel && !p.bridge) spots.push({ p, side });
    }
    const matrices = spots.map(({ p, side }) => {
      const [x, y, z] = offset(p, side > 0 ? p.halfL + 1 : -p.halfR - 1);
      // Lengan lampu mengarah ke jalan.
      const yaw = Math.atan2(-side * p.dz, side * p.dx);
      return { x, y, z, yaw };
    });
    const instanced = (geometry, material, shift = 0) => {
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      const matrix = new THREE.Matrix4();
      matrices.forEach((m, i) => {
        matrix.makeRotationY(m.yaw).setPosition(m.x + Math.sin(m.yaw) * shift, m.y + (shift ? 0.09 : 0), m.z + Math.cos(m.yaw) * shift);
        mesh.setMatrixAt(i, matrix);
      });
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      return mesh;
    };
    instanced(pole, new THREE.MeshStandardMaterial({ color: 0x4b5058, metalness: 0.6, roughness: 0.6 }));
    instanced(head, this.materials.glow);
    const pools = instanced(pool, new THREE.MeshBasicMaterial({
      map: poolTexture, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }), 3);
    pools.visible = false;
    this.nightMeshes.push(pools);
  }

  buildAtmosphere() {
    this.group.add(buildHorizon());
    this.waterfall = buildWaterfall(this.heights);
    this.mist = buildMist();
    this.birds = buildBirds();
    this.group.add(this.waterfall.object, this.mist.object, this.birds.object);
  }

  setNight(night) {
    if (!this.built) return;
    this.materials.glow.emissiveIntensity = night ? 1.8 : 0.45;
    this.materials.board.emissiveIntensity = night ? 0.6 : 0.12;
    for (const mesh of this.nightMeshes) mesh.visible = night;
    this.mist.material.opacity = night ? 0.08 : 0.32;
    this.birds.object.visible = !night && this.showDetail;
    this.night = night;
  }

  applyTime(preset) {
    this.water?.applyTime(preset);
  }

  // Jarak pandang pegunungan jauh lebih panjang daripada kota.
  fogRange(renderDistance) {
    return { near: renderDistance * 0.55, far: Math.max(1000, renderDistance * 3) };
  }

  setQuality({ renderDistance, detail }) {
    this.renderDistance = renderDistance;
    this.showDetail = detail;
    this.water?.setDetail(detail);
    if (this.built) {
      this.mist.object.visible = detail;
      this.birds.object.visible = detail && !this.night;
    }
  }

  update(x, z, time) {
    if (!this.built) return;
    for (const chunk of this.chunks) {
      const dist = Math.hypot(Math.max(0, Math.abs(chunk.x - x) - 120), Math.max(0, Math.abs(chunk.z - z) - 120));
      chunk.group.visible = dist < this.renderDistance * 1.5;
      chunk.detail.visible = this.showDetail && dist < this.renderDistance * 0.75;
    }
    this.water.update(time);
    this.waterfall.update(time);
    if (this.showDetail) {
      this.mist.update(time);
      this.birds.update(time);
    }
  }

  // Tingkat suara lingkungan 0..1 di posisi pemain.
  ambientAt(x, z, y) {
    const clamp = (v) => Math.min(1, Math.max(0, v));
    return {
      wind: 0.35 + 0.65 * clamp(y / 55),
      water: clamp(1 - (lakeDistance(x, z) - 12) / 80) * clamp(1 - (y - 4) / 45),
      waterfall: clamp(1 - Math.hypot(x - WATERFALL.x, z - WATERFALL.z) / 120),
      birds: this.night ? 0 : x > 225 && z < 70 ? 1 : 0.45
    };
  }

  areaAt(x, z) {
    return AREAS.find((a) => (a.x - x) ** 2 + (a.z - z) ** 2 < 45 * 45)?.name ?? null;
  }
}
