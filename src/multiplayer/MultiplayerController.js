// Penghubung antara server, layar multiplayer (menu & lobby), dan dunia permainan.
// Server memegang keputusan (room, mulai, checkpoint, hasil); di sini hanya ditampilkan dan diikuti.
import { NetworkClient, defaultServerUrl, normalizeServerUrl } from '../net/NetworkClient.js';
import { C, S, ERRORS, LIMITS, PROTOCOL_VERSION, normalizeName, normalizeCode } from '../../shared/protocol.js';
import { MultiplayerMenu } from '../ui/MultiplayerMenu.js';
import { LobbyUI } from '../ui/LobbyUI.js';
import { Feed } from '../ui/Feed.js';
import { RemoteCar } from './RemoteCar.js';
import { CARS, getCar } from '../vehicle/CarCatalog.js';
import { collideCars } from '../vehicle/collideCars.js';
import { MAPS, recordKey } from '../world/MapCatalog.js';

const STORAGE_KEY = 'rd3d.multiplayer';
const SEND_INTERVAL = 1 / LIMITS.sendHz;
const RESET_COOLDOWN_MS = 3100;
const round = (v, digits = 2) => Number(v.toFixed(digits));
const PURSUIT_EVENTS = [
  S.pursuitState, S.pursuitLevel, S.pursuitDrop, S.pursuitDropGone, S.pursuitUnits, S.pursuitOver, S.pursuitFinished
];

// Halaman claude.ai tidak boleh tersambung ke server luar.
export const isSandboxed = () =>
  !!window.claude || /(^|\.)(claude\.ai|claudeusercontent\.com|claude\.site)$/.test(window.location.hostname);

export class MultiplayerController {
  constructor(game, root) {
    this.game = game;
    this.net = new NetworkClient();
    this.stage = 'closed'; // closed | menu | lobby | loading | race | results
    this.room = null;
    this.you = null;
    this.session = null;
    this.remotes = new Map();
    this.seq = 0;
    this.sendTimer = 0;
    this.hudTimer = 0;
    this.lastReset = -Infinity;
    this.resetFlags = 0;
    this.slowCount = 0;
    this.lite = false;
    this.queue = []; // kejadian pengejaran yang datang saat dunia masih dimuat
    this.serverOverride = '';
    this.feed = new Feed(root);
    this.menu = new MultiplayerMenu(root, {
      onCreate: (form) => this.create(form),
      onJoin: (form) => this.join(form),
      onServer: (url) => this.setServer(url),
      onBack: () => this.closeMenu()
    });
    this.lobby = new LobbyUI(root, {
      onReady: (ready) => this.action(C.setReady, { ready }),
      onStart: () => this.action(C.startRace),
      onCar: (step) => this.cycleCar(step),
      onColor: (color) => this.chooseColor(color),
      onMap: () => this.game.mapSelect.open(this.room.mapId, (mapId) => this.action(C.selectMap, { mapId }), { online: true }),
      onMode: (mode) => this.action(C.updateSettings, { mode }),
      onMax: (maxPlayers) => this.action(C.updateSettings, { maxPlayers }),
      onKick: (playerId) => this.action(C.kickPlayer, { playerId }),
      onCopy: () => this.copy(this.room.code, 'Kode room disalin'),
      onShare: () => this.share(),
      onLeave: () => this.leave()
    });
    this.bindNetwork();
  }

  bindNetwork() {
    const net = this.net;
    net.on('status', () => this.refreshStatus());
    net.on('ping', (ping) => this.onPing(ping));
    net.on('connected', () => this.onConnected());
    net.on(S.roomCreated, (payload) => this.enter(payload));
    net.on(S.roomJoined, (payload) => this.enter(payload));
    net.on(S.reconnectAccepted, (payload) => this.resume(payload));
    net.on(S.roomUpdated, (room) => this.onRoom(room));
    net.on(S.playerJoined, (data) => this.onPlayerJoined(data));
    net.on(S.playerLeft, (data) => this.onPlayerLeft(data));
    net.on(S.playerUpdated, (snapshot) => this.onSnapshot(snapshot));
    net.on(S.raceProgress, (data) => this.onProgress(data));
    net.on(S.gameStarted, (session) => this.onGameStarted(session));
    net.on(S.raceCountdown, (data) => this.onCountdown(data));
    net.on(S.raceFinished, (data) => this.onRaceFinished(data));
    net.on(S.correction, (pose) => this.onCorrection(pose));
    net.on(S.connectionError, (data) => this.onRemoved(data));
    for (const event of PURSUIT_EVENTS) net.on(event, (data) => this.onPursuit(event, data));
  }

