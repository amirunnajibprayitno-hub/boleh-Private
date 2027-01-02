// Jaringan jalan Metropolis 8 km x 8 km: definisi ruas, persimpangan otomatis, dan graf navigasi.
// Modul murni (tanpa Three.js): dipakai fisika, AI pengejar, lalu lintas, tampilan, dan pengujian.
import { naturalHeight, waterDistance, clamp, smooth, GREEN_HILL } from './terrain.js';

export const ROAD_TYPES = {
  highway: { width: 18, speed: 30, cost: 0.75, traffic: 1 },
  ramp: { width: 9, speed: 16, cost: 1, traffic: 0 },
  avenue: { width: 20, speed: 17, cost: 0.85, traffic: 1, sidewalk: 3.5 },
  street: { width: 13, speed: 13, cost: 1, traffic: 1, sidewalk: 2.5 },
  local: { width: 9, speed: 9, cost: 1.15, traffic: 1, sidewalk: 1.5 },
  alley: { width: 6.5, speed: 7, cost: 1.5, traffic: 0 },
  rural: { width: 9, speed: 14, cost: 1.1, traffic: 1 },
  yard: { width: 15, speed: 12, cost: 1, traffic: 1 },
  pier: { width: 14, speed: 10, cost: 1.8, traffic: 0 },
  path: { width: 6, speed: 8, cost: 2, traffic: 0 }
};

const BRIDGE_Y = 2;
const MAX_SLOPE = 0.09;
export const TUNNEL_RADIUS = 240;

// ---------- Pembentuk garis ----------
function densify(points, step = 30) {
  const out = [{ ...points[0] }];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 1; k <= n; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
  }
  return out;
}

const P = (list) => list.map(([x, z]) => ({ x, z }));
const line = (...list) => densify(P(list));

function wavy(x0, z0, x1, z1, amp, waves) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.ceil(len / 28);
  const nx = -(z1 - z0) / len;
  const nz = (x1 - x0) / len;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const o = i === 0 || i === n ? 0 : amp * Math.sin(waves * Math.PI * t);
    return { x: x0 + (x1 - x0) * t + nx * o, z: z0 + (z1 - z0) * t + nz * o };
  });
}

// Catmull-Rom: kurva mulus yang melewati semua titik kendali.
function spline(list, step = 26) {
  const c = P(list);
  const out = [];
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = c[Math.max(0, i - 1)];
    const p1 = c[i];
    const p2 = c[i + 1];
    const p3 = c[Math.min(c.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const f = (a, b, d, e) => 0.5 * (2 * b + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (-a + 3 * b - 3 * d + e) * t ** 3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ ...c[c.length - 1] });
  return out;
}

// Garis patah dengan sudut dibulatkan.
function rounded(list, radius) {
  const c = P(list);
  const out = [c[0]];
  for (let i = 1; i < c.length - 1; i++) {
    const a = c[i - 1];
    const b = c[i];
    const d = c[i + 1];
    const toA = Math.hypot(a.x - b.x, a.z - b.z);
    const toD = Math.hypot(d.x - b.x, d.z - b.z);
    const r = Math.min(radius, toA / 2, toD / 2);
    const s = { x: b.x + ((a.x - b.x) / toA) * r, z: b.z + ((a.z - b.z) / toA) * r };
    const e = { x: b.x + ((d.x - b.x) / toD) * r, z: b.z + ((d.z - b.z) / toD) * r };
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      out.push({
        x: (1 - t) ** 2 * s.x + 2 * (1 - t) * t * b.x + t * t * e.x,
        z: (1 - t) ** 2 * s.z + 2 * (1 - t) * t * b.z + t * t * e.z
      });
    }
  }
  out.push(c[c.length - 1]);
  return densify(out);
}

function ellipse(cx, cz, rx, rz, n) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: cx + Math.cos(a) * rx, z: cz + Math.sin(a) * rz };
  });
}

