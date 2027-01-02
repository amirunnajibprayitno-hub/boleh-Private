// Server multiplayer REAL DRIVE 3D: Socket.IO (WebSocket) + penyaji hasil build (dist/).
//   PORT           port HTTP (default 3001)
//   CLIENT_ORIGIN  asal halaman game yang diizinkan, dipisah koma, mis. https://game.contoh.com
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from 'socket.io';
import { C, S, ERRORS, LIMITS, PROTOCOL_VERSION } from '../shared/protocol.js';
import { RoomManager } from './socket/roomManager.js';
import { GameManager } from './socket/gameManager.js';
import { Leaderboard } from './pursuit/leaderboard.js';
import { megaWorld } from './pursuit/match.js';
import { publicPlayer, verifyToken } from './socket/playerManager.js';
import { isObject, isCarId, isColor, isMapId, isMode, isMaxPlayers, parseCreate, parseJoin } from './validation/roomValidation.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json'
};
const DEFAULT_DIST = fileURLToPath(new URL('../dist', import.meta.url));
const DEFAULT_LEADERBOARD = fileURLToPath(new URL('./data/leaderboard.json', import.meta.url));

// Batas laju sederhana (token bucket).
function createBucket(perSecond, burst) {
  let tokens = burst;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(burst, tokens + ((now - last) / 1000) * perSecond);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

export function createGameServer({
  clientOrigin = process.env.CLIENT_ORIGIN,
  production = process.env.NODE_ENV === 'production',
  distDir = DEFAULT_DIST,
  timings = {},
  leaderboardFile = null,
  pursuitRules = {}
} = {}) {
  const leaderboard = new Leaderboard(leaderboardFile);
  const limits = { ...LIMITS, ...timings };
  const allowed = String(clientOrigin || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const rooms = new RoomManager();
  const failedJoins = new Map(); // alamat IP -> bucket percobaan kode

  const originAllowed = (request) => {
    const { origin, host } = request.headers;
    if (!origin || allowed.includes('*') || allowed.includes(origin)) return true;
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch (error) {
      console.warn('Origin tidak valid ditolak:', error.message);
      return false;
    }
    if (originHost === host) return true;
    return !allowed.length && !production; // mode pengembangan tanpa CLIENT_ORIGIN
  };

  const httpServer = createServer(async (request, response) => {
    const path = request.url.split('?')[0];
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (path === '/leaderboard') {
      if (originAllowed(request) && request.headers.origin) {
        response.setHeader('Access-Control-Allow-Origin', request.headers.origin);
      }
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ entries: leaderboard.top() }));
      return;
    }
    if (path === '/health') {
      if (originAllowed(request) && request.headers.origin) {
        response.setHeader('Access-Control-Allow-Origin', request.headers.origin);
      }
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({
        ok: true, protocol: PROTOCOL_VERSION, rooms: rooms.rooms.size, players: rooms.playerCount
      }));
      return;
    }
    try {
      const relative = normalize(decodeURIComponent(path === '/' ? '/index.html' : path));
      const file = join(distDir, relative);
      if (!file.startsWith(distDir + sep) || !(await stat(file)).isFile()) throw Object.assign(new Error('404'), { code: 'ENOENT' });
      response.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
      createReadStream(file).pipe(response);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') console.error('Gagal menyajikan berkas:', error.message);
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Tidak ditemukan. Server multiplayer REAL DRIVE 3D aktif; cek /health.');
    }
  });

  const io = new Server(httpServer, {
    maxHttpBufferSize: 4096,
    pingInterval: 5000,
    pingTimeout: 8000,
    serveClient: false,
    cors: { origin: true },
    allowRequest: (request, callback) => callback(null, originAllowed(request))
  });

  const broadcastRoom = (room) => io.to(room.code).emit(S.roomUpdated, rooms.snapshot(room));
  const games = new GameManager(io, { timings, broadcastRoom, leaderboard, pursuitRules });

  // Keluarkan pemain dari room (keluar sendiri, ditendang, atau masa tunggu habis).
  function removePlayer(room, playerId, reason) {
    const wasHost = room.hostId === playerId;
    const player = rooms.removePlayer(room, playerId);
    if (!player || !rooms.get(room.code)) return;
    io.to(room.code).emit(S.playerLeft, { id: player.id, name: player.name, reason, newHostId: wasHost ? room.hostId : null });
    broadcastRoom(room);
    games.removeFromMatch(room, player.id);
    if (room.session) games.checkEnd(room, Date.now());
  }

  io.on('connection', (socket) => {
    const address = socket.handshake.address;
    const buckets = {
      action: createBucket(8, 16),
      entry: createBucket(0.5, 6),
      state: createBucket(30, 60),
      sync: createBucket(5, 15),
      event: createBucket(10, 25),
      units: createBucket(6, 12)
    };
    let session = null; // { code, playerId }

    const current = () => {
      if (!session) return null;
      const room = rooms.get(session.code);
      const player = room?.players.get(session.playerId);
      return player && player.socketId === socket.id ? { room, player } : null;
    };

    // Pasang handler dengan batas laju, validasi, dan penanganan error yang sama.
    const on = (event, bucket, handler) => {
      socket.on(event, (data, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        const fail = (code) => reply({ ok: false, error: code, message: ERRORS[code] });
        if (!buckets[bucket]()) {
          if (bucket !== 'state' && bucket !== 'units') fail('RATE_LIMITED');
          return;
        }
        try {
          handler(data, { reply, fail });
        } catch (error) {
          console.error(`Error pada event ${event}:`, error);
          fail('INVALID_DATA');
        }
      });
    };

    // Event yang hanya boleh dipakai anggota room.
    const member = (event, bucket, handler) => on(event, bucket, (data, io_) => {
      const found = current();
      if (!found) return io_.fail('NOT_IN_ROOM');
      return handler(data, { ...io_, ...found });
    });

    const hostOnly = (event, handler) => member(event, 'action', (data, context) => {
      if (context.room.hostId !== context.player.id) return context.fail('NOT_HOST');
      return handler(data, context);
    });

    function attach(room, player) {
      session = { code: room.code, playerId: player.id };
      socket.join(room.code);
    }

    function welcome(room, player, reply, event) {
      const payload = {
        ok: true,
        you: { id: player.id, token: player.token },
        room: rooms.snapshot(room),
        session: room.session && player.race ? games.describe(room) : null,
        serverTime: Date.now()
      };
      reply(payload);
      socket.emit(event, payload);
    }

    on(C.createRoom, 'entry', (data, { reply, fail }) => {
      if (current()) return fail('ALREADY_IN_ROOM');
      if (data?.protocol !== PROTOCOL_VERSION) return fail('VERSION');
      const profile = parseCreate(data);
      if (profile.error) return fail(profile.error);
      const created = rooms.create(profile, socket.id);
      if (!created) return fail('SERVER_BUSY');
      attach(created.room, created.player);
      welcome(created.room, created.player, reply, S.roomCreated);
    });

    on(C.joinRoom, 'entry', (data, { reply, fail }) => {
      if (current()) return fail('ALREADY_IN_ROOM');
      if (data?.protocol !== PROTOCOL_VERSION) return fail('VERSION');
      const profile = parseJoin(data);
      if (profile.error) return fail(profile.error);
      const room = rooms.get(profile.code);
      if (!room) {
        // Perlambat tebakan kode dari satu alamat.
        if (!failedJoins.has(address)) failedJoins.set(address, createBucket(0.2, 20));
        return fail(failedJoins.get(address)() ? 'ROOM_NOT_FOUND' : 'RATE_LIMITED');
      }
      if (room.players.size >= room.maxPlayers) return fail('ROOM_IS_FULL');
      if (room.status !== 'lobby' && room.mode !== 'free') return fail('RACE_STARTED');
      const player = rooms.addPlayer(room, profile, socket.id);
      attach(room, player);
      if (room.status !== 'lobby') games.lateJoin(room, player);
      socket.to(room.code).emit(S.playerJoined, { player: publicPlayer(player), session: room.session ? games.describe(room) : null });
      welcome(room, player, reply, S.roomJoined);
      broadcastRoom(room);
    });

    on(C.requestReconnect, 'entry', (data, { reply, fail }) => {
      if (current()) return fail('ALREADY_IN_ROOM');
      if (!isObject(data) || data.protocol !== PROTOCOL_VERSION) return fail('SESSION_INVALID');
      const room = rooms.get(data.code);
      const player = room?.players.get(data.playerId);
      if (!player || !verifyToken(player, data.token)) return fail('SESSION_INVALID');
      // Hanya satu sesi aktif per pemain: koneksi lama diputus.
      if (player.connected && player.socketId !== socket.id) {
        const old = io.sockets.sockets.get(player.socketId);
        player.socketId = socket.id;
        old?.emit(S.connectionError, { error: 'SESSION_REPLACED', message: ERRORS.SESSION_REPLACED });
        old?.disconnect(true);
      }
      player.socketId = socket.id;
      player.connected = true;
      player.disconnectedAt = null;
      attach(room, player);
      if (player.race) player.race.tracker.seq = -1; // nomor urut klien mulai lagi
      welcome(room, player, reply, S.reconnectAccepted);
      broadcastRoom(room);
    });

    member(C.leaveRoom, 'action', (_, { room, player, reply }) => {
      socket.leave(room.code);
      session = null;
      removePlayer(room, player.id, 'left');
      reply({ ok: true });
    });

    member(C.setReady, 'action', (data, { room, player, reply, fail }) => {
      if (room.status !== 'lobby') return fail('WRONG_STATE');
      if (typeof data?.ready !== 'boolean') return fail('INVALID_DATA');
      player.ready = data.ready;
      broadcastRoom(room);
      reply({ ok: true });
    });

    member(C.selectCar, 'action', (data, { room, player, reply, fail }) => {
      if (room.status !== 'lobby') return fail('WRONG_STATE');
      if (!isObject(data) || !isCarId(data.carId) || !isColor(data.color)) return fail('INVALID_DATA');
      player.carId = data.carId;
      player.color = data.color;
      broadcastRoom(room);
      reply({ ok: true });
    });

    hostOnly(C.selectMap, (data, { room, reply, fail }) => {
      if (room.status !== 'lobby') return fail('WRONG_STATE');
      if (!isMapId(data?.mapId)) return fail('INVALID_DATA');
      room.mapId = data.mapId;
      for (const p of room.players.values()) p.ready = false;
      broadcastRoom(room);
      reply({ ok: true });
    });

    hostOnly(C.updateSettings, (data, { room, reply, fail }) => {
      if (room.status !== 'lobby') return fail('WRONG_STATE');
      if (!isObject(data)) return fail('INVALID_DATA');
      const { mode = room.mode, maxPlayers = room.maxPlayers } = data;
      if (!isMode(mode) || !isMaxPlayers(maxPlayers) || maxPlayers < room.players.size) return fail('INVALID_DATA');
      if (mode !== room.mode) for (const p of room.players.values()) p.ready = false;
      Object.assign(room, { mode, maxPlayers });
      broadcastRoom(room);
      reply({ ok: true });
    });

    hostOnly(C.kickPlayer, (data, { room, player, reply, fail }) => {
      const target = room.players.get(data?.playerId);
      if (!target || target.id === player.id) return fail('INVALID_DATA');
      const other = io.sockets.sockets.get(target.socketId);
      other?.emit(S.connectionError, { error: 'KICKED', message: ERRORS.KICKED });
      other?.leave(room.code);
      removePlayer(room, target.id, 'kicked');
      reply({ ok: true });
    });

    hostOnly(C.startRace, (_, { room, player, reply, fail }) => {
      if (room.status !== 'lobby') return fail('WRONG_STATE');
      const list = [...room.players.values()];
      if (list.some((p) => !p.connected)) return fail('PLAYER_OFFLINE');
      if (room.mode === 'race' && list.length < 2) return fail('NEED_PLAYERS');
      if (list.some((p) => p.id !== player.id && !p.ready)) return fail('NOT_READY');
      player.ready = true;
      games.start(room, Date.now());
      broadcastRoom(room);
      reply({ ok: true });
    });

    member(C.loaded, 'action', (data, { room, player, reply, fail }) => {
      if (!games.loaded(room, player, data?.sessionId)) return fail('WRONG_STATE');
      reply({ ok: true });
    });

    // Host mengakhiri sesi (mis. FREE RIDE) dan membawa semua kembali ke lobby.
    hostOnly(C.returnToLobby, (_, { room, reply, fail }) => {
      if (room.status === 'lobby') return fail('WRONG_STATE');
      if (!games.stopMatch(room)) {
        games.close(room);
        broadcastRoom(room);
      }
      reply({ ok: true });
    });

    member(C.playerInput, 'state', (data, { room, player }) => games.handleState(room, player, data, Date.now()));

    member(C.pursuitEvent, 'event', (data, { room, player, reply }) => reply(games.pursuitAction(room, player, data)));

    member(C.pursuitPickup, 'action', (data, { room, player, reply }) => reply(games.pursuitPickup(room, player, data?.dropId)));

    member(C.pursuitEnd, 'action', (data, { room, player, reply, fail }) => {
      const result = games.pursuitEnd(room, player, data?.cause);
      if (!result) return fail('WRONG_STATE');
      reply({ ok: true, result });
    });

    member(C.pursuitUnits, 'units', (data, { room, player }) => games.relayUnits(room, player, socket, data));

    on(C.leaderboard, 'sync', (_, { reply }) => reply({ ok: true, entries: leaderboard.top() }));

    on(C.timeSync, 'sync', (_, { reply }) => reply({ ok: true, serverTime: Date.now() }));

    on(C.serverStatus, 'sync', (_, { reply }) => reply({
      ok: true, protocol: PROTOCOL_VERSION, rooms: rooms.rooms.size, players: rooms.playerCount
    }));

    socket.on('disconnect', () => {
      const found = current();
      if (!found) return;
      const { room, player } = found;
      player.connected = false;
      player.disconnectedAt = Date.now();
      player.ready = false;
      if (room.hostId === player.id) rooms.migrateHost(room);
      broadcastRoom(room);
    });
  });

  // Detak utama: status balapan, snapshot posisi, dan pembersihan pemain terputus.
  const timer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.rooms.values()) {
      games.tick(room, now);
      for (const player of room.players.values()) {
        if (!player.connected && now - player.disconnectedAt >= limits.reconnectGraceMs) {
          removePlayer(room, player.id, 'timeout');
        }
      }
    }
  }, 1000 / limits.sendHz);
  const sweep = setInterval(() => failedJoins.clear(), 10 * 60 * 1000);

  return {
    httpServer,
    io,
    rooms,
    listen(port = Number(process.env.PORT) || 3001) {
      return new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, () => resolve(httpServer.address().port));
      });
    },
    close() {
      clearInterval(timer);
      clearInterval(sweep);
      return new Promise((resolve) => io.close(() => resolve()));
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createGameServer({ leaderboardFile: process.env.LEADERBOARD_FILE || DEFAULT_LEADERBOARD });
  server.listen().then((port) => {
    console.log(`Server multiplayer REAL DRIVE 3D aktif di port ${port}`);
    setImmediate(megaWorld); // siapkan dunia Extreme Pursuit agar pertandingan pertama tidak tersendat
    if (process.env.CLIENT_ORIGIN) console.log(`Asal yang diizinkan: ${process.env.CLIENT_ORIGIN}`);
    else if (process.env.NODE_ENV === 'production') console.log('Hanya halaman dari alamat server ini yang boleh tersambung.');
    else console.log('CLIENT_ORIGIN belum diatur (mode pengembangan menerima semua asal).');
  }, (error) => {
    console.error('Server gagal dijalankan:', error.message);
    process.exit(1);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close().then(() => process.exit(0)));
  }
}