  get isHost() {
    return !!this.room && !!this.you && this.room.hostId === this.you.id;
  }

  get mapId() {
    return this.session?.mapId;
  }

  get me() {
    return this.room?.players.find((p) => p.id === this.you?.id);
  }

  // Dipanggil sekali saat game dibuka: sambungkan ulang sesi lama atau buka undangan.
  start() {
    const params = new URLSearchParams(window.location.search);
    const code = normalizeCode(params.get('room') ?? '');
    const server = normalizeServerUrl(params.get('server') ?? '');
    const saved = this.loadSaved();
    if (saved && (!code || saved.code === code)) {
      this.serverOverride = saved.url;
      this.openMenu();
    } else if (code) {
      if (saved) this.forget();
      if (server) this.serverOverride = server;
      this.openMenu({ code });
    }
  }

  serverUrl() {
    return this.serverOverride || this.game.data.serverUrl || defaultServerUrl();
  }

  // ---- Menu -----------------------------------------------------------------
  openMenu({ code } = {}) {
    this.stage = 'menu';
    this.game.menu.hide();
    this.lobby.hide();
    this.game.scenes.setLayout('menu');
    this.game.showShowroomCar(this.game.data.selectedCar);
    this.menu.show({
      name: this.game.data.playerName, url: this.serverUrl(), code, mapId: this.game.data.selectedMap,
      sandboxed: isSandboxed()
    });
    this.connect();
    clearInterval(this.statusTimer);
    this.statusTimer = setInterval(() => this.pollServer(), 4000);
    this.refreshStatus();
  }

  closeMenu() {
    this.stage = 'closed';
    clearInterval(this.statusTimer);
    this.menu.hide();
    this.net.disconnect();
    this.game.scenes.setLayout('menu');
    this.game.refreshMenu();
    this.game.menu.show();
  }

  connect() {
    if (!isSandboxed()) this.net.connect(this.serverUrl());
  }

  setServer(raw) {
    const url = normalizeServerUrl(raw);
    if (url === null) {
      this.menu.showError('Alamat server tidak valid. Contoh: https://server-kamu.com atau 192.168.1.5:3001');
      return;
    }
    this.serverOverride = '';
    this.game.data.serverUrl = url;
    this.game.storage.save();
    this.menu.showError('');
    this.menu.setUrl(this.serverUrl());
    this.net.disconnect();
    this.connect();
  }

  async pollServer() {
    if (this.stage !== 'menu' || !this.net.online) return;
    const reply = await this.net.request(C.serverStatus);
    if (reply.ok) this.menu.setServerInfo(`Server aktif · ${reply.rooms} room · ${reply.players} pemain`);
  }

  refreshStatus() {
    const { status, ping, url, blocked } = this.net;
    if (this.room && this.lastStatus === 'ONLINE' && status === 'RECONNECTING') {
      this.feed.add('CONNECTION LOST — menyambung kembali…');
    }
    this.lastStatus = status;
    let note = '';
    if (blocked || isSandboxed()) {
      note = 'Halaman claude.ai tidak boleh tersambung ke server luar. Jalankan game dari server multiplayer sendiri (lihat README).';
    } else if (window.location.protocol === 'https:' && /^(http|ws):\/\//i.test(url)) {
      note = 'Halaman HTTPS hanya bisa memakai server HTTPS/WSS.';
    } else if (status === 'DISCONNECTED' && url) {
      note = 'Server tidak bisa dihubungi. Pastikan server multiplayer berjalan dan alamatnya benar.';
    }
    this.menu.setStatus(status, ping, note);
    this.lobby.setStatus(status, ping);
    if (this.game.online === this) this.game.hud.setNet(status, ping);
    if (status !== 'ONLINE') this.menu.setServerInfo('');
  }

  profile(rawName) {
    const name = normalizeName(rawName);
    if (!name) return null;
    const { data, storage } = this.game;
    data.playerName = name;
    storage.save();
    const car = getCar(data.selectedCar);
    return { protocol: PROTOCOL_VERSION, name, carId: car.id, color: data.carColor ?? car.color };
  }