// Menambahkan profil ketinggian berdasarkan jarak sepanjang ruas.
function withHeight(points, height) {
  let total = 0;
  const along = points.map((p, i) => {
    if (i) total += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z);
    return total;
  });
  return points.map((p, i) => ({ x: p.x, z: p.z, y: height(along[i], total) }));
}

// ---------- Definisi semua ruas ----------
function defineRoads() {
  const roads = [];
  const add = (type, pts, extra = {}) => roads.push({ type, pts, ...extra });

  // Downtown: bundaran, dua boulevard utama, dua diagonal, grid tidak seragam, dan gang.
  add('avenue', ellipse(0, 0, 80, 80, 40), { closed: true });
  add('avenue', line([0, -80], [0, -3330]));
  add('avenue', line([0, 80], [0, 3200]));
  add('avenue', line([80, 0], [3400, 0]));
  add('avenue', line([-80, 0], [-3400, 0]));
  add('avenue', line([56.57, 56.57], [900, 900]));
  add('avenue', line([-56.57, -56.57], [-900, -900]));
  add('street', line([-900, -900], [900, -900]));
  add('street', line([-900, 900], [900, 900]));
  add('avenue', line([900, -1300], [900, 2300]));
  add('avenue', line([-900, -1300], [-900, 2300]));
  for (const [x, from, to] of [[-760, -900, 900], [-520, -1300, 1100], [-300, -900, 900], [280, -1300, 900], [500, -900, 1100], [720, -1300, 900]]) {
    add('street', line([x, from], [x, to]));
  }
  for (const z of [-720, -480, -260, 260, 480, 720]) add('street', line([-900, z], [900, z]));
  for (const [a, b] of [
    [[-520, 370], [-300, 370]], [[-760, -600], [-520, -600]], [[280, -370], [500, -370]], [[500, 600], [720, 600]],
    [[390, 260], [390, 480]], [[-640, 260], [-640, 480]], [[610, -720], [610, -480]], [[-410, -900], [-410, -720]],
    [[140, 480], [140, 720]], [[-150, -720], [-150, -480]], [[810, -260], [810, 0]], [[-810, 0], [-810, 260]]
  ]) add('alley', line(a, b));

  // Jalan lingkar luar kota.
  add('avenue', line([-3400, 1100], [3400, 1100]));
  add('avenue', line([-3400, -1300], [3400, -1300]));

  // Taman Hijau.
  add('street', ellipse(0, 1720, 780, 470, 160), { closed: true });
  add('street', line([780, 1720], [900, 1720]));
  add('street', line([-780, 1720], [-900, 1720]));
  add('street', line([400, 1100], [400, 1317]));
  add('street', line([-400, 1100], [-400, 1317]));
  add('street', line([-900, 2300], [1500, 2300]));
  add('path', wavy(-780, 1720, 0, 1480, 30, 2));
  add('path', wavy(0, 1480, 780, 1720, -30, 2));
  add('path', wavy(-780, 1720, 0, 1990, -30, 2));
  add('path', wavy(0, 1990, 780, 1720, 30, 2));

  // Perumahan.
  add('street', wavy(1200, -1300, 1200, 1100, 40, 3));
  add('street', wavy(1750, -1300, 1750, 1100, -50, 2));
  add('street', wavy(2250, -1300, 2250, 1100, 35, 3));
  add('avenue', line([2600, -1300], [2600, 1100]));
  add('street', wavy(900, -700, 2600, -700, 30, 3));
  add('street', wavy(900, 520, 2600, 520, -30, 3));
  [-1130, -950, -520, -340, -170, 170, 340, 720, 900].forEach((z, i) => {
    add('local', wavy(900, z, 2600, z, (i % 2 ? -1 : 1) * (14 + (i % 3) * 4), 2 + (i % 3)));
  });
  add('local', line([1450, -1300], [1450, -700]));
  add('local', line([1500, 520], [1500, 1100]));
  add('local', line([2000, -700], [2000, 0]));
  add('local', line([2420, 0], [2420, 520]));

  // Kawasan industri: jalan lebar.
  for (const x of [-1350, -1700, -2050, -2400]) add('yard', line([x, -1300], [x, 1100]));
  add('avenue', line([-2600, -1300], [-2600, 1100]));
  add('yard', line([-2600, -950], [-1350, -950]));
  add('yard', line([-2600, -600], [-900, -600]));
  add('yard', line([-2600, 300], [-1350, 300]));
  add('yard', line([-2600, 650], [-900, 650]));

  // Pelabuhan.
  add('yard', line([-2600, -3330], [2600, -3330]));
  for (const x of [-2100, -1600, -1150, -300, 350, 900, 1450]) add('yard', line([x, -1300], [x, -3330]));
  for (const z of [-1850, -2400, -2900]) add('yard', line([-2100, z], [1450, z]));
  for (const x of [-1700, 200]) add('pier', rounded([[x, -3330], [x, -3600], [x + 220, -3600], [x + 220, -3330]], 45));

  // Pedesaan di sisi luar.
  add('rural', spline([[2600, -3330], [3100, -3240], [3400, -2800], [3400, -2400], [3400, -1300], [3400, 0], [3400, 1100]]));
  add('rural', spline([[-2600, -3330], [-3100, -3240], [-3400, -2800], [-3400, -2400], [-3400, -1300], [-3400, 0], [-3400, 1100]]));
  add('rural', line([1450, -2400], [3400, -2400]));
  add('rural', line([-2100, -2400], [-3400, -2400]));

  // Persawahan.
  add('rural', line([900, 2300], [900, 3500]));
  add('rural', line([3400, 1100], [3400, 3500]));
  add('rural', line([900, 3500], [3400, 3500]));
  add('rural', wavy(1500, 1100, 1500, 3500, 36, 4));
  add('rural', wavy(2200, 1100, 2200, 3500, -44, 3));
  add('rural', wavy(2800, 1100, 2800, 3500, 40, 3));
  add('rural', wavy(900, 1900, 3400, 1900, 30, 4));
  add('rural', wavy(900, 2700, 3400, 2700, -34, 5));
  add('path', line([1850, 1900], [1850, 2700]));
  add('path', line([2500, 2700], [2500, 3500]));
  add('path', line([3100, 1100], [3100, 1900]));
  add('path', line([1500, 2300], [2800, 2300]));
  add('path', line([1500, 3100], [2800, 3100]));
  add('rural', spline([[0, 3200], [450, 3390], [900, 3500]]));

  // Pinggiran kota: jalan berkelok di perbukitan, jalan bendungan, dan tanjakan bukit.
  add('rural', spline([
    [-2050, 1100], [-2090, 1350], [-2480, 1520], [-2850, 1700], [-3150, 1980], [-3050, 2350], [-2700, 2600],
    [-2900, 2900], [-3300, 3050], [-3550, 3400], [-3250, 3660], [-2600, 3770], [-2000, 3730], [-1580, 3600],
    [-1300, 3250], [-700, 3150], [0, 3200]
  ]));
  add('rural', spline([[-3400, 1100], [-3400, 1650], [-3150, 1980]]));
  add('rural', spline([[-1580, 3600], [-1800, 3350], [-2010, 3180], [-2350, 3070], [-2650, 3000], [-2900, 2900]]));

  // Jalan tol: lingkar layang setinggi 8 m dengan ramp masuk/keluar di empat sisi.
  const ring = rounded([
    [1500, -25], [1500, 1500], [-1500, 1500], [-1500, -1550], [1500, -1550], [1500, -25]
  ], 450);
  ring.pop();
  add('highway', ring.map((p) => ({ ...p, y: 8 })), { closed: true, elevated: true });
  // Sudah setinggi tol sebelum masuk ke badan jalannya (130 m terakhir datar).
  const climb = (s, total) => 8 * clamp((s - 34) / (total - 164), 0, 1);
  const ramp = (list) => add('ramp', withHeight(densify(P(list), 18), climb), { elevated: true });
  for (const sx of [1, -1]) {
    ramp([[0, 1615], [28 * sx, 1560], [70 * sx, 1528], [130 * sx, 1512], [240 * sx, 1500]]);
    ramp([[0, -1430], [28 * sx, -1487], [70 * sx, -1521], [130 * sx, -1537], [240 * sx, -1550]]);
    ramp([[1385 * sx, 0], [1440 * sx, 28], [1472 * sx, 70], [1488 * sx, 130], [1500 * sx, 240]]);
    ramp([[1385 * sx, 0], [1440 * sx, -28], [1472 * sx, -70], [1488 * sx, -130], [1500 * sx, -240]]);
  }
  // Interchange dan tol cabang menuju bukit (melewati terowongan).
  add('highway', withHeight(densify(P([[-1500, 850], [-1520, 1000], [-1700, 1300], [-1900, 1550], [-2000, 1700]])),
    (s, total) => 8 * clamp((total - s) / 220, 0, 1)), { elevated: true });
  add('ramp', withHeight(densify(P([[-1500, 450], [-1530, 700], [-1600, 950], [-1700, 1300]])), () => 8), { elevated: true });
  add('highway', densify(P([[-2000, 1700], [-2300, 1970], [-2450, 2200], [-2600, 2400], [-2700, 2600]]), 20),
    { tunnelRoad: true });
  return roads;
}

