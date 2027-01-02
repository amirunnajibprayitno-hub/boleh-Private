import { createScreen, bindActions, setActive } from './dom.js';

export class PauseMenu {
  constructor(root, actions) {
    this.element = createScreen(root, 'pause', `
      <div class="panel narrow">
        <h2>JEDA</h2>
        <p class="pause-note" hidden>Permainan online tetap berjalan.</p>
        <button class="btn primary" data-action="resume">LANJUTKAN</button>
        <button class="btn" data-action="restart">ULANGI</button>
        <button class="btn" data-action="garage">GARASI</button>
        <button class="btn" data-action="settings">PENGATURAN</button>
        <button class="btn" data-action="lobby" hidden>SEMUA KE LOBBY</button>
        <button class="btn" data-action="surrender" hidden>MENYERAH (LIHAT HASIL)</button>
        <button class="btn ghost" data-action="menu">KEMBALI KE MENU</button>
      </div>`);
    bindActions(this.element, actions);
  }

  configure({ online, host, pursuit = false }) {
    const q = (s) => this.element.querySelector(s);
    q('h2').textContent = online ? 'MENU' : 'JEDA';
    q('.pause-note').hidden = !online;
    q('[data-action="restart"]').hidden = online;
    q('[data-action="garage"]').hidden = online;
    q('[data-action="lobby"]').hidden = !(online && host);
    q('[data-action="surrender"]').hidden = !pursuit;
    q('[data-action="menu"]').textContent = online ? 'KELUAR DARI ROOM' : 'KEMBALI KE MENU';
  }

  show() {
    setActive(this.element, true);
  }

  hide() {
    setActive(this.element, false);
  }
}