  async create({ name, mapId, mode, maxPlayers }) {
    const profile = this.profile(name);
    if (!profile) return this.menu.showError(ERRORS.INVALID_NAME);
    return this.submit(C.createRoom, { ...profile, mapId, mode, maxPlayers });
  }

  async join({ name, code }) {
    const profile = this.profile(name);
    if (!profile) return this.menu.showError(ERRORS.INVALID_NAME);
    const room = normalizeCode(code);
    if (!room) return this.menu.showError('Kode room berbentuk RD diikuti 4 angka.');
    return this.submit(C.joinRoom, { ...profile, code: room });
  }

  async submit(event, payload) {
    this.menu.showError('');
    this.menu.setBusy(true);
    const reply = await this.net.request(event, payload);
    this.menu.setBusy(false);
    if (!reply.ok) this.menu.showError(reply.message);
  }

  async action(event, data) {
    const reply = await this.net.request(event, data);
    this.lobby.showError(reply.ok ? '' : reply.message);
    return reply;
  }

  // ---- Keanggotaan room -----------------------------------------------------
  enter(payload) {
    this.you = payload.you;
    this.room = payload.room;
    this.save();
    this.stripInvite();
    this.menu.showError('');
    if (payload.session) {
      this.session = payload.session;
      this.startWorld();
    } else {
      this.showLobby();
    }
  }

  resume(payload) {
    this.you = payload.you;
    this.room = payload.room;
    this.save();
    this.feed.add('Tersambung kembali ke room');
    const { session } = payload;
    if (this.stage === 'loading') return;
    if (session) {
      if (this.stage === 'race' && this.session?.sessionId === session.sessionId) {
        this.resync(session);
      } else {
        this.session = session;
        this.startWorld();
      }
    } else if (this.stage === 'race') {
      this.feed.add('Permainan sudah selesai saat koneksi terputus');
      this.toLobby();
    } else if (this.stage !== 'results') {
      this.showLobby();
    }
  }

  async onConnected() {
    const saved = this.room
      ? { url: this.net.url, code: this.room.code, playerId: this.you.id, token: this.you.token }
      : this.loadSaved();
    this.pollServer();
    if (!saved || saved.url !== this.net.url) return;
    const reply = await this.net.request(C.requestReconnect, {
      protocol: PROTOCOL_VERSION, code: saved.code, playerId: saved.playerId, token: saved.token
    });
    if (reply.ok || ['OFFLINE', 'TIMEOUT', 'RATE_LIMITED', 'ALREADY_IN_ROOM'].includes(reply.error)) return;
    const wasInRoom = !!this.room;
    this.forget();
    if (wasInRoom) this.exit('Sesi room sudah berakhir (terputus terlalu lama atau server dimulai ulang).');
  }

