// Fisika dunia Metropolis: permukaan (tanah, jalan, jembatan, ramp), rintangan, air, dan garis pandang.
// Modul murni (tanpa Three.js) agar bisa diuji di Node.
import { bounce } from '../CollisionWorld.js';
import { naturalHeight, waterDistance, smooth, clamp, districtAt, BOUND, GREEN_HILL } from './terrain.js';

const CELL = 24;
const GRADE_CELL = 64;
const CAR_CIRCLES = [1.35, 0, -1.35];
const CAR_RADIUS = 1;
const key = (ix, iz) => (ix + 512) * 1024 + (iz + 512);

function push(map, size, minX, maxX, minZ, maxZ, item) {
  for (let ix = Math.floor(minX / size); ix <= Math.floor(maxX / size); ix++) {
    for (let iz = Math.floor(minZ / size); iz <= Math.floor(maxZ / size); iz++) {
      const k = key(ix, iz);
      let list = map.get(k);
      if (!list) map.set(k, (list = []));
      list.push(item);
    }
  }
}

export class MegaWorld {
  constructor(graph, layout) {
    this.graph = graph;
    this.layout = layout;
    this.gravity = true;
    this.slope = true;
    this.cells = new Map();
    this.gradeCells = new Map();
    this.rampCells = new Map();
    this.paddyCells = new Map();
    this.found = [];
    this.hits = [];
    this.stamp = 0;
    this.barriers = [];
    this.tunnel = [];
    this.pillars = [];
    this.addGrading();
    this.addStatic();
    this.addBarriers();
    this.addPillars();
  }

  // ---------- Permukaan ----------
  addGrading() {
    for (const e of this.graph.edges) {
      for (let i = 0; i < e.pts.length - 1; i++) {
        const a = e.pts[i];
        const b = e.pts[i + 1];
        const na = naturalHeight(a.x, a.z);
        const nb = naturalHeight(b.x, b.z);
        const needed = e.elevated ? na > a.y - 3 && na > 0.2 || nb > b.y - 3 && nb > 0.2
          : Math.abs(na - a.y) > 0.05 || Math.abs(nb - b.y) > 0.05;
        if (!needed) continue;
        const pad = e.width / 2 + 40;
        push(this.gradeCells, GRADE_CELL, Math.min(a.x, b.x) - pad, Math.max(a.x, b.x) + pad,
          Math.min(a.z, b.z) - pad, Math.max(a.z, b.z) + pad, { a, b, e });
      }
    }
  }

  // Tinggi tanah setelah dikeruk untuk air dan diratakan di sekitar jalan.
  terrain(x, z) {
    const water = waterDistance(x, z);
    if (water < 0) return -0.6 - Math.min(2.6, -water * 0.4);
    let h = naturalHeight(x, z);
    const list = water > 2 ? this.gradeCells.get(key(Math.floor(x / GRADE_CELL), Math.floor(z / GRADE_CELL))) : null;
    if (!list) return h;
    let sum = 0;
    let total = 0;
    let strength = 0;
    for (const { a, b, e } of list) {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      const reach = e.width / 2 + 9;
      if (d > reach + 30) continue;
      let y = a.y + (b.y - a.y) * t - 0.12;
      if (e.elevated) y = Math.min(h, y - 0.3);
      const w = 1 - smooth(reach, reach + 30, d);
      if (w <= 0) continue;
      const weight = w * w * w;
      sum += y * weight;
      total += weight;
      if (w > strength) strength = w;
    }
    if (total) h += (sum / total - h) * strength;
    return h;
  }

  rampHeight(ramp, x, z) {
    const dx = x - ramp.x;
    const dz = z - ramp.z;
    const along = dx * ramp.sin + dz * ramp.cos;
    const across = dx * ramp.cos - dz * ramp.sin;
    if (Math.abs(across) > ramp.width / 2 || Math.abs(along) > ramp.length / 2) return null;
    return ramp.base + ramp.height * (along / ramp.length + 0.5);
  }

