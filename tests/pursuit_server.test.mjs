// Uji Extreme Pursuit online: aturan pertandingan di server dan alur dua klien Socket.IO sungguhan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createGameServer } from '../server/index.js';
import { PursuitMatch, sanitizeUnits } from '../server/pursuit/match.js';
import { C, S, PROTOCOL_VERSION, PURSUIT_STATUS } from '../shared/protocol.js';
import { getMapRules } from '../shared/maps.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const call = (socket, event, data = {}) => new Promise((resolve) => socket.emit(event, data, resolve));
const profile = (name, extra = {}) => ({ protocol: PROTOCOL_VERSION, name, carId: 'sport-red', color: 0xc8141c, ...extra });
const grid = getMapRules('mega').grid;

// ---- Aturan pertandingan (tanpa jaringan) ----------------------------------
const at = (x, z, v = 0) => ({ x, y: 0, z, yaw: 0, v });

function run(match, seconds, positions, dt = 0.1) {
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    match.tick(dt, new Map(Object.entries(positions).map(([id, position]) => [id, { connected: true, position }])));
  }
}

test('skor bertahan dihitung server 10 per detik; terputus berarti berhenti', () => {
  const match = new PursuitMatch();
  match.add('a', 'A');
  match.add('b', 'B');
  for (let i = 0; i < 100; i++) {
    match.tick(0.1, new Map([['a', { connected: true, position: at(5, -150, 20) }], ['b', { connected: false, position: at(5, -160, 20) }]]));
  }
  const [a, b] = match.snapshot();
  assert.ok(Math.abs(a[1] - 100) <= 1, `skor ${a[1]}`);
  assert.equal(b[1], 0);
  assert.equal(b[2], 0);
});

test('aksi berpoin diperiksa: laju, jeda, format, dan combo dihitung server', () => {
  const match = new PursuitMatch();
  match.add('a', 'A');
  run(match, 2, { a: at(5, -150, 0) });
  assert.equal(match.action('a', { type: 'drift', points: 300, seconds: 2 }).reason, 'implausible', 'drift saat diam ditolak');
  assert.equal(match.action('a', { type: 'nearMiss', kind: 'traffic' }).reason, 'implausible');
  run(match, 2, { a: at(5, -150, 30) });
  const first = match.action('a', { type: 'nearMiss', kind: 'traffic' });
  assert.deepEqual([first.ok, first.gained], [true, 150]);
  assert.equal(match.action('a', { type: 'nearMiss', kind: 'traffic' }).reason, 'rate');
  run(match, 0.3, { a: at(5, -150, 30) });
  const second = match.action('a', { type: 'nearMiss', kind: 'pursuer' });
  assert.deepEqual([second.gained, second.multiplier], [500, 2], 'dua aksi beruntun memberi x2');
  run(match, 2, { a: at(5, -150, 30) });
  const huge = match.action('a', { type: 'drift', points: 99999, seconds: 2 });
  assert.ok(huge.ok && huge.gained < 2 * match.rules.driftPerSecond * 2 + 1, `drift dipangkas: ${huge.gained}`);
  assert.equal(match.action('a', { type: 'jump', airtime: 1, distance: 900, takeoffSpeed: 30, clean: true }).reason, 'format');
  assert.equal(match.action('a', { type: 'jump', airtime: 0.5, distance: 200, takeoffSpeed: 30 }).reason, 'implausible');
  assert.equal(match.action('a', { type: 'highSpeed', points: 200 }).reason, 'implausible', 'belum cukup cepat');
  assert.equal(match.action('a', { type: 'constructor' }).reason, 'type');
  assert.equal(match.action('a', { type: 'drift', points: Number.NaN, seconds: 2 }).reason, 'rate');
  assert.equal(match.action('x', { type: 'escape' }).reason, 'status');
  run(match, 7, { a: at(5, -150, 30) });
  assert.equal(match.players.get('a').score.multiplier, 1, 'combo habis setelah jeda');
});

