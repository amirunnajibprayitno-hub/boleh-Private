// HUD khusus Extreme Pursuit (ditempel di atas HUD biasa).
import { html } from '../ui/dom.js';
import { POWERUPS } from './config.js';

const format = (n) => Math.floor(n).toLocaleString('id-ID');
export const clock = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;

export class PursuitHUD {
  constructor(root) {
    this.element = html('div', 'px-hud', `
      <div class="px-vignette"></div>
      <div class="px-top">
        <div class="px-score">0</div>
        <div class="px-line"><span class="px-time">00:00</span><span class="px-threat">L1 POLICE</span></div>
        <div class="px-progress"><i></i></div>
        <div class="px-intensity" aria-label="Intensitas kejaran"><i></i><i></i><i></i><i></i><i></i></div>
      </div>
      <div class="px-side">
        <div class="px-combo"><b>x1</b><small>COMBO</small><span><i></i></span></div>
        <div class="px-count">PENGEJAR <b>0</b></div>
        <div class="px-record"></div>
        <div class="px-live" hidden><div class="px-net"></div><ol></ol></div>
      </div>
      <div class="px-car">
        <div class="px-durability"><span>MOBIL</span><b>100%</b></div>
        <div class="px-bar"><i></i></div>
        <div class="px-parts"><span data-part="body">BODI</span><span data-part="engine">MESIN</span><span data-part="tires">BAN</span></div>
      </div>
      <div class="px-powers"></div>
      <div class="px-popups"></div>
      <div class="px-banner"><small></small><b></b></div>
      <div class="px-bust"><span>TERTANGKAP!</span><i></i></div>
      <div class="px-radar"><svg viewBox="0 0 24 24"><path d="M12 2l8 18-8-5-8 5z"/></svg><span></span></div>
      <div class="px-hint">REM + BELOK = DRIFT</div>`);
    root.appendChild(this.element);
    const q = (s) => this.element.querySelector(s);
    this.nodes = {
      vignette: q('.px-vignette'), score: q('.px-score'), time: q('.px-time'), threat: q('.px-threat'),
      progress: q('.px-progress i'), intensity: [...this.element.querySelectorAll('.px-intensity i')],
      combo: q('.px-combo'), multiplier: q('.px-combo b'), comboBar: q('.px-combo i'),
      count: q('.px-count b'), record: q('.px-record'), durability: q('.px-durability b'), bar: q('.px-bar i'),
      parts: [...this.element.querySelectorAll('.px-parts span')], powers: q('.px-powers'),
      popups: q('.px-popups'), banner: q('.px-banner'), bannerSmall: q('.px-banner small'), bannerBig: q('.px-banner b'),
      bust: q('.px-bust'), bustBar: q('.px-bust i'), radar: q('.px-radar'), radarIcon: q('.px-radar svg'),
      radarText: q('.px-radar span'), hint: q('.px-hint'), live: q('.px-live'), net: q('.px-net'),
      liveList: q('.px-live ol')
    };
    this.official = null; // online: skor resmi dari server
    this.liveKey = '';
    this.cache = new Map();
    this.powerNodes = new Map();
  }

  set(key, value, apply) {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    if (apply) apply(value);
    else this.nodes[key].textContent = value;
  }

  // Papan skor pertandingan: empat teratas, ditambah diri sendiri bila di luar itu.
  setLive(rows, status, ping) {
    this.nodes.live.hidden = !rows;
    this.nodes.record.hidden = !!rows;
    if (!rows) return;
    this.set('net', status === 'ONLINE' && ping !== null ? `ONLINE ${ping} ms` : status);
    const shown = rows.slice(0, 4);
    const mine = rows.find((r) => r.you);
    if (mine && !shown.includes(mine)) shown.push(mine);
    const key = JSON.stringify(shown.map((r) => [r.position, r.name, r.score, r.level, r.status, r.offline, r.you]));
    if (key === this.liveKey) return;
    this.liveKey = key;
    this.nodes.liveList.textContent = '';
    for (const row of shown) {
      const item = html('li', `${row.you ? 'you' : ''} ${row.status !== 'alive' ? 'out' : ''} ${row.offline ? 'offline' : ''}`);
      const mark = row.status !== 'alive' ? '✖' : row.offline ? '…' : `L${row.level}`;
      // Nama pemain lain ditulis sebagai teks biasa.
      for (const [tag, text] of [['span', `${row.position}. ${row.name}`], ['small', mark], ['b', format(row.score)]]) {
        item.appendChild(Object.assign(document.createElement(tag), { textContent: text }));
      }
      this.nodes.liveList.appendChild(item);
    }
  }

  setOfficial(score) {
    this.official = score;
  }

