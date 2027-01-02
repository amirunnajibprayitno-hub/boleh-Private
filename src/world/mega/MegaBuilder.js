// Peta Metropolis 8 x 8 km. Data dunia dibuat sekali; tampilan 3D dibagi petak 250 m yang
// dibangun saat didekati dan dibuang setelah ditinggalkan supaya memori HP tetap ringan.
import * as THREE from 'three';
import { createWorldMaterials, canvasTexture, createRandom, FACADES } from '../BuildingFactory.js';
import { buildNetwork, RoadGraph } from './roads.js';
import { generateLayout } from './layout.js';
import { MegaWorld } from './MegaWorld.js';
import {
  BOUND, SEA_Z, WATER_Y, RIVER, RIVER_HALF, LAKE, POND, DISTRICTS, districtAt, waterDistance, clamp
} from './terrain.js';
import { MeshWriter, linear } from './MeshWriter.js';
import {
  CHUNK, prepareRoads, writeGround, writeRoads, writeStructures, writeBuildings, createInstances
} from './chunk.js';
import { createSharedModels, createLandmark } from './models.js';

const COUNT = Math.ceil((BOUND * 2) / CHUNK);
const SHADOW_CASTERS = new Set(FACADES);
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 16));
const axis = (v) => clamp(Math.floor((v + BOUND) / CHUNK), 0, COUNT - 1);
const cellIndex = (x, z) => axis(x) * COUNT + axis(z);
// Jarak dari titik ke persegi petak.
const distanceTo = (index, x, z) => {
  const cx = -BOUND + (Math.floor(index / COUNT) + 0.5) * CHUNK;
  const cz = -BOUND + ((index % COUNT) + 0.5) * CHUNK;
  return Math.hypot(Math.max(0, Math.abs(x - cx) - CHUNK / 2), Math.max(0, Math.abs(z - cz) - CHUNK / 2));
};

function waterShapes() {
  const sea = [{ x: -BOUND, z: -BOUND }, { x: BOUND, z: -BOUND }, { x: BOUND, z: SEA_Z }, { x: -BOUND, z: SEA_Z }];
  const sides = [[], []];
  RIVER.forEach(([x, z], i) => {
    const [ax, az] = RIVER[Math.max(0, i - 1)];
    const [bx, bz] = RIVER[Math.min(RIVER.length - 1, i + 1)];
    const length = Math.hypot(bx - ax, bz - az) || 1;
    const nx = ((bz - az) / length) * (RIVER_HALF + 3);
    const nz = (-(bx - ax) / length) * (RIVER_HALF + 3);
    sides[0].push({ x: x + nx, z: z + nz });
    sides[1].push({ x: x - nx, z: z - nz });
  });
  const oval = (cx, cz, rx, rz, steps) => Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return { x: cx + Math.cos(a) * rx, z: cz + Math.sin(a) * rz };
  });
  return {
    sea,
    river: sides,
    lake: oval(LAKE.x, LAKE.z, LAKE.rx + 4, LAKE.rz + 4, 40),
    pond: oval(POND.x, POND.z, POND.r + 3, POND.r + 3, 24)
  };
}

export class MegaBuilder {
  constructor() {
    this.group = new THREE.Group();
    this.loaded = new Map();
    this.landmarks = [];
    this.queue = [];
    this.job = null;
    this.planned = null;
    this.viewRadius = 420;
    this.detail = true;
    this.night = false;
    this.built = false;
    this.graph = null;
    this.layout = null;
    this.collision = null;
    this.minimap = null;
  }

  fogRange(renderDistance) {
    return { near: renderDistance * 0.55, far: renderDistance * 1.2 };
  }