// ---------- Pembentukan graf ----------
const CELL = 64;
const cellKey = (ix, iz) => (ix + 512) * 1024 + (iz + 512);

function eachCell(minX, maxX, minZ, maxZ, fn) {
  for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++) {
    for (let iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) fn(cellKey(ix, iz));
  }
}

function makeSegments(roads) {
  const segments = [];
  const hash = new Map();
  roads.forEach((road, r) => {
    const n = road.closed ? road.pts.length : road.pts.length - 1;
    road.first = segments.length;
    road.count = n;
    for (let i = 0; i < n; i++) {
      const seg = { id: segments.length, r, i, a: road.pts[i], b: road.pts[(i + 1) % road.pts.length], cuts: [] };
      segments.push(seg);
    }
  });
  for (const s of segments) {
    eachCell(Math.min(s.a.x, s.b.x) - 1, Math.max(s.a.x, s.b.x) + 1, Math.min(s.a.z, s.b.z) - 1, Math.max(s.a.z, s.b.z) + 1, (k) => {
      if (!hash.has(k)) hash.set(k, []);
      hash.get(k).push(s);
    });
  }
  return { segments, hash };
}

const heightOf = (seg, t) => (seg.a.y ?? 0) + ((seg.b.y ?? 0) - (seg.a.y ?? 0)) * t;
// Jalan di permukaan selalu bisa bertemu; jalan layang hanya bertemu jika tingginya sama.
const levelOf = (roads, seg, t) => (roads[seg.r].elevated ? heightOf(seg, t) : 0);

