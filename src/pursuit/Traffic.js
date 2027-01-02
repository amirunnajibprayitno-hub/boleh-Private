// Lalu lintas NPC: melaju di lajur kiri, berbelok di persimpangan, mengerem bila ada penghalang.
import { ROAD_TYPES } from '../world/mega/roads.js';
import { districtAt } from '../world/mega/terrain.js';
import { TRAFFIC } from './config.js';

const usable = (e) => !e.tunnelRoad && e.type !== 'path' && e.type !== 'alley' && e.type !== 'pier' && e.type !== 'yard';
const SPEEDS = { highway: 24, ramp: 15, avenue: 13, street: 11, local: 8, rural: 12 };
const OFFSETS = {
  truck: [2.1, 0.7, -0.7, -2.1],
  bus: [3.6, 1.8, 0, -1.8, -3.6]
};

export class Traffic {
  constructor({ graph, world, rng = Math.random, quality = 'medium', config = TRAFFIC }) {
    this.graph = graph;
    this.world = world;
    this.rng = rng;
    this.config = config;
    this.limit = config.count[quality] ?? config.count.medium;
    this.vehicles = [];
    this.nextId = 1;
    this.timer = 0;
  }

  // Jumlah kendaraan yang diinginkan di sekitar titik ini.
  wanted(x, z, y) {
    const hit = this.graph.nearest(x, z, y, 30);
    const highway = hit && hit.edge.type === 'highway';
    const density = highway ? this.config.highway : this.config.density[districtAt(x, z)] ?? 0.2;
    return Math.round(this.limit * density);
  }

  pickKind() {
    const kinds = Object.entries(this.config.kinds);
    let pick = this.rng() * kinds.reduce((sum, [, k]) => sum + k.weight, 0);
    for (const [name, k] of kinds) {
      pick -= k.weight;
      if (pick <= 0) return name;
    }
    return kinds[0][0];
  }

  spawn(player, initial = false) {
    const { graph, rng, config } = this;
    for (let attempt = 0; attempt < 12; attempt++) {
      const angle = rng() * Math.PI * 2;
      const min = initial ? 35 : config.spawnMin;
      const range = min + rng() * (config.spawnMax - min);
      const hit = graph.nearest(player.x + Math.sin(angle) * range, player.z + Math.cos(angle) * range, null, 70, usable);
      if (!hit || hit.edge.length < 20) continue;
      const point = graph.pointAt(hit.edge, hit.s);
      const dx = point.x - player.x;
      const dz = point.z - player.z;
      const distance = Math.hypot(dx, dz);
      if (distance < min) continue;
      // Tidak muncul mendadak tepat di depan mata.
      const front = (dx * Math.sin(player.yaw) + dz * Math.cos(player.yaw)) / distance;
      if (!initial && front > 0.8 && distance < 170) continue;
      if (this.vehicles.some((v) => Math.hypot(v.x - point.x, v.z - point.z) < 18)) continue;
      const kind = this.pickKind();
      const def = config.kinds[kind];
      const vehicle = {
        id: this.nextId++, kind, color: config.colors[Math.floor(rng() * config.colors.length)],
        edge: hit.edge, s: hit.s, dir: rng() < 0.5 ? 1 : -1,
        x: point.x, z: point.z, y: point.y, yaw: 0, vx: 0, vz: 0, speed: 0, stunned: 0,
        spec: { mass: def.mass }, offsets: OFFSETS[kind], length: def.length, factor: def.speed * (0.9 + rng() * 0.2)
      };
      vehicle.speed = this.cruise(vehicle) * 0.8;
      this.place(vehicle, 1);
      this.vehicles.push(vehicle);
      return vehicle;
    }
    return null;
  }

  cruise(v) {
    return (SPEEDS[v.edge.type] ?? 9) * v.factor;
  }

  // Posisi lajur kiri sesuai arah gerak; `blend` menghaluskan perpindahan ruas.
  place(v, blend) {
    const p = this.graph.pointAt(v.edge, v.s);
    const dx = p.dx * v.dir;
    const dz = p.dz * v.dir;
    const lane = Math.min(4.5, v.edge.width / 4);
    const tx = p.x + dz * lane;
    const tz = p.z - dx * lane;
    v.x += (tx - v.x) * blend;
    v.z += (tz - v.z) * blend;
    v.y += (p.y - v.y) * blend;
    const yaw = Math.atan2(dx, dz);
    v.yaw += Math.atan2(Math.sin(yaw - v.yaw), Math.cos(yaw - v.yaw)) * blend;
    v.vx = Math.sin(v.yaw) * v.speed;
    v.vz = Math.cos(v.yaw) * v.speed;
  }

