// Pertandingan Extreme Pursuit di server: waktu bertahan, skor, tingkat ancaman, item, status, dan hasil.
// Fisika mobil dan pengejar disimulasikan di HP masing-masing; server memegang angka dan memeriksa
// kewajaran setiap laporan. Tidak bergantung pada Socket.IO agar mudah diuji.
import { ScoreSystem } from '../../src/pursuit/ScoreSystem.js';
import { ThreatSystem } from '../../src/pursuit/ThreatSystem.js';
import { PowerUpSystem } from '../../src/pursuit/PowerUps.js';
import { SCORE, POWERUPS, DROPS, UNITS } from '../../src/pursuit/config.js';
import { rankFor } from '../../src/pursuit/PursuitSession.js';
import { buildNetwork, RoadGraph } from '../../src/world/mega/roads.js';
import { generateLayout } from '../../src/world/mega/layout.js';
import { MegaWorld } from '../../src/world/mega/MegaWorld.js';
import { PURSUIT_LIMITS, PURSUIT_STATUS } from '../../shared/protocol.js';

let shared = null;
// Dunia 8 km dibangun sekali saat pertandingan pertama, lalu dipakai bersama semua room.
export function megaWorld() {
  if (!shared) {
    const graph = new RoadGraph(buildNetwork());
    shared = { graph, world: new MegaWorld(graph, generateLayout(graph)) };
  }
  return shared;
}

export const RULES = {
  limit: PURSUIT_LIMITS.seconds, // batas satu pertandingan (detik)
  idle: PURSUIT_LIMITS.idle, // hampir diam selama ini = dianggap tertangkap
  idleGrace: 8, // awal ronde belum dihitung diam
  idleSpeed: 2,
  firstDrop: DROPS.first,
  // Jeda minimum antar laporan aksi sejenis (detik).
  interval: { drift: 0.8, nearMiss: 0.15, jump: 1, escape: 8, surround: 6, highSpeed: 4, crash: 0.5 },
  driftPerSecond: SCORE.drift.perSecond * 2.5 * SCORE.drift.riskBonus * 2,
  maxActionPointsPerMinute: 60000,
  pickupSlack: 7, // toleransi jarak karena posisi di server tertinggal (meter)
  maxDrops: 8
};

const CAUSES = new Set(['wrecked', 'caught', 'surrender']);
const finite = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;

class Competitor {
  constructor(id, name) {
    this.id = id;
    this.name = name;
    this.status = 'alive';
    this.time = 0;
    this.score = new ScoreSystem(SCORE);
    this.threat = new ThreatSystem();
    this.powers = new Map(); // jenis -> sisa detik
    this.last = new Map(); // jenis aksi -> waktu laporan terakhir
    this.position = null;
    this.speed = 0;
    this.topRecent = []; // [waktu, laju] beberapa detik terakhir
    this.idle = 0;
    this.collected = 0;
    this.budget = []; // [waktu, poin] untuk batas poin per menit
    this.result = null;
  }

  // Laju tertinggi dalam `seconds` detik terakhir.
  recentSpeed(seconds) {
    return this.topRecent.reduce((max, [at, v]) => (this.time - at <= seconds && v > max ? v : max), 0);
  }
}

export class PursuitMatch {
  constructor({ rng = Math.random, rules = {} } = {}) {
    const { graph, world } = megaWorld();
    this.rules = { ...RULES, ...rules };
    this.rng = rng;
    this.players = new Map();
    this.time = 0;
    this.items = new PowerUpSystem({ world, graph, rng });
    this.dropTimer = this.rules.firstDrop;
    this.events = []; // [nama, data, idPemain|null] untuk disiarkan
  }

  add(id, name) {
    this.players.set(id, new Competitor(id, name));
  }

  has(id) {
    return this.players.has(id);
  }

  alive() {
    return [...this.players.values()].filter((p) => p.status === 'alive');
  }

  get done() {
    return this.alive().length === 0;
  }

  push(name, data, to = null) {
    this.events.push([name, data, to]);
  }

  drain() {
    return this.events.splice(0);
  }

  // states: Map id -> { x, y, z, v, connected } dari validasi gerak.
  tick(dt, states) {
    this.time += dt;
    for (const player of this.players.values()) {
      if (player.status !== 'alive') continue;
      const state = states.get(player.id);
      if (!state?.connected) continue; // terputus: waktu dan skor berhenti sampai tersambung lagi
      player.time += dt;
      if (state.position) player.position = state.position;
      player.speed = Math.abs(player.position?.v ?? 0);
      player.topRecent.push([player.time, player.speed]);
      while (player.topRecent.length && player.time - player.topRecent[0][0] > 12) player.topRecent.shift();
      for (const [type, left] of player.powers) {
        if (left <= dt) player.powers.delete(type);
        else player.powers.set(type, left - dt);
      }
      player.score.bonus = player.powers.has('double') ? 2 : 1;
      player.score.passive(dt);
      const stats = player.score.stats;
      const level = player.threat.update(dt, {
        time: player.time, score: player.score.total, escapes: stats.escapes, nearMisses: stats.nearMisses
      });
      if (level) this.push('level', { level: level.level }, player.id);
      player.idle = player.speed < this.rules.idleSpeed && player.time > this.rules.idleGrace ? player.idle + dt : 0;
      if (player.idle >= this.rules.idle) this.finish(player, 'caught');
      else if (this.time >= this.rules.limit) this.finish(player, 'timeup');
    }
    this.tickDrops(dt);
  }

