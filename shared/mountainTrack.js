// Data jalur MOUNTAIN LAKE: spline tertutup, elevasi, lebar, jembatan, terowongan, dan danau.
// Murni JavaScript agar klien, server, dan unit test memakai jalur yang sama persis.
// Konvensi: sisi KIRI searah laju = (dz, -dx); danau selalu berada di sisi kanan.

export const ROAD_HALF = 8;
export const SPACING = 3;

// [x, z, y] titik kendali, searah balapan.
const CONTROL = [
  [-120, -260, 3], [0, -262, 3], [120, -260, 3], [200, -250, 4], [262, -210, 6],
  // FOREST PASS
  [285, -145, 9], [262, -85, 13], [292, -20, 17], [268, 45, 20],
  // ALPINE HAIRPIN: tiga belokan balik setengah lingkaran.
  [278, 94, 22], [330, 112, 25],
  [392, 114.5, 28], [408.6, 121.4, 29], [415.5, 138, 30], [408.6, 154.6, 31], [392, 161.5, 32],
  [340, 163, 34],
  [292, 163, 36], [274.3, 170.3, 36.5], [267, 188, 37], [274.3, 205.7, 37.5], [292, 213, 38],
  [340, 214.5, 40.5],
  [392, 216, 43], [408.6, 222.9, 44], [415.5, 239.5, 45], [408.6, 256.1, 46], [392, 263, 47],
  [320, 268, 50],
  // SUMMIT VIEWPOINT lalu MOUNTAIN TUNNEL
  [240, 292, 53], [170, 305, 54], [100, 306, 52], [30, 300, 49],
  // SKY BRIDGE
  [-30, 292, 46], [-110, 278, 43], [-190, 262, 40],
  // WATERFALL ROAD
  [-250, 226, 36], [-292, 165, 31], [-300, 95, 25], [-282, 30, 20],
  [-312, -40, 14], [-290, -115, 9], [-262, -200, 5], [-205, -248, 3]
];

// Garis tepi danau (searah mengelilingi), teluk di barat laut melewati bawah SKY BRIDGE.
export const LAKE = [
  [-150, -225], [0, -228], [140, -224], [205, -190], [224, -120], [214, -40], [228, 40], [212, 110],
  [222, 180], [190, 235], [120, 258], [40, 250], [-30, 250], [-62, 292], [-78, 330], [-130, 336],
  [-156, 290], [-160, 232], [-226, 172], [-244, 80], [-232, 0], [-252, -80], [-222, -170]
];

export const WATERFALL = { x: -327, z: 96 };

const smooth = (t) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
// 1 di dalam rentang [a, b], meluruh halus sejauh `taper`.
const span = (v, a, b, taper) => smooth((v - a) / taper + 1) * smooth((b - v) / taper + 1);

export const isTunnel = (x, z) => z > 280 && x > 38 && x < 152;
export const isBridge = (x, z) => z > 250 && x > -192 && x < -28;

// Catmull-Rom sentripetal (tidak membuat simpul liar di tikungan tajam).
function catmull(p0, p1, p2, p3, t) {
  const knot = (ti, a, b) => ti + Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]));
  const t0 = 0;
  const t1 = knot(t0, p0, p1);
  const t2 = knot(t1, p1, p2);
  const t3 = knot(t2, p2, p3);
  const u = t1 + (t2 - t1) * t;
  const lerp = (a, b, ta, tb) => a.map((v, i) => (v * (tb - u) + b[i] * (u - ta)) / (tb - ta));
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

function densePolyline() {
  const n = CONTROL.length;
  const dense = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => CONTROL[(i + k + n) % n]);
    for (let s = 0; s < 40; s++) dense.push(catmull(p0, p1, p2, p3, s / 40));
  }
  return dense;
}

// Titik berjarak sama sepanjang lintasan. Indeks 0 adalah garis start/finish.
function resample() {
  const dense = densePolyline();
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[dense.length];
  const count = Math.round(length / SPACING);
  const step = length / count;

  let start = 0;
  let best = Infinity;
  dense.forEach(([x, z], i) => {
    const d = (x + 40) ** 2 + (z + 261) ** 2;
    if (d < best) {
      best = d;
      start = i;
    }
  });

  const points = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const target = (cum[start] + k * step) % length;
    if (target < cum[j]) j = 0;
    while (cum[j + 1] < target) j++;
    const a = dense[j];
    const b = dense[(j + 1) % dense.length];
    const t = (target - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    points.push({
      x: a[0] + (b[0] - a[0]) * t,
      z: a[1] + (b[1] - a[1]) * t,
      y: a[2] + (b[2] - a[2]) * t,
      dist: k * step
    });
  }
  return { points, length, step };
}

function decorate({ points, length, step }) {
  const n = points.length;
  const at = (i) => points[(i + n) % n];
  points.forEach((p, i) => {
    const a = at(i - 1);
    const b = at(i + 1);
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    p.dx = (b.x - a.x) / len;
    p.dz = (b.z - a.z) / len;
    p.tunnel = isTunnel(p.x, p.z);
    p.bridge = isBridge(p.x, p.z);
    p.halfL = ROAD_HALF;
    p.halfR = ROAD_HALF;
    // Kantong parkir tepi danau dan titik pandang puncak (keduanya di sisi danau).
    if (p.z < -230) p.halfR += 13 * span(p.x, -196, -142, 14);
    if (p.z > 270) p.halfR += 11 * span(p.x, 222, 262, 14);
  });
  points.forEach((p, i) => {
    const a = at(i - 3);
    const b = at(i + 3);
    const angle = Math.acos(Math.max(-1, Math.min(1, a.dx * b.dx + a.dz * b.dz)));
    p.curvature = angle / (6 * step);
  });
  return { points, length, step };
}

export const TRACK = decorate(resample());

export function sampleAt(distance) {
  const { points, length, step } = TRACK;
  const d = ((distance % length) + length) % length;
  return points[Math.round(d / step) % points.length];
}

// Posisi pada jalur: `lateral` positif = kiri.
export function poseAt(distance, lateral = 0) {
  const p = sampleAt(distance);
  return {
    x: p.x + p.dz * lateral,
    y: p.y,
    z: p.z - p.dx * lateral,
    yaw: Math.atan2(p.dx, p.dz)
  };
}

// Jarak bertanda ke garis danau: negatif berarti di dalam danau.
export function lakeDistance(x, z) {
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = LAKE.length - 1; i < LAKE.length; j = i++) {
    const [ax, az] = LAKE[i];
    const [bx, bz] = LAKE[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    const ex = bx - ax;
    const ez = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return inside ? -best : best;
}

export const AREAS = [
  { name: 'LAKE VIEW ROAD', x: 60, z: -261 },
  { name: 'FOREST PASS', x: 275, z: -60 },
  { name: 'ALPINE HAIRPIN', x: 345, z: 165 },
  { name: 'SUMMIT VIEWPOINT', x: 240, z: 292 },
  { name: 'MOUNTAIN TUNNEL', x: 95, z: 306 },
  { name: 'SKY BRIDGE', x: -110, z: 278 },
  { name: 'WATERFALL ROAD', x: -298, z: 110 },
  { name: 'LAKESIDE PARKING', x: -169, z: -255 }
];
