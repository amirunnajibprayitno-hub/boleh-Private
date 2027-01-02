// Tabrakan antar mobil: tiga lingkaran per mobil, impuls sesuai bobot.
// Mobil dengan `fixed: true` (pemain jarak jauh) tidak ikut terdorong di perangkat ini.
// Kendaraan panjang (bus, truk) boleh memberi `offsets` sendiri.
const OFFSETS = [1.35, 0, -1.35];

export function collideCars(a, b) {
  // Beda tinggi: mobil di jalan layang tidak menabrak mobil di bawahnya.
  const reach = a.offsets || b.offsets ? 100 : 36;
  if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > reach || Math.abs((a.y ?? 0) - (b.y ?? 0)) > 2) return 0;
  let best = null;
  for (const oa of a.offsets ?? OFFSETS) {
    for (const ob of b.offsets ?? OFFSETS) {
      const dx = a.x + Math.sin(a.yaw) * oa - (b.x + Math.sin(b.yaw) * ob);
      const dz = a.z + Math.cos(a.yaw) * oa - (b.z + Math.cos(b.yaw) * ob);
      const dist = Math.hypot(dx, dz);
      if (dist < 2 && dist > 1e-6 && (!best || 2 - dist > best.depth)) {
        best = { nx: dx / dist, nz: dz / dist, depth: 2 - dist };
      }
    }
  }
  if (!best) return 0;
  const { nx, nz, depth } = best;
  const ma = a.spec.mass;
  const mb = b.spec.mass;
  const shareA = b.fixed ? 1 : mb / (ma + mb);
  a.x += nx * depth * shareA;
  a.z += nz * depth * shareA;
  if (!b.fixed) {
    b.x -= nx * depth * (1 - shareA);
    b.z -= nz * depth * (1 - shareA);
  }
  const relative = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (relative >= 0) return 0;
  const impulse = (-1.2 * relative) / (1 / ma + 1 / mb);
  a.vx += (impulse * nx) / ma;
  a.vz += (impulse * nz) / ma;
  if (!b.fixed) {
    b.vx -= (impulse * nx) / mb;
    b.vz -= (impulse * nz) / mb;
  }
  return -relative;
}
