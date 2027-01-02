// Menu MULTIPLAYER: nama, alamat server, status, CREATE ROOM, dan JOIN ROOM.
import { createScreen, bindActions, setActive } from './dom.js';
import { MAPS } from '../world/MapCatalog.js';
import { LIMITS, MULTI_MODES } from '../../shared/protocol.js';
import { netPillMarkup, renderNetPill } from './netPill.js';

const segments = (group, options, selected) => `
  <div class="segments" data-group="${group}">
    ${options.map(([value, label]) => `
      <button data-action="choose" data-value="${value}" class="${value === selected ? 'selected' : ''}">${label}</button>`).join('')}
  </div>`;

export class MultiplayerMenu {
  constructor(root, { onCreate, onJoin, onServer, onBack }) {
    this.form = { mapId: 'mountain', mode: 'race', maxPlayers: LIMITS.maxPlayers };
    this.busy = false;
    this.status = 'DISCONNECTED';
    this.element = createScreen(root, 'mp', `
      <div class="panel wide">
        <header class="mp-head"><h2>MULTIPLAYER</h2>${netPillMarkup}</header>
        <div class="mp-columns">
          <div class="mp-column">
            <label class="mp-field">NAMA PEMAIN
              <input data-name type="text" maxlength="${LIMITS.nameMax}" autocomplete="nickname" placeholder="Nama kamu" />
            </label>
            <label class="mp-field">SERVER
              <span class="mp-row">
                <input data-server type="url" spellcheck="false" autocapitalize="off" autocomplete="off" />
                <button class="btn small" data-action="server">SAMBUNGKAN</button>
              </span>
            </label>
            <p class="mp-info" data-info></p>
            <p class="mp-note" data-note></p>
          </div>
          <div class="mp-column">
            <div class="segments mp-tabs">
              <button data-action="tab" data-value="create" class="selected">CREATE ROOM</button>
              <button data-action="tab" data-value="join">JOIN ROOM</button>
            </div>
            <div class="mp-form" data-form="create">
              <span>Peta</span>
              <div>
                ${segments('mapId', Object.entries(MAPS).filter(([, m]) => !m.soloOnly).map(([id, m]) => [id, m.name]), 'mountain')}
                <b class="mp-fixed-map" hidden>${MAPS.mega.name} (8 × 8 km)</b>
              </div>
              <span>Mode</span>${segments('mode', Object.entries(MULTI_MODES), 'race')}
              <span>Maks. pemain</span>
              <div class="stepper">
                <button data-action="max" data-value="-1" aria-label="Kurangi">−</button>
                <b data-max>${LIMITS.maxPlayers}</b>
                <button data-action="max" data-value="1" aria-label="Tambah">+</button>
              </div>
              <button class="btn primary mp-go" data-action="create">BUAT ROOM</button>
            </div>
            <div class="mp-form" data-form="join" hidden>
              <span>Kode room</span>
              <input data-code type="text" maxlength="9" placeholder="RD0000" autocapitalize="characters" autocomplete="off" spellcheck="false" />
              <button class="btn primary mp-go" data-action="join">GABUNG</button>
            </div>
          </div>
        </div>
        <p class="mp-error" role="alert"></p>
        <button class="btn ghost" data-action="back">KEMBALI</button>
      </div>`);

    const q = (s) => this.element.querySelector(s);
    this.nodes = {
      name: q('[data-name]'), server: q('[data-server]'), code: q('[data-code]'), pill: q('.net-pill'),
      info: q('[data-info]'), note: q('[data-note]'), error: q('.mp-error'), max: q('[data-max]')
    };
    const submit = {
      create: () => onCreate({ name: this.nodes.name.value, ...this.form }),
      join: () => onJoin({ name: this.nodes.name.value, code: this.nodes.code.value })
    };
    bindActions(this.element, {
      tab: (tab) => this.showTab(tab),
      choose: (value, button) => {
        this.form[button.parentElement.dataset.group] = value;
        for (const other of button.parentElement.children) other.classList.toggle('selected', other === button);
        // Extreme Pursuit punya peta sendiri.
        const pursuit = this.form.mode === 'pursuit';
        this.element.querySelector('[data-group="mapId"]').hidden = pursuit;
        this.element.querySelector('.mp-fixed-map').hidden = !pursuit;
      },
      max: (step) => {
        const next = this.form.maxPlayers + Number(step);
        this.form.maxPlayers = Math.min(LIMITS.maxPlayers, Math.max(LIMITS.minPlayers, next));
        this.nodes.max.textContent = this.form.maxPlayers;
      },
      create: submit.create,
      join: submit.join,
      server: () => onServer(this.nodes.server.value),
      back: () => onBack()
    });
    // Tombol Enter pada keyboard Android langsung mengirim formulir.
    this.element.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !event.target.matches('input')) return;
      event.target.blur();
      if (event.target === this.nodes.server) onServer(this.nodes.server.value);
      else if (this.status === 'ONLINE') submit[this.tab]();
    });
    this.tab = 'create';
  }

  showTab(tab) {
    this.tab = tab;
    this.showError('');
    for (const button of this.element.querySelectorAll('.mp-tabs button')) {
      button.classList.toggle('selected', button.dataset.value === tab);
    }
    for (const form of this.element.querySelectorAll('.mp-form')) form.hidden = form.dataset.form !== tab;
  }

  show({ name, url, code, sandboxed }) {
    if (name && !this.nodes.name.value) this.nodes.name.value = name;
    this.setUrl(url);
    this.showError('');
    this.element.classList.toggle('sandboxed', !!sandboxed);
    if (code) {
      this.nodes.code.value = code;
      this.showTab('join');
    }
    setActive(this.element, true);
  }

  hide() {
    setActive(this.element, false);
    if (this.element.contains(document.activeElement)) document.activeElement.blur();
  }

  setUrl(url) {
    this.nodes.server.value = url;
  }

  setStatus(status, ping, note) {
    this.status = status;
    renderNetPill(this.nodes.pill, status, ping);
    this.nodes.note.textContent = note;
    this.updateButtons();
  }

  setBusy(busy) {
    this.busy = busy;
    this.updateButtons();
  }

  // Buat/gabung hanya bisa ditekan bila benar-benar tersambung ke server.
  updateButtons() {
    const disabled = this.busy || this.status !== 'ONLINE';
    for (const button of this.element.querySelectorAll('.mp-go')) button.disabled = disabled;
  }

  setServerInfo(text) {
    this.nodes.info.textContent = text;
  }

  showError(message) {
    this.nodes.error.textContent = message;
  }
}
