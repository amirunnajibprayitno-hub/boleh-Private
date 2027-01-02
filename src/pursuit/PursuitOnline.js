// Sisi klien Extreme Pursuit online. Server memegang skor, tingkat ancaman, item, status, dan hasil;
// HP ini mensimulasikan mobil dan pengejarnya sendiri lalu melaporkan aksinya.
import { C, S, PURSUIT_LIMITS, PURSUIT_STATUS } from '../../shared/protocol.js';
import { CAUSES } from './config.js';

const UNIT_INTERVAL = 0.25;
const MAX_UNITS = 6;
const UNIT_RANGE = 220;
const round = (value, digits = 1) => Number(value.toFixed(digits));

export class PursuitOnline {
  constructor(mode, controller) {
    this.mode = mode;
    this.controller = controller;
    this.net = controller.net;
    this.id = controller.you.id;
    const { players } = controller.session;
    this.names = new Map(players.map((p) => [p.id, p.name]));
    this.rows = new Map(players.map((p) => [p.id, { score: 0, time: 0, level: 1, status: 'alive' }]));
    this.result = null; // hasil resmi pemain ini dari server
    this.final = null; // hasil seluruh pertandingan
    this.restored = false; // hasil sudah ada sebelum halaman dimuat ulang
    this.rewarded = false;
    this.unitTimer = 0;
    this.unitCount = 0;
    this.idle = 0;
    this.lastCall = false;
  }

  attach(session) {
    session.score.report = (action) => this.net.request(C.pursuitEvent, action, 4000);
    // Server yang memutuskan siapa mendapat item; jawabannya datang lewat pursuitDropGone.
    session.powerups.authority = (drop) => this.net.request(C.pursuitPickup, { dropId: drop.id }, 4000);
  }

  get active() {
    return this.mode.online === this;
  }

  handle(event, data) {
    const { session, view } = this.mode;
    if (!this.active) return;
    if (event === S.pursuitState) this.onState(data);
    else if (event === S.pursuitLevel) {
      if (!session.over) session.setLevel(data.level);
    } else if (event === S.pursuitDrop) {
      if (!session.over) session.addDrop(data);
    } else if (event === S.pursuitDropGone) this.onDropGone(data);
    else if (event === S.pursuitUnits) view.setRemoteUnits(data.id, data.units);
    else if (event === S.pursuitOver) this.onOver(data);
    else if (event === S.pursuitFinished) this.onFinished(data);
  }

  setRow([id, score, time, level, status]) {
    this.rows.set(id, { score, time, level, status: PURSUIT_STATUS[status] ?? 'alive' });
  }

  onState({ time, players }) {
    for (const row of players) this.setRow(row);
    const mine = this.rows.get(this.id);
    if (mine) this.mode.hud.setOfficial(mine.score);
    const left = PURSUIT_LIMITS.seconds - time;
    if (left <= 30 && left > 0 && !this.lastCall && !this.mode.session.over) {
      this.lastCall = true;
      this.mode.hud.banner('PERTANDINGAN SEGERA BERAKHIR', `${left} DETIK LAGI`, '#ffb020');
    }
    this.refresh();
  }

  onDropGone({ id, by }) {
    const { session } = this.mode;
    const drop = session.powerups.drops.find((d) => d.id === id);
    if (drop && by === this.id && !session.over) session.powerups.take(drop);
    else session.removeDrop(id);
  }

  // Hasil resmi satu pemain.
  onOver(result) {
    const row = this.rows.get(result.id);
    if (row) Object.assign(row, { score: result.score, time: Math.floor(result.time), level: result.level, status: result.cause });
    this.mode.view.setRemoteUnits(result.id, []);
    if (result.id !== this.id) {
      this.controller.feed.add(`${result.name}: ${CAUSES[result.cause] ?? 'selesai'}`);
    } else {
      this.result = result;
      // Server mengakhiri ronde (batas waktu, diam terlalu lama, atau host).
      if (!this.mode.session.over) this.mode.session.end(result.cause);
    }
    this.refresh();
  }

