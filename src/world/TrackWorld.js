// Dunia fisika untuk jalur berkelok: koridor jalan (guardrail tak tertembus), ketinggian
// jalan, reset, dan batas kamera. Tanpa Three.js agar bisa diuji di Node.
import { TRACK } from '../../shared/mountainTrack.js';
import { CollisionWorld, bounce } from './CollisionWorld.js';

const CAR_CIRCLES = [1.35, 0, -1.35];
const CAR_RADIUS = 1;
const CELL = 24;
const key = (ix, iz) => (ix + 512) * 1024 + (iz + 512);
export const TUNNEL_HEIGHT = 6.8;

export class TrackWorld {
  constructor(terrainHeight = () => 0) {
    this.terrain = terrainHeight;
    this.slope = true; // fisika memakai gravitasi tanjakan
    this.points = TRACK.points;
    this.statics = new CollisionWorld();
    this.cells = new Map();
    this.points.forEach((p, i) => {
      const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      if (!this.cells.has(k)) this.cells.set(k, []);
      this.cells.get(k).push(i);
    });
    this.info = { y: 0, lateral: 0, halfL: 0, halfR: 0, nx: 0, nz: 0, distance: 0, index: 0 };
  }

  // Sampel terdekat dalam radius `reach` sel, atau -1.
  nearest(x, z, reach = 2) {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = -1;
    let bestD = Infinity;
    for (let ix = cx - reach; ix <= cx + reach; ix++) {
      for (let iz = cz - reach; iz <= cz + reach; iz++) {
        const list = this.cells.get(key(ix, iz));
        if (!list) continue;
        for (const i of list) {
          const p = this.points[i];
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    return best;
  }

  nearestAnywhere(x, z) {
    let best = 0;
    let bestD = Infinity;
    this.points.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  // Lanjutkan pelacakan dari indeks sebelumnya agar tidak melompat ke ruas lain.
  follow(x, z, hint) {
    const n = this.points.length;
    if (hint >= 0) {
      let best = hint;
      let bestD = Infinity;
      for (let k = -8; k <= 8; k++) {
        const i = (hint + k + n) % n;
        const p = this.points[i];
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (bestD < 30 * 30) return best;
    }
    const near = this.nearest(x, z);
    return near >= 0 ? near : this.nearestAnywhere(x, z);
  }

  // Proyeksi titik ke ruas jalan di sekitar sampel `index`. Hasil dipakai ulang.
  project(x, z, index) {
    const n = this.points.length;
    let bestD = Infinity;
    const info = this.info;
    for (let k = -1; k <= 0; k++) {
      const a = this.points[(index + k + n) % n];
      const b = this.points[(index + k + 1 + n) % n];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const len2 = ex * ex + ez * ez;
      const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / len2));
      const px = a.x + ex * t;
      const pz = a.z + ez * t;
      const d = (x - px) ** 2 + (z - pz) ** 2;
      if (d >= bestD) continue;
      bestD = d;
      const len = Math.sqrt(len2);
      info.nx = ez / len; // arah kiri
      info.nz = -ex / len;
      info.lateral = (x - px) * info.nx + (z - pz) * info.nz;
      info.y = a.y + (b.y - a.y) * t;
      info.halfL = a.halfL + (b.halfL - a.halfL) * t;
      info.halfR = a.halfR + (b.halfR - a.halfR) * t;
      info.distance = Math.sqrt(d);
      info.index = index;
    }
    return info;
  }

  heightAt(x, z) {
    const near = this.nearest(x, z);
    if (near >= 0) {
      const p = this.project(x, z, near);
      if (p.distance < 24 && p.lateral <= p.halfL + 2.5 && p.lateral >= -p.halfR - 2.5) return p.y;
    }
    return this.terrain(x, z);
  }

  resolveCar(car) {
    let impact = 0;
    car.trackIndex = this.follow(car.x, car.z, car.trackIndex ?? -1);
    const sin = Math.sin(car.yaw);
    const cos = Math.cos(car.yaw);
    for (const offset of CAR_CIRCLES) {
      const x = car.x + sin * offset;
      const z = car.z + cos * offset;
      const p = this.project(x, z, this.follow(x, z, car.trackIndex));
      const maxLeft = p.halfL - CAR_RADIUS;
      const maxRight = p.halfR - CAR_RADIUS;
      if (p.lateral > maxLeft) {
        impact = Math.max(impact, bounce(car, -p.nx, -p.nz, p.lateral - maxLeft, offset, sin, cos));
      } else if (p.lateral < -maxRight) {
        impact = Math.max(impact, bounce(car, p.nx, p.nz, -maxRight - p.lateral, offset, sin, cos));
      }
    }
    return Math.max(impact, this.statics.resolveCar(car));
  }

  query(minX, maxX, minZ, maxZ) {
    return this.statics.query(minX, maxX, minZ, maxZ);
  }

  // Kamera tidak boleh berada di balik bukit atau dinding tebing.
  segmentHit(x0, y0, z0, x1, y1, z1) {
    let best = this.statics.segmentHit(x0, y0, z0, x1, y1, z1);
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      if (t > best) break;
      const y = y0 + (y1 - y0) * t;
      if (y < this.heightAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t) + 0.35) return (i - 1) / 10;
    }
    return best;
  }

  // Di dalam terowongan kamera ditahan di antara dinding dan langit-langit.
  clampCamera(position) {
    const near = this.nearest(position.x, position.z, 1);
    if (near < 0 || !this.points[near].tunnel) return;
    const p = this.project(position.x, position.z, near);
    const limit = p.halfL - 0.8;
    const excess = p.lateral > limit ? p.lateral - limit : p.lateral < -limit ? p.lateral + limit : 0;
    position.x -= p.nx * excess;
    position.z -= p.nz * excess;
    position.y = Math.min(position.y, p.y + TUNNEL_HEIGHT - 0.7);
  }

  isOutOfBounds(x, z) {
    return !Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 470 || Math.abs(z) > 470;
  }

  // Posisi aman di lajur kanan, searah hadap mobil saat ini.
  nearestRoadPose(x, z, yaw = 0) {
    const safe = Number.isFinite(x) && Number.isFinite(z);
    const p = this.points[safe ? this.nearestAnywhere(x, z) : 0];
    const heading = Number.isFinite(yaw) ? yaw : Math.atan2(p.dx, p.dz);
    const dir = Math.sin(heading) * p.dx + Math.cos(heading) * p.dz >= 0 ? 1 : -1;
    return { x: p.x - p.dz * 3.5 * dir, z: p.z + p.dx * 3.5 * dir, yaw: Math.atan2(p.dx * dir, p.dz * dir) };
  }
}
