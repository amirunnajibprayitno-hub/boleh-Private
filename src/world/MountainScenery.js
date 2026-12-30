// Pemandangan Mountain Lake: hutan pinus, bebatuan, pegunungan jauh, air terjun,
// kabut tipis, dan burung. Semuanya prosedural dan memakai instancing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture, colorize, createRandom } from './BuildingFactory.js';
import { fbm, roadInfluence, roadShoulder, valueNoise } from './MountainTerrain.js';
import { lakeDistance, WATERFALL } from '../../shared/mountainTrack.js';

const chunkOf = (x, z) => {
  const axis = (v) => Math.min(3, Math.max(0, Math.floor((v + 480) / 240)));
  return axis(x) * 4 + axis(z);
};

function pineGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.22, 0.32, 2, 5);
  trunk.translate(0, 1, 0);
  parts.push(colorize(trunk, '#5b3f2b'));
  [[2.4, 3.4, 2.9, '#1f4a2c'], [1.85, 3, 4.7, '#265a33'], [1.2, 2.6, 6.3, '#2f6b3c']].forEach(([r, h, y, color]) => {
    const cone = new THREE.ConeGeometry(r, h, 6, 1, true);
    cone.translate(0, y, 0);
    parts.push(colorize(cone, color));
  });
  const merged = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return merged;
}

// Jarak aman dari tepi bidang jalan, atau Infinity bila jauh dari jalan.
function roadClearance(x, z) {
  const road = roadInfluence(x, z);
  return road ? road.distance - roadShoulder(road.point).flat : Infinity;
}

function scatter(chunks, geometry, material, placements, detailRatio) {
  const buckets = new Map();
  placements.forEach((item, i) => {
    const id = `${chunkOf(item.x, item.z)}|${i % 100 < detailRatio * 100 ? 1 : 0}`;
    if (!buckets.has(id)) buckets.set(id, []);
    buckets.get(id).push(item);
  });
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  for (const [id, list] of buckets) {
    const [chunk, detail] = id.split('|').map(Number);
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((item, i) => {
      quaternion.setFromEuler(euler.set(item.rx ?? 0, item.ry, item.rz ?? 0));
      matrix.compose(new THREE.Vector3(item.x, item.y, item.z), quaternion,
        new THREE.Vector3(item.sx, item.sy, item.sz));
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, item.color);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    const target = chunks[chunk];
    (detail ? target.detail : target.group).add(mesh);
  }
}

export function buildForest(chunks, heights) {
  const random = createRandom(4242);
  const trees = [];
  const step = 13;
  for (let gx = -520; gx <= 520; gx += step) {
    for (let gz = -440; gz <= 500; gz += step) {
      const x = gx + (random() - 0.5) * step;
      const z = gz + (random() - 0.5) * step;
      // FOREST PASS di sisi timur dibuat jauh lebih lebat.
      const forestPass = x > 230 && x < 350 && z > -185 && z < 60;
      if (!forestPass && fbm(x / 120 + 11, z / 120 + 5) < 0.5) continue;
      if (lakeDistance(x, z) < 6 || roadClearance(x, z) < 1) continue;
      const y = heights.at(x, z);
      if (y > 112 || Math.abs(heights.at(x + 5, z) - y) + Math.abs(heights.at(x, z + 5) - y) > 7) continue;
      const s = 0.8 + random() * 0.8;
      trees.push({
        x, y: y - 0.3, z, sx: s, sy: s * (0.9 + random() * 0.35), sz: s, ry: random() * 6.28,
        color: new THREE.Color().setHSL(0.3, 0.1, 0.75 + random() * 0.25)
      });
      if (forestPass && random() < 0.5) {
        const nx = x + 6;
        const nz = z + 5;
        if (roadClearance(nx, nz) >= 1 && lakeDistance(nx, nz) > 6) {
          trees.push({ ...trees[trees.length - 1], x: nx, z: nz, y: heights.at(nx, nz) - 0.3, ry: random() * 6.28 });
        }
      }
    }
  }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, side: THREE.DoubleSide });
  scatter(chunks, pineGeometry(), material, trees, 0.45);
  return trees.length;
}