  onFinished({ sessionId, results, leaderboard }) {
    if (sessionId !== this.controller.session?.sessionId) return;
    this.final = { results, leaderboard };
    const mine = results.find((r) => r.id === this.id);
    if (mine) this.result ??= mine;
    if (!this.mode.session.over) this.mode.session.end(mine?.cause ?? 'ended');
    this.refresh();
  }

  // Melapor ronde selesai lalu menunggu hasil resmi.
  async report(local) {
    if (this.result) return this.result;
    const reply = await this.net.request(C.pursuitEnd, { cause: local.cause }, 4000);
    if (reply.ok) this.result ??= reply.result;
    return this.result;
  }

  // Setelah tersambung kembali: samakan keadaan dengan server.
  restore(data) {
    if (!data) return;
    const { session } = this.mode;
    for (const row of data.players) this.setRow(row);
    const mine = this.rows.get(this.id);
    if (mine && !session.over) {
      session.time = Math.max(session.time, mine.time);
      session.setLevel(mine.level);
      this.mode.hud.setOfficial(mine.score);
    }
    session.syncDrops(data.drops);
    const known = this.controller.session.players.find((p) => p.id === this.id)?.result;
    if (known) {
      this.result = known;
      this.restored = true;
      if (!session.over) session.end(known.cause);
    } else if (session.over && !this.result) {
      // Laporan selesai sempat gagal terkirim saat koneksi putus.
      this.report(session.result).then((result) => {
        if (result && this.active) this.mode.showConfirmed();
      });
    }
    this.refresh();
  }

  standings() {
    const connected = new Map(this.controller.room?.players.map((p) => [p.id, p.connected]));
    return [...this.rows]
      .map(([id, row]) => ({
        id, score: row.score, level: row.level, status: row.status, name: this.names.get(id) ?? 'Pemain', you: id === this.id,
        offline: row.status === 'alive' && connected.get(id) === false
      }))
      .sort((a, b) => b.score - a.score || b.time - a.time)
      .map((row, i) => ({ ...row, position: i + 1 }));
  }

  // Isi papan pertandingan di layar hasil.
  view() {
    if (!this.final) return { done: false, rows: this.standings() };
    return {
      done: true,
      rows: this.final.results.map((r) => ({
        position: r.position, name: r.name, score: r.score, status: r.cause, you: r.id === this.id
      }))
    };
  }

  async leaderboard() {
    if (this.final) return this.final.leaderboard;
    const reply = await this.net.request(C.leaderboard, {}, 4000);
    return reply.ok ? reply.entries : null;
  }

  // Pemain yang sudah gugur tidak lagi menghalangi.
  isOut(id) {
    const row = this.rows.get(id);
    return !!row && row.status !== 'alive';
  }

  refresh() {
    this.mode.hud.setLive(this.standings(), this.net.status, this.net.ping);
    if (this.mode.results.visible) this.mode.results.setMatch(this.view());
  }

  // Dipanggil tiap langkah fisika.
  update(dt) {
    this.unitTimer += dt;
    if (this.unitTimer < UNIT_INTERVAL) return;
    const elapsed = this.unitTimer;
    this.unitTimer = 0;
    const { session } = this.mode;
    this.sendUnits(session);
    this.warnIdle(session, elapsed);
  }

  // Pengejar terdekat dikirim agar pemain lain bisa melihatnya.
  sendUnits(session) {
    const units = session.over ? [] : [...session.director.units, ...session.director.saucers]
      .filter((u) => !u.retire && u.distance < UNIT_RANGE)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_UNITS)
      .map((u) => {
        const p = u.physics ?? u;
        return [u.type, round(p.x), round(p.y), round(p.z), round(p.yaw ?? 0, 2)];
      });
    if (units.length || this.unitCount) this.net.post(C.pursuitUnits, units);
    this.unitCount = units.length;
  }

  warnIdle(session, elapsed) {
    const p = session.player;
    const still = !session.over && session.time > 8 && Math.hypot(p.vx, p.vz) < 2;
    const before = this.idle;
    this.idle = still ? this.idle + elapsed : 0;
    if (this.idle >= PURSUIT_LIMITS.idle - 12 && Math.floor(this.idle / 3) !== Math.floor(before / 3)) {
      this.mode.hud.popup('TERUS BERGERAK!', 0, 1, 'warn');
    }
  }
}
