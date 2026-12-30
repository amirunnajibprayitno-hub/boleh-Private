// Data jaringan jalan: grid 7x7, kanal dengan jembatan, dan terowongan. Tanpa Three.js.
export const LINES = [-288, -192, -96, 0, 96, 192, 288];
export const WIDTHS = [18, 14, 14, 18, 14, 14, 18];
export const SIDEWALK = 3;
export const CANAL = { z: 144, half: 12, ramp: 30, height: 3.2 };
export const TUNNEL = { x: -288, z0: -82, z1: -14, height: 7 };

export const halfRoad = (i) => WIDTHS[i] / 2;
export const corridorHalf = (i) => WIDTHS[i] / 2 + SIDEWALK;

// Profil naik-turun jembatan (cos^2 agar mulus di kedua ujung).
export function bridgeProfile(z) {
  const t = (z - CANAL.z) / CANAL.ramp;
  if (Math.abs(t) >= 1) return 0;
  const c = Math.cos((t * Math.PI) / 2);
  return CANAL.height * c * c;
}

export function heightAt(x, z) {
  if (Math.abs(z - CANAL.z) >= CANAL.ramp) return 0;
  for (let i = 0; i < LINES.length; i++) {
    if (Math.abs(x - LINES[i]) <= corridorHalf(i) + 0.5) return bridgeProfile(z);
  }
  return 0;
}

const nearestIndex = (v) => {
  let best = 0;
  for (let i = 1; i < LINES.length; i++) {
    if (Math.abs(v - LINES[i]) < Math.abs(v - LINES[best])) best = i;
  }
  return best;
};

// Posisi aman terdekat di jalan, dipakai saat mobil direset.
export function nearestRoadPose(x, z, yaw = 0) {
  const limit = 282;
  const sx = Number.isFinite(x) ? Math.min(limit, Math.max(-limit, x)) : 0;
  const sz = Number.isFinite(z) ? Math.min(limit, Math.max(-limit, z)) : 0;
  const ix = nearestIndex(sx);
  const iz = nearestIndex(sz);
  const vertical = Math.abs(sx - LINES[ix]) <= Math.abs(sz - LINES[iz]);
  const heading = Number.isFinite(yaw) ? yaw : 0;
  if (vertical) {
    const dir = Math.cos(heading) >= 0 ? 1 : -1;
    return { x: LINES[ix] - dir * 3.5, z: sz, yaw: dir > 0 ? 0 : Math.PI };
  }
  const dir = Math.sin(heading) >= 0 ? 1 : -1;
  return { x: sx, z: LINES[iz] + dir * 3.5, yaw: (dir * Math.PI) / 2 };
}
