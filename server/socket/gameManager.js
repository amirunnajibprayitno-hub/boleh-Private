// Sesi permainan: grid, hitung mundur, validasi gerak, checkpoint, urutan finish, dan hadiah.
// Semua keputusan balapan diambil di sini; klien hanya mengirim keadaan mobilnya.
import { S, LIMITS, rewardFor } from '../../shared/protocol.js';
import { getMapRules } from '../../shared/maps.js';
import { CARS } from '../../src/vehicle/CarCatalog.js';
import { createTracker, validateState } from '../validation/movementValidation.js';
import { PursuitMatch, sanitizeUnits } from '../pursuit/match.js';

// Power-up Double Speed membolehkan laju jauh di atas laju normal mobil.
const PURSUIT_SPEED_ALLOWANCE = 1.7;
const STATE_INTERVAL_MS = 250;
const mapIdFor = (room) => (room.mode === 'pursuit' ? 'mega' : room.mapId);

export class GameManager {
  constructor(io, { timings = {}, broadcastRoom, leaderboard, pursuitRules = {} }) {
    this.io = io;
    this.leaderboard = leaderboard;
    this.pursuitRules = pursuitRules;
    this.timings = { ...LIMITS, ...timings };
    this.broadcastRoom = broadcastRoom;
    this.nextSessionId = 1;
  }

  participants(room) {
    return [...room.players.values()].filter((p) => p.race);
  }

  createEntry(room, player, slot) {
    const rules = getMapRules(mapIdFor(room));
    const car = CARS.find((c) => c.id === player.carId) ?? CARS[0];
    const spec = room.mode === 'pursuit' ? { ...car, topSpeed: car.topSpeed * PURSUIT_SPEED_ALLOWANCE } : car;
    const pose = room.mode === 'race' ? rules.grid[slot] : rules.grid[slot % rules.grid.length];
    player.race = {
      slot,
      next: 0,
      finishTime: null,
      loaded: false,
      tracker: createTracker(spec, rules, pose),
      correctedAt: 0
    };
  }

  describe(room) {
    const { session } = room;
    return {
      sessionId: session.id,
      mapId: mapIdFor(room),
      mode: room.mode,
      status: room.status,
      startAt: session.startAt,
      pursuit: session.match?.describe() ?? null,
      players: this.participants(room).map((p) => ({
        id: p.id, name: p.name, carId: p.carId, color: p.color, slot: p.race.slot,
        next: p.race.next, finishTime: p.race.finishTime, pose: p.race.tracker.last,
        result: session.match?.resultOf(p.id) ?? null
      }))
    };
  }

  start(room, now) {
    room.status = 'loading';
    room.session = {
      id: this.nextSessionId++,
      startAt: null,
      loadDeadline: now + this.timings.loadTimeoutMs,
      finishDeadline: null,
      finishOrder: []
    };
    const players = [...room.players.values()].filter((p) => p.connected);
    room.session.startingPlayers = players.length;
    players.forEach((player, slot) => this.createEntry(room, player, slot));
    if (room.mode === 'pursuit') {
      room.session.match = new PursuitMatch({ rules: this.pursuitRules });
      for (const player of players) room.session.match.add(player.id, player.name);
    }
    this.io.to(room.code).emit(S.gameStarted, this.describe(room));
  }