  // Di ujung ruas pilih ruas lanjutan; tidak putar balik kecuali jalan buntu.
  turn(v) {
    const node = this.graph.nodes[v.dir > 0 ? v.edge.b : v.edge.a];
    const end = this.graph.pointAt(v.edge, v.dir > 0 ? v.edge.length : 0);
    const inx = end.dx * v.dir;
    const inz = end.dz * v.dir;
    const options = [];
    for (const index of node.edges) {
      const edge = this.graph.edges[index];
      if (edge === v.edge || !usable(edge)) continue;
      const dir = edge.a === node.id ? 1 : -1;
      const first = this.graph.pointAt(edge, dir > 0 ? Math.min(12, edge.length) : Math.max(0, edge.length - 12));
      const dot = (first.x - node.x) * inx + (first.z - node.z) * inz;
      const length = Math.hypot(first.x - node.x, first.z - node.z) || 1;
      const straight = dot / length;
      if (straight < -0.5) continue;
      options.push({ edge, dir, weight: (ROAD_TYPES[edge.type].traffic ?? 1) * (0.25 + Math.max(0, straight)) });
    }
    if (!options.length) {
      v.dir *= -1;
      v.s = v.dir > 0 ? 0 : v.edge.length;
      return;
    }
    let pick = this.rng() * options.reduce((sum, o) => sum + o.weight, 0);
    let choice = options[options.length - 1];
    for (const option of options) {
      pick -= option.weight;
      if (pick <= 0) {
        choice = option;
        break;
      }
    }
    v.edge = choice.edge;
    v.dir = choice.dir;
    v.s = choice.dir > 0 ? 0 : choice.edge.length;
  }

  // Jarak bebas ke penghalang terdekat di depan.
  gap(v, others) {
    const sin = Math.sin(v.yaw);
    const cos = Math.cos(v.yaw);
    let best = Infinity;
    for (const o of others) {
      if (o === v) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      const front = dx * sin + dz * cos;
      if (front <= 0 || front > 40 || Math.abs((o.y ?? 0) - v.y) > 2.5) continue;
      if (Math.abs(dx * cos - dz * sin) > 2.4) continue;
      best = Math.min(best, front - v.length / 2 - (o.length ?? 4.4) / 2);
    }
    return best;
  }

  // Isi awal saat permainan dimulai (boleh lebih dekat ke pemain).
  fill(player) {
    const wanted = this.wanted(player.x, player.z, player.y);
    for (let i = 0; i < wanted * 2 && this.vehicles.length < wanted; i++) this.spawn(player, true);
  }

  update(dt, { player, vehicles = [] }) {
    this.timer -= dt;
    const wanted = this.wanted(player.x, player.z, player.y);
    if (this.timer <= 0) {
      this.timer = 0.25;
      if (this.vehicles.length < wanted) this.spawn(player);
    }
    const obstacles = [...this.vehicles, player, ...vehicles];
    for (const v of this.vehicles) {
      v.distance = Math.hypot(v.x - player.x, v.z - player.z);
      if (v.stunned > 0) {
        // Habis ditabrak: terdorong, melambat, lalu berhenti sebentar.
        v.stunned -= dt;
        const keep = Math.exp(-1.6 * dt);
        v.vx *= keep;
        v.vz *= keep;
        v.x += v.vx * dt;
        v.z += v.vz * dt;
        v.speed = 0;
        if (v.stunned <= 0) v.s = this.nearestS(v);
        continue;
      }
      let target = this.cruise(v);
      const toEnd = v.dir > 0 ? v.edge.length - v.s : v.s;
      if (toEnd < 16) target *= 0.55;
      const gap = this.gap(v, obstacles);
      if (gap < 6 + v.speed * 1.1) target = Math.min(target, Math.max(0, (gap - 3) * 0.9));
      const rate = target < v.speed ? 9 : 3.5;
      v.speed += Math.max(-rate * dt, Math.min(rate * dt, target - v.speed));
      v.s += v.speed * v.dir * dt;
      if (v.s >= v.edge.length || v.s <= 0) this.turn(v);
      this.place(v, Math.min(1, dt * 7));
    }
    this.vehicles = this.vehicles.filter((v) => v.distance < this.config.despawn
      && !(this.vehicles.length > wanted + 3 && v.distance > 180));
  }

  // Jarak sepanjang ruas yang paling dekat dengan posisi kendaraan.
  nearestS(v) {
    let best = v.s;
    let bestDistance = Infinity;
    for (let s = Math.max(0, v.s - 40); s <= Math.min(v.edge.length, v.s + 40); s += 4) {
      const p = this.graph.pointAt(v.edge, s);
      const d = Math.hypot(p.x - v.x, p.z - v.z);
      if (d < bestDistance) {
        bestDistance = d;
        best = s;
      }
    }
    return best;
  }

  // Ditabrak kendaraan lain.
  stun(v) {
    v.stunned = 2.5;
  }
}