  async build(onProgress = () => {}) {
    const steps = [
      ['Menyusun jaringan jalan', () => {
        this.graph = new RoadGraph(buildNetwork());
        prepareRoads(this.graph);
      }],
      ['Menata delapan distrik', () => { this.layout = generateLayout(this.graph); }],
      ['Memasang collision dunia', () => { this.collision = new MegaWorld(this.graph, this.layout); }],
      ['Menyiapkan material', () => this.createMaterials()],
      ['Membuat model benda', () => { this.models = createSharedModels(); }],
      ['Mengisi air dan landmark', () => {
        this.createWater();
        this.createLandmarks();
      }],
      ['Membagi peta menjadi petak', () => {
        this.bucket();
        this.createMinimap();
      }]
    ];
    for (let i = 0; i < steps.length; i++) {
      onProgress((i / steps.length) * 0.7, steps[i][0]);
      await nextFrame();
      steps[i][1]();
    }
    this.built = true;
    const start = { x: 5, z: -150 };
    await this.prime(start.x, start.z, (fraction) => onProgress(0.7 + fraction * 0.3, 'Memuat wilayah sekitar'));
    onProgress(1, 'Metropolis siap');
  }

  createMaterials() {
    const m = createWorldMaterials();
    const offset = (material, factor) => {
      material.polygonOffset = true;
      material.polygonOffsetFactor = factor;
      material.polygonOffsetUnits = factor;
      return material;
    };
    m.road = offset(m.asphalt.clone(), -1);
    m.yard = offset(m.asphalt.clone(), -1);
    m.yard.color.setHex(0xc4c1ba);
    m.mark = offset(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), -2);
    const random = createRandom(41);
    m.paddy = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      map: canvasTexture(64, 64, (ctx) => {
        ctx.fillStyle = '#e4e4e4';
        ctx.fillRect(0, 0, 64, 64);
        for (let x = 0; x < 64; x += 8) {
          ctx.fillStyle = '#a9a9a9';
          ctx.fillRect(x, 0, 2.5, 64);
          for (let i = 0; i < 26; i++) {
            ctx.fillStyle = random() < 0.5 ? '#ffffff' : '#bdbdbd';
            ctx.fillRect(x + 3 + random() * 4, random() * 64, 1.5, 3);
          }
        }
      })
    });
    m.water = new THREE.MeshStandardMaterial({ color: 0x17567a, roughness: 0.32, metalness: 0.08, envMapIntensity: 0.45 });
    m.paintDouble = m.paint.clone();
    m.paintDouble.side = THREE.DoubleSide;
    m.redLight = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    m.greenLight = new THREE.MeshBasicMaterial({ color: 0x2cff6a });
    m.gold = new THREE.MeshStandardMaterial({ color: 0xffc531, metalness: 0.6, roughness: 0.35, emissive: 0x553a00 });
    this.materials = m;
    this.setNight(this.night);
  }

  setNight(night) {
    this.night = night;
    const m = this.materials;
    if (!m) return;
    for (const style of FACADES) m[style].emissiveIntensity = night ? 0.9 : 0;
    m.glow.emissiveIntensity = night ? 2.2 : 0.1;
    m.sign.emissiveIntensity = night ? 0.55 : 0.05;
  }

  applyTime() {}

  // ---------- Air, landmark, pembagian petak ----------
  createWater() {
    const shapes = waterShapes();
    const writer = new MeshWriter();
    const up = [1, 1, 1];
    const y = WATER_Y;
    const p = (v) => [v.x, y, v.z];
    writer.quad([-BOUND, y, -BOUND], [-BOUND, y, SEA_Z], [BOUND, y, SEA_Z], [BOUND, y, -BOUND], up);
    const [left, right] = shapes.river;
    for (let i = 0; i < left.length - 1; i++) writer.quad(p(right[i]), p(right[i + 1]), p(left[i + 1]), p(left[i]), up);
    for (const oval of [shapes.lake, shapes.pond]) {
      const cx = oval.reduce((s, v) => s + v.x, 0) / oval.length;
      const cz = oval.reduce((s, v) => s + v.z, 0) / oval.length;
      for (let i = 0; i < oval.length; i++) writer.triangle([cx, y, cz], p(oval[(i + 1) % oval.length]), p(oval[i]), up);
    }
    const mesh = new THREE.Mesh(writer.geometry(), this.materials.water);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    // Tepi dermaga menandai batas laut.
    const quay = new MeshWriter();
    for (let x = -2340; x < 1640; x += 20) {
      quay.box(x + 10, 0.05, SEA_Z + 1.2, 1.6, 0.45, 20, Math.PI / 2, linear(0x6e716f));
      quay.box(x + 10, 0.45, SEA_Z + 1.2, 0.5, 0.45, 0.5, 0, linear(0xe0b21c));
    }
    const edge = new THREE.Mesh(quay.geometry(), this.materials.paint);
    edge.matrixAutoUpdate = false;
    this.group.add(edge);
    this.shapes = shapes;
  }

  createLandmarks() {
    for (const mark of this.layout.landmarks) {
      if (mark.kind === 'bridge') mark.deck = this.collision.heightAt(mark.x, mark.z, 10);
      const object = createLandmark(mark, this.materials);
      if (!object) continue;
      this.landmarks.push({ object, x: mark.x, z: mark.z });
      this.group.add(object);
    }
  }

  bucket() {
    this.cells = Array.from({ length: COUNT * COUNT }, () => ({
      buildings: [], trees: [], lamps: [], signals: [], props: [], paddies: [], ramps: [],
      lots: [], barriers: [], pillars: [], tunnel: [], segments: [], nodes: [], edges: []
    }));
    const add = (name, item, x = item.x, z = item.z) => this.cells[cellIndex(x, z)][name].push(item);
    const { layout, collision, graph } = this;
    for (const name of ['buildings', 'trees', 'lamps', 'signals', 'props', 'paddies', 'ramps', 'lots']) {
      for (const item of layout[name]) add(name, item);
    }
    for (const item of collision.barriers) add('barriers', item);
    for (const item of collision.pillars) add('pillars', item);
    const tunnel = collision.tunnel;
    const joined = (a, b) => !!a && !!b && Math.hypot(a.x - b.x, a.z - b.z) < 9;
    tunnel.forEach((p, i) => {
      const next = joined(p, tunnel[i + 1]) ? tunnel[i + 1] : null;
      add('tunnel', { p, next, start: !joined(p, tunnel[i - 1]), end: !next }, p.x, p.z);
    });
    for (const e of graph.edges) {
      for (let i = 0; i < e.pts.length - 1; i++) {
        const a = e.pts[i];
        const b = e.pts[i + 1];
        const cell = this.cells[cellIndex((a.x + b.x) / 2, (a.z + b.z) / 2)];
        cell.segments.push({ e, i });
        if (cell.edges[cell.edges.length - 1] !== e) cell.edges.push(e);
      }
    }
    for (const node of graph.nodes) add('nodes', node);
  }

  createMinimap() {
    const { sea, river, lake, pond } = this.shapes;
    const water = [sea, [...river[0], ...[...river[1]].reverse()], lake, pond];
    let cached = '';
    let roads = [];
    this.minimap = {
      water,
      roads: [],
      finish: null,
      scale: 1.6,
      // Hanya jalan di sekitar pemain yang digambar.
      query: (x, z, range) => {
        const key = `${axis(x - range)}:${axis(x + range)}:${axis(z - range)}:${axis(z + range)}`;
        if (key !== cached) {
          cached = key;
          const found = new Set();
          for (let cx = axis(x - range); cx <= axis(x + range); cx++) {
            for (let cz = axis(z - range); cz <= axis(z + range); cz++) {
              for (const e of this.cells[cx * COUNT + cz].edges) found.add(e);
            }
          }
          roads = [...found].map((e) => ({ points: e.pts, width: e.width }));
        }
        return { water, roads };
      }
    };
  }

  // ---------- Streaming petak ----------
  *chunkSteps(index) {
    const x0 = -BOUND + Math.floor(index / COUNT) * CHUNK;
    const z0 = -BOUND + (index % COUNT) * CHUNK;
    const cell = this.cells[index];
    const writers = new Map();
    const writer = (name) => {
      let w = writers.get(name);
      if (!w) writers.set(name, (w = new MeshWriter()));
      return w;
    };
    writeGround(writer('paint'), this.collision, this.graph, x0, z0);
    yield;
    writeRoads(writer, this.graph, cell);
    yield;
    writeStructures(writer, this.collision, this.graph, cell);
    yield;
    writeBuildings(writer, this.graph, cell);
    yield;
    const group = new THREE.Group();
    for (const [name, data] of writers) {
      if (!data.count) continue;
      const mesh = new THREE.Mesh(data.geometry(), this.materials[name]);
      mesh.receiveShadow = true;
      mesh.castShadow = SHADOW_CASTERS.has(name);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    for (const mesh of createInstances(cell, this.models, this.materials, this.detail)) group.add(mesh);
    this.group.add(group);
    this.loaded.set(index, group);
  }

  plan(x, z) {
    this.planned = { x, z };
    const radius = this.viewRadius;
    const want = [];
    for (let cx = axis(x - radius); cx <= axis(x + radius); cx++) {
      for (let cz = axis(z - radius); cz <= axis(z + radius); cz++) {
        const index = cx * COUNT + cz;
        const distance = distanceTo(index, x, z);
        if (distance <= radius && !this.loaded.has(index) && this.job?.index !== index) want.push([distance, index]);
      }
    }
    this.queue = want.sort((a, b) => a[0] - b[0]).map((item) => item[1]);
    for (const index of [...this.loaded.keys()]) {
      if (distanceTo(index, x, z) > radius + 140) this.unload(index);
    }
  }

  // Bangun petak sedikit demi sedikit dengan batas waktu per frame.
  stream(x, z, budget) {
    if (!this.planned || Math.hypot(x - this.planned.x, z - this.planned.z) > 40) this.plan(x, z);
    const end = performance.now() + budget;
    do {
      if (!this.job) {
        if (!this.queue.length) return;
        const index = this.queue.shift();
        if (this.loaded.has(index)) return;
        this.job = { index, steps: this.chunkSteps(index) };
      }
      if (this.job.steps.next().done) this.job = null;
    } while (performance.now() < end);
  }

  // Petak di bawah pemain harus ada saat itu juga (awal permainan atau setelah reset).
  require(x, z) {
    const index = cellIndex(x, z);
    if (this.loaded.has(index)) return;
    const job = this.job?.index === index ? this.job : { index, steps: this.chunkSteps(index) };
    while (!job.steps.next().done);
    if (this.job === job) this.job = null;
  }

  async prime(x, z, onProgress = () => {}) {
    this.plan(x, z);
    const total = this.queue.length + (this.job ? 1 : 0) || 1;
    while (this.queue.length || this.job) {
      this.stream(x, z, 40);
      onProgress(1 - (this.queue.length + (this.job ? 1 : 0)) / total);
      await nextFrame();
    }
  }

  unload(index) {
    const group = this.loaded.get(index);
    if (!group) return;
    group.traverse((object) => {
      if (object.isInstancedMesh) object.dispose();
      else if (object.isMesh) object.geometry.dispose();
    });
    this.group.remove(group);
    this.loaded.delete(index);
  }

  clear() {
    for (const index of [...this.loaded.keys()]) this.unload(index);
    this.queue = [];
    this.job = null;
    this.planned = null;
  }

  setQuality({ renderDistance, detail }) {
    const radius = this.fogRange(renderDistance).far;
    if (radius === this.viewRadius && detail === this.detail) return;
    if (detail !== this.detail) this.clear();
    this.viewRadius = radius;
    this.detail = detail;
    this.planned = null;
  }

  update(x, z) {
    if (!this.built) return;
    this.require(x, z);
    this.stream(x, z, 5);
    for (const mark of this.landmarks) {
      mark.object.visible = Math.hypot(mark.x - x, mark.z - z) < this.viewRadius + 220;
    }
  }

  ambientAt(x, z, y) {
    const unit = (v) => Math.min(1, Math.max(0, v));
    const district = districtAt(x, z);
    const nature = district === 'park' || district === 'outskirts' || district === 'rice' || district === 'rural';
    return {
      wind: 0.25 + 0.6 * unit(y / 45),
      water: unit(1 - (waterDistance(x, z) - 10) / 80),
      waterfall: 0,
      birds: !this.night && nature ? 0.9 : 0
    };
  }

  areaAt(x, z) {
    const mark = this.layout.landmarks.find((m) => (m.x - x) ** 2 + (m.z - z) ** 2 < 90 * 90);
    return mark ? mark.name : DISTRICTS[districtAt(x, z)];
  }
}
