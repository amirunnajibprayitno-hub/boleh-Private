// Mengatur jumlah dan jenis pengejar per tingkat ancaman, titik muncul, dan piring terbang.
import { AI, THREAT, UNITS } from './config.js';
import { Pursuer } from './PursuerAI.js';

const usable = (e) => e.type !== 'path' && e.type !== 'alley';
const EXTRA_EVERY = 40; // detik untuk menambah satu pengejar di level yang sama
const EXTRA_MAX = 2;

export class Saucer {
  constructor(id, x, z, y, rng) {
    this.id = id;
    this.type = 'alienSaucer';
    this.cfg = UNITS.alienSaucer;
    this.family = 'alien';
    this.x = x;
    this.z = z;
    this.y = y + 24;
    this.vx = 0;
    this.vz = 0;
    this.time = rng() * 10;
    this.cooldown = 3 + rng() * 3;
    this.charge = 0;
    this.target = null;
    this.frozen = 0;
    this.retire = false;
    this.distance = 999;
  }

  // Terbang: membuntuti dari atas, lalu menembakkan ledakan energi yang diberi tanda lebih dulu.
  update(dt, ctx) {
    const player = ctx.player;
    this.distance = Math.hypot(player.x - this.x, player.z - this.z);
    if (this.frozen > 0) {
      this.frozen -= dt;
      this.charge = 0;
      this.target = null;
      return;
    }
    this.time += dt;
    const sway = Math.sin(this.time * 0.8 + this.id) * 14;
    let tx;
    let tz;
    let altitude = 20 + Math.sin(this.time * 1.7) * 1.5;
    if (this.retire) {
      tx = this.x + (this.x - player.x);
      tz = this.z + (this.z - player.z);
      altitude = 90;
    } else {
      tx = player.x - Math.sin(player.yaw) * 16 + Math.cos(player.yaw) * sway;
      tz = player.z - Math.cos(player.yaw) * 16 - Math.sin(player.yaw) * sway;
    }
    const max = this.cfg.topSpeed / 3.6;
    let wantX = (tx - this.x) * 0.9 + (this.retire ? 0 : player.vx);
    let wantZ = (tz - this.z) * 0.9 + (this.retire ? 0 : player.vz);
    const want = Math.hypot(wantX, wantZ);
    if (want > max) {
      wantX *= max / want;
      wantZ *= max / want;
    }
    const blend = Math.min(1, dt * 1.6);
    this.vx += (wantX - this.vx) * blend;
    this.vz += (wantZ - this.vz) * blend;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.y += (player.y + altitude - this.y) * Math.min(1, dt * 1.4);
    if (!this.retire) this.updatePulse(dt, ctx);
  }

  updatePulse(dt, ctx) {
    const pulse = AI.pulse;
    const player = ctx.player;
    if (this.charge > 0) {
      this.charge -= dt;
      if (this.charge > 0) return;
      const hit = Math.hypot(player.x - this.target.x, player.z - this.target.z) < pulse.radius
        && Math.abs(player.y - this.target.y) < 5;
      ctx.emit('pulse', { x: this.target.x, y: this.target.y, z: this.target.z, hit, saucer: this });
      if (hit) ctx.onPulseHit();
      this.target = null;
      this.cooldown = pulse.every;
      return;
    }
    this.cooldown -= dt;
    if (this.cooldown > 0 || this.distance > pulse.range || !ctx.takePulse()) return;
    // Cincin muncul di depan arah laju: pemain harus mengerem atau membanting setir.
    this.target = { x: player.x + player.vx * pulse.warn * 0.85, z: player.z + player.vz * pulse.warn * 0.85, y: player.y };
    this.charge = pulse.warn;
    ctx.emit('pulseWarn', { ...this.target, time: pulse.warn });
  }
}

export class PursuitDirector {
  constructor({ world, graph, rng = Math.random, config = THREAT }) {
    this.world = world;
    this.graph = graph;
    this.rng = rng;
    this.config = config;
    this.units = [];
    this.saucers = [];
    this.nextId = 1;
    this.level = config.levels[0];
    this.levelAge = 0;
    this.timer = 2.5;
    this.opening = config.levels[0].initial;
    this.pulseLock = 0;
  }

  setLevel(level) {
    this.level = level;
    this.levelAge = 0;
    this.timer = 1.5;
    // Jenis lama yang tidak ada di level baru mundur dengan sendirinya (tidak menghilang mendadak).
    for (const unit of this.units) if (!level.units.includes(unit.type)) unit.retire = true;
    for (const saucer of this.saucers) if (!level.units.includes(saucer.type)) saucer.retire = true;
  }

  get target() {
    return this.level.initial + Math.min(EXTRA_MAX, Math.floor(this.levelAge / EXTRA_EVERY));
  }

  get active() {
    return [...this.units, ...this.saucers].filter((u) => !u.retire);
  }