  // Pemain yang masuk saat FREE RIDE berjalan mendapat slot kosong pertama.
  lateJoin(room, player) {
    const used = new Set(this.participants(room).map((p) => p.race.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    this.createEntry(room, player, slot);
    player.race.loaded = true;
  }

  loaded(room, player, sessionId) {
    if (!player.race || room.session?.id !== sessionId) return false;
    player.race.loaded = true;
    return true;
  }

  beginCountdown(room, now) {
    const free = room.mode !== 'race'; // free ride dan pengejaran langsung jalan
    room.status = free ? 'racing' : 'countdown';
    room.session.startAt = now + (free ? 0 : this.timings.countdownMs);
    this.io.to(room.code).emit(S.raceCountdown, {
      sessionId: room.session.id, startAt: room.session.startAt, serverTime: now
    });
  }

  handleState(room, player, data, now) {
    const race = player.race;
    if (!race || !room.session) return;
    const locked = room.mode === 'race' && (room.status !== 'racing' || now < room.session.startAt);
    const result = validateState(race.tracker, data, now, { locked });
    if (!result.ok) {
      if (result.reason !== 'order' && result.reason !== 'format' && now - race.correctedAt > 500) {
        race.correctedAt = now;
        const { x, z, yaw } = race.tracker.last;
        this.io.to(player.socketId).emit(S.correction, { x, z, yaw, reason: result.reason });
      }
      return;
    }
    if (room.mode !== 'race' || room.status !== 'racing' || race.finishTime !== null || result.reset) return;

    const { checkpoints } = race.tracker.rules;
    const { previous, state } = result;
    if (!checkpoints[race.next].crossedBy(previous.x, previous.z, state.x, state.z)) return;
    race.next++;
    if (race.next === checkpoints.length) this.finish(room, player, state.t, now);
    this.io.to(room.code).emit(S.raceProgress, { id: player.id, next: race.next, finishTime: race.finishTime });
    if (race.finishTime !== null) this.checkEnd(room, now);
  }

  finish(room, player, sampleTime, now) {
    // Kompensasi latensi dibatasi 600 ms.
    const at = Math.max(sampleTime, now - 600);
    player.race.finishTime = Math.round(at - room.session.startAt);
    room.session.finishOrder.push(player.id);
    room.session.finishDeadline ??= now + this.timings.finishGraceMs;
  }

  // ---- Extreme Pursuit ------------------------------------------------------
  match(room) {
    return room.status === 'racing' ? room.session?.match ?? null : null;
  }

  // Siarkan kejadian yang dihasilkan pertandingan.
  flush(room) {
    for (const [name, data, to] of room.session.match.drain()) {
      const target = to ? room.players.get(to)?.socketId : room.code;
      if (!target) continue;
      const event = { level: S.pursuitLevel, drop: S.pursuitDrop, dropGone: S.pursuitDropGone, over: S.pursuitOver }[name];
      this.io.to(target).emit(event, data);
    }
  }

  tickPursuit(room, now) {
    const { session } = room;
    const match = this.match(room);
    if (!match) return;
    const dt = Math.min(0.25, Math.max(0, (now - (session.lastTick ?? now)) / 1000));
    session.lastTick = now;
    const states = new Map(this.participants(room).map((p) => [p.id, { connected: p.connected, position: p.race.tracker.last }]));
    match.tick(dt, states);
    this.flush(room);
    if (match.done) {
      this.endPursuit(room);
    } else if (now - (session.lastState ?? 0) >= STATE_INTERVAL_MS) {
      session.lastState = now;
      // Bukan volatile: dikirim tepat setelah snapshot posisi, jadi paket volatile selalu terbuang.
      this.io.to(room.code).emit(S.pursuitState, { time: Math.floor(match.time), players: match.snapshot() });
    }
  }

  pursuitAction(room, player, data) {
    const match = this.match(room);
    return match ? match.action(player.id, data) : { ok: false, reason: 'status' };
  }

  pursuitPickup(room, player, dropId) {
    const match = this.match(room);
    if (!match || !Number.isInteger(dropId)) return { ok: false, reason: 'status' };
    const result = match.pickup(player.id, dropId);
    this.flush(room);
    return result;
  }

  pursuitEnd(room, player, cause) {
    const match = this.match(room);
    const result = match?.end(player.id, cause) ?? null;
    if (!result) return null;
    this.flush(room);
    if (match.done) setImmediate(() => this.match(room) === match && this.endPursuit(room));
    return result;
  }

  relayUnits(room, player, socket, data) {
    if (!this.match(room)) return;
    const units = sanitizeUnits(data, player.race?.tracker.rules.bound ?? 0);
    if (units) socket.to(room.code).volatile.emit(S.pursuitUnits, { id: player.id, units });
  }

  removeFromMatch(room, playerId) {
    const match = this.match(room);
    if (!match) return;
    match.remove(playerId);
    this.flush(room);
    if (match.done) this.endPursuit(room);
  }

  // Host mengembalikan semua ke lobby saat ronde berjalan: hasil tetap dihitung.
  stopMatch(room) {
    const match = this.match(room);
    if (!match) return false;
    match.stop();
    this.flush(room);
    this.endPursuit(room);
    return true;
  }

  endPursuit(room) {
    const match = room.session.match;
    const sessionId = room.session.id;
    const results = match.ranking().map((r) => ({ ...r, place: this.leaderboard?.add(r) ?? null }));
    this.close(room);
    this.io.to(room.code).emit(S.pursuitFinished, { sessionId, results, leaderboard: this.leaderboard?.top() ?? [] });
    this.broadcastRoom(room);
  }

  checkEnd(room, now) {
    if (room.mode !== 'race' || room.status !== 'racing') return;
    const list = this.participants(room);
    const done = list.length === 0 || list.every((p) => p.race.finishTime !== null);
    const expired = (room.session.finishDeadline !== null && now >= room.session.finishDeadline) ||
      now - room.session.startAt >= this.timings.raceMaxMs;
    if (done || expired) this.endRace(room);
  }

  results(room) {
    const distance = (p) => {
      const cp = p.race.tracker.rules.checkpoints[p.race.next];
      return cp ? Math.hypot(cp.x - p.race.tracker.last.x, cp.z - p.race.tracker.last.z) : 0;
    };
    const rewarded = room.session.startingPlayers >= 2;
    return this.participants(room)
      .sort((a, b) => {
        const ta = a.race.finishTime ?? Infinity;
        const tb = b.race.finishTime ?? Infinity;
        if (ta !== tb) return ta - tb;
        return b.race.next - a.race.next || distance(a) - distance(b);
      })
      .map((p, i) => ({
        id: p.id,
        name: p.name,
        position: i + 1,
        time: p.race.finishTime,
        reward: rewarded && p.race.finishTime !== null ? rewardFor(i + 1) : 0
      }));
  }

  endRace(room) {
    const results = this.results(room);
    const sessionId = room.session.id;
    this.close(room);
    this.io.to(room.code).emit(S.raceFinished, { sessionId, results });
    this.broadcastRoom(room);
  }

  // Kembali ke lobby; semua status READY direset.
  close(room) {
    room.status = 'lobby';
    room.session = null;
    for (const player of room.players.values()) {
      player.race = null;
      player.ready = false;
    }
  }

  // Dipanggil ~18 kali per detik: transisi status dan siaran posisi.
  tick(room, now) {
    if (!room.session) return;
    if (room.status === 'loading') {
      const list = this.participants(room).filter((p) => p.connected);
      if (list.every((p) => p.race.loaded) || now >= room.session.loadDeadline) {
        this.beginCountdown(room, now);
        this.broadcastRoom(room);
      }
      return;
    }
    if (room.status === 'countdown' && now >= room.session.startAt) {
      room.status = 'racing';
      this.broadcastRoom(room);
    }
    const players = this.participants(room).map((p) => {
      const s = p.race.tracker.last;
      return [p.id, +s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2), +s.yaw.toFixed(3), +s.v.toFixed(1), s.f, s.t];
    });
    if (players.length) this.io.to(room.code).volatile.emit(S.playerUpdated, { t: now, players });
    this.tickPursuit(room, now);
    if (room.session) this.checkEnd(room, now);
  }
}