export function buildRocks(chunks, heights) {
  const random = createRandom(99);
  const rocks = [];
  for (let n = 0; n < 9000 && rocks.length < 620; n++) {
    const x = (random() - 0.5) * 900;
    const z = (random() - 0.5) * 820 + 30;
    const lake = lakeDistance(x, z);
    const clearance = roadClearance(x, z);
    if (clearance < -5 || (clearance < 0.5 && clearance > -9)) {
      // Bahu jalan: batu kecil di luar pagar.
      const road = roadInfluence(x, z);
      if (!road || road.distance < Math.max(road.point.halfL, road.point.halfR) + 3.5) continue;
    }
    const shore = lake > -3 && lake < 8;
    if (!shore && random() > 0.35) continue;
    if (lake < -3) continue;
    const s = shore ? 0.5 + random() * 2 : 0.6 + random() ** 3 * 4.5;
    const grey = 0.42 + random() * 0.22;
    rocks.push({
      x, y: heights.at(x, z) + s * 0.15, z, sx: s, sy: s * (0.55 + random() * 0.5), sz: s * (0.7 + random() * 0.6),
      rx: random(), ry: random() * 6.28, rz: random(), color: new THREE.Color(grey, grey * 0.97, grey * 0.93)
    });
  }
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
  scatter(chunks, geometry, material, rocks, 0.4);
  return rocks.length;
}