test('item dijatuhkan server dan hanya bisa diambil satu kali oleh pemain yang dekat', () => {
  let seed = 7;
  const match = new PursuitMatch({ rng: () => ((seed = (seed * 48271) % 2147483647) / 2147483647), rules: { firstDrop: 0.2 } });
  match.add('a', 'A');
  match.add('b', 'B');
  run(match, 0.5, { a: at(5, -150, 10), b: at(5, -160, 10) });
  const [, drop] = match.drain().find(([name]) => name === 'drop');
  assert.ok(Math.hypot(drop.x - 5, drop.z + 155) >= 40, 'tidak jatuh di dekat pemain');
  run(match, 7, { a: at(5, -150, 10), b: at(5, -160, 10) });
  assert.equal(match.pickup('a', drop.id).reason, 'far');
  assert.equal(match.pickup('a', 999).reason, 'gone');
  run(match, 0.2, { a: at(drop.x + 2, drop.z, 10), b: at(drop.x - 2, drop.z, 10) });
  match.drain();
  const won = match.pickup('a', drop.id);
  assert.deepEqual([won.ok, won.type], [true, drop.type]);
  assert.equal(match.pickup('b', drop.id).reason, 'gone', 'tidak bisa diambil dua kali');
  assert.deepEqual(match.drain(), [['dropGone', { id: drop.id, by: 'a' }, null]]);
});

test('tingkat ancaman naik di server, diam lama berarti tertangkap, dan ada batas waktu', () => {
  const match = new PursuitMatch({ rules: { limit: 120 } });
  match.add('a', 'A');
  match.add('b', 'B');
  const levels = [];
  for (let t = 0; t < 1300; t++) {
    match.tick(0.1, new Map([['a', { connected: true, position: at(5, -150, 25) }], ['b', { connected: true, position: at(5, -170, 0) }]]));
    for (const [name, data, to] of match.drain()) if (name === 'level') levels.push([to, data.level, Math.round(match.time)]);
  }
  assert.ok(levels.some(([id, level]) => id === 'a' && level === 2), JSON.stringify(levels));
  assert.ok(levels.find(([id]) => id === 'a')[2] >= 35, 'tidak naik sebelum waktu minimum');
  const ranking = match.ranking();
  assert.deepEqual(ranking.map((r) => [r.name, r.cause]), [['A', 'timeup'], ['B', 'caught']]);
  assert.ok(ranking[1].time > 30 && ranking[1].time < 45, `B tertangkap pada ${ranking[1].time} s`);
  assert.equal(match.done, true);
});

test('data pengejar pemain lain disaring', () => {
  assert.deepEqual(sanitizeUnits([['police', 1, 0, 2, 3]], 3992), [['police', 1, 0, 2, 3]]);
  assert.equal(sanitizeUnits([['tank', 1, 0, 2, 3]], 3992), null);
  assert.equal(sanitizeUnits([['police', 9999, 0, 2, 3]], 3992), null);
  assert.equal(sanitizeUnits(Array(7).fill(['police', 1, 0, 2, 3]), 3992), null);
  assert.equal(sanitizeUnits('x', 3992), null);
});

