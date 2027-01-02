// Satu ronde Extreme Pursuit: merangkai pengejar, lalu lintas, item, skor, kerusakan, dan akhir ronde.
// Murni JavaScript sehingga bisa disimulasikan di Node.
import { AI, BUST, POWERUPS, RANKS, SCORE } from './config.js';
import { ScoreSystem } from './ScoreSystem.js';
import { DamageModel } from './DamageModel.js';
import { ThreatSystem } from './ThreatSystem.js';
import { PursuitDirector } from './PursuitDirector.js';
import { PowerUpSystem } from './PowerUps.js';
import { Traffic } from './Traffic.js';
import { collideCars } from '../vehicle/collideCars.js';
import { NO_MODS } from '../vehicle/CarPhysics.js';

const CAR_OFFSETS = [1.35, 0, -1.35];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Jarak bebas antar badan kendaraan (negatif = bersentuhan).
export function clearance(a, b) {
  let best = Infinity;
  for (const oa of a.offsets ?? CAR_OFFSETS) {
    for (const ob of b.offsets ?? CAR_OFFSETS) {
      const dx = a.x + Math.sin(a.yaw) * oa - (b.x + Math.sin(b.yaw) * ob);
      const dz = a.z + Math.cos(a.yaw) * oa - (b.z + Math.cos(b.yaw) * ob);
      best = Math.min(best, Math.hypot(dx, dz) - 2);
    }
  }
  return best;
}

// Jarak dari badan mobil ke rintangan diam (lingkaran atau kotak miring).
export function obstacleGap(car, item) {
  let best = Infinity;
  const sin = Math.sin(car.yaw);
  const cos = Math.cos(car.yaw);
  for (const offset of CAR_OFFSETS) {
    const dx = car.x + sin * offset - item.x;
    const dz = car.z + cos * offset - item.z;
    let distance;
    if (item.circle) distance = Math.hypot(dx, dz) - item.r;
    else {
      const a = dx * item.ux + dz * item.uz;
      const b = -dx * item.uz + dz * item.ux;
      distance = Math.hypot(a - clamp(a, -item.hw, item.hw), b - clamp(b, -item.hd, item.hd));
    }
    best = Math.min(best, distance - 1);
  }
  return best;
}

export const rankFor = (score) => RANKS.find(([min]) => score >= min)[1];

export class PursuitSession {
  // remote: ronde online. Tingkat ancaman dan item ditentukan server.
  constructor({ world, graph, player, quality = 'medium', rng = Math.random, emit = () => {}, remote = false }) {
    this.world = world;
    this.graph = graph;
    this.player = player; // CarPhysics mobil pemain
    this.rng = rng;
    this.emit = emit;
    this.score = new ScoreSystem(SCORE, (event, payload) => emit(event, payload));
    this.damage = new DamageModel();
    this.threat = new ThreatSystem();
    this.director = new PursuitDirector({ world, graph, rng });
    this.powerups = new PowerUpSystem({ world, graph, rng, emit: (event, payload) => this.onPowerEvent(event, payload) });
    this.traffic = new Traffic({ graph, world, rng, quality });
    this.remote = remote;
    if (remote) this.powerups.timer = Infinity;
    this.bumped = null;
    this.time = 0;
    this.over = null;
    this.result = null;
    this.bust = 0;
    this.radar = null;
    this.radarTimer = 0;
    this.near = new Map();
    this.staticTimer = 0;
    this.lastStatic = -10;
    this.frameImpact = 0;
    this.traffic.fill(player);
  }

  onPowerEvent(event, payload) {
    if (event === 'powerup' && payload.type === 'repair') this.damage.repair(POWERUPS.repair.amount);
    this.emit(event, payload);
  }

  // Benturan pada mobil pemain (dinding, kendaraan, pendaratan keras).
  playerImpact(impact, contact, at = this.player) {
    if (impact <= 1) return;
    if (impact > 4) this.emit('sparks', { x: at.x, y: at.y, z: at.z, strength: impact });
    if (this.powerups.has('shield')) {
      if (impact > 5) this.emit('shieldHit', { strength: impact });
      return;
    }
    this.frameImpact = Math.max(this.frameImpact, impact);
    const amount = this.damage.hit(impact, { contact });
    if (amount > 0) this.emit('damage', { amount, durability: this.damage.durability });
  }