// Ujung ruas terbuka ditempelkan ke ruas terdekat supaya tidak ada jalan buntu.
function snapEnds(roads, { hash }) {
  roads.forEach((road, r) => {
    if (road.closed) return;
    for (const p of [road.pts[0], road.pts[road.pts.length - 1]]) {
      let best = null;
      eachCell(p.x - 70, p.x + 70, p.z - 70, p.z + 70, (k) => {
        for (const s of hash.get(k) ?? []) {
          if (s.r === r) continue;
          const dx = s.b.x - s.a.x;
          const dz = s.b.z - s.a.z;
          const t = clamp(((p.x - s.a.x) * dx + (p.z - s.a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          const d = Math.hypot(p.x - s.a.x - dx * t, p.z - s.a.z - dz * t);
          if (d > 60 || Math.abs((road.elevated ? p.y : 0) - levelOf(roads, s, t)) > 2.5) continue;
          if (!best || d < best.d) best = { s, t, d };
        }
      });
      if (!best) continue;
      const { s, t } = best;
      p.x = s.a.x + (s.b.x - s.a.x) * t;
      p.z = s.a.z + (s.b.z - s.a.z) * t;
      s.cuts.push(t);
    }
  });
}

function findCrossings(roads, { segments, hash }) {
  const seen = new Set();
  for (const list of hash.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const s = list[i];
        const q = list[j];
        const id = s.id < q.id ? s.id * 100000 + q.id : q.id * 100000 + s.id;
        if (seen.has(id)) continue;
        seen.add(id);
        if (s.r === q.r) {
          const gap = Math.abs(s.i - q.i);
          if (gap <= 1 || (roads[s.r].closed && gap >= roads[s.r].count - 1)) continue;
        }
        const ax = s.b.x - s.a.x;
        const az = s.b.z - s.a.z;
        const bx = q.b.x - q.a.x;
        const bz = q.b.z - q.a.z;
        const det = ax * bz - az * bx;
        if (Math.abs(det) < 1e-9) continue;
        const cx = q.a.x - s.a.x;
        const cz = q.a.z - s.a.z;
        const t = (cx * bz - cz * bx) / det;
        const u = (cx * az - cz * ax) / det;
        if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue;
        if (Math.abs(levelOf(roads, s, t) - levelOf(roads, q, u)) > 2) continue;
        s.cuts.push(clamp(t, 0, 1));
        q.cuts.push(clamp(u, 0, 1));
      }
    }
  }
}

function assemble(roads, { segments }) {
  const nodes = [];
  const edges = [];
  const nodeHash = new Map();
  const getNode = (p) => {
    const ix = Math.floor(p.x / 8);
    const iz = Math.floor(p.z / 8);
    for (let a = ix - 1; a <= ix + 1; a++) {
      for (let b = iz - 1; b <= iz + 1; b++) {
        for (const node of nodeHash.get(cellKey(a, b)) ?? []) {
          if (Math.hypot(node.x - p.x, node.z - p.z) < 3 && Math.abs(node.y - p.y) < 2.5) return node;
        }
      }
    }
    const node = { id: nodes.length, x: p.x, z: p.z, y: p.y, edges: [] };
    nodes.push(node);
    const k = cellKey(ix, iz);
    if (!nodeHash.has(k)) nodeHash.set(k, []);
    nodeHash.get(k).push(node);
    return node;
  };

  for (const road of roads) {
    let seq = [];
    for (let i = 0; i < road.count; i++) {
      const s = segments[road.first + i];
      if (!i) seq.push({ x: s.a.x, z: s.a.z, y: s.a.y ?? 0, node: false });
      const end = { x: s.b.x, z: s.b.z, y: s.b.y ?? 0, node: false };
      for (const t of s.cuts.sort((m, n) => m - n)) {
        const x = s.a.x + (s.b.x - s.a.x) * t;
        const z = s.a.z + (s.b.z - s.a.z) * t;
        const last = seq[seq.length - 1];
        if (Math.hypot(x - last.x, z - last.z) < 0.5) last.node = true;
        else if (Math.hypot(x - end.x, z - end.z) < 0.5) end.node = true;
        else seq.push({ x, z, y: heightOf(s, t), node: true });
      }
      seq.push(end);
    }
    if (road.closed) {
      const tail = seq.pop();
      seq[0].node ||= tail.node;
      let k = seq.findIndex((p) => p.node);
      if (k < 0) {
        k = 0;
        seq[0].node = true;
      }
      seq = [...seq.slice(k), ...seq.slice(0, k), seq[k]];
    } else {
      seq[0].node = true;
      seq[seq.length - 1].node = true;
    }

    let current = [seq[0]];
    for (let i = 1; i < seq.length; i++) {
      current.push(seq[i]);
      if (!seq[i].node) continue;
      const a = getNode(current[0]);
      const b = getNode(current[current.length - 1]);
      const pts = current.map((p) => ({ x: p.x, z: p.z, y: p.y }));
      current = [seq[i]];
      let length = 0;
      for (let k = 1; k < pts.length; k++) length += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
      if (a === b && length < 30) continue;
      const type = ROAD_TYPES[road.type];
      edges.push({
        a: a.id, b: b.id, type: road.type, width: type.width, pts, length,
        elevated: !!road.elevated, tunnelRoad: !!road.tunnelRoad
      });
    }
  }
  return { nodes, edges };
}

// Membuang sisa potongan pendek di ujung persimpangan dan ruas kembar.
function prune({ nodes, edges }) {
  let list = edges;
  const pairs = new Map();
  list = list.filter((e) => {
    const k = e.a < e.b ? `${e.a}:${e.b}` : `${e.b}:${e.a}`;
    const other = pairs.get(k);
    if (other !== undefined && Math.abs(other - e.length) < 4) return false;
    pairs.set(k, e.length);
    return true;
  });
  for (;;) {
    const degree = new Array(nodes.length).fill(0);
    for (const e of list) {
      degree[e.a]++;
      degree[e.b]++;
    }
    const next = list.filter((e) => e.length >= 25 || (degree[e.a] > 1 && degree[e.b] > 1));
    if (next.length === list.length) break;
    list = next;
  }
  const map = new Map();
  const kept = [];
  const remap = (id) => {
    if (!map.has(id)) {
      map.set(id, kept.length);
      kept.push({ ...nodes[id], id: kept.length, edges: [] });
    }
    return map.get(id);
  };
  list.forEach((e, i) => {
    e.id = i;
    e.a = remap(e.a);
    e.b = remap(e.b);
    kept[e.a].edges.push(i);
    kept[e.b].edges.push(i);
  });
  return { nodes: kept, edges: list };
}

// Tinggi jalan: mengikuti tanah (dihaluskan), dinaikkan menjadi jembatan di atas air, kemiringan dibatasi.
function assignHeights({ nodes, edges }) {
  const fixedNode = new Array(nodes.length).fill(false);
  for (const e of edges) {
    if (!e.elevated) continue;
    nodes[e.a].y = e.pts[0].y;
    nodes[e.b].y = e.pts[e.pts.length - 1].y;
    fixedNode[e.a] = fixedNode[e.b] = true;
  }
  const lift = (p) => (waterDistance(p.x, p.z) < 7 ? BRIDGE_Y : 0);
  for (const node of nodes) if (!fixedNode[node.id]) node.y = naturalHeight(node.x, node.z);
  const ground = edges.filter((e) => !e.elevated);
  for (const e of ground) {
    e.pts = densify(e.pts, 14);
    for (const p of e.pts) {
      // Bagian terowongan tetap di dasar bukit.
      p.lock = e.tunnelRoad && Math.hypot(p.x - GREEN_HILL.x, p.z - GREEN_HILL.z) < TUNNEL_RADIUS;
      p.y = p.lock ? 0 : naturalHeight(p.x, p.z);
    }
  }
  const pin = (e) => {
    e.pts[0].y = nodes[e.a].y;
    e.pts[e.pts.length - 1].y = nodes[e.b].y;
  };
  const sum = new Float64Array(nodes.length);
  const count = new Uint16Array(nodes.length);
  for (let pass = 0; pass < 30; pass++) {
    sum.fill(0);
    count.fill(0);
    for (const e of ground) {
      pin(e);
      const pts = e.pts;
      for (let i = 1; i < pts.length - 1; i++) if (!pts[i].lock) pts[i].y = (pts[i - 1].y + 2 * pts[i].y + pts[i + 1].y) / 4;
      sum[e.a] += pts[1].y;
      count[e.a]++;
      sum[e.b] += pts[pts.length - 2].y;
      count[e.b]++;
    }
    for (const node of nodes) if (!fixedNode[node.id] && count[node.id]) node.y = (node.y + sum[node.id] / count[node.id]) / 2;
  }
  for (const node of nodes) if (!fixedNode[node.id]) node.y = Math.max(node.y, lift(node));
  for (const e of ground) for (const p of e.pts) if (!p.lock) p.y = Math.max(p.y, lift(p));
  // Jalan di sekitar mulut terowongan diturunkan (memotong bukit) agar tidak ada lompatan tinggi.
  for (const e of ground.filter((road) => road.tunnelRoad)) {
    const pts = e.pts;
    const cap = (i, j) => {
      const limit = pts[j].y + MAX_SLOPE * Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
      if (!pts[i].lock) pts[i].y = Math.min(pts[i].y, limit);
    };
    pin(e);
    for (let i = 1; i < pts.length; i++) cap(i, i - 1);
    for (let i = pts.length - 2; i >= 0; i--) cap(i, i + 1);
    for (const [id, p] of [[e.a, pts[0]], [e.b, pts[pts.length - 1]]]) if (!fixedNode[id]) nodes[id].y = p.y;
  }
  for (let pass = 0; pass < 60; pass++) {
    let changed = 0;
    for (const e of ground) {
      pin(e);
      const pts = e.pts;
      const raise = (i, j) => {
        if (pts[i].lock) return;
        const limit = pts[j].y - MAX_SLOPE * Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
        if (pts[i].y < limit - 0.02) {
          pts[i].y = limit;
          changed++;
        }
      };
      for (let i = 1; i < pts.length; i++) raise(i, i - 1);
      for (let i = pts.length - 2; i >= 0; i--) raise(i, i + 1);
      for (const [id, p] of [[e.a, pts[0]], [e.b, pts[pts.length - 1]]]) {
        if (!fixedNode[id] && p.y > nodes[id].y + 0.02) {
          nodes[id].y = p.y;
          changed++;
        }
      }
    }
    if (!changed) break;
  }
  ground.forEach(pin);
  // Persimpangan dibuat rata agar ruas yang bertumpang tindih tidak berundak.
  for (const e of ground) {
    for (const node of [nodes[e.a], nodes[e.b]]) {
      if (node.edges.length < 3) continue;
      for (const p of e.pts) {
        if (p.lock) continue;
        p.y += (node.y - p.y) * (1 - smooth(16, 34, Math.hypot(p.x - node.x, p.z - node.z)));
      }
    }
  }
  for (const e of edges) {
    e.cum = [0];
    for (let i = 1; i < e.pts.length; i++) {
      e.cum.push(e.cum[i - 1] + Math.hypot(e.pts[i].x - e.pts[i - 1].x, e.pts[i].z - e.pts[i - 1].z));
    }
    e.length = e.cum[e.cum.length - 1];
  }
}

export function buildNetwork() {
  const roads = defineRoads();
  const index = makeSegments(roads);
  snapEnds(roads, index);
  findCrossings(roads, index);
  const graph = prune(assemble(roads, index));
  assignHeights(graph);
  return graph;
}

// ---------- Pencarian di graf ----------
class Heap {
  constructor() {
    this.items = [];
  }

  push(cost, value) {
    const a = this.items;
    a.push([cost, value]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }

  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }

  get size() {
    return this.items.length;
  }
}

export class RoadGraph {
  constructor({ nodes, edges }) {
    this.nodes = nodes;
    this.edges = edges;
    this.hash = new Map();
    for (const e of edges) {
      const pad = e.width / 2 + 4;
      for (let i = 0; i < e.pts.length - 1; i++) {
        const a = e.pts[i];
        const b = e.pts[i + 1];
        const seg = { e, i };
        eachCell(Math.min(a.x, b.x) - pad, Math.max(a.x, b.x) + pad, Math.min(a.z, b.z) - pad, Math.max(a.z, b.z) + pad, (k) => {
          if (!this.hash.has(k)) this.hash.set(k, []);
          this.hash.get(k).push(seg);
        });
      }
    }
  }

  // Semua potongan jalan yang lebarnya dapat mencakup titik ini.
  segmentsAt(x, z) {
    return this.hash.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
  }

  project(seg, x, z) {
    const a = seg.e.pts[seg.i];
    const b = seg.e.pts[seg.i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    return { edge: seg.e, i: seg.i, t, x: px, z: pz, y: a.y + (b.y - a.y) * t, dist: Math.hypot(x - px, z - pz), s: 0 };
  }

  // Titik jalan terdekat. `y` (opsional) membedakan jalan layang dari jalan di bawahnya.
  nearest(x, z, y = null, maxDist = 250, filter = null) {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = null;
    let bestScore = Infinity;
    const rings = Math.ceil(maxDist / CELL) + 1;
    for (let r = 0; r <= rings; r++) {
      for (let ix = cx - r; ix <= cx + r; ix++) {
        for (let iz = cz - r; iz <= cz + r; iz++) {
          if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) !== r) continue;
          for (const seg of this.hash.get(cellKey(ix, iz)) ?? []) {
            if (filter && !filter(seg.e)) continue;
            const hit = this.project(seg, x, z);
            const score = hit.dist + (y === null ? 0 : Math.abs(hit.y - y) * 5);
            if (score < bestScore) {
              bestScore = score;
              best = hit;
            }
          }
        }
      }
      if (best && bestScore <= r * CELL) break;
    }
    if (!best || best.dist > maxDist) return null;
    const { cum } = best.edge;
    best.s = cum[best.i] + (cum[best.i + 1] - cum[best.i]) * best.t;
    return best;
  }

  pointAt(edge, s) {
    const { pts, cum } = edge;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const len = cum[hi] - cum[lo] || 1;
    const t = clamp((s - cum[lo]) / len, 0, 1);
    return {
      x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t,
      dx: (b.x - a.x) / len, dz: (b.z - a.z) / len
    };
  }

  // Titik-titik sepanjang satu ruas dari jarak `from` ke `to` (boleh mundur).
  slice(edge, from, to) {
    const out = [this.pointAt(edge, from)];
    const forward = to >= from;
    for (let k = 0; k < edge.cum.length; k++) {
      const i = forward ? k : edge.cum.length - 1 - k;
      const s = edge.cum[i];
      if (forward ? s > from + 0.5 && s < to - 0.5 : s < from - 0.5 && s > to + 0.5) out.push(edge.pts[i]);
    }
    out.push(this.pointAt(edge, to));
    return out;
  }

  // A* dari satu titik jalan ke titik jalan lain (hasil nearest). Mengembalikan daftar titik.
  route(from, to) {
    if (from.edge === to.edge) return this.slice(from.edge, from.s, to.s);
    const costOf = (e) => ROAD_TYPES[e.type].cost;
    const goal = this.nodes.length;
    const best = new Map();
    const came = new Map();
    const open = new Heap();
    const guess = (id) => (id === goal ? 0 : Math.hypot(this.nodes[id].x - to.x, this.nodes[id].z - to.z) * 0.75);
    const relax = (id, cost, previous, edge) => {
      if (cost >= (best.get(id) ?? Infinity)) return;
      best.set(id, cost);
      came.set(id, [previous, edge]);
      open.push(cost + guess(id), id);
    };
    relax(from.edge.a, from.s * costOf(from.edge), -1, from.edge);
    relax(from.edge.b, (from.edge.length - from.s) * costOf(from.edge), -1, from.edge);
    const done = new Set();
    while (open.size) {
      const id = open.pop()[1];
      if (done.has(id)) continue;
      done.add(id);
      if (id === goal) break;
      const cost = best.get(id);
      if (id === to.edge.a) relax(goal, cost + to.s * costOf(to.edge), id, to.edge);
      if (id === to.edge.b) relax(goal, cost + (to.edge.length - to.s) * costOf(to.edge), id, to.edge);
      for (const index of this.nodes[id].edges) {
        const e = this.edges[index];
        relax(e.a === id ? e.b : e.a, cost + e.length * costOf(e), id, e);
      }
    }
    if (!came.has(goal)) return null;
    const chain = [];
    for (let id = goal; id !== -1;) {
      const [previous, edge] = came.get(id);
      chain.push({ edge, from: previous, to: id });
      id = previous;
    }
    chain.reverse();
    const points = [];
    for (const step of chain) {
      const e = step.edge;
      let part;
      if (step.from === -1) part = this.slice(e, from.s, step.to === e.a ? 0 : e.length);
      else if (step.to === goal) part = this.slice(e, step.from === e.a ? 0 : e.length, to.s);
      else part = step.from === e.a ? e.pts : [...e.pts].reverse();
      for (const p of part) {
        const last = points[points.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.5) points.push(p);
      }
    }
    return points;
  }
}
