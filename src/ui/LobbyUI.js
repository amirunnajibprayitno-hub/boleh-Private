// Lobby room: kode, daftar pemain, pengaturan host, pilihan mobil, dan tombol READY/START.
// Data dari server ditulis lewat textContent, tidak pernah sebagai HTML.
import { createScreen, bindActions, setActive, html } from './dom.js';
import { MAPS } from '../world/MapCatalog.js';
import { CARS } from '../vehicle/CarCatalog.js';
import { CAR_COLORS, LIMITS, MULTI_MODES } from '../../shared/protocol.js';
import { netPillMarkup, renderNetPill } from './netPill.js';

const hex = (color) => `#${(Number(color) >>> 0).toString(16).padStart(6, '0').slice(-6)}`;
const carName = (id) => CARS.find((c) => c.id === id)?.name ?? CARS[0].name;

export class LobbyUI {
  constructor(root, actions) {
    this.element = createScreen(root, 'lobby', `
      <div class="lobby-panel">
        <header class="lobby-head">
          <div class="lobby-code"><small>ROOM CODE</small><strong data-code></strong></div>
          <div class="lobby-share">
            <button class="btn small" data-action="copy">SALIN KODE</button>
            <button class="btn small" data-action="share">BAGIKAN</button>
          </div>
        </header>
        <div class="lobby-sub">${netPillMarkup}<span data-host></span><span data-count></span></div>
        <div class="lobby-body">
          <ul class="lobby-players"></ul>
          <div class="lobby-settings">
            <div class="lobby-line"><span>Peta</span><b data-map></b><button class="btn small" data-action="map" data-host-only>GANTI</button></div>
            <div class="lobby-line"><span>Mode</span>
              <div class="segments">
                ${Object.entries(MULTI_MODES).map(([id, label]) => `<button data-action="mode" data-value="${id}" data-host-only>${label}</button>`).join('')}
              </div>
            </div>
            <div class="lobby-line"><span>Maks.</span>
              <div class="stepper">
                <button data-action="max" data-value="-1" data-host-only aria-label="Kurangi">−</button>
                <b data-max></b>
                <button data-action="max" data-value="1" data-host-only aria-label="Tambah">+</button>
              </div>
            </div>
            <div class="lobby-line"><span>Mobil</span>
              <div class="stepper wide">
                <button data-action="car" data-value="-1" aria-label="Mobil sebelumnya">‹</button>
                <b data-car></b>
                <button data-action="car" data-value="1" aria-label="Mobil berikutnya">›</button>
              </div>
            </div>
            <div class="lobby-colors">
              ${CAR_COLORS.map((c) => `<button data-action="color" data-value="${c}" style="background:${hex(c)}" aria-label="Warna mobil"></button>`).join('')}
            </div>
          </div>
        </div>
        <p class="lobby-hint"></p>
        <p class="mp-error" role="alert"></p>
        <footer class="lobby-foot">
          <button class="btn ghost" data-action="leave">KELUAR ROOM</button>
          <button class="btn" data-action="ready">READY</button>
          <button class="btn primary" data-action="start">START GAME</button>
        </footer>
      </div>`);

    bindActions(this.element, {
      copy: () => actions.onCopy(),
      share: () => actions.onShare(),
      map: () => actions.onMap(),
      mode: (mode) => actions.onMode(mode),
      max: (step) => actions.onMax(this.room.maxPlayers + Number(step)),
      car: (step) => actions.onCar(Number(step)),
      color: (color) => actions.onColor(Number(color)),
      kick: (id, button) => this.confirmKick(button, () => actions.onKick(id)),
      ready: () => actions.onReady(!this.me.ready),
      start: () => actions.onStart(),
      leave: () => actions.onLeave()
    });
  }

  show() {
    this.showError('');
    setActive(this.element, true);
  }

  hide() {
    setActive(this.element, false);
  }

  showError(message) {
    this.element.querySelector('.mp-error').textContent = message;
  }

  setStatus(status, ping) {
    renderNetPill(this.element.querySelector('.net-pill'), status, ping);
  }

  // Ketukan pertama meminta konfirmasi agar pemain tidak terkeluarkan tak sengaja.
  confirmKick(button, kick) {
    if (button.dataset.armed) {
      kick();
      return;
    }
    button.dataset.armed = '1';
    button.textContent = 'YAKIN?';
    setTimeout(() => {
      delete button.dataset.armed;
      button.textContent = 'KICK';
    }, 2500);
  }

