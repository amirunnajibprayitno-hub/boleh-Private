// Item bantuan: jatuh dari langit, diambil, aktif selama durasi tertentu.
import { POWERUPS, DROPS } from './config.js';

const usable = (e) => !e.elevated && !e.tunnelRoad && e.type !== 'path' && e.type !== 'alley' && e.type !== 'ramp' && e.type !== 'highway';

export class PowerUpSystem {
  constructor({ world, graph, rng = Math.random, emit = () => {}, types = POWERUPS, config = DROPS }) {
    this.world = world;
    this.graph = graph;
    this.rng = rng;
    this.emit = emit;
    this.types = types;
    this.config = config;
    this.drops = [];
    this.active = new Map(); // jenis -> sisa detik
    this.cooldowns = new Map();
    this.time = 0;
    this.timer = config.first;
    this.nextId = 1;
    this.collected = 0;
    this.authority = null;
  }

  has(type) {
    return this.active.has(type);
  }

  remaining(type) {
    return this.active.get(type) ?? 0;
  }

  // Mengambil item yang sama hanya menyegarkan durasinya (tidak pernah menumpuk).
  activate(type) {
    const def = this.types[type];
    if (def.duration > 0) this.active.set(type, def.duration);
    this.emit('powerup', { type, def });
  }

  // Gabungan efek untuk fisika mobil pemain, dengan batas atas agar tetap terkendali.
  mods() {
    let top = 1;
    let accel = 1;
    let thrust = 0;
    if (this.has('speed')) {
      top *= 1.45;
      accel *= 1.5;
    }
    if (this.has('nitro')) {
      top *= 1.12;
      accel *= 1.3;
      thrust = 9;
    }
    return { top: Math.min(1.6, top), accel: Math.min(1.8, accel), thrust };
  }

  // Titik di jalan darat yang bisa dijangkau, tidak terlalu dekat dan tidak menumpuk.
  findPoint(player) {
    const { graph, world, rng, config } = this;
    for (let attempt = 0; attempt < 30; attempt++) {
      const spread = attempt < 18 ? 1.9 : Math.PI * 2;
      const angle = player.yaw + (rng() - 0.5) * spread;
      const range = config.minDistance + rng() * (config.maxDistance - config.minDistance);
      const hit = graph.nearest(player.x + Math.sin(angle) * range, player.z + Math.cos(angle) * range, null, 80, usable);
      if (!hit) continue;
      const p = graph.pointAt(hit.edge, Math.max(3, Math.min(hit.edge.length - 3, hit.s)));
      const offset = (rng() - 0.5) * hit.edge.width * 0.4;
      const x = p.x + p.dz * offset;
      const z = p.z - p.dx * offset;
      const distance = Math.hypot(x - player.x, z - player.z);
      if (distance < config.minDistance || distance > config.maxDistance + 30) continue;
      const y = world.heightAt(x, z, p.y);
      if (world.waterAt(x, z, y) || world.tunnelAt(x, z) || y - world.terrain(x, z) > 2.5) continue;
      if (this.drops.some((d) => Math.hypot(d.x - x, d.z - z) < config.spacing)) continue;
      return { x, y, z };
    }
    return null;
  }

  pickType(damaged) {
    const options = Object.entries(this.types).filter(([type]) =>
      (this.cooldowns.get(type) ?? 0) <= this.time && !this.drops.some((d) => d.type === type));
    const weight = ([type, def]) => def.weight * (type === 'repair' && damaged ? 2.5 : 1);
    let pick = this.rng() * options.reduce((sum, o) => sum + weight(o), 0);
    for (const option of options) {
      pick -= weight(option);
      if (pick <= 0) return option[0];
    }
    return options[0]?.[0] ?? null;
  }

  spawn(type, point) {
    const def = this.types[type];
    const fall = this.config.fall[def.drop];
    const drop = {
      id: this.nextId++, type, kind: def.drop, x: point.x, z: point.z, y: point.y,
      height: this.config.height, fall, age: 0, landed: false, expire: this.config.expire
    };
    this.drops.push(drop);
    this.cooldowns.set(type, this.time + this.config.typeCooldown);
    this.emit('drop', drop);
    return drop;
  }

  // dt = waktu nyata; slow < 1 memperlambat jatuhnya item (slow motion).
  update(dt, { player, damaged = false, slow = 1 }) {
    this.time += dt;
    for (const [type, left] of this.active) {
      if (left - dt <= 0) {
        this.active.delete(type);
        this.emit('powerEnd', { type });
      } else this.active.set(type, left - dt);
    }
    this.timer -= dt;
    if (this.timer <= 0) {
      if (this.drops.length < this.config.maxActive) {
        const type = this.pickType(damaged);
        const point = type && this.findPoint(player);
        if (point) this.spawn(type, point);
        this.timer = point ? this.config.every + (this.rng() - 0.5) * 2 * this.config.jitter : 1;
      } else this.timer = 2;
    }

    const magnet = this.has('magnet') ? this.types.magnet : null;
    for (const drop of this.drops) {
      drop.age += dt;
      if (!drop.landed) {
        const t = Math.min(1, drop.height === 0 ? 1 : (drop.fallTime = (drop.fallTime ?? 0) + dt * slow) / drop.fall);
        // Energi jatuh makin cepat; pod mengerem di akhir; parasut dan peti turun rata.
        const curve = drop.kind === 'energy' ? t * t : drop.kind === 'pod' ? 1 - (1 - t) ** 2 : t;
        drop.height = this.config.height * (1 - curve);
        if (t >= 1) {
          drop.height = 0;
          drop.landed = true;
          this.emit('landed', drop);
        }
      }
      if (magnet) this.attract(drop, player, magnet, dt);
      const near = Math.hypot(drop.x - player.x, drop.z - player.z) < this.config.pickupRadius
        && Math.abs(drop.y - player.y) < 3.5;
      if (near && drop.height < 2.5) this.collect(drop);
      else if (drop.age > drop.expire && !this.authority) {
        drop.gone = true;
        this.emit('expired', drop);
      }
    }
    this.drops = this.drops.filter((d) => !d.gone);
  }

  attract(drop, player, magnet, dt) {
    const dx = player.x - drop.x;
    const dz = player.z - drop.z;
    const distance = Math.hypot(dx, dz);
    if (distance > magnet.radius || distance < 0.5) return;
    const step = Math.min(distance, magnet.pull * dt);
    drop.x += (dx / distance) * step;
    drop.z += (dz / distance) * step;
    drop.y += (player.y - drop.y) * Math.min(1, dt * 3);
    // Item yang tertarik ikut turun lebih cepat.
    if (drop.height > 0) drop.fallTime = Math.max(drop.fallTime ?? 0, drop.fall * (1 - distance / magnet.radius));
  }

  collect(drop) {
    // Online: server yang memutuskan siapa yang mendapat item.
    if (this.authority) {
      if (drop.requested > this.time) return;
      drop.requested = this.time + 1;
      this.authority(drop);
      return;
    }
    this.take(drop);
  }

  take(drop) {
    drop.gone = true;
    this.collected++;
    this.emit('pickup', drop);
    this.activate(drop.type);
    this.drops = this.drops.filter((d) => d !== drop);
  }
}
