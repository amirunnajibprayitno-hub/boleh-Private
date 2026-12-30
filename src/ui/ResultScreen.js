import { createScreen, bindActions, setActive } from './dom.js';
import { RaceTimer } from '../racing/RaceTimer.js';

export class ResultScreen {
  constructor(root, actions) {
    this.element = createScreen(root, 'result', `
      <div class="panel">
        <h2></h2>
        <div class="result-time"></div>
        <div class="result-badges"></div>
        <ol class="result-table"></ol>
        <div class="panel-row">
          <button class="btn primary" data-action="again">MAIN LAGI</button>
          <button class="btn ghost" data-action="menu">KEMBALI KE MENU</button>
        </div>
      </div>`);
    bindActions(this.element, actions);
  }

  show({ mode, time, position, reward, standings, isRecord, best, coins, online = false }) {
    const q = (s) => this.element.querySelector(s);
    const finished = time !== null;
    q('h2').textContent = mode !== 'race' ? 'FINISH!'
      : !finished ? 'BALAPAN SELESAI'
      : position === 1 ? 'KAMU MENANG!' : `FINISH POSISI ${position}`;
    q('.result-time').textContent = finished ? RaceTimer.format(time) : 'BELUM FINISH';
    const badges = q('.result-badges');
    badges.textContent = '';
    const badge = (text, kind = '') => badges.append(Object.assign(document.createElement('span'), {
      className: `badge ${kind}`, textContent: text
    }));
    badge(`+${reward} KOIN`, 'coin');
    badge(`TOTAL ${coins.toLocaleString('id-ID')}`);
    if (isRecord) badge('REKOR BARU!', 'record');
    else if (best !== null) badge(`REKOR ${RaceTimer.format(best)}`);

    // Nama pemain lain ditulis sebagai teks biasa.
    const table = q('.result-table');
    table.textContent = '';
    if (mode === 'race') {
      for (const row of standings) {
        const item = document.createElement('li');
        item.className = row.isPlayer ? 'you' : '';
        for (const [tag, text] of [['b', row.position], ['span', row.name], ['em', row.time === null ? 'belum finish' : RaceTimer.format(row.time)]]) {
          item.append(Object.assign(document.createElement(tag), { textContent: text }));
        }
        table.append(item);
      }
    }
    q('[data-action="again"]').textContent = online ? 'KEMBALI KE LOBBY' : 'MAIN LAGI';
    q('[data-action="menu"]').textContent = online ? 'KELUAR DARI ROOM' : 'KEMBALI KE MENU';
    setActive(this.element, true);
  }

  hide() {
    setActive(this.element, false);
  }
}
