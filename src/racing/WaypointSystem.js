// Jalur balapan: sudut-sudut rute dibulatkan lalu diambil titik tiap beberapa meter.

// Rute satu putaran (~1,9 km): melewati dua jembatan dan terowongan.
export const RACE_ROUTE = [
  { x: 0, z: -70 },
  { x: 0, z: 192 },
  { x: 192, z: 192 },
  { x: 192, z: 288 },
  { x: -288, z: 288 },
  { x: -288, z: -192 },
  { x: 0, z: -192 },
  { x: 0, z: -20 }
];

export function buildPath(corners = RACE_ROUTE, radius = 18, spacing = 3) {
  const raw = [corners[0]];
  for (let i = 1; i < corners.length - 1; i++) {
    const prev = corners[i - 1];
    const cur = corners[i];
    const next = corners[i + 1];
    const inLen = Math.hypot(cur.x - prev.x, cur.z - prev.z);
    const outLen = Math.hypot(next.x - cur.x, next.z - cur.z);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const a = { x: cur.x - ((cur.x - prev.x) / inLen) * r, z: cur.z - ((cur.z - prev.z) / inLen) * r };
    const b = { x: cur.x + ((next.x - cur.x) / outLen) * r, z: cur.z + ((next.z - cur.z) / outLen) * r };
    raw.push(a);
    // Kurva Bezier kuadratik sebagai tikungan.
    for (let k = 1; k < 8; k++) {
      const t = k / 8;
      const u = 1 - t;
      raw.push({ x: u * u * a.x + 2 * u * t * cur.x + t * t * b.x, z: u * u * a.z + 2 * u * t * cur.z + t * t * b.z });
    }
    raw.push(b);
  }
  raw.push(corners[corners.length - 1]);

  const points = [];
  let dist = 0;
  for (let i = 0; i < raw.length - 1; i++) {
    const a = raw[i];
    const b = raw[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(len / spacing));
    for (let s = 0; s < steps; s++) {
      points.push({
        x: a.x + ((b.x - a.x) * s) / steps,
        z: a.z + ((b.z - a.z) * s) / steps,
        dx: (b.x - a.x) / len,
        dz: (b.z - a.z) / len,
        dist: dist + (len * s) / steps,
        curvature: 0
      });
    }
    dist += len;
  }
  const last = points[points.length - 1];
  const end = raw[raw.length - 1];
  points.push({ x: end.x, z: end.z, dx: last.dx, dz: last.dz, dist, curvature: 0 });

  for (let i = 3; i < points.length - 3; i++) {
    const a = points[i - 3];
    const b = points[i + 3];
    const angle = Math.acos(Math.max(-1, Math.min(1, a.dx * b.dx + a.dz * b.dz)));
    points[i].curvature = angle / Math.max(1, b.dist - a.dist);
  }
  return { points, length: dist };
}

// Kecepatan aman tiap titik, termasuk jarak pengereman sebelum tikungan.
export function speedProfile(path, latAccel, brakeDecel, vmax) {
  const speeds = path.points.map((p) =>
    p.curvature > 1e-4 ? Math.min(vmax, Math.sqrt(latAccel / p.curvature)) : vmax
  );
  for (let i = speeds.length - 2; i >= 0; i--) {
    const d = path.points[i + 1].dist - path.points[i].dist;
    speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i + 1] ** 2 + 2 * brakeDecel * d));
  }
  return speeds;
}

// Indeks titik terdekat, hanya mencari di sekitar posisi terakhir (tidak loncat rute).
export function advanceIndex(path, x, z, index, back = 4, ahead = 20) {
  let best = index;
  let bestD = Infinity;
  const to = Math.min(path.points.length - 1, index + ahead);
  for (let i = Math.max(0, index - back); i <= to; i++) {
    const p = path.points[i];
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