  render(room, youId) {
    const q = (s) => this.element.querySelector(s);
    this.room = room;
    this.me = room.players.find((p) => p.id === youId);
    const isHost = room.hostId === youId;
    const host = room.players.find((p) => p.id === room.hostId);
    q('[data-code]').textContent = room.code;
    q('[data-host]').textContent = `HOST: ${host?.name ?? '-'}`;
    q('[data-count]').textContent = `${room.players.length}/${room.maxPlayers} pemain`;

    const list = q('.lobby-players');
    list.textContent = '';
    for (const player of room.players) {
      const item = html('li', player.id === youId ? 'you' : '');
      const swatch = html('i', 'swatch');
      swatch.style.background = hex(player.color);
      const who = html('div', 'who');
      const name = html('b', '');
      name.textContent = player.id === youId ? `${player.name} (kamu)` : player.name;
      const car = html('small', '');
      car.textContent = carName(player.carId);
      who.append(name, car);
      // Host tidak perlu menekan READY: menekan START berarti siap.
      const [kind, label] = !player.connected ? ['offline', 'TERPUTUS']
        : player.id === room.hostId ? ['host', 'HOST']
        : player.ready ? ['ready', 'READY'] : ['', 'NOT READY'];
      const state = html('em', kind);
      state.textContent = label;
      item.append(swatch, who, state);
      if (isHost && player.id !== youId) {
        const kick = html('button', 'kick');
        kick.dataset.action = 'kick';
        kick.dataset.value = player.id;
        kick.textContent = 'KICK';
        item.append(kick);
      }
      list.append(item);
    }

    // Extreme Pursuit selalu berlangsung di METROPOLIS.
    const pursuit = room.mode === 'pursuit';
    q('[data-map]').textContent = pursuit ? MAPS.mega.name : MAPS[room.mapId]?.name ?? room.mapId;
    q('[data-action="map"]').hidden = pursuit;
    q('[data-max]').textContent = room.maxPlayers;
    q('[data-car]').textContent = carName(this.me?.carId);
    for (const button of this.element.querySelectorAll('[data-action="mode"]')) {
      button.classList.toggle('selected', button.dataset.value === room.mode);
    }
    for (const button of this.element.querySelectorAll('[data-action="color"]')) {
      button.classList.toggle('selected', Number(button.dataset.value) === this.me?.color);
    }
    const inLobby = room.status === 'lobby';
    for (const button of this.element.querySelectorAll('[data-host-only]')) button.disabled = !isHost || !inLobby;
    q('[data-action="max"][data-value="-1"]').disabled ||= room.maxPlayers <= Math.max(LIMITS.minPlayers, room.players.length);
    q('[data-action="max"][data-value="1"]').disabled ||= room.maxPlayers >= LIMITS.maxPlayers;

    const ready = q('[data-action="ready"]');
    ready.hidden = isHost;
    ready.disabled = !inLobby;
    ready.textContent = this.me?.ready ? 'BATAL READY' : 'READY';
    ready.classList.toggle('primary', !this.me?.ready);

    const waiting = room.players.filter((p) => p.id !== room.hostId && !p.ready).length;
    let blocker = '';
    if (!inLobby) blocker = 'Permainan sedang berlangsung…';
    else if (room.players.some((p) => !p.connected)) blocker = 'Menunggu pemain yang terputus.';
    else if (room.mode === 'race' && room.players.length < LIMITS.minPlayers) blocker = 'Bagikan kode room. Balapan butuh minimal 2 pemain.';
    else if (waiting) blocker = `Menunggu ${waiting} pemain menekan READY.`;
    const start = q('[data-action="start"]');
    start.hidden = !isHost;
    start.disabled = !!blocker;
    q('.lobby-hint').textContent = isHost
      ? blocker || 'Semua siap. Tekan START GAME.'
      : this.me?.ready ? 'Menunggu HOST memulai…' : 'Tekan READY bila sudah siap.';
    if (pursuit && isHost && !blocker && room.players.length < LIMITS.minPlayers) {
      q('.lobby-hint').textContent = 'Bisa mulai sendiri, atau bagikan kode room (sampai 8 pemain).';
    }
  }
}
