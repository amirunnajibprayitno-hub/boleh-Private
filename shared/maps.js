// Aturan balapan tiap peta (checkpoint, grid start, jalur). Dipakai klien dan server.
import { Checkpoint, createCityCheckpoints } from './checkpoints.js';
import { buildPath } from '../src/racing/WaypointSystem.js';
import { TRACK, ROAD_HALF, poseAt, sampleAt } from './mountainTrack.js';

export const MAP_IDS = ['city', 'mountain'];
export const GRID_SLOTS = 8;
const CHECKPOINTS = 11;

// Grid dua lajur; slot 0 dan 1 paling depan.
const cityGrid = () => Array.from({ length: GRID_SLOTS }, (_, i) => ({
  x: i % 2 ? -3.5 : 3.5,
  z: -56 - Math.floor(i / 2) * 8,
  yaw: 0
}));

const mountainGrid = () => Array.from({ length: GRID_SLOTS }, (_, i) => {
  const { x, z, yaw } = poseAt(TRACK.length - 9 - Math.floor(i / 2) * 9, i % 2 ? -3.5 : 3.5);
  return { x, z, yaw };
});

function mountainCheckpoints() {
  return Array.from({ length: CHECKPOINTS }, (_, i) => {
    const finish = i === CHECKPOINTS - 1;
    const p = sampleAt(finish ? 0 : (TRACK.length * (i + 1)) / CHECKPOINTS);
    return new Checkpoint(i, p.x, p.z, p.dx, p.dz, { halfWidth: ROAD_HALF + 1, halfDepth: 5, finish });
  });
}

// Satu putaran penuh untuk AI: mulai di belakang grid, berakhir sedikit setelah finish.
function mountainPath() {
  const { points, length, step } = TRACK;
  const n = points.length;
  const back = 16;
  const list = [];
  for (let k = -back; k < n + 20; k++) {
    const p = points[(k + n * 2) % n];
    list.push({ x: p.x, z: p.z, dx: p.dx, dz: p.dz, curvature: p.curvature, dist: (k + back) * step });
  }
  return { points: list, length: length + (back + 20) * step };
}

const CACHE = new Map();

// Metropolis hanya untuk jelajah bebas dan Extreme Pursuit: tanpa checkpoint maupun jalur balap.
const megaRules = () => ({
  id: 'mega', checkpoints: [], path: null,
  grid: Array.from({ length: GRID_SLOTS }, (_, i) => ({ x: i % 2 ? 2.5 : 7.5, z: -150 - Math.floor(i / 2) * 9, yaw: 0 })),
  start: { x: 5, z: -150, yaw: 0 }, bound: 3992, length: 0
});

export function getMapRules(id) {
  if (id === 'mega') {
    if (!CACHE.has(id)) CACHE.set(id, megaRules());
    return CACHE.get(id);
  }
  const key = id === 'mountain' ? 'mountain' : 'city';
  if (!CACHE.has(key)) {
    CACHE.set(key, key === 'city'
      ? { id: key, checkpoints: createCityCheckpoints(), path: buildPath(), grid: cityGrid(),
          start: { x: -3.5, z: -58, yaw: 0 }, bound: 303, length: buildPath().length }
      : { id: key, checkpoints: mountainCheckpoints(), path: mountainPath(), grid: mountainGrid(),
          start: (() => { const { x, z, yaw } = poseAt(TRACK.length - 10, -3.5); return { x, z, yaw }; })(),
          bound: 460, length: TRACK.length });
  }
  return CACHE.get(key);
}
