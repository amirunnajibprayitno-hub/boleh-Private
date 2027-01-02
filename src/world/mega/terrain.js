// Bentuk alam Metropolis: air, bukit, dan pembagian distrik. Modul murni (tanpa Three.js).
export const BOUND = 4000;
export const SEA_Z = -3450;
export const WATER_Y = -0.6;
export const RIVER_HALF = 20;
export const RIVER = [
  [-2060, 3290], [-1790, 2920], [-1560, 2350], [-1190, 1750], [-1130, 1000], [-1140, 200],
  [-1110, -600], [-960, -1450], [-760, -2300], [-640, -2900], [-560, -3480]
];
export const LAKE = { x: -2300, z: 3420, rx: 360, rz: 250 };
export const POND = { x: -390, z: 1730, r: 80 };
export const GREEN_HILL = { x: -2350, z: 2050, r: 300, h: 48 };

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function smooth(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function segmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

export function riverDistance(x, z) {
  let best = Infinity;
  for (let i = 1; i < RIVER.length; i++) {
    best = Math.min(best, segmentDistance(x, z, RIVER[i - 1][0], RIVER[i - 1][1], RIVER[i][0], RIVER[i][1]));
  }
  return best;
}

// Jarak bertanda ke air terdekat: negatif berarti berada di dalam air.
export function waterDistance(x, z) {
  let d = z - SEA_Z;
  if (x > -2350 && x < -300) d = Math.min(d, riverDistance(x, z) - RIVER_HALF);
  const k = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
  d = Math.min(d, (k - 1) * Math.min(LAKE.rx, LAKE.rz));
  return Math.min(d, Math.hypot(x - POND.x, z - POND.z) - POND.r);
}

function hash(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const top = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * sx;
  const bottom = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * sx;
  return top + (bottom - top) * sz;
}

// Tinggi tanah alami sebelum diratakan untuk jalan dan sebelum dikeruk untuk air.
export function naturalHeight(x, z) {
  let h = 0;
  const hills = smooth(1150, 1600, z) * smooth(900, 1500, -x);
  if (hills > 0) {
    const n = noise(x / 620, z / 620) * 0.76 + noise(x / 290 + 17, z / 290 + 5) * 0.24;
    h += hills * Math.max(0, n - 0.3) * 42;
  }
  const r2 = ((x - GREEN_HILL.x) ** 2 + (z - GREEN_HILL.z) ** 2) / GREEN_HILL.r ** 2;
  if (r2 < 1) h += GREEN_HILL.h * (1 - r2) ** 2;
  // Tepi peta dibatasi bukit (sisi selatan dibatasi laut).
  const edge = Math.max(Math.abs(x) - 3720, z - 3850);
  if (edge > 0) h += smooth(0, 260, edge) * 55;
  if (h > 0) h *= smooth(10, 260, waterDistance(x, z));
  return h;
}

export const DISTRICTS = {
  downtown: 'Downtown', residential: 'Perumahan', industrial: 'Kawasan Industri', park: 'Taman Hijau',
  harbor: 'Pelabuhan', rice: 'Persawahan', outskirts: 'Pinggiran Kota', rural: 'Pedesaan'
};

export function districtAt(x, z) {
  if (Math.abs(x) <= 900 && z >= -1300 && z <= 1100) return 'downtown';
  if (Math.abs(x) <= 900 && z > 1100 && z <= 2300) return 'park';
  if (x > 900 && x <= 2600 && z >= -1300 && z <= 1100) return 'residential';
  if (x < -900 && x >= -2600 && z >= -1300 && z <= 1100) return 'industrial';
  if (z < -1300 && x >= -2350 && x <= 1650) return 'harbor';
  if (z > 1100 && x > -900) return 'rice';
  if (z > 1100) return 'outskirts';
  return x > 0 ? 'rural' : 'outskirts';
}
