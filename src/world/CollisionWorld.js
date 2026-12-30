// Collision statis (kotak AABB dan lingkaran) dengan spatial hash. Tanpa dependensi Three.js.
const CELL = 24;
const CAR_CIRCLES = [1.35, 0, -1.35];
const CAR_RADIUS = 1;
const key = (ix, iz) => (ix + 512) * 1024 + (iz + 512);

// Respons benturan bersama: dorong keluar, pantulkan, dan kurangi kecepatan.
export function bounce(car, nx, nz, depth, offset, sin, cos) {
  car.x += nx * depth;
  car.z += nz * depth;
  const vn = car.vx * nx + car.vz * nz;
  if (vn >= 0) return 0;
  car.vx -= 1.2 * vn * nx;
  car.vz -= 1.2 * vn * nz;
  const scrub = 1 - Math.min(0.35, -vn * 0.022);
  car.vx *= scrub;
  car.vz *= scrub;
  // Putaran kecil menjauhi dinding sesuai titik kontak.
  const lateral = nx * cos - nz * sin;
  car.yaw += Math.max(-0.05, Math.min(0.05, offset * lateral * -vn * 0.006));
  return -vn;
}

export class CollisionWorld {
  constructor(heightAt = () => 0) {
    this.heightAt = heightAt;
    this.cells = new Map();
    this.count = 0;
    this.stamp = 0;
    this.found = [];
  }

  addBox(minX, maxX, minZ, maxZ, height = 10) {
    this.insert({ circle: false, minX, maxX, minZ, maxZ, height, stamp: 0 }, minX, maxX, minZ, maxZ);
  }

  addCircle(x, z, r, height = 6) {
    this.insert({ circle: true, x, z, r, height, stamp: 0 }, x - r, x + r, z - r, z + r);
  }

  insert(item, minX, maxX, minZ, maxZ) {
    for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++) {
      for (let iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) {
        const k = key(ix, iz);
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(item);
      }
    }
    this.count++;
  }

  // Mengisi this.found dengan collider unik di sekitar area.
  query(minX, maxX, minZ, maxZ) {
    this.stamp++;
    this.found.length = 0;
    for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++) {
      for (let iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) {
        const list = this.cells.get(key(ix, iz));
        if (!list) continue;
        for (const item of list) {
          if (item.stamp !== this.stamp) {
            item.stamp = this.stamp;
            this.found.push(item);
          }
        }
      }
    }
    return this.found;
  }

  // Mendorong mobil keluar dari rintangan. Mengembalikan kecepatan benturan (m/s).
  resolveCar(car) {
    let impact = 0;
    const items = this.query(car.x - 3, car.x + 3, car.z - 3, car.z + 3);
    if (!items.length) return 0;
    const sin = Math.sin(car.yaw);
    const cos = Math.cos(car.yaw);
    for (const offset of CAR_CIRCLES) {
      for (const item of items) {
        const px = car.x + sin * offset;
        const pz = car.z + cos * offset;
        let nx;
        let nz;
        let depth;
        if (item.circle) {
          const dx = px - item.x;
          const dz = pz - item.z;
          const dist = Math.hypot(dx, dz);
          const min = CAR_RADIUS + item.r;
          if (dist >= min) continue;
          nx = dist > 1e-6 ? dx / dist : 1;
          nz = dist > 1e-6 ? dz / dist : 0;
          depth = min - dist;
        } else {
          const cx = Math.min(item.maxX, Math.max(item.minX, px));
          const cz = Math.min(item.maxZ, Math.max(item.minZ, pz));
          const dx = px - cx;
          const dz = pz - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= CAR_RADIUS * CAR_RADIUS) continue;
          if (d2 > 1e-9) {
            const dist = Math.sqrt(d2);
            nx = dx / dist;
            nz = dz / dist;
            depth = CAR_RADIUS - dist;
          } else {
            // Titik berada di dalam kotak: keluar lewat sisi terdekat.
            const left = px - item.minX;
            const right = item.maxX - px;
            const near = pz - item.minZ;
            const far = item.maxZ - pz;
            const m = Math.min(left, right, near, far);
            nx = m === left ? -1 : m === right ? 1 : 0;
            nz = nx !== 0 ? 0 : m === near ? -1 : 1;
            depth = m + CAR_RADIUS;
          }
        }
        impact = Math.max(impact, bounce(car, nx, nz, depth, offset, sin, cos));
      }
    }
    return impact;
  }

  // Untuk kamera: parameter t (0..1) tempat segmen pertama kali menabrak kotak.
  segmentHit(x0, y0, z0, x1, y1, z1) {
    const items = this.query(Math.min(x0, x1) - 1, Math.max(x0, x1) + 1, Math.min(z0, z1) - 1, Math.max(z0, z1) + 1);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    let best = 1;
    for (const item of items) {
      if (item.circle) continue;
      let enter = 0;
      let exit = best;
      const axes = [
        [x0, dx, item.minX - 0.4, item.maxX + 0.4],
        [y0, dy, -1, item.height + 0.4],
        [z0, dz, item.minZ - 0.4, item.maxZ + 0.4]
      ];
      let hit = true;
      for (const [o, d, min, max] of axes) {
        if (Math.abs(d) < 1e-9) {
          if (o < min || o > max) hit = false;
        } else {
          const a = (min - o) / d;
          const b = (max - o) / d;
          enter = Math.max(enter, Math.min(a, b));
          exit = Math.min(exit, Math.max(a, b));
        }
        if (!hit || enter > exit) {
          hit = false;
          break;
        }
      }
      if (hit && enter < best) best = enter;
    }
    return best;
  }
}