  // Tabrakan dengan mobil pemain lain, diproses pada langkah berikutnya.
  bump(impact, at) {
    if (impact > (this.bumped?.impact ?? 0)) this.bumped = { impact, at };
  }

  raiseLevel(level) {
    this.director.setLevel(level);
    this.emit('level', level);
  }

  // Tingkat ancaman kiriman server.
  setLevel(number) {
    if (number === this.threat.level) return;
    this.raiseLevel(this.threat.force(number));
  }

  // Item yang dijatuhkan server.
  addDrop({ id, type, x, y, z, age = 0 }) {
    if (!POWERUPS[type] || this.powerups.drops.some((d) => d.id === id)) return;
    const drop = this.powerups.spawn(type, { x, y, z });
    drop.id = id;
    drop.age = age;
    drop.fallTime = age;
  }

  removeDrop(id) {
    this.powerups.drops = this.powerups.drops.filter((d) => d.id !== id);
  }

  // Samakan daftar item setelah tersambung kembali.
  syncDrops(list) {
    const ids = new Set(list.map((d) => d.id));
    this.powerups.drops = this.powerups.drops.filter((d) => ids.has(d.id));
    for (const drop of list) this.addDrop(drop);
  }

  onPulseHit() {
    if (this.powerups.has('shield')) {
      this.emit('shieldHit', { strength: 10 });
      return;
    }
    const amount = this.damage.damage(AI.pulse.damage);
    this.player.vx *= AI.pulse.slow;
    this.player.vz *= AI.pulse.slow;
    this.emit('damage', { amount, durability: this.damage.durability });
  }

  // Mobil dikembalikan ke jalan (tombol reset atau tercebur).
  onReset(penalty = 5) {
    this.damage.damage(penalty);
    this.score.drift = null;
    this.score.breakCombo();
    this.near.clear();
  }

  update(dt) {
    if (this.over) return;
    const player = this.player;
    this.time += dt;
    this.frameImpact = 0;
    this.damage.update(dt);
    const slow = this.powerups.has('slowmo') ? POWERUPS.slowmo.factor : 1;
    if (player.impact > 0) this.playerImpact(player.impact, false);
    if (this.bumped) {
      this.playerImpact(this.bumped.impact, true, this.bumped.at);
      this.bumped = null;
    }

    const units = this.director.units;
    const unitBodies = units.map((u) => u.physics);
    this.traffic.update(dt * slow, { player, vehicles: unitBodies });
    this.director.update(dt * slow, {
      player,
      vehicles: [...this.traffic.vehicles, ...unitBodies],
      emit: this.emit,
      onPulseHit: () => this.onPulseHit()
    });
    this.applyFreeze();
    this.collide();
    this.checkNearMiss(dt);

    this.score.bonus = this.powerups.has('double') ? 2 : 1;
    this.score.update(dt, {
      yaw: player.yaw, vx: player.vx, vz: player.vz, airborne: player.airborne,
      landed: player.landed, impact: this.frameImpact, ground: this.director.groundDistances()
    });

    const stats = this.score.stats;
    const progress = { time: this.time, score: this.score.total, escapes: stats.escapes, nearMisses: stats.nearMisses };
    if (this.remote) this.threat.track(dt, progress);
    else {
      const level = this.threat.update(dt, progress);
      if (level) this.raiseLevel(level);
    }

    this.powerups.update(dt, { player, damaged: this.damage.durability < 70, slow });
    this.updateBust(dt);
    if (this.over) return;
    this.updateRadar(dt);
    this.applyMods();
    if (this.damage.wrecked) this.end('wrecked');
  }

  applyMods() {
    const damage = this.damage.mods();
    const power = this.powerups.mods();
    this.player.mods = {
      top: Math.min(1.65, damage.top * power.top),
      accel: Math.min(1.9, damage.accel * power.accel),
      grip: damage.grip,
      thrust: power.thrust,
      drift: 0.3 // rem + belok = drift panjang khusus mode ini
    };
  }