  // Permukaan di bawah kendaraan setinggi `y`: jalan yang sejajar diutamakan, sehingga jalan layang,
  // kolongnya, dan jembatan tidak tertukar dengan tanah di bawahnya.
  heightAt(x, z, y = 0) {
    let near = -Infinity;
    let below = -Infinity;
    let lowest = Infinity;
    for (const hit of this.decksAt(x, z, 0.7)) {
      lowest = Math.min(lowest, hit.y);
      if (hit.y > y + 1.6) continue;
      below = Math.max(below, hit.y);
      if (hit.y >= y - 2.5) near = Math.max(near, hit.y);
    }
    let best = near;
    if (best === -Infinity) {
      const ground = this.terrain(x, z);
      best = ground <= y + 1.6 ? Math.max(ground, below) : below;
      lowest = Math.min(lowest, ground);
    }
    const ramps = this.rampCells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (ramps) {
      for (const ramp of ramps) {
        const h = this.rampHeight(ramp, x, z);
        if (h !== null && h <= y + 1.6) best = Math.max(best, h);
      }
    }
    return best > -Infinity ? best : lowest;
  }

  // Satu proyeksi terdekat untuk setiap ruas jalan yang menutupi titik ini.
  decksAt(x, z, margin) {
    const hits = this.hits;
    hits.length = 0;
    for (const seg of this.graph.segmentsAt(x, z)) {
      const hit = this.graph.project(seg, x, z);
      if (hit.dist > seg.e.width / 2 + margin) continue;
      let i = hits.length - 1;
      while (i >= 0 && hits[i].edge !== seg.e) i--;
      if (i < 0) hits.push(hit);
      else if (hit.dist < hits[i].dist) hits[i] = hit;
    }
    return hits;
  }

  onRoad(x, z, y = 0) {
    return this.decksAt(x, z, 0.5).some((hit) => Math.abs(hit.y - y) < 2);
  }

  // Hambatan tambahan: lumpur sawah paling berat, rumput ringan, jalan tanpa hambatan.
  dragAt(x, z, y = 0) {
    if (this.onRoad(x, z, y)) return 0;
    for (const p of this.paddyCells.get(key(Math.floor(x / 48), Math.floor(z / 48))) ?? []) {
      if (Math.abs(x - p.x) < p.w / 2 && Math.abs(z - p.z) < p.d / 2) return 3.4;
    }
    const district = districtAt(x, z);
    return district === 'park' || district === 'outskirts' || district === 'rice' ? 0.9 : 0;
  }

  waterAt(x, z, y) {
    return y < -0.35 && waterDistance(x, z) < 0;
  }

  // ---------- Rintangan ----------
  addBox(x, z, w, d, yaw, y0, y1) {
    const ux = Math.sin(yaw);
    const uz = Math.cos(yaw);
    const item = { circle: false, x, z, hw: w / 2, hd: d / 2, ux, uz, y0, y1, stamp: 0 };
    const ex = Math.abs(ux) * item.hw + Math.abs(uz) * item.hd;
    const ez = Math.abs(uz) * item.hw + Math.abs(ux) * item.hd;
    push(this.cells, CELL, x - ex, x + ex, z - ez, z + ez, item);
    return item;
  }

  addCircle(x, z, r, y0, y1) {
    push(this.cells, CELL, x - r, x + r, z - r, z + r, { circle: true, x, z, r, y0, y1, stamp: 0 });
  }

