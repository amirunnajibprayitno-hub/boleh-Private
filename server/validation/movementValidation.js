// Pemeriksaan gerak: format, batas peta, kecepatan maksimum, jarak tempuh, dan lompatan posisi.
import { TRACK } from '../../shared/mountainTrack.js';

const RESET_DISTANCE = 60;
const RESET_COOLDOWN_MS = 3000;
const FIELDS = ['s', 't', 'x', 'y', 'z', 'yaw', 'v'];

export function createTracker(spec, rules, pose) {
  const vmax = spec.topSpeed / 3.6;
  return {
    rules,
    vmax,
    cap: vmax * 2 + 8, // cukup untuk jeda jaringan sekitar 2 detik
    budget: 8,
    last: { x: pose.x, y: pose.y ?? 0, z: pose.z, yaw: pose.yaw, v: 0, f: 0, t: 0 },
    seq: -1,
    time: null,
    lastReset: -Infinity,
    index: 0
  };
}

// Sampel jalan terdekat; mencari di sekitar posisi terakhir dulu, baru seluruh lintasan.
function nearestSample(tracker, x, z) {
  const points = TRACK.points;
  const n = points.length;
  let best = -1;
  let bestSq = Infinity;
  const test = (i) => {
    const p = points[i];
    const sq = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (sq < bestSq) {
      bestSq = sq;
      best = i;
    }
  };
  for (let k = -25; k <= 25; k++) test((tracker.index + k + n) % n);
  if (bestSq > 400) for (let i = 0; i < n; i++) test(i);
  return { index: best, distance: Math.sqrt(bestSq), point: points[best] };
}

// Mengembalikan { ok, state, reset } atau { ok: false, reason }.
export function validateState(tracker, data, now, { locked = false } = {}) {
  if (!data || typeof data !== 'object' || !FIELDS.every((k) => Number.isFinite(data[k]))) {
    return { ok: false, reason: 'format' };
  }
  if (!Number.isInteger(data.s) || data.s <= tracker.seq) return { ok: false, reason: 'order' };
  const { bound } = tracker.rules;
  if (Math.abs(data.x) > bound + 10 || Math.abs(data.z) > bound + 10 || data.y < -5 || data.y > 120) {
    return { ok: false, reason: 'bounds' };
  }
  if (Math.abs(data.yaw) > 1e4 || Math.abs(data.v) > tracker.vmax * 1.25) return { ok: false, reason: 'speed' };

  const elapsed = tracker.time === null ? 0.1 : Math.max(0, (now - tracker.time) / 1000);
  tracker.time = now;
  tracker.budget = Math.min(tracker.cap, tracker.budget + tracker.vmax * 1.2 * elapsed);

  const distance = Math.hypot(data.x - tracker.last.x, data.z - tracker.last.z);
  const reset = data.r === 1 && distance <= RESET_DISTANCE && now - tracker.lastReset >= RESET_COOLDOWN_MS;
  if (!reset) {
    // Saat hitung mundur mobil harus diam di grid.
    if (locked && distance > 3) return { ok: false, reason: 'locked' };
    if (distance > tracker.budget + 1) return { ok: false, reason: 'distance' };
  }

  if (tracker.rules.id === 'mountain') {
    const near = nearestSample(tracker, data.x, data.z);
    const reach = Math.max(near.point.halfL, near.point.halfR) + 4;
    if (near.distance > reach || Math.abs(data.y - near.point.y) > 6) return { ok: false, reason: 'offroad' };
    tracker.index = near.index;
  }

  const previous = tracker.last;
  if (reset) tracker.lastReset = now;
  else tracker.budget = Math.max(0, tracker.budget - distance);
  tracker.seq = data.s;
  // Waktu sampel dari klien dipakai untuk interpolasi, tetapi dibatasi agar tidak bisa dimanipulasi.
  const t = Math.min(now, Math.max(now - 1000, data.t, previous.t + 1));
  tracker.last = { x: data.x, y: data.y, z: data.z, yaw: data.yaw, v: data.v, f: data.f & 15, t };
  return { ok: true, state: tracker.last, previous, reset };
}
