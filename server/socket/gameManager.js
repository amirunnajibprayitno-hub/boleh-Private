// Sesi permainan: grid, hitung mundur, validasi gerak, checkpoint, urutan finish, dan hadiah.
// Semua keputusan balapan diambil di sini; klien hanya mengirim keadaan mobilnya.
import { S, LIMITS, rewardFor } from '../../shared/protocol.js';
import { getMapRules } from '../../shared/maps.js';
import { CARS } from '../../src/vehicle/CarCatalog.js';
import { createTracker, validateState } from '../validation/movementValidation.js';

export class GameManager {
  constructor(io, { timings = {}, broadcastRoom }) {
    this.io = io;
    this.timings = { ...LIMITS, ...timings };
    this.broadcastRoom = broadcastRoom;
    this.nextSessionId = 1;
  }

  participants(room) {
    return [...room.players.values()].filter((p) => p.race);
  }

  createEntry(room, player, slot) {
    const rules = getMapRules(room.mapId);
    const spec = CARS.find((c) => c.id === player.carId) ?? CARS[0];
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
      mapId: room.mapId,
      mode: room.mode,
      status: room.status,
      startAt: session.startAt,
      players: this.participants(room).map((p) => ({
        id: p.id, name: p.name, carId: p.carId, color: p.color, slot: p.race.slot,
        next: p.race.next, finishTime: p.race.finishTime, pose: p.race.tracker.last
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
    const free = room.mode === 'free';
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
    this.checkEnd(room, now);
  }
}