  addStatic() {
    const layout = this.layout;
    const base = (x, z) => this.terrain(x, z);
    for (const b of layout.buildings) {
      const y = base(b.x, b.z);
      b.y = y;
      this.addBox(b.x, b.z, b.w, b.d, b.yaw, y - 2, y + b.h);
    }
    for (const t of layout.trees) {
      t.y = base(t.x, t.z);
      this.addCircle(t.x, t.z, 0.45 * t.s, t.y - 1, t.y + 5);
    }
    for (const lamp of layout.lamps) {
      lamp.y = base(lamp.x, lamp.z);
      this.addCircle(lamp.x, lamp.z, 0.22, lamp.y - 1, lamp.y + 6);
    }
    for (const s of layout.signals) {
      s.y = base(s.x, s.z);
      this.addCircle(s.x, s.z, 0.22, s.y - 1, s.y + 5);
    }
    for (const p of layout.props) {
      p.y = base(p.x, p.z);
      if (p.kind === 'car') this.addBox(p.x, p.z, 4.5, 2, p.yaw, p.y - 1, p.y + 1.5);
      else if (p.kind === 'truck') this.addBox(p.x, p.z, 7.5, 2.6, p.yaw, p.y - 1, p.y + 3);
      else if (p.kind === 'container') {
        if (p.level === 0) this.addBox(p.x, p.z, 2.6, 12.2, Math.PI / 2, p.y - 1, p.y + 2.6);
      } else if (p.kind === 'hut') this.addBox(p.x, p.z, 3.2, 3.2, 0, p.y - 1, p.y + 3);
    }
    for (const paddy of layout.paddies) {
      push(this.paddyCells, 48, paddy.x - paddy.w / 2, paddy.x + paddy.w / 2, paddy.z - paddy.d / 2, paddy.z + paddy.d / 2, paddy);
    }
    for (const ramp of layout.ramps) {
      ramp.base = base(ramp.x, ramp.z);
      ramp.sin = Math.sin(ramp.yaw);
      ramp.cos = Math.cos(ramp.yaw);
      const r = Math.hypot(ramp.width, ramp.length) / 2 + 1;
      push(this.rampCells, CELL, ramp.x - r, ramp.x + r, ramp.z - r, ramp.z + r, ramp);
      // Dinding samping dan belakang supaya ramp hanya bisa dinaiki dari ujung rendah.
      for (const side of [-1, 1]) {
        const offset = side * (ramp.width / 2 + 0.2);
        this.addBox(ramp.x + ramp.cos * offset, ramp.z - ramp.sin * offset, ramp.length, 0.3, ramp.yaw, ramp.base - 1, ramp.base + ramp.height);
      }
      const end = ramp.length / 2 + 0.2;
      this.addBox(ramp.x + ramp.sin * end, ramp.z + ramp.cos * end, 0.3, ramp.width, ramp.yaw, ramp.base - 1, ramp.base + ramp.height - 0.4);
    }
    for (const mark of layout.landmarks) {
      const y = base(mark.x, mark.z);
      mark.y = y;
      if (mark.kind === 'tower') this.addBox(mark.x, mark.z, 40, 40, 0, y - 2, y + 190);
      else if (mark.kind === 'mall') this.addBox(mark.x, mark.z, 92, 116, 0, y - 2, y + 22);
      else if (mark.kind === 'monument') this.addCircle(mark.x, mark.z, 13, y - 2, y + 40);
      else if (mark.kind === 'stadium') this.addCircle(mark.x, mark.z, 76, y - 2, y + 24);
      else if (mark.kind === 'chimney') this.addCircle(mark.x, mark.z, 4.5, y - 2, y + 70);
      else if (mark.kind === 'dam') this.addBox(mark.x, mark.z, mark.length, 6, mark.yaw, y - 4, y + 10);
      else if (mark.kind === 'bridge') {
        for (const [dx, dz] of mark.pylons) this.addCircle(mark.x + dx, mark.z + dz, 1.3, y - 4, y + 30);
      }
      else if (mark.kind === 'crane') {
        for (const [dx, dz] of [[-9, -7], [9, -7], [-9, 7], [9, 7]]) this.addCircle(mark.x + dx, mark.z + dz, 1.1, y - 4, y + 40);
      }
    }
    // Pembatas peta.
    for (const side of [-1, 1]) {
      this.addBox(side * (BOUND - 6), 0, BOUND * 2, 4, 0, -10, 200);
      this.addBox(0, side * (BOUND - 6), 4, BOUND * 2, 0, -10, 200);
    }
  }

  // Pagar pembatas pada jalan layang dan jembatan, kecuali di tempat jalan lain menyatu.
  addBarriers() {
    for (const e of this.graph.edges) {
      for (let s = 3; s < e.length; s += 6) {
        const p = this.graph.pointAt(e, s);
        const natural = waterDistance(p.x, p.z) < 1.5 ? -3 : naturalHeight(p.x, p.z);
        const raised = p.y - natural > (e.elevated ? 0.6 : 1.3);
        const yaw = Math.atan2(p.dx, p.dz);
        if (e.tunnelRoad && Math.hypot(p.x - GREEN_HILL.x, p.z - GREEN_HILL.z) < 235) {
          this.tunnel.push({ x: p.x, z: p.z, y: p.y, yaw, width: e.width });
          for (const side of [-1, 1]) {
            const offset = side * (e.width / 2 + 1);
            // `rail` = pagar/dinding menerus: tidak dihitung sebagai near miss.
            this.addBox(p.x + p.dz * offset, p.z - p.dx * offset, 6.4, 0.8, yaw, p.y - 1, p.y + 7).rail = true;
          }
          continue;
        }
        if (!raised) continue;
        for (const side of [-1, 1]) {
          // Potongan pagar mengikuti garis tepi (arah dihaluskan) agar tidak menonjol di tikungan.
          const a = this.sidePoint(e, s - 3, side);
          const b = this.sidePoint(e, s + 3, side);
          const x = (a.x + b.x) / 2;
          const z = (a.z + b.z) / 2;
          if (this.merges(e, x, z, p.y)) continue;
          const heading = Math.atan2(b.x - a.x, b.z - a.z);
          const length = Math.hypot(b.x - a.x, b.z - a.z) + 0.2;
          this.barriers.push({ x, z, y: p.y, yaw: heading, len: length, deck: e.width });
          this.addBox(x, z, length, 0.4, heading, p.y - 0.4, p.y + 1.1).rail = true;
        }
      }
    }
  }