// Cincin puncak bersalju di kejauhan untuk memberi kedalaman.
export function buildHorizon() {
  const random = createRandom(31);
  const parts = [];
  const color = new THREE.Color();
  for (let i = 0; i < 34; i++) {
    const angle = (i / 34) * Math.PI * 2 + random() * 0.12;
    const radius = 760 + random() * 130;
    const height = 170 + random() * 210;
    const width = 130 + random() * 130;
    const geometry = new THREE.ConeGeometry(width, height, 9, 5, true).toNonIndexed();
    const position = geometry.attributes.position;
    const colors = new Float32Array(position.count * 3);
    for (let v = 0; v < position.count; v++) {
      const x = position.getX(v);
      const y = position.getY(v);
      const z = position.getZ(v);
      const t = y / height + 0.5;
      const wobble = t < 0.98 ? (valueNoise(x * 0.05 + i * 9, z * 0.05 + y * 0.05) - 0.5) * width * 0.45 * (1 - t * 0.6) : 0;
      position.setXYZ(v, x + wobble, y, z + wobble);
      const snow = t > 0.62 + (valueNoise(x * 0.09, z * 0.09 + i) - 0.5) * 0.25;
      color.set(snow ? '#eef4fa' : t > 0.38 ? '#66707a' : '#3f5c46').toArray(colors, v * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.translate(Math.cos(angle) * radius, height / 2 - 20, Math.sin(angle) * radius);
    geometry.computeVertexNormals();
    parts.push(geometry);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export function buildWaterfall(heights) {
  const group = new THREE.Group();
  const streaks = canvasTexture(64, 256, (ctx) => {
    const random = createRandom(8);
    ctx.fillStyle = 'rgba(190,230,250,0.6)';
    ctx.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.3 + random() * 0.6})`;
      const y = random() * 256;
      const h = 10 + random() * 50;
      const x = random() * 62;
      ctx.fillRect(x, y, 1 + random() * 3, h);
      if (y + h > 256) ctx.fillRect(x, y - 256, 2, h);
    }
  });
  const top = heights.at(WATERFALL.x - 24, WATERFALL.z) + 2;
  const bottom = heights.at(WATERFALL.x + 4, WATERFALL.z) - 0.2;
  const material = new THREE.MeshBasicMaterial({ map: streaks, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  // Lembaran air melengkung mengikuti tebing.
  const segments = 14;
  const curve = new THREE.PlaneGeometry(9, 1, 6, segments);
  const position = curve.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const across = position.getX(i);
    const t = position.getY(i) + 0.5; // 1 = puncak
    const x = WATERFALL.x + 3 - 24 * t ** 1.5;
    const z = WATERFALL.z + across * (1.25 - t * 0.5);
    const surface = heights.at(x, z) + 1.1;
    const y = Math.max(surface, bottom + (top - bottom) * t);
    position.setXYZ(i, x, y, z);
  }
  curve.attributes.uv.array.forEach((v, i, a) => {
    if (i % 2) a[i] = v * 3;
  });
  curve.computeBoundingSphere();
  group.add(new THREE.Mesh(curve, material));

  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(6.5, 20),
    new THREE.MeshStandardMaterial({ color: 0x3fa9b8, roughness: 0.1, metalness: 0.4 })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(WATERFALL.x + 1, bottom + 0.35, WATERFALL.z);
  group.add(pool);

  const puff = canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }, { repeat: false });
  const sprayMaterial = new THREE.SpriteMaterial({ map: puff, transparent: true, opacity: 0.6, depthWrite: false });
  const spray = [];
  for (let i = 0; i < 9; i++) {
    const sprite = new THREE.Sprite(sprayMaterial);
    group.add(sprite);
    spray.push(sprite);
  }
  return {
    object: group,
    update(time) {
      streaks.offset.y = (time * 1.4) % 1;
      spray.forEach((sprite, i) => {
        const t = (time * 0.6 + i / spray.length) % 1;
        sprite.position.set(WATERFALL.x + 2 + Math.sin(i * 7) * 2.5, bottom + 0.6 + t * 3.5, WATERFALL.z + Math.cos(i * 5) * 4);
        sprite.scale.setScalar(2 + t * 5);
      });
    }
  };
}

export function buildMist() {
  const texture = canvasTexture(128, 64, (ctx) => {
    const g = ctx.createRadialGradient(64, 32, 4, 64, 32, 62);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.translate(0, 16);
    ctx.scale(1, 0.5);
    ctx.fillStyle = g;
    ctx.fillRect(0, -32, 128, 128);
    ctx.restore();
  }, { repeat: false });
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.32, depthWrite: false });
  const random = createRandom(12);
  const group = new THREE.Group();
  const puffs = [];
  for (let i = 0; i < 22; i++) {
    const sprite = new THREE.Sprite(material);
    const high = i > 14;
    const angle = random() * Math.PI * 2;
    const radius = high ? 430 + random() * 140 : 40 + random() * 170;
    sprite.position.set(Math.cos(angle) * radius, high ? 45 + random() * 55 : 3 + random() * 5, Math.sin(angle) * radius);
    sprite.scale.set(90 + random() * 120, 18 + random() * 22, 1);
    group.add(sprite);
    puffs.push({ sprite, x: sprite.position.x, phase: random() * 6.28 });
  }
  return {
    object: group,
    material,
    update(time) {
      for (const p of puffs) p.sprite.position.x = p.x + Math.sin(time * 0.05 + p.phase) * 18;
    }
  };
}

export function buildBirds() {
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.5, 0, 0, -0.3, 1.8, 0, -0.15], 3));
  const material = new THREE.MeshBasicMaterial({ color: 0x20262e, side: THREE.DoubleSide });
  const group = new THREE.Group();
  const birds = [];
  const random = createRandom(5);
  for (let i = 0; i < 11; i++) {
    const bird = new THREE.Group();
    const left = new THREE.Mesh(wing, material);
    const right = new THREE.Mesh(wing, material);
    right.scale.x = -1;
    bird.add(left, right);
    group.add(bird);
    birds.push({ bird, left, right, radius: 60 + random() * 110, height: 24 + random() * 40, phase: random() * 6.28, speed: 0.07 + random() * 0.06 });
  }
  return {
    object: group,
    update(time) {
      for (const b of birds) {
        const a = time * b.speed + b.phase;
        b.bird.position.set(Math.cos(a) * b.radius, b.height + Math.sin(a * 3) * 3, Math.sin(a) * b.radius);
        b.bird.rotation.y = -a;
        const flap = Math.sin(time * 7 + b.phase * 5) * 0.55;
        b.left.rotation.z = flap;
        b.right.rotation.z = -flap;
      }
    }
  };
}