  tickDrops(dt) {
    const items = this.items;
    items.time += dt;
    for (const drop of items.drops) {
      drop.age += dt;
      if (drop.age > drop.expire) {
        drop.gone = true;
        this.push('dropGone', { id: drop.id, by: null });
      }
    }
    items.drops = items.drops.filter((d) => !d.gone);
    this.dropTimer -= dt;
    if (this.dropTimer > 0) return;
    const alive = this.alive().filter((p) => p.position);
    const limit = Math.min(this.rules.maxDrops, DROPS.maxActive + Math.floor(alive.length / 2));
    if (!alive.length || items.drops.length >= limit) {
      this.dropTimer = 2;
      return;
    }
    const target = alive[Math.floor(this.rng() * alive.length)];
    const type = items.pickType(false);
    const { x, y, z, yaw } = target.position;
    const point = type && items.findPoint({ x, y, z, yaw });
    if (!point) {
      this.dropTimer = 1;
      return;
    }
    const drop = items.spawn(type, point);
    this.push('drop', this.describeDrop(drop));
    const every = DROPS.every / (1 + (alive.length - 1) * 0.35);
    this.dropTimer = every + (this.rng() - 0.5) * DROPS.jitter;
  }

  describeDrop(drop) {
    return { id: drop.id, type: drop.type, x: +drop.x.toFixed(1), y: +drop.y.toFixed(2), z: +drop.z.toFixed(1), age: +drop.age.toFixed(2) };
  }

  // Pengambilan item: hanya satu pemain yang bisa mendapatkannya.
  pickup(id, dropId) {
    const player = this.players.get(id);
    if (!player || player.status !== 'alive' || !player.position) return { ok: false, reason: 'status' };
    const drop = this.items.drops.find((d) => d.id === dropId);
    if (!drop) return { ok: false, reason: 'gone' };
    if (drop.age < drop.fall - 1) return { ok: false, reason: 'falling' };
    const magnet = player.powers.has('magnet') ? POWERUPS.magnet.radius : 0;
    const reach = Math.max(DROPS.pickupRadius, magnet) + this.rules.pickupSlack + player.speed * 0.4;
    const { x, y, z } = player.position;
    if (Math.hypot(drop.x - x, drop.z - z) > reach || Math.abs(drop.y - y) > (magnet ? 30 : 7)) return { ok: false, reason: 'far' };
    this.items.drops = this.items.drops.filter((d) => d !== drop);
    const def = POWERUPS[drop.type];
    if (def.duration > 0) player.powers.set(drop.type, def.duration);
    player.collected++;
    this.push('dropGone', { id: drop.id, by: id });
    return { ok: true, type: drop.type };
  }