  // Tiang jalan layang. Tidak diletakkan bila ada jalan lain di bawahnya.
  addPillars() {
    for (const e of this.graph.edges) {
      if (!e.elevated) continue;
      for (let s = 18; s < e.length - 6; s += 30) {
        const p = this.graph.pointAt(e, s);
        const ground = this.terrain(p.x, p.z);
        if (p.y - ground < 3.5) continue;
        if (this.decksAt(p.x, p.z, 1.8).some((hit) => hit.y < p.y - 2.5)) continue;
        const yaw = Math.atan2(p.dx, p.dz);
        this.pillars.push({ x: p.x, z: p.z, y: ground, top: p.y - 0.9, yaw });
        this.addBox(p.x, p.z, 1.6, 2.4, yaw, ground - 1, p.y - 1.1);
      }
    }
  }

  sidePoint(edge, s, side) {
    const p = this.graph.pointAt(edge, s);
    const before = this.graph.pointAt(edge, s - 4);
    const after = this.graph.pointAt(edge, s + 4);
    const length = Math.hypot(after.x - before.x, after.z - before.z) || 1;
    const offset = side * (edge.width / 2 + 0.3);
    return {
      x: p.x + ((after.z - before.z) / length) * offset,
      z: p.z - ((after.x - before.x) / length) * offset
    };
  }

  merges(edge, x, z, y) {
    return this.decksAt(x, z, 2.4).some((hit) => hit.edge !== edge && Math.abs(hit.y - y) < 2.4);
  }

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

  // Sama seperti CollisionWorld, ditambah kotak miring dan rentang tinggi. Mengembalikan kecepatan benturan.
  resolveCar(car) {
    const items = this.query(car.x - 3.5, car.x + 3.5, car.z - 3.5, car.z + 3.5);
    if (!items.length) return 0;
    let impact = 0;
    const sin = Math.sin(car.yaw);
    const cos = Math.cos(car.yaw);
    for (const offset of CAR_CIRCLES) {
      for (const item of items) {
        if (car.y > item.y1 - 0.2 || car.y + 1.4 < item.y0) continue;
        const px = car.x + sin * offset;
        const pz = car.z + cos * offset;
        const dx = px - item.x;
        const dz = pz - item.z;
        let nx;
        let nz;
        let depth;
        if (item.circle) {
          const dist = Math.hypot(dx, dz);
          const min = CAR_RADIUS + item.r;
          if (dist >= min) continue;
          nx = dist > 1e-6 ? dx / dist : 1;
          nz = dist > 1e-6 ? dz / dist : 0;
          depth = min - dist;
        } else {
          const a = dx * item.ux + dz * item.uz;
          const b = -dx * item.uz + dz * item.ux;
          const da = a - clamp(a, -item.hw, item.hw);
          const db = b - clamp(b, -item.hd, item.hd);
          const d2 = da * da + db * db;
          if (d2 >= CAR_RADIUS * CAR_RADIUS) continue;
          let na;
          let nb;
          if (d2 > 1e-9) {
            const dist = Math.sqrt(d2);
            na = da / dist;
            nb = db / dist;
            depth = CAR_RADIUS - dist;
          } else {
            const m = Math.min(item.hw - a, item.hw + a, item.hd - b, item.hd + b);
            na = m === item.hw - a ? 1 : m === item.hw + a ? -1 : 0;
            nb = na ? 0 : m === item.hd - b ? 1 : -1;
            depth = m + CAR_RADIUS;
          }
          nx = na * item.ux - nb * item.uz;
          nz = na * item.uz + nb * item.ux;
        }
        impact = Math.max(impact, bounce(car, nx, nz, depth, offset, sin, cos));
      }
    }
    return impact;
  }

