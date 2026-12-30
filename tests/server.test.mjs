// Uji server multiplayer dengan klien Socket.IO sungguhan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createGameServer } from '../server/index.js';
import { C, S, PROTOCOL_VERSION } from '../shared/protocol.js';
import { getMapRules } from '../shared/maps.js';

const TIMINGS = { countdownMs: 300, reconnectGraceMs: 900, finishGraceMs: 1500, loadTimeoutMs: 3000 };

async function start(options = {}) {
  const server = createGameServer({ timings: TIMINGS, ...options });
  const port = await server.listen(0);
  const url = `http://localhost:${port}`;
  const clients = [];
  const client = async (extra = {}) => {
    const socket = io(url, { transports: ['websocket'], reconnection: false, forceNew: true, ...extra });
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

const call = (socket, event, data = {}) => new Promise((resolve) => socket.emit(event, data, resolve));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profile = (name, extra = {}) => ({ protocol: PROTOCOL_VERSION, name, carId: 'sport-red', color: 0xc8141c, ...extra });

async function waitFor(socket, event, predicate = () => true, timeout = 4000) {
  const end = Date.now() + timeout;
  for (;;) {
    const found = socket.log.find((e) => e.event === event && predicate(e.data));
    if (found) return found.data;
    if (Date.now() > end) throw new Error(`Tidak menerima ${event}`);
    await sleep(15);
  }
}

async function makeRoom(env, settings = {}) {
  const host = await env.client();
  const guest = await env.client();
  const created = await call(host, C.createRoom, profile('Andi', settings));
  assert.ok(created.ok, created.message);
  const joined = await call(guest, C.joinRoom, profile('Budi', { code: created.room.code, carId: 'super-blue', color: 0x1554d8 }));
  assert.ok(joined.ok, joined.message);
  return { host, guest, code: created.room.code, hostYou: created.you, guestYou: joined.you };
}

// Mengirim keadaan mobil yang menyusuri daftar titik dengan laju tertentu.
function driver(socket, pose) {
  let seq = 0;
  const state = { x: pose.x, y: pose.y ?? 0, z: pose.z, yaw: pose.yaw };
  return {
    state,
    send(extra = {}) {
      socket.emit(C.playerInput, { s: ++seq, t: Date.now(), v: 20, f: 0, ...state, ...extra });
    },
    async driveTo(x, z, { step = 2.5, every = 30, y } = {}) {
      while (Math.hypot(x - state.x, z - state.z) > 0.01) {
        const d = Math.hypot(x - state.x, z - state.z);
        const k = Math.min(1, step / d);
        state.yaw = Math.atan2(x - state.x, z - state.z);
        state.x += (x - state.x) * k;
        state.z += (z - state.z) * k;
        if (y !== undefined) state.y = y;
        this.send();
        await sleep(every);
      }
    }
  };
}

test('membuat room, bergabung dengan kode, dan daftar pemain tersinkron', async () => {
  const env = await start();
  try {
    const { host, code, guestYou } = await makeRoom(env, { mapId: 'mountain' });
    assert.match(code, /^RD\d{4}$/);
    const update = await waitFor(host, S.roomUpdated, (r) => r.players.length === 2);
    assert.deepEqual(update.players.map((p) => p.name), ['Andi', 'Budi']);
    assert.equal(update.mapId, 'mountain');
    assert.ok(!JSON.stringify(update).includes(guestYou.token), 'token tidak boleh disiarkan');
  } finally {
    await env.stop();
  }
});

test('kesalahan bergabung: kode salah, nama tidak valid, room penuh', async () => {
  const env = await start();
  try {
    const { code } = await makeRoom(env, { maxPlayers: 2 });
    const third = await env.client();
    assert.equal((await call(third, C.joinRoom, profile('Cici', { code: 'RD0000' === code ? 'RD0001' : 'RD0000' }))).error, 'ROOM_NOT_FOUND');
    assert.equal((await call(third, C.joinRoom, profile('x', { code }))).error, 'INVALID_NAME');
    assert.equal((await call(third, C.joinRoom, profile('<<<<', { code }))).error, 'INVALID_NAME');
    assert.equal((await call(third, C.joinRoom, profile('Cici', { code }))).error, 'ROOM_IS_FULL');
    assert.equal((await call(third, C.setReady, { ready: true })).error, 'NOT_IN_ROOM');
  } finally {
    await env.stop();
  }
});

test('hanya host yang boleh mengatur, dan start butuh semua READY', async () => {
  const env = await start();
  try {
    const { host, guest, guestYou } = await makeRoom(env);
    assert.equal((await call(guest, C.selectMap, { mapId: 'city' })).error, 'NOT_HOST');
    assert.equal((await call(guest, C.startRace)).error, 'NOT_HOST');
    assert.equal((await call(guest, C.kickPlayer, { playerId: guestYou.id })).error, 'NOT_HOST');
    assert.equal((await call(host, C.selectMap, { mapId: 'mars' })).error, 'INVALID_DATA');
    assert.equal((await call(host, C.updateSettings, { maxPlayers: 99 })).error, 'INVALID_DATA');
    assert.equal((await call(host, C.startRace)).error, 'NOT_READY');
    assert.equal((await call(guest, C.selectCar, { carId: 'tank', color: 1 })).error, 'INVALID_DATA');
    assert.ok((await call(guest, C.selectCar, { carId: 'hyper-yellow', color: 0x1f9d55 })).ok);
    assert.ok((await call(host, C.selectMap, { mapId: 'city' })).ok);
    assert.ok((await call(guest, C.setReady, { ready: true })).ok);
    assert.ok((await call(guest, C.setReady, { ready: false })).ok);
    assert.ok((await call(host, C.kickPlayer, { playerId: guestYou.id })).ok);
    assert.equal((await waitFor(guest, S.connectionError)).error, 'KICKED');
    assert.equal((await call(host, C.startRace)).error, 'NEED_PLAYERS');
  } finally {
    await env.stop();
  }
});

test('balapan penuh: countdown, posisi tersinkron, checkpoint, hasil, hadiah dari server', async () => {
  const env = await start();
  try {
    const { host, guest, hostYou, guestYou } = await makeRoom(env, { mapId: 'city' });
    await call(guest, C.setReady, { ready: true });
    assert.ok((await call(host, C.startRace)).ok);
    const session = await waitFor(guest, S.gameStarted);
    assert.equal(session.players.length, 2);
    const rules = getMapRules('city');
    const a = driver(host, rules.grid[0]);
    const b = driver(guest, rules.grid[1]);
    await call(host, C.loaded, { sessionId: session.sessionId });
    await call(guest, C.loaded, { sessionId: session.sessionId });
    const countdownHost = await waitFor(host, S.raceCountdown);
    const countdownGuest = await waitFor(guest, S.raceCountdown);
    assert.equal(countdownHost.startAt, countdownGuest.startAt, 'hitung mundur serempak');

    // Pesan "menang" palsu tidak berpengaruh.
    guest.emit(S.raceFinished, { results: [{ id: guestYou.id, reward: 99999 }] });
    // Lompatan posisi ditolak dan dikoreksi.
    b.send({ x: 0, z: 100 });
    assert.ok((await waitFor(guest, S.correction)).z < 0);
    await sleep(Math.max(0, countdownHost.startAt - Date.now()) + 100);

    a.send();
    await a.driveTo(rules.grid[0].x, rules.grid[0].z + 10);
    const seen = await waitFor(guest, S.playerUpdated, (snap) => snap.players.some((p) => p[0] === hostYou.id && p[3] > rules.grid[0].z + 8));
    assert.ok(seen.t > 0);

    // Satu putaran lengkap mengikuti titik jalur kota, cepat tetapi masih dalam batas kecepatan.
    const path = rules.path.points;
    for (let i = 0; i < path.length; i += 2) {
      const p = path[i];
      if (p.z <= a.state.z && i < 30) continue;
      await a.driveTo(p.x, p.z, { step: 3.5, every: 45 });
    }
    const finished = await waitFor(host, S.raceProgress, (d) => d.id === hostYou.id && d.finishTime !== null, 3000);
    assert.equal(finished.next, rules.checkpoints.length);
    const results = (await waitFor(guest, S.raceFinished, () => true, 5000)).results;
    assert.equal(results[0].name, 'Andi');
    assert.equal(results[0].reward, 300);
    assert.equal(results[1].time, null);
    assert.equal(results[1].reward, 0);
    const lobby = await waitFor(host, S.roomUpdated, (r) => r.status === 'lobby' && r.players.every((p) => !p.ready && !p.inSession));
    assert.ok(lobby);
  } finally {
    await env.stop();
  }
});

test('host terputus: host pindah; reconnect dengan token memulihkan pemain', async () => {
  const env = await start();
  try {
    const { host, guest, code, hostYou, guestYou } = await makeRoom(env);
    host.disconnect();
    const moved = await waitFor(guest, S.roomUpdated, (r) => r.hostId === guestYou.id);
    assert.equal(moved.players.find((p) => p.id === hostYou.id).connected, false);

    const again = await env.client();
    assert.equal((await call(again, C.requestReconnect, { protocol: PROTOCOL_VERSION, code, playerId: hostYou.id, token: 'palsu' })).error, 'SESSION_INVALID');
    const back = await call(again, C.requestReconnect, { protocol: PROTOCOL_VERSION, code, playerId: hostYou.id, token: hostYou.token });
    assert.ok(back.ok);
    assert.equal(back.room.players.length, 2);

    // Koneksi kedua dengan sesi yang sama memutus koneksi lama.
    const third = await env.client();
    assert.ok((await call(third, C.requestReconnect, { protocol: PROTOCOL_VERSION, code, playerId: hostYou.id, token: hostYou.token })).ok);
    assert.equal((await waitFor(again, S.connectionError)).error, 'SESSION_REPLACED');
    assert.equal(env.server.rooms.get(code).players.size, 2);
  } finally {
    await env.stop();
  }
});

test('pemain yang tidak kembali dihapus setelah masa tunggu, room kosong ditutup', async () => {
  const env = await start();
  try {
    const { host, guest, code } = await makeRoom(env);
    guest.disconnect();
    const left = await waitFor(host, S.playerLeft, (d) => d.reason === 'timeout', 4000);
    assert.equal(left.name, 'Budi');
    await call(host, C.leaveRoom);
    assert.equal(env.server.rooms.get(code), undefined);
  } finally {
    await env.stop();
  }
});

test('peta gunung: posisi di luar jalan ditolak, FREE RIDE menerima pemain terlambat', async () => {
  const env = await start();
  try {
    const host = await env.client();
    const created = await call(host, C.createRoom, profile('Andi', { mapId: 'mountain', mode: 'free' }));
    assert.ok((await call(host, C.startRace)).ok);
    const session = await waitFor(host, S.gameStarted);
    await call(host, C.loaded, { sessionId: session.sessionId });
    await waitFor(host, S.raceCountdown);
    const pose = session.players[0].pose;
    const car = driver(host, { ...pose, y: 3 });
    car.send();
    await sleep(100);
    car.send({ x: pose.x, z: pose.z + 40 }); // menyeberang ke danau / bukit
    assert.ok(await waitFor(host, S.correction));

    const late = await env.client();
    const joined = await call(late, C.joinRoom, profile('Cici', { code: created.room.code }));
    assert.ok(joined.ok, joined.message);
    assert.equal(joined.session.players.length, 2);
    assert.ok((await call(host, C.returnToLobby)).ok);
    await waitFor(late, S.roomUpdated, (r) => r.status === 'lobby');
  } finally {
    await env.stop();
  }
});

test('origin asing ditolak bila CLIENT_ORIGIN diatur', async () => {
  const env = await start({ clientOrigin: 'https://game.example' });
  try {
    await assert.rejects(env.client({ extraHeaders: { origin: 'https://jahat.example' } }));
    const ok = await env.client({ extraHeaders: { origin: 'https://game.example' } });
    assert.ok(ok.connected);
  } finally {
    await env.stop();
  }
});