  applyFreeze() {
    const left = this.powerups.remaining('freeze');
    if (!left) return;
    const { radius } = POWERUPS.freeze;
    for (const unit of this.director.units) if (unit.distance < radius) unit.frozen = Math.max(unit.frozen, left);
    for (const saucer of this.director.saucers) if (saucer.distance < radius) saucer.frozen = Math.max(saucer.frozen, left);
  }

  collide() {
    const player = this.player;
    const units = this.director.units;
    for (const unit of units) {
      const body = unit.physics;
      body.fixed = unit.frozen > 0;
      const hit = collideCars(player, body);
      if (hit > 0) {
        unit.onContact(hit);
        this.near.set(unit, { done: true, time: this.time });
        this.playerImpact(hit, true, { x: (player.x + body.x) / 2, y: player.y, z: (player.z + body.z) / 2 });
      }
    }
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        units[i].physics.fixed = false;
        collideCars(units[i].physics, units[j].physics);
      }
    }
    const ghost = this.powerups.has('ghost');
    for (const vehicle of this.traffic.vehicles) {
      if (vehicle.distance > 250) continue;
      if (!ghost) {
        const hit = collideCars(player, vehicle);
        if (hit > 1.5) {
          this.traffic.stun(vehicle);
          this.near.set(vehicle, { done: true, time: this.time });
          this.playerImpact(hit, false, { x: (player.x + vehicle.x) / 2, y: player.y, z: (player.z + vehicle.z) / 2 });
        }
      }
      for (const unit of units) {
        if (collideCars(unit.physics, vehicle) > 3) this.traffic.stun(vehicle);
      }
    }
    for (const unit of units) unit.physics.fixed = false;
  }

  checkNearMiss(dt) {
    const player = this.player;
    const config = SCORE.nearMiss;
    const speed = Math.hypot(player.vx, player.vz);
    const ghost = this.powerups.has('ghost');
    const check = (key, body, points, label) => {
      const gap = clearance(player, body);
      const state = this.near.get(key);
      if (gap <= 0) {
        this.near.set(key, { done: true, time: this.time });
      } else if (!state) {
        const relative = Math.hypot(player.vx - body.vx, player.vz - body.vz);
        if (gap < config.gap && relative > config.minRelativeSpeed && speed > 8) this.near.set(key, { done: false, time: this.time });
      } else if (!state.done && gap > config.gap + 0.8) {
        state.done = true;
        this.score.nearMiss(points, label, key.physics ? 'pursuer' : 'traffic');
        this.emit('nearMiss', { x: body.x, z: body.z, key: label });
      }
    };
    const forget = (key, x, z) => {
      if (Math.hypot(x - player.x, z - player.z) > config.rearm) this.near.delete(key);
    };
    for (const unit of this.director.units) {
      const body = unit.physics;
      if (Math.abs(body.y - player.y) < 2 && Math.hypot(body.x - player.x, body.z - player.z) < 9) {
        check(unit, body, config.pursuerPoints, 'NYARIS PENGEJAR');
      } else forget(unit, body.x, body.z);
    }
    for (const vehicle of this.traffic.vehicles) {
      if (!ghost && Math.abs(vehicle.y - player.y) < 2 && Math.hypot(vehicle.x - player.x, vehicle.z - player.z) < 10) {
        check(vehicle, vehicle, config.points, 'NEAR MISS');
      } else forget(vehicle, vehicle.x, vehicle.z);
    }
    this.checkObstacles(dt, speed);
  }

  // Nyaris menabrak rintangan diam: dihitung setelah berhasil lewat tanpa sentuhan.
  checkObstacles(dt, speed) {
    this.staticTimer -= dt;
    if (this.staticTimer > 0) return;
    this.staticTimer = 0.05;
    const player = this.player;
    const config = SCORE.nearMiss;
    const items = this.world.query(player.x - 4, player.x + 4, player.z - 4, player.z + 4).slice();
    for (const item of items) {
      if (item.rail || player.y > item.y1 - 0.2 || player.y + 1.4 < item.y0) continue;
      const gap = obstacleGap(player, item);
      const state = this.near.get(item);
      if (gap <= 0.05 || this.frameImpact > 0) {
        if (gap < config.staticGap) this.near.set(item, { done: true, time: this.time });
      } else if (!state) {
        if (gap < config.staticGap && speed > config.staticSpeed && !player.airborne) {
          this.near.set(item, { done: false, time: this.time });
        }
      } else if (!state.done && gap > config.staticGap + 0.6) {
        state.done = true;
        if (this.time - this.lastStatic > 1.2) {
          this.lastStatic = this.time;
          this.score.nearMiss(config.staticPoints, 'NYARIS SEKALI', 'static');
        }
      }
    }
    if (this.near.size > 80) {
      for (const [key, state] of this.near) if (this.time - state.time > 12) this.near.delete(key);
    }
  }

  updateBust(dt) {
    const player = this.player;
    const speed = Math.hypot(player.vx, player.vz);
    let close = 0;
    for (const unit of this.director.units) {
      if (!unit.frozen && !unit.retire && unit.distance < BUST.radius && Math.abs(unit.physics.y - player.y) < 3) close++;
    }
    if (close > 0 && speed < BUST.speed && !player.airborne && this.time > 8) {
      this.bust = Math.min(1, this.bust + dt / (close >= 2 ? BUST.pairTime : BUST.time));
    } else {
      this.bust = Math.max(0, this.bust - dt * BUST.drain);
    }
    if (this.bust >= 1) this.end('caught');
  }

  // Titik tujuan dengan pengejar paling sedikit (Escape Radar).
  updateRadar(dt) {
    if (!this.powerups.has('radar')) {
      this.radar = null;
      return;
    }
    this.radarTimer -= dt;
    if (this.radarTimer > 0 && this.radar) return;
    this.radarTimer = 0.6;
    const player = this.player;
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const hit = this.graph.nearest(player.x + Math.sin(angle) * 180, player.z + Math.cos(angle) * 180, null, 80,
        (e) => e.type !== 'path' && e.type !== 'alley');
      if (!hit) continue;
      const point = this.graph.pointAt(hit.edge, hit.s);
      let clear = 260;
      for (const unit of this.director.units) clear = Math.min(clear, Math.hypot(unit.physics.x - point.x, unit.physics.z - point.z));
      for (const saucer of this.director.saucers) clear = Math.min(clear, Math.hypot(saucer.x - point.x, saucer.z - point.z));
      const forward = Math.cos(angle - player.yaw);
      const score = clear + forward * 60;
      if (score > bestScore) {
        bestScore = score;
        best = { x: point.x, z: point.z };
      }
    }
    this.radar = best;
  }

  // Seberapa sengit kejaran saat ini (0..1).
  get intensity() {
    let sum = 0;
    for (const unit of this.director.units) if (!unit.retire) sum += Math.max(0, 1 - unit.distance / 130);
    for (const saucer of this.director.saucers) if (!saucer.retire) sum += Math.max(0, 1 - saucer.distance / 90);
    return Math.min(1, sum / 2.5);
  }

  get pursuerCount() {
    return this.director.active.length;
  }

  surrender() {
    if (!this.over) this.end('surrender');
  }

  end(cause) {
    if (this.over) return;
    this.over = cause;
    this.score.finishDrift();
    const stats = this.score.stats;
    const score = Math.floor(this.score.total);
    this.player.mods = NO_MODS;
    this.result = {
      cause, score, time: this.time, level: this.threat.level, levelName: this.threat.current.name,
      drifts: stats.drifts, bestDrift: stats.bestDrift, driftPoints: stats.driftPoints,
      nearMisses: stats.nearMisses, jumps: stats.jumps, bestCombo: stats.bestCombo, escapes: stats.escapes,
      powerups: this.powerups.collected, topSpeed: Math.round(stats.topSpeed), rank: rankFor(score)
    };
    this.emit('gameover', this.result);
  }
}