  // Parameter t (0..1) tempat segmen pertama kali menabrak rintangan; 1 jika bebas.
  // `all` = ikut memeriksa benda tipis dan rendah (dipakai sensor AI, bukan kamera).
  segmentHit(x0, y0, z0, x1, y1, z1, pad = 0.4, all = false) {
    const items = this.query(Math.min(x0, x1) - 1, Math.max(x0, x1) + 1, Math.min(z0, z1) - 1, Math.max(z0, z1) + 1);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    let best = 1;
    let enter = 0;
    let exit = 1;
    // Persempit [enter, exit] ke bagian garis yang berada di antara min dan max pada satu sumbu.
    const clip = (from, d, min, max) => {
      if (Math.abs(d) < 1e-9) {
        if (from < min || from > max) exit = -1;
        return;
      }
      const near = (min - from) / d;
      const far = (max - from) / d;
      enter = Math.max(enter, Math.min(near, far));
      exit = Math.min(exit, Math.max(near, far));
    };
    for (const item of items) {
      // Tiang, benda tipis, dan benda yang lebih rendah dari garis pandang tidak membuat kamera melompat maju.
      if (!all) {
        if (item.circle ? item.r < 3 : Math.max(item.hw, item.hd) < 1.6) continue;
        if (item.y1 < Math.min(y0, y1)) continue;
      }
      enter = 0;
      exit = best;
      clip(y0, dy, item.y0, item.y1 + pad);
      if (item.circle) {
        // Silinder sungguhan: kotak pembungkus membuat monumen dan stadion jauh lebih lebar dari aslinya.
        const fx = x0 - item.x;
        const fz = z0 - item.z;
        const radius = item.r + pad;
        const a = dx * dx + dz * dz;
        const b = 2 * (fx * dx + fz * dz);
        const c = fx * fx + fz * fz - radius * radius;
        const disc = b * b - 4 * a * c;
        if (a < 1e-9) {
          if (c > 0) continue;
        } else if (disc < 0) continue;
        else {
          enter = Math.max(enter, (-b - Math.sqrt(disc)) / (2 * a));
          exit = Math.min(exit, (-b + Math.sqrt(disc)) / (2 * a));
        }
      } else {
        const fx = x0 - item.x;
        const fz = z0 - item.z;
        clip(fx * item.ux + fz * item.uz, dx * item.ux + dz * item.uz, -item.hw - pad, item.hw + pad);
        clip(-fx * item.uz + fz * item.ux, -dx * item.uz + dz * item.ux, -item.hd - pad, item.hd + pad);
      }
      if (enter <= exit && enter < best) best = enter;
    }
    return best;
  }

  // Garis pandang antara dua titik di jalan (dipakai AI pengejar).
  visible(ax, az, bx, bz, y = 0) {
    const distance = Math.hypot(bx - ax, bz - az);
    if (distance > 260) return false;
    return this.segmentHit(ax, y + 1.2, az, bx, y + 1.2, bz, 0) >= 1;
  }

  clampCamera(position, car) {
    if (!car) return;
    // Di dalam terowongan atau di bawah jalan layang, kamera tidak boleh menembus langit-langit.
    for (const seg of this.graph.segmentsAt(position.x, position.z)) {
      const hit = this.graph.project(seg, position.x, position.z);
      if (hit.dist < seg.e.width / 2 + 1 && hit.y > car.y + 3) position.y = Math.min(position.y, hit.y - 1.3);
    }
    if (Math.hypot(car.x - GREEN_HILL.x, car.z - GREEN_HILL.z) < 250 && this.tunnelAt(car.x, car.z)) {
      position.y = Math.min(position.y, car.y + 4.6);
    }
  }

  tunnelAt(x, z) {
    return this.tunnel.some((p) => Math.hypot(p.x - x, p.z - z) < p.width / 2 + 2);
  }

  // Posisi kembali ke jalan terdekat, searah hadap mobil, di lajur kiri.
  nearestRoadPose(x, z, yaw = 0, y = 0) {
    const hit = this.graph.nearest(x, z, y, 600, (e) => e.type !== 'path' && e.type !== 'alley')
      ?? this.graph.nearest(x, z, null, 9000);
    let p = this.graph.pointAt(hit.edge, clamp(hit.s, Math.min(6, hit.edge.length / 2), Math.max(hit.edge.length - 6, hit.edge.length / 2)));
    const sign = p.dx * Math.sin(yaw) + p.dz * Math.cos(yaw) >= 0 ? 1 : -1;
    const lane = hit.edge.width / 4;
    return { x: p.x + p.dz * sign * lane, z: p.z - p.dx * sign * lane, yaw: Math.atan2(p.dx * sign, p.dz * sign), y: p.y };
  }

  isOutOfBounds(x, z) {
    return Math.abs(x) > BOUND - 8 || Math.abs(z) > BOUND - 8;
  }
}