// ---- Dua klien sungguhan ----------------------------------------------------
async function start() {
  const server = createGameServer({
    timings: { reconnectGraceMs: 600, loadTimeoutMs: 3000 }, pursuitRules: { firstDrop: 0.3 }
  });
  const port = await server.listen(0);
  const url = `http://localhost:${port}`;
  const clients = [];
  const client = async () => {
    const socket = io(url, { transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(socket);
    socket.log = [];
    socket.onAny((event, data) => socket.log.push({ event, data }));
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  };
  const stop = async () => {
    clients.forEach((c) => c.disconnect());
    await server.close();
  };
  return { server, url, client, stop };
}

async function waitFor(socket, event, predicate = () => true, timeout = 6000) {
  const end = Date.now() + timeout;
  for (;;) {
    const found = socket.log.find((e) => e.event === event && predicate(e.data));
    if (found) return found.data;
    if (Date.now() > end) throw new Error(`Tidak menerima ${event}`);
    await sleep(15);
  }
}

// Mengirim posisi mobil terus-menerus: diam di `pose` atau maju menuju tujuan.
function driver(socket, pose) {
  let seq = 0;
  const state = { x: pose.x, y: 0, z: pose.z, yaw: pose.yaw ?? 0, v: 0 };
  let target = null;
  const timer = setInterval(() => {
    if (target) {
      const d = Math.hypot(target.x - state.x, target.z - state.z);
      const step = Math.min(d, 3.5);
      if (d > 0.01) {
        state.x += ((target.x - state.x) / d) * step;
        state.z += ((target.z - state.z) / d) * step;
        state.y = target.y ?? state.y;
      } else target = null;
      state.v = 35;
    }
    socket.emit(C.playerInput, { s: ++seq, t: Date.now(), f: 0, ...state });
  }, 55);
  return {
    state,
    goTo(x, z, y) {
      target = { x, z, y };
    },
    get arrived() {
      return !target;
    },
    stop: () => clearInterval(timer)
  };
}

test('dua pemain: lobby, mulai, skor, item, pengejar lain, hasil, dan leaderboard', async (t) => {
  const env = await start();
  const drivers = [];
  t.after(async () => {
    drivers.forEach((d) => d.stop());
    await env.stop();
  });
  const host = await env.client();
  const guest = await env.client();
  const created = await call(host, C.createRoom, profile('Andi', { mode: 'pursuit' }));
  assert.ok(created.ok, created.message);
  assert.equal(created.room.mode, 'pursuit');
  const joined = await call(guest, C.joinRoom, profile('Budi', { code: created.room.code }));
  await call(guest, C.setReady, { ready: true });
  assert.ok((await call(host, C.startRace)).ok);
  const session = await waitFor(guest, S.gameStarted);
  assert.equal(session.mapId, 'mega');
  assert.equal(session.mode, 'pursuit');
  assert.equal(session.players.length, 2);
  await call(host, C.loaded, { sessionId: session.sessionId });
  await call(guest, C.loaded, { sessionId: session.sessionId });
  await waitFor(host, S.raceCountdown);

  const a = driver(host, { x: grid[0].x, z: grid[0].z });
  const b = driver(guest, { x: grid[1].x, z: grid[1].z });
  drivers.push(a, b);
  const state = await waitFor(host, S.pursuitState, (d) => d.players.every((p) => p[1] >= 5));
  assert.deepEqual(state.players.map((p) => p[4]), [0, 0]);

  // Pemain yang datang terlambat ditolak seperti balapan.
  const late = await env.client();
  assert.equal((await call(late, C.joinRoom, profile('Cici', { code: created.room.code }))).error, 'RACE_STARTED');

  // Item: tamu mendatangi lalu mengambil; host tidak bisa mengambil item yang sama.
  const drop = await waitFor(guest, S.pursuitDrop);
  assert.equal((await call(guest, C.pursuitPickup, { dropId: drop.id })).ok, false, 'masih jauh');
  b.goTo(drop.x, drop.z, drop.y);
  while (!b.arrived) await sleep(100);
  await sleep(5500); // tunggu item mendarat
  const got = await call(guest, C.pursuitPickup, { dropId: drop.id });
  assert.deepEqual([got.ok, got.type], [true, drop.type], JSON.stringify(got));
  assert.equal((await call(host, C.pursuitPickup, { dropId: drop.id })).reason, 'gone');
  assert.equal((await waitFor(host, S.pursuitDropGone, (d) => d.id === drop.id)).by, joined.you.id);

  // Aksi berpoin dan posisi pengejar diteruskan ke pemain lain.
  b.goTo(drop.x + 60, drop.z, drop.y);
  await sleep(500);
  const action = await call(guest, C.pursuitEvent, { type: 'nearMiss', kind: 'traffic' });
  assert.ok(action.ok && action.gained >= 150, JSON.stringify(action));
  guest.emit(C.pursuitUnits, [['police', 10, 0, -140, 0.5]]);
  const relayed = await waitFor(host, S.pursuitUnits);
  assert.deepEqual([relayed.id, relayed.units.length], [joined.you.id, 1]);

  // Selesai: host menyerah, tamu hancur. Hasil dan peringkat sama di kedua klien.
  const first = await call(host, C.pursuitEnd, { cause: 'surrender' });
  assert.equal(first.result.cause, 'surrender');
  assert.equal((await call(host, C.pursuitEnd, { cause: 'wrecked' })).error, 'WRONG_STATE');
  assert.equal((await waitFor(guest, S.pursuitOver, (d) => d.id === created.you.id)).cause, 'surrender');
  assert.equal((await call(guest, C.pursuitEnd, { cause: 'menang' })).ok, false);
  assert.ok((await call(guest, C.pursuitEnd, { cause: 'wrecked' })).ok);
  const finished = await waitFor(host, S.pursuitFinished);
  const same = await waitFor(guest, S.pursuitFinished);
  assert.deepEqual(finished.results, same.results);
  assert.equal(finished.results.length, 2);
  assert.equal(finished.results[0].name, 'Budi');
  assert.ok(finished.results[0].score > finished.results[1].score);
  assert.equal(finished.results[0].place, 1);
  await waitFor(host, S.roomUpdated, (room) => room.status === 'lobby');

  const top = await call(late, C.leaderboard);
  assert.deepEqual(top.entries.map((e) => e.name), ['Budi', 'Andi']);
  const http = await (await fetch(`${env.url}/leaderboard`)).json();
  assert.equal(http.entries.length, 2);
  // Skor kiriman klien tidak punya jalan masuk ke leaderboard.
  late.emit('submitScore', { score: 999999 });
  await sleep(100);
  assert.equal((await call(late, C.leaderboard)).entries.length, 2);
});

test('reconnect mendapat keadaan pertandingan; tidak kembali berarti hasil dibekukan', async (t) => {
  const env = await start();
  const drivers = [];
  t.after(async () => {
    drivers.forEach((d) => d.stop());
    await env.stop();
  });
  const host = await env.client();
  let guest = await env.client();
  const created = await call(host, C.createRoom, profile('Andi', { mode: 'pursuit' }));
  const joined = await call(guest, C.joinRoom, profile('Budi', { code: created.room.code }));
  await call(guest, C.setReady, { ready: true });
  await call(host, C.startRace);
  const session = await waitFor(guest, S.gameStarted);
  await call(host, C.loaded, { sessionId: session.sessionId });
  await call(guest, C.loaded, { sessionId: session.sessionId });
  drivers.push(driver(host, grid[0]), driver(guest, grid[1]));
  await waitFor(host, S.pursuitState, (d) => d.players[1][1] >= 5);

  guest.disconnect();
  drivers[1].stop();
  await sleep(150);
  const again = await env.client();
  const back = await call(again, C.requestReconnect, {
    protocol: PROTOCOL_VERSION, code: created.room.code, playerId: joined.you.id, token: joined.you.token
  });
  assert.ok(back.ok, back.message);
  assert.equal(back.session.mode, 'pursuit');
  assert.ok(back.session.pursuit.players.find((p) => p[0] === joined.you.id)[1] >= 5);

  again.disconnect();
  const over = await waitFor(host, S.pursuitOver, (d) => d.id === joined.you.id, 4000);
  assert.equal(over.cause, 'left');
  const state = await waitFor(host, S.pursuitState, (d) => d.players.some((p) => p[0] === joined.you.id && PURSUIT_STATUS[p[4]] === 'left'));
  assert.equal(state.players.length, 2);
});