  pickType() {
    const want = {};
    for (const type of this.level.units) want[type] = (want[type] ?? 0) + 1;
    for (const unit of this.active) if (want[unit.type] !== undefined) want[unit.type]--;
    const full = this.saucers.filter((s) => !s.retire).length >= AI.maxSaucers;
    let best = null;
    for (const type of this.level.units) {
      if (full && UNITS[type].flying) continue;
      if (best === null || want[type] > want[best]) best = type;
    }
    return best;
  }

  // Titik di jalan yang jauh, bukan di depan pemain, dan sebisanya di luar pandangan.
  findSpawn(player, { near = false } = {}) {
    const { graph, world, rng } = this;
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const min = near ? 80 : AI.spawnMin;
    const max = near ? 130 : AI.spawnMax;
    for (let attempt = 0; attempt < 48; attempt++) {
      const relative = Math.PI + (rng() - 0.5) * Math.PI * (near ? 0.5 : 1.5);
      const range = min + rng() * (max - min);
      const angle = player.yaw + relative;
      const hit = graph.nearest(player.x + Math.sin(angle) * range, player.z + Math.cos(angle) * range, player.y, 90, usable);
      if (!hit) continue;
      const point = graph.pointAt(hit.edge, hit.s);
      const dx = point.x - player.x;
      const dz = point.z - player.z;
      const distance = Math.hypot(dx, dz);
      if (distance < min || distance > max + 60) continue;
      const front = (dx * sin + dz * cos) / distance;
      if (front > 0.4) continue;
      // Sebagian percobaan awal menuntut titik yang tidak terlihat sama sekali.
      if (attempt < 30 && front > -0.45 && distance < 200 && world.visible(player.x, player.z, point.x, point.z, player.y)) continue;
      if (world.waterAt(point.x, point.z, point.y)) continue;
      if (this.units.some((u) => Math.hypot(u.physics.x - point.x, u.physics.z - point.z) < 14)) continue;
      const toward = point.dx * -dx + point.dz * -dz >= 0 ? 1 : -1;
      const lane = hit.edge.width / 4;
      return {
        x: point.x + point.dz * toward * lane,
        z: point.z - point.dx * toward * lane,
        y: point.y,
        yaw: Math.atan2(point.dx * toward, point.dz * toward),
        front,
        distance
      };
    }
    return null;
  }

  spawn(player, options = {}) {
    const type = options.type ?? this.pickType();
    const pose = this.findSpawn(player, options);
    if (!pose) return null;
    const id = this.nextId++;
    if (UNITS[type].flying) {
      const saucer = new Saucer(id, pose.x, pose.z, pose.y, this.rng);
      this.saucers.push(saucer);
      return saucer;
    }
    const unit = new Pursuer(id, type, pose, this.world, this.rng);
    unit.physics.vx = Math.sin(pose.yaw) * 14;
    unit.physics.vz = Math.cos(pose.yaw) * 14;
    this.units.push(unit);
    return unit;
  }

  // ctx: { player, vehicles, emit, onPulseHit }
  update(dt, ctx) {
    this.levelAge += dt;
    this.timer -= dt;
    this.pulseLock -= dt;
    // Hanya satu ledakan energi dalam satu waktu.
    ctx.takePulse = () => {
      if (this.pulseLock > 0) return false;
      this.pulseLock = AI.pulse.gap;
      return true;
    };
    ctx.world = this.world;
    ctx.graph = this.graph;
    const player = ctx.player;
    if (this.timer <= 0 && this.active.length < this.target) {
      const near = this.opening > 0;
      const unit = this.spawn(player, { near });
      this.timer = near ? 1.2 : AI.spawnEvery;
      if (unit) {
        if (this.opening > 0) this.opening--;
        ctx.emit('spawn', { type: unit.type, family: unit.family });
      } else this.timer = 0.6;
    }
    for (const unit of this.units) {
      unit.update(dt, ctx);
      const p = unit.physics;
      unit.distance = Math.hypot(p.x - player.x, p.z - player.z);
    }
    for (const saucer of this.saucers) saucer.update(dt, ctx);
    this.units = this.units.filter((unit) => !this.shouldRemove(unit, player));
    this.saucers = this.saucers.filter((s) => !(s.distance > AI.despawnDistance || (s.retire && s.distance > 220)));
  }

  shouldRemove(unit, player) {
    const p = unit.physics;
    if (unit.distance > AI.despawnDistance) return true;
    if (this.world.waterAt(p.x, p.z, p.y) && !unit.cfg.hover) return true;
    // Pengejar yang mundur baru dihapus setelah jauh dan tidak terlihat.
    return unit.retire && unit.distance > 180 && !this.world.visible(player.x, player.z, p.x, p.z, player.y);
  }

  // Jarak pengejar darat ke pemain (untuk skor lolos, radar, dan HUD).
  groundDistances() {
    return this.units.filter((u) => !u.retire).map((u) => u.distance);
  }
}
