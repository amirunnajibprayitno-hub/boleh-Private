// Fungsi ketinggian medan Mountain Lake. Murni JavaScript.
// Medan diratakan di bawah jalan sehingga jalan tidak menembus gunung atau melayang.
import { TRACK, ROAD_HALF, WATERFALL, lakeDistance } from '../../shared/mountainTrack.js';

export const TERRAIN_HALF = 672;
export const TERRAIN_CELL = 7;

const smooth = (t) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

function hash(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * fx;
  const b = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * fx;
  return a + (b - a) * fz;
}

export const fbm = (x, z) =>
  valueNoise(x, z) * 0.55 + valueNoise(x * 2.1 + 7, z * 2.1 + 3) * 0.28 + valueNoise(x * 4.3 + 1, z * 4.3 + 9) * 0.17;

// Puncak-puncak besar: [x, z, tinggi, jari-jari]
const PEAKS = [
  [-470, 380, 170, 260], [120, 520, 190, 300], [520, 300, 150, 260], [-540, -80, 140, 250],
  [540, -260, 120, 240], [-260, -520, 95, 260], [250, -520, 110, 260], [96, 352, 46, 75],
  [470, 80, 70, 170], [-420, 190, 60, 150]
];

export function naturalHeight(x, z, lake = lakeDistance(x, z)) {
  if (lake < 0) return Math.max(-14, lake * 0.24) - 0.6;
  const shore = Math.min(4, lake * 0.09);
  let h = shore + Math.max(0, Math.hypot(x / 330, z / 300) - 0.9) * 140 * smooth(lake / 45);
  for (const [px, pz, height, radius] of PEAKS) {
    const t = 1 - Math.hypot(x - px, z - pz) / radius;
    if (t > 0) h += height * t ** 1.6 * smooth(lake / 45);
  }
  // Tebing air terjun.
  h += 52 * smooth(1 - Math.hypot(x - (WATERFALL.x - 34), z - WATERFALL.z) / 66);
  h += (fbm(x / 85, z / 85) - 0.5) * 2 * (3 + Math.min(34, h * 0.38)) * smooth(lake / 30);
  return Math.max(h, 0.35 + shore * 0.5);
}

// Hash spasial sampel jalan yang berpijak di tanah (jembatan tidak meratakan medan).
const CELL = 24;
const roadCells = new Map();
for (const p of TRACK.points) {
  if (p.bridge) continue;
  const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
  if (!roadCells.has(k)) roadCells.set(k, []);
  roadCells.get(k).push(p);
}

export function roadInfluence(x, z) {
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  let nearest = null;
  let best = Infinity;
  let weight = 0;
  let sum = 0;
  for (let ix = cx - 3; ix <= cx + 3; ix++) {
    for (let iz = cz - 3; iz <= cz + 3; iz++) {
      const list = roadCells.get(`${ix},${iz}`);
      if (!list) continue;
      for (const p of list) {
        const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
        const w = 1 / (d2 * d2 + 1);
        weight += w;
        sum += p.y * w;
        if (d2 < best) {
          best = d2;
          nearest = p;
        }
      }
    }
  }
  return nearest ? { point: nearest, distance: Math.sqrt(best), y: sum / weight } : null;
}

// Lebar bidang rata dan lebar peralihan menuju medan alami.
export function roadShoulder(p) {
  if (p.tunnel) return { flat: 12, band: 9 };
  const waterfall = p.x < -280 && p.z > 40 && p.z < 150;
  return { flat: Math.max(p.halfL, p.halfR) + 10.5, band: waterfall ? 12 : 46 };
}

// Di bawah dek jembatan medan boleh rendah, tetapi tidak boleh menembus dek.
const BRIDGE_POINTS = TRACK.points.filter((p) => p.bridge);

function underBridge(x, z, height) {
  let nearest = null;
  let best = (ROAD_HALF + TERRAIN_CELL * 1.2) ** 2;
  for (const p of BRIDGE_POINTS) {
    const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d2 < best) {
      best = d2;
      nearest = p;
    }
  }
  return nearest ? Math.min(height, nearest.y - 0.7) : height;
}

export function terrainHeight(x, z) {
  return underBridge(x, z, groundHeight(x, z));
}

function groundHeight(x, z) {
  const lake = lakeDistance(x, z);
  const natural = naturalHeight(x, z, lake);
  const road = roadInfluence(x, z);
  if (!road) return natural;
  const { flat, band } = roadShoulder(road.point);
  if (road.distance < flat) return road.point.y - 0.7;
  if (lake < 0) return natural;
  const k = smooth((road.distance - flat) / band);
  return road.y - 0.7 + (natural - road.y + 0.7) * k;
}

// Grid ketinggian agar kueri saat bermain murah dan cocok dengan mesh yang digambar.
export class HeightGrid {
  constructor(cell = TERRAIN_CELL, half = TERRAIN_HALF) {
    this.cell = cell;
    this.half = half;
    this.size = Math.round((half * 2) / cell) + 1;
    this.data = new Float32Array(this.size * this.size);
    for (let j = 0; j < this.size; j++) {
      for (let i = 0; i < this.size; i++) {
        this.data[j * this.size + i] = terrainHeight(i * cell - half, j * cell - half);
      }
    }
  }

  value(i, j) {
    const n = this.size - 1;
    return this.data[Math.min(n, Math.max(0, j)) * this.size + Math.min(n, Math.max(0, i))];
  }

  // Interpolasi segitiga yang sama dengan triangulasi mesh medan.
  at(x, z) {
    const gx = (x + this.half) / this.cell;
    const gz = (z + this.half) / this.cell;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const b = this.value(i + 1, j);
    const c = this.value(i, j + 1);
    if (fx + fz <= 1) {
      const a = this.value(i, j);
      return a + (b - a) * fx + (c - a) * fz;
    }
    const d = this.value(i + 1, j + 1);
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }
}