  reset(record) {
    this.cache.clear();
    this.official = null;
    this.liveKey = '';
    this.setLive(null);
    this.nodes.popups.textContent = '';
    this.nodes.powers.textContent = '';
    this.powerNodes.clear();
    this.nodes.banner.className = 'px-banner';
    this.nodes.record.textContent = record ? `REKOR ${format(record)}` : '';
    this.nodes.hint.className = 'px-hint show';
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => (this.nodes.hint.className = 'px-hint'), 7000);
    this.element.classList.add('on');
  }

  hide() {
    this.element.classList.remove('on');
    clearTimeout(this.bannerTimer);
  }

  update(session, car) {
    const { score, damage, threat, powerups } = session;
    this.set('score', format(this.official ?? score.total));
    this.set('time', clock(session.time));
    const level = threat.current;
    this.set('threat', `L${level.level} ${level.name}`, (text) => {
      this.nodes.threat.textContent = text;
      this.nodes.threat.style.background = level.color;
      this.nodes.progress.style.background = threat.next?.color ?? level.color;
    });
    this.set('progress', Math.round(threat.progress * 100), (v) => (this.nodes.progress.style.width = `${v}%`));
    this.set('intensity', Math.ceil(session.intensity * 5 - 0.05), (v) => {
      this.nodes.intensity.forEach((bar, i) => bar.classList.toggle('on', i < v));
    });
    this.set('multiplier', `x${score.multiplier}`, (text) => {
      this.nodes.multiplier.textContent = text;
      this.nodes.combo.classList.toggle('active', score.multiplier > 1);
    });
    this.set('comboBar', Math.round(score.comboLeft * 100), (v) => (this.nodes.comboBar.style.width = `${v}%`));
    this.set('count', String(session.pursuerCount));
    const durability = Math.ceil(damage.durability);
    this.set('durability', durability, (v) => {
      this.nodes.durability.textContent = `${v}%`;
      this.nodes.bar.style.width = `${v}%`;
      this.nodes.bar.style.background = v > 55 ? 'var(--green)' : v > 28 ? 'var(--orange)' : 'var(--red)';
    });
    for (const part of this.nodes.parts) {
      const value = damage[part.dataset.part];
      this.set(`part-${part.dataset.part}`, value > 66 ? 'ok' : value > 33 ? 'warn' : 'bad', (state) => (part.className = state));
    }
    this.updatePowers(powerups);
    this.set('bust', Math.round(session.bust * 100), (v) => {
      this.nodes.bust.classList.toggle('show', v > 0);
      this.nodes.bustBar.style.width = `${v}%`;
    });

    const radar = session.radar;
    this.set('radarOn', !!radar, (v) => this.nodes.radar.classList.toggle('show', v));
    if (radar) {
      const dx = radar.x - car.x;
      const dz = radar.z - car.z;
      const sin = Math.sin(car.yaw);
      const cos = Math.cos(car.yaw);
      this.nodes.radarIcon.style.transform = `rotate(${-Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos)}rad)`;
      this.set('radarText', `${Math.round(Math.hypot(dx, dz))} m`);
    }
    // Tepi layar berkedip saat pengejar menempel.
    const close = session.director.units.some((u) => !u.retire && u.distance < 22);
    const pulse = session.director.saucers.some((s) => s.charge > 0);
    this.set('vignette', pulse ? 'alien' : close ? level.name.toLowerCase() : '', (v) => (this.nodes.vignette.className = `px-vignette ${v}`));
  }

  updatePowers(powerups) {
    for (const [type, left] of powerups.active) {
      let entry = this.powerNodes.get(type);
      if (!entry) {
        const def = POWERUPS[type];
        const node = html('div', 'px-power', '<b></b><span></span><i></i>');
        node.style.borderColor = hex(def.color);
        node.querySelector('b').textContent = def.name;
        node.querySelector('i').style.background = hex(def.color);
        this.nodes.powers.appendChild(node);
        entry = { node, time: node.querySelector('span'), bar: node.querySelector('i'), last: -1, duration: def.duration };
        this.powerNodes.set(type, entry);
      }
      const shown = Math.ceil(left * 5);
      if (shown !== entry.last) {
        entry.last = shown;
        entry.time.textContent = `${Math.ceil(left)}s`;
        entry.bar.style.width = `${(left / entry.duration) * 100}%`;
      }
    }
    for (const [type, entry] of this.powerNodes) {
      if (powerups.active.has(type)) continue;
      entry.node.remove();
      this.powerNodes.delete(type);
    }
  }

  popup(label, points, multiplier = 1, kind = '') {
    const node = html('div', `px-popup ${kind}`);
    node.textContent = points ? `${label} +${format(points)}` : label;
    if (multiplier > 1) node.appendChild(html('b', '', `x${multiplier}`));
    this.nodes.popups.appendChild(node);
    while (this.nodes.popups.children.length > 4) this.nodes.popups.firstChild.remove();
    setTimeout(() => node.remove(), 1500);
  }

  banner(small, big, color) {
    const node = this.nodes.banner;
    this.nodes.bannerSmall.textContent = small;
    this.nodes.bannerBig.textContent = big;
    node.style.setProperty('--level', color);
    node.className = 'px-banner';
    void node.offsetWidth;
    node.className = 'px-banner show';
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => (node.className = 'px-banner'), 3200);
  }

  damageFlash() {
    this.element.classList.remove('hurt');
    void this.element.offsetWidth;
    this.element.classList.add('hurt');
  }
}