  save() {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
        url: this.net.url, code: this.room.code, playerId: this.you.id, token: this.you.token
      }));
    } catch (error) {
      console.warn('Sesi multiplayer tidak bisa disimpan:', error.message);
    }
  }

  loadSaved() {
    try {
      const data = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
      return data && typeof data.token === 'string' && normalizeCode(data.code) ? data : null;
    } catch (error) {
      console.warn('Sesi multiplayer lama diabaikan:', error.message);
      return null;
    }
  }

  forget() {
    this.room = null;
    this.you = null;
    this.session = null;
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      console.warn('Sesi multiplayer tidak bisa dihapus:', error.message);
    }
  }

  stripInvite() {
    if (!window.location.search) return;
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    } catch (error) {
      console.warn('URL undangan tidak bisa dibersihkan:', error.message);
    }
  }

  async leave() {
    if (this.leaving) return;
    this.leaving = true;
    if (this.room) await this.net.request(C.leaveRoom, {}, 2000);
    this.leaving = false;
    this.exit();
  }

  // Keluar dari room di sisi klien dan kembali ke menu multiplayer.
  exit(message = '') {
    this.forget();
    if (this.game.online === this) this.game.leaveWorld();
    this.lobby.hide();
    this.game.mapSelect.close();
    this.stage = 'closed';
    this.openMenu();
    if (message) this.menu.showError(message);
  }

  onRemoved({ message, error }) {
    if (error === 'SESSION_REPLACED') this.net.disconnect();
    if (this.stage === 'loading') {
      this.removedMessage = message;
      return;
    }
    this.exit(message);
  }

  // ---- Lobby ------------------------------------------------------------------
  showLobby() {
    this.stage = 'lobby';
    clearInterval(this.statusTimer);
    this.menu.hide();
    this.game.menu.hide();
    this.game.scenes.setLayout('lobby');
    this.lobby.show();
    this.renderLobby();
  }

  renderLobby() {
    if (!this.room || this.stage !== 'lobby') return;
    this.lobby.render(this.room, this.you.id);
    this.lobby.setStatus(this.net.status, this.net.ping);
    const me = this.me;
    if (me) this.game.showShowroomCar(me.carId, me.color);
  }

  cycleCar(step) {
    const me = this.me;
    if (!me) return;
    const index = CARS.findIndex((c) => c.id === me.carId);
    const car = CARS[(index + step + CARS.length) % CARS.length];
    const { data, storage } = this.game;
    data.selectedCar = car.id;
    storage.save();
    this.action(C.selectCar, { carId: car.id, color: data.carColor ?? car.color });
  }

  chooseColor(color) {
    const me = this.me;
    if (!me) return;
    this.game.data.carColor = color;
    this.game.storage.save();
    this.action(C.selectCar, { carId: me.carId, color });
  }

  inviteUrl() {
    const url = new URL(window.location.href);
    url.hash = '';
    url.search = '';
    url.searchParams.set('room', this.room.code);
    if (this.net.url !== defaultServerUrl()) url.searchParams.set('server', this.net.url);
    return url.toString();
  }

  async share() {
    const url = this.inviteUrl();
    const invite = { title: 'REAL DRIVE 3D', text: `Ayo balapan! Kode room: ${this.room.code}`, url };
    if (/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) {
      this.feed.add('Alamat localhost tidak bisa dibuka temanmu. Buka game lewat IP Wi-Fi atau domain.');
    }
    if (navigator.share) {
      try {
        await navigator.share(invite);
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
        console.warn('Berbagi tidak tersedia:', error.message);
      }
    }
    this.copy(`${invite.text}\n${url}`, 'Undangan disalin');
  }

  async copy(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      this.feed.add(done);
    } catch (error) {
      console.warn('Clipboard tidak tersedia:', error.message);
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      this.feed.add(copied ? done : `Salin manual: ${text}`);
    }
  }

  onRoom(room) {
    if (!this.you) return;
    const previous = this.room;
    this.room = room;
    if (previous) this.announce(previous, room);
    if (this.stage === 'lobby') this.renderLobby();
    if (this.game.online === this) {
      this.game.pauseMenu.configure({ online: true, host: this.isHost, pursuit: this.game.mode === 'pursuit' });
    }
    // Host membawa semua kembali ke lobby (misalnya mengakhiri FREE RIDE).
    if (this.stage === 'race' && room.status === 'lobby') this.toLobby();
  }

  announce(previous, room) {
    const before = new Map(previous.players.map((p) => [p.id, p]));
    for (const player of room.players) {
      const old = before.get(player.id);
      if (!old || player.id === this.you.id) continue;
      if (old.connected && !player.connected) this.feed.add(`${player.name} terputus, menunggu tersambung lagi…`);
      else if (!old.connected && player.connected) this.feed.add(`${player.name} tersambung lagi`);
      else if (!old.ready && player.ready && room.status === 'lobby') this.feed.add(`${player.name} READY`);
    }
    if (previous.hostId !== room.hostId) {
      const host = room.players.find((p) => p.id === room.hostId);
      if (host) this.feed.add(host.id === this.you.id ? 'Kamu sekarang HOST' : `${host.name} sekarang HOST`);
    }
    if (previous.mapId !== room.mapId && !this.isHost) this.feed.add(`Peta diganti: ${MAPS[room.mapId]?.name ?? room.mapId}`);
  }

  onPlayerJoined({ player, session }) {
    this.feed.add(`${player.name} bergabung`);
    if (this.stage !== 'race' || !session) return;
    const info = session.players.find((p) => p.id === player.id);
    if (info) this.addRemote(info);
  }

  onPlayerLeft({ id, name, reason }) {
    const why = { kicked: 'dikeluarkan', timeout: 'terputus dan dihapus dari room' }[reason] ?? 'keluar';
    this.feed.add(`${name} ${why}`);
    this.removeRemote(id);
    this.game.pursuit.view?.setRemoteUnits(id, []);
  }

  // ---- Permainan ---------------------------------------------------------------
  onGameStarted(session) {
    if (!this.you) return;
    this.session = session;
    this.feed.add(this.isHost ? 'Permainan dimulai' : 'Host memulai permainan');
    this.startWorld();
  }

  async startWorld() {
    if (this.stage === 'loading') return;
    const session = this.session;
    const mine = session.players.find((p) => p.id === this.you.id);
    if (!mine) {
      this.showLobby();
      return;
    }
    this.stage = 'loading';
    this.pendingResults = null;
    this.queue = [];
    this.removedMessage = '';
    this.serverProgress = { next: mine.next, finishTime: mine.finishTime };
    this.finished = mine.finishTime !== null;
    this.lastCount = 4;
    this.mismatch = 0;
    this.sendTimer = 0;
    this.lite = false;
    this.slowCount = 0;
    clearInterval(this.statusTimer);
    this.menu.hide();
    this.lobby.hide();
    this.game.mapSelect.close();

    const loaded = await this.game.startSession(session.mode, this);
    this.stage = 'race';
    if (this.removedMessage) return this.exit(this.removedMessage);
    if (!loaded || !this.room) return this.exit('Permainan gagal dimuat.');
    if (this.finished) {
      this.game.race.phase = 'finished';
      this.game.race.timer.seconds = mine.finishTime / 1000;
    }
    if (this.session !== session) return this.toLobby();
    this.startPursuit(session);
    await this.net.request(C.loaded, { sessionId: session.sessionId });
    if (this.pendingResults) this.showResults(this.pendingResults);
    else if (this.stage === 'race' && this.room?.status === 'lobby') this.toLobby();
  }

  startPursuit(session) {
    const online = this.game.pursuit.online;
    if (!online) return;
    online.restore(session.pursuit);
    for (const [event, data] of this.queue.splice(0)) this.onPursuit(event, data);
  }

  onPursuit(event, data) {
    if (this.stage === 'loading') {
      this.queue.push([event, data]);
      return;
    }
    if (this.stage !== 'race' && this.stage !== 'results') return;
    // Setelah hasil akhir, layar hasil tetap tampil walau room sudah kembali ke lobby.
    if (event === S.pursuitFinished && data.sessionId === this.session?.sessionId) this.stage = 'results';
    this.game.pursuit.online?.handle(event, data);
  }

  // Data pemain lokal untuk penempatan mobil.
  localPlayer() {
    const mine = this.session.players.find((p) => p.id === this.you.id);
    return { carId: mine.carId, color: mine.color, pose: mine.pose };
  }

  localProgress() {
    return { next: this.serverProgress.next, finishTime: this.serverProgress.finishTime };
  }

  async spawnRemotes() {
    this.clearRemotes();
    for (const info of this.session.players) {
      if (info.id !== this.you.id) await this.addRemote(info);
    }
  }

  async addRemote(info) {
    const gltf = await this.game.assets.loadCarModel(getCar(info.carId));
    if (this.remotes.has(info.id) || !this.session) return;
    const remote = new RemoteCar(info, gltf, this.game.map.collision);
    this.game.scenes.world.add(remote.car.group);
    this.remotes.set(info.id, remote);
    // Pemain yang menyusul setelah balapan disiapkan ikut masuk daftar peserta.
    const racers = this.game.race.racers;
    if (this.stage === 'race' && !racers.some((r) => r.id === info.id)) racers.push(this.racerFor(remote));
  }

  racerFor(remote) {
    return {
      id: remote.id, name: remote.name, physics: remote.physics, remote: true,
      next: remote.next, finishTime: remote.finishTime
    };
  }

  racers() {
    return [...this.remotes.values()].map((remote) => this.racerFor(remote));
  }

  removeRemote(id) {
    const remote = this.remotes.get(id);
    if (!remote) return;
    remote.dispose();
    this.remotes.delete(id);
    this.game.race.racers = this.game.race.racers.filter((r) => r.id !== id);
  }

  clearRemotes() {
    for (const remote of this.remotes.values()) remote.dispose();
    this.remotes.clear();
  }

  resync(session) {
    this.session = session;
    const game = this.game;
    const present = new Set(session.players.map((p) => p.id));
    for (const id of [...this.remotes.keys()]) if (!present.has(id)) this.removeRemote(id);
    for (const info of session.players) {
      if (info.id === this.you.id) {
        game.car.place(info.pose.x, info.pose.z, info.pose.yaw, game.map.collision);
        game.cameras.snap(game.car);
      } else if (!this.remotes.has(info.id)) {
        this.addRemote(info);
      }
      this.onProgress(info);
    }
    this.game.pursuit.online?.restore(session.pursuit);
  }

  onCountdown({ sessionId, startAt }) {
    if (this.session?.sessionId === sessionId) this.session.startAt = startAt;
  }

  onSnapshot({ players }) {
    if (!['loading', 'race', 'results'].includes(this.stage)) return;
    const now = this.net.serverNow();
    for (const [id, x, y, z, yaw, v, f, t] of players) {
      if (t > 0) this.remotes.get(id)?.buffer.push({ t, x, y, z, yaw, v, f }, now);
    }
  }

  onProgress({ id, next, finishTime }) {
    if (id === this.you?.id) {
      this.serverProgress = { next, finishTime };
      return;
    }
    const remote = this.remotes.get(id);
    if (!remote) return;
    if (finishTime !== null && remote.finishTime === null) this.feed.add(`${remote.name} finish!`);
    remote.next = next;
    remote.finishTime = finishTime;
    const racer = this.game.race.racers.find((r) => r.id === id);
    if (racer) Object.assign(racer, { next, finishTime });
  }

  onCorrection({ x, z, yaw }) {
    if (this.game.online !== this || !this.game.car) return;
    this.game.car.place(x, z, yaw, this.game.map.collision);
    this.game.cameras.snap(this.game.car);
    this.game.hud.toast('Posisi disinkronkan oleh server');
  }

  allowReset() {
    return performance.now() - this.lastReset >= RESET_COOLDOWN_MS;
  }

  markReset() {
    this.lastReset = performance.now();
    this.resetFlags = 3; // diulang karena paket posisi boleh hilang
  }

  // Satu langkah fisika: tabrakan dengan mobil lain dan kiriman posisi.
  fixed(dt) {
    const physics = this.game.car.physics;
    const { session, online } = this.game.pursuit;
    let impact = 0;
    for (const remote of this.remotes.values()) {
      // Ghost menembus mobil lain; pemain yang sudah gugur tidak menghalangi.
      if (session?.powerups.has('ghost') || online?.isOut(remote.id)) continue;
      const hit = collideCars(physics, remote.physics);
      if (hit > 1.5) {
        session?.bump(hit, {
          x: (physics.x + remote.physics.x) / 2, y: physics.y, z: (physics.z + remote.physics.z) / 2
        });
      }
      impact = Math.max(impact, hit);
    }
    this.sendTimer += dt;
    if (this.sendTimer >= SEND_INTERVAL) {
      this.sendTimer -= SEND_INTERVAL;
      this.sendState();
    }
    return impact;
  }

  sendState() {
    if (!this.net.online || this.stage === 'loading') return;
    const p = this.game.car.physics;
    const flags = (p.braking ? 1 : 0) | (p.reversing ? 2 : 0) | (this.game.lightsOn ? 4 : 0) | (p.drifting ? 8 : 0);
    this.net.send(C.playerInput, {
      s: ++this.seq, t: Math.round(this.net.serverNow()),
      x: round(p.x), y: round(p.y), z: round(p.z), yaw: round(p.yaw, 3), v: round(p.forwardSpeed),
      f: flags, r: this.resetFlags > 0 ? 1 : 0
    });
    if (this.resetFlags > 0) this.resetFlags--;
  }

  // Satu frame gambar: mobil lain, hitung mundur, waktu, dan info di HUD.
  frame(dt) {
    const game = this.game;
    const now = this.net.serverNow();
    for (const remote of this.remotes.values()) remote.update(now, dt, game.map.collision, game.scenes.camera);
    this.updateRace(now, dt);
    this.updateHud(dt);
  }

  updateRace(now, dt) {
    const { race, hud, audio } = this.game;
    const session = this.session;
    if (!session || race.mode !== 'race' || this.stage === 'results') return;
    if (race.phase === 'waiting') {
      if (!session.startAt) {
        hud.setBanner('Menunggu pemain lain…');
        return;
      }
      hud.setBanner('');
      const left = session.startAt - now;
      if (left <= 0) {
        race.go();
        if (left > -1500) {
          hud.countdown(0);
          audio.countdown(0);
        }
        return;
      }
      const count = Math.ceil(left / 1000);
      if (count <= 3 && count < this.lastCount) {
        this.lastCount = count;
        hud.countdown(count);
        audio.countdown(count);
      }
      return;
    }
    if (race.phase === 'running') race.timer.seconds = Math.max(0, (now - session.startAt) / 1000);
    this.reconcile(dt);
  }

  // Bila hitungan checkpoint lokal berbeda dari server, server yang benar.
  reconcile(dt) {
    const { race, hud } = this.game;
    const me = race.player;
    const server = this.serverProgress;
    if (!me || !server || me.next === server.next) {
      this.mismatch = 0;
      return;
    }
    this.mismatch += dt;
    // Server biasanya sedikit tertinggal karena latensi, jadi diberi waktu dulu.
    if (this.mismatch < (server.next < me.next ? 2.5 : 0.5)) return;
    me.next = server.next;
    me.finishTime = server.finishTime;
    if (me.finishTime === null && race.phase === 'finished') {
      race.phase = 'running';
      race.timer.start();
      this.finished = false;
      hud.setBanner('');
    }
    this.game.updateMarker();
    this.mismatch = 0;
  }

  onLocalFinish() {
    this.finished = true;
    this.game.updateMarker();
    this.game.hud.setBanner('FINISH! Menunggu pemain lain…');
    this.game.audio.checkpoint();
  }

  updateHud(dt) {
    this.hudTimer -= dt;
    if (dt > 0 && this.hudTimer > 0) return;
    this.hudTimer = 0.25;
    const { race, hud, pursuit } = this.game;
    hud.setNet(this.net.status, this.net.ping);
    if (pursuit.online) {
      pursuit.online.refresh(); // papan skor pengejaran menggantikan daftar pemain
      return;
    }
    const connected = new Map(this.room?.players.map((p) => [p.id, p.connected]));
    const list = race.mode === 'race' ? race.standings() : [race.player, ...race.racers.filter((r) => !r.isPlayer)];
    hud.setStandings(list.filter(Boolean).map((r) => ({
      name: r.isPlayer ? this.me?.name ?? 'Kamu' : r.name,
      you: !!r.isPlayer,
      finished: r.finishTime !== null,
      offline: !r.isPlayer && connected.get(r.id) === false
    })), race.mode === 'race');
  }

  // Saat jaringan lambat, kurangi detail visual yang tidak penting.
  onPing(ping) {
    this.refreshStatus();
    if (this.stage !== 'race') return;
    this.slowCount = Math.max(0, Math.min(4, this.slowCount + (ping > 300 ? 1 : ping < 200 ? -1 : 0)));
    const lite = this.lite ? this.slowCount > 0 : this.slowCount >= 3;
    if (lite === this.lite) return;
    this.lite = lite;
    const quality = this.game.renderer.quality;
    this.game.map.setQuality(lite ? { ...quality, detail: false } : quality);
    this.game.hud.toast(lite ? 'Koneksi lambat: detail visual dikurangi' : 'Koneksi membaik');
  }

  minimapDots() {
    return [...this.remotes.values()].map((r) => ({ x: r.car.render.x, z: r.car.render.z, color: r.color }));
  }

  onRaceFinished(data) {
    if (data.sessionId !== this.session?.sessionId) return;
    if (this.stage === 'loading') this.pendingResults = data;
    else if (this.stage === 'race') this.showResults(data);
  }

  showResults({ results }) {
    this.pendingResults = null;
    this.stage = 'results';
    const game = this.game;
    const mine = results.find((r) => r.id === this.you.id);
    const key = recordKey(this.session.mapId, 'race');
    let isRecord = false;
    if (mine) {
      if (mine.time !== null) isRecord = game.storage.submitRecord(key, mine.time, game.car.spec.id);
      game.data.coins += mine.reward;
      game.storage.save();
    }
    game.showResults({
      online: true,
      mode: 'race',
      time: mine?.time ?? null,
      position: mine?.position,
      reward: mine?.reward ?? 0,
      standings: results.map((r) => ({ ...r, isPlayer: r.id === this.you.id })),
      isRecord,
      best: game.data.records[key]?.time ?? null,
      coins: game.data.coins
    });
  }

  returnAll() {
    this.game.resume();
    this.net.request(C.returnToLobby);
  }

  toLobby() {
    this.session = null;
    this.game.leaveWorld();
    this.showLobby();
  }
}