  // Aksi berpoin dari klien. Nilai dihitung ulang di sini dengan batas kewajaran.
  action(id, data) {
    const player = this.players.get(id);
    if (!player || player.status !== 'alive' || !data || typeof data.type !== 'string') return { ok: false, reason: 'status' };
    const { type } = data;
    const interval = this.rules.interval[type];
    if (interval === undefined || !Object.hasOwn(this.rules.interval, type)) return { ok: false, reason: 'type' };
    const since = player.time - (player.last.get(type) ?? -Infinity);
    if (since < interval) return { ok: false, reason: 'rate' };
    const score = player.score;
    if (type === 'crash') {
      player.last.set(type, player.time);
      score.breakCombo();
      return { ok: true, gained: 0 };
    }

    let points = 0;
    let label = '';
    const speed = player.recentSpeed(6);
    if (type === 'drift') {
      const { seconds } = data;
      if (!finite(data.points, 0, 1e5) || !finite(seconds, SCORE.drift.minTime, 30)) return { ok: false, reason: 'format' };
      if (seconds > since + 1 || speed < SCORE.drift.minSpeed * 0.7) return { ok: false, reason: 'implausible' };
      points = Math.min(data.points, this.rules.driftPerSecond * seconds);
      label = 'DRIFT';
    } else if (type === 'nearMiss') {
      const config = SCORE.nearMiss;
      if (speed < 7) return { ok: false, reason: 'implausible' };
      points = data.kind === 'pursuer' ? config.pursuerPoints : data.kind === 'static' ? config.staticPoints : config.points;
      label = 'NEAR MISS';
    } else if (type === 'jump') {
      const config = SCORE.jump;
      const { airtime, distance, takeoffSpeed } = data;
      if (!finite(airtime, config.minAirtime, 5) || !finite(distance, 0, 250) || !finite(takeoffSpeed, 0, 130)) {
        return { ok: false, reason: 'format' };
      }
      if (distance > (speed + 25) * airtime) return { ok: false, reason: 'implausible' };
      points = distance * config.perMeter + airtime * config.perSecond + takeoffSpeed * config.perSpeed;
      points = data.clean ? points + config.cleanBonus : points * 0.6;
      label = 'JUMP';
    } else if (type === 'highSpeed') {
      const config = SCORE.highSpeed;
      if (!finite(data.points, 0, 1e4)) return { ok: false, reason: 'format' };
      if (speed * 3.6 < config.minKmh * 0.85) return { ok: false, reason: 'implausible' };
      points = Math.min(data.points, config.perSecond * (config.actionEvery + 1), config.perSecond * (since + 1));
      label = 'HIGH SPEED';
    } else {
      points = type === 'surround' ? SCORE.escape.surroundPoints : SCORE.escape.points;
      label = 'ESCAPE';
      score.stats.escapes++;
    }

    // Batas total poin aksi per menit untuk menahan laporan palsu beruntun.
    player.budget = player.budget.filter(([at]) => player.time - at < 60);
    const used = player.budget.reduce((sum, [, p]) => sum + p, 0);
    if (used >= this.rules.maxActionPointsPerMinute) return { ok: false, reason: 'limit' };

    player.last.set(type, player.time);
    score.bonus = player.powers.has('double') ? 2 : 1;
    if (type === 'nearMiss') score.stats.nearMisses++;
    if (type === 'jump') score.stats.jumps++;
    const gained = score.action(points, label);
    if (type === 'drift') {
      score.stats.drifts++;
      score.stats.driftPoints += gained;
      score.stats.bestDrift = Math.max(score.stats.bestDrift, gained);
    }
    player.budget.push([player.time, gained]);
    return { ok: true, gained, multiplier: score.multiplier };
  }

  // Klien melapor rondenya selesai.
  end(id, cause) {
    const player = this.players.get(id);
    if (!player || player.status !== 'alive' || !CAUSES.has(cause)) return null;
    return this.finish(player, cause);
  }

  // Host menghentikan ronde: yang masih bertahan tetap mendapat hasilnya.
  stop() {
    for (const player of this.alive()) this.finish(player, 'ended');
  }

  // Pemain keluar dari room: hasilnya dibekukan.
  remove(id) {
    const player = this.players.get(id);
    if (player?.status === 'alive') this.finish(player, 'left');
  }

  finish(player, cause) {
    player.status = cause;
    const stats = player.score.stats;
    const score = Math.floor(player.score.total);
    player.result = {
      id: player.id, name: player.name, cause, score, time: +player.time.toFixed(1),
      level: player.threat.level, levelName: player.threat.current.name,
      drifts: stats.drifts, bestDrift: stats.bestDrift, driftPoints: stats.driftPoints,
      nearMisses: stats.nearMisses, jumps: stats.jumps, bestCombo: stats.bestCombo, escapes: stats.escapes,
      powerups: player.collected, rank: rankFor(score)
    };
    this.push('over', player.result);
    return player.result;
  }

  // [id, skor, waktu, tingkat, kode status, multiplier]
  snapshot() {
    return [...this.players.values()].map((p) => [
      p.id, Math.floor(p.score.total), Math.floor(p.time), p.threat.level, PURSUIT_STATUS.indexOf(p.status), p.score.multiplier
    ]);
  }

  // Peringkat akhir menurut skor, lalu lama bertahan.
  ranking() {
    return [...this.players.values()]
      .map((p) => p.result)
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || b.time - a.time)
      .map((r, i) => ({ ...r, position: i + 1 }));
  }

  // Keadaan untuk pemain yang tersambung kembali.
  describe() {
    return { time: +this.time.toFixed(1), drops: this.items.drops.map((d) => this.describeDrop(d)), players: this.snapshot() };
  }

  powersOf(id) {
    return [...(this.players.get(id)?.powers ?? [])];
  }

  resultOf(id) {
    return this.players.get(id)?.result ?? null;
  }
}

// Data pengejar yang diteruskan ke pemain lain: [jenis, x, y, z, yaw] maksimal 6 unit.
export function sanitizeUnits(list, bound) {
  if (!Array.isArray(list) || list.length > 6) return null;
  const types = Object.keys(UNITS);
  const out = [];
  for (const unit of list) {
    if (!Array.isArray(unit) || unit.length !== 5) return null;
    const [type, x, y, z, yaw] = unit;
    if (!types.includes(type) || !finite(x, -bound, bound) || !finite(z, -bound, bound) || !finite(y, -20, 200) || !finite(yaw, -1e4, 1e4)) return null;
    out.push([type, x, y, z, yaw]);
  }
  return out;
}
