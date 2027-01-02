// Layar akhir ronde Extreme Pursuit dan papan skor di perangkat ini.
import { createScreen, bindActions, setActive, html } from '../ui/dom.js';
import { CAUSES, THREAT } from './config.js';
import { clock } from './PursuitHUD.js';

const format = (n) => Math.floor(n).toLocaleString('id-ID');

// Mengisi kotak-kotak angka: [label, nilai].
function fill(container, entries) {
  container.textContent = '';
  for (const [label, value] of entries) {
    const cell = html('div', '', '<small></small><b></b>');
    cell.querySelector('small').textContent = label;
    cell.querySelector('b').textContent = value;
    container.appendChild(cell);
  }
}

export class PursuitResult {
  constructor(root, actions) {
    this.element = createScreen(root, 'pursuit-result', `
      <div class="panel">
        <div class="px-summary">
          <div class="px-mine">
            <div class="px-cause"></div>
            <div class="px-head"><div class="px-rank"></div><div><div class="px-final"></div><div class="px-new"></div></div></div>
            <div class="px-stats"></div>
          </div>
          <div class="px-match" hidden>
            <div class="px-wait"></div>
            <ol class="px-match-board"></ol>
          </div>
        </div>
        <div class="px-leaderboard" hidden>
          <h2 class="px-board-title">PAPAN SKOR</h2>
          <div class="px-stats px-records"></div>
          <ol class="px-board"></ol>
        </div>
        <div class="panel-row">
          <button class="btn primary" data-action="again">PLAY AGAIN</button>
          <button class="btn" data-action="board">VIEW LEADERBOARD</button>
          <button class="btn ghost" data-action="menu">RETURN TO MENU</button>
        </div>
      </div>`);
    this.element.classList.add('px-result');
    this.board = [];
    this.yourPlace = null;
    bindActions(this.element, { ...actions, board: () => this.toggleBoard() });
  }

  get visible() {
    return this.element.classList.contains('active');
  }

  // online: { confirmed, match: { done, rows }, loadBoard() }
  show(result, { flags = {}, place = null, board = [] }, records, online = null) {
    const q = (s) => this.element.querySelector(s);
    this.online = online;
    this.matchKey = '';
    this.board = board;
    this.records = records;
    this.yourPlace = place;
    this.element.classList.toggle('online', !!online);
    q('.px-cause').textContent = `${CAUSES[result.cause] ?? ''} · RANK`;
    q('.px-rank').textContent = result.rank;
    q('.px-final').textContent = format(result.score);
    q('.px-new').textContent = online && !online.confirmed ? 'BELUM DIKONFIRMASI SERVER'
      : flags.score ? 'SKOR TERTINGGI BARU!' : place ? `PERINGKAT ${place} DI PERANGKAT INI` : '';
    fill(q('.px-mine .px-stats'), [
      ['WAKTU BERTAHAN', clock(result.time)], ['ANCAMAN TERTINGGI', `L${result.level} ${result.levelName}`],
      ['TOTAL DRIFT', result.drifts], ['NEAR MISS', result.nearMisses], ['LOMPATAN', result.jumps],
      ['COMBO TERTINGGI', `x${result.bestCombo}`], ['POWER-UP', result.powerups], ['LOLOS', result.escapes]
    ]);
    const again = q('[data-action="again"]');
    again.textContent = online ? 'KEMBALI KE LOBBY' : 'PLAY AGAIN';
    again.hidden = false;
    q('[data-action="menu"]').textContent = online ? 'KELUAR DARI ROOM' : 'RETURN TO MENU';
    q('.px-match').hidden = !online;
    if (online) this.setMatch(online.match);
    this.setBoard(false);
    setActive(this.element, true);
  }

  // Peringkat pertandingan online; diperbarui sampai semua pemain selesai.
  setMatch({ done, rows }) {
    if (!this.online) return;
    const q = (s) => this.element.querySelector(s);
    q('.px-wait').textContent = done ? 'HASIL PERTANDINGAN' : 'MENUNGGU PEMAIN LAIN…';
    // Kembali ke lobby baru bisa setelah pertandingan selesai.
    q('[data-action="again"]').hidden = !done;
    const key = JSON.stringify(rows);
    if (key === this.matchKey) return;
    this.matchKey = key;
    const list = q('.px-match-board');
    list.textContent = '';
    for (const row of rows) {
      const item = document.createElement('li');
      item.className = row.you ? 'you' : '';
      const state = row.status === 'alive' ? 'bertahan' : (CAUSES[row.status] ?? '').toLowerCase();
      // Nama pemain lain ditulis sebagai teks biasa.
      for (const [tag, text] of [['span', `${row.position}.`], ['span', row.name], ['small', state], ['b', format(row.score)]]) {
        item.appendChild(Object.assign(document.createElement(tag), { textContent: text }));
      }
      list.appendChild(item);
    }
  }

  toggleBoard() {
    this.setBoard(this.element.querySelector('.px-leaderboard').hidden);
  }

  setBoard(open) {
    const q = (s) => this.element.querySelector(s);
    q('.px-leaderboard').hidden = !open;
    q('.px-summary').hidden = open;
    q('[data-action="board"]').textContent = open ? 'KEMBALI KE HASIL' : 'VIEW LEADERBOARD';
    if (!open) return;
    const best = this.records;
    if (best) {
      fill(q('.px-records'), [
        ['BERTAHAN TERLAMA', clock(best.time)], ['COMBO TERBAIK', `x${Math.max(1, best.combo)}`],
        ['ANCAMAN TERTINGGI', THREAT.levels[best.level - 1]?.name ?? '-'], ['DRIFT TERBAIK', format(best.drift)]
      ]);
    }
    const { online } = this;
    q('.px-records').hidden = !!online;
    q('.px-board-title').textContent = online ? 'PAPAN SKOR ONLINE' : 'PAPAN SKOR';
    if (!online) {
      this.fillBoard(this.board, this.yourPlace);
      return;
    }
    this.fillBoard([], null, 'Memuat…');
    online.loadBoard().then((entries) => {
      if (this.online !== online) return;
      this.fillBoard(entries ?? [], null, entries ? 'Belum ada skor.' : 'Papan skor server tidak bisa dihubungi.');
    });
  }

  fillBoard(entries, yourPlace, empty = 'Belum ada skor.') {
    const list = this.element.querySelector('.px-board');
    list.textContent = '';
    list.classList.toggle('named', entries.some((e) => e.name !== undefined));
    entries.forEach((entry, i) => {
      const item = document.createElement('li');
      item.className = i + 1 === yourPlace ? 'you' : '';
      const level = THREAT.levels[entry.level - 1]?.name ?? '';
      const name = entry.name === undefined ? [] : [['span', entry.name]];
      for (const [tag, text] of [['span', `${i + 1}.`], ...name, ['span', level], ['span', clock(entry.time)], ['b', format(entry.score)]]) {
        item.appendChild(Object.assign(document.createElement(tag), { textContent: text }));
      }
      list.appendChild(item);
    });
    if (!entries.length) list.appendChild(Object.assign(document.createElement('li'), { textContent: empty }));
  }

  hide() {
    setActive(this.element, false);
  }
}
