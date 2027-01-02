// HUD dalam game: info balapan, speedometer, peta mini, panah checkpoint, dan tombol cepat.
import { createScreen, bindActions, setActive } from './dom.js';

const ICONS = {
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  camera: 'M4 7h4l2-2h4l2 2h4v12H4zm8 2.500a3.500 3.500 0 1 0 .001 7z',
  reset: 'M12 5a7 7 0 1 1-6.600 9.400h2.300A5 5 0 1 0 12 7v3L7 6l5-4z',
  lights: 'M13 6c4 0 7 2.500 7 6s-3 6-7 6zM3 8h7v1.600H3zm0 3.200h7v1.600H3zm0 3.200h7V16H3z'
};
const button = (action, label) => `
  <button class="hud-button" data-action="${action}" aria-label="${label}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[action]}"/></svg><span>${label}</span>
  </button>`;

export class HUD {
  constructor(root, actions) {
    this.element = createScreen(root, 'hud', `
      <div class="hud-info">
        <div class="hud-mode"></div>
        <div class="hud-race">
          <div class="hud-timer">00:00.00</div>
          <div class="hud-row"><span>CHECKPOINT <b data-cp>0/0</b></span><span data-pos-wrap>POSISI <b data-pos>1/1</b></span></div>
          <div class="hud-record"></div>
        </div>
        <canvas class="minimap" width="200" height="200"></canvas>
      </div>
      <div class="hud-buttons">
        ${button('pause', 'JEDA')}${button('camera', 'KAMERA')}${button('reset', 'RESET')}${button('lights', 'LAMPU')}
      </div>
      <div class="hud-arrow"><svg viewBox="0 0 24 24"><path d="M12 2l8 18-8-5-8 5z"/></svg><span></span></div>
      <div class="speedometer">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle class="dial" cx="60" cy="60" r="50" pathLength="100"/>
          <circle class="needle" cx="60" cy="60" r="50" pathLength="100"/>
        </svg>
        <div class="speed-value">0</div><div class="speed-unit">KM/H</div><div class="gear">N</div>
      </div>
      <div class="toast"></div>
      <div class="area-banner"></div>
      <div class="hud-online"><span class="hud-net"></span><ul class="hud-standings"></ul></div>
      <div class="hud-banner"></div>
      <div class="countdown"></div>
      <div class="fps"></div>`);
    bindActions(this.element, actions);
    const q = (s) => this.element.querySelector(s);
    this.nodes = {
      mode: q('.hud-mode'), race: q('.hud-race'), timer: q('.hud-timer'), cp: q('[data-cp]'),
      pos: q('[data-pos]'), posWrap: q('[data-pos-wrap]'), record: q('.hud-record'),
      arrow: q('.hud-arrow'), arrowIcon: q('.hud-arrow svg'), arrowText: q('.hud-arrow span'),
      speed: q('.speed-value'), gear: q('.gear'), needle: q('.needle'), toast: q('.toast'),
      countdown: q('.countdown'), fps: q('.fps'), map: q('.minimap'), area: q('.area-banner'),
      online: q('.hud-online'), net: q('.hud-net'), standings: q('.hud-standings'), banner: q('.hud-banner'),
      lights: q('[data-action="lights"]')
    };
    this.map = this.nodes.map.getContext('2d');
    this.cache = new Map();
  }

  // Hanya menyentuh DOM bila nilainya berubah.
  set(key, value) {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    this.nodes[key].textContent = value;
  }

  show() {
    setActive(this.element, true);
  }

  hide() {
    setActive(this.element, false);
  }

  configure({ mode, racing, hasRivals, record }) {
    this.set('mode', mode);
    this.nodes.race.style.display = racing ? '' : 'none';
    this.nodes.posWrap.style.display = hasRivals ? '' : 'none';
    this.set('record', record ? `Rekor ${record}` : '');
    this.nodes.arrow.style.display = racing ? '' : 'none';
    this.nodes.countdown.className = 'countdown';
    this.nodes.toast.className = 'toast';
    this.nodes.area.className = 'area-banner';
    this.nodes.online.classList.remove('on');
    this.standingsKey = '';
    this.setBanner('');
  }

  setBanner(text) {
    this.set('banner', text);
  }

  // Status koneksi dan daftar pemain hanya tampil pada sesi online.
  setNet(status, ping) {
    this.nodes.online.classList.add('on');
    this.nodes.net.dataset.status = status;
    this.set('net', status === 'ONLINE' && ping !== null ? `ONLINE ${ping} ms` : status);
  }

  setStandings(list, ranked) {
    const key = JSON.stringify([list, ranked]);
    if (key === this.standingsKey) return;
    this.standingsKey = key;
    this.nodes.standings.textContent = '';
    list.forEach((entry, i) => {
      const item = document.createElement('li');
      item.className = `${entry.you ? 'you' : ''} ${entry.offline ? 'offline' : ''}`;
      const mark = entry.offline ? ' (terputus)' : entry.finished ? ' ✓' : '';
      item.textContent = `${ranked ? `${i + 1}. ` : ''}${entry.name}${mark}`;
      this.nodes.standings.append(item);
    });
  }

  setRace({ time, checkpoint, total, position, racers }) {
    this.set('timer', time);
    this.set('cp', `${checkpoint}/${total}`);
    this.set('pos', `${position}/${racers}`);
  }

  setSpeed(kmh, gear, maxKmh) {
    this.set('speed', String(Math.round(kmh)));
    this.set('gear', gear);
    const fraction = Math.min(1, kmh / maxKmh);
    this.nodes.needle.style.strokeDasharray = `${(fraction * 75).toFixed(1)} 100`;
  }

  setArrow(angle, distance) {
    this.nodes.arrowIcon.style.transform = `rotate(${-angle}rad)`;
    this.set('arrowText', `${Math.round(distance)} m`);
  }

  setLightsActive(on) {
    this.nodes.lights.classList.toggle('on', on);
  }

  toast(message) {
    const node = this.nodes.toast;
    node.textContent = message;
    node.className = 'toast show';
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (node.className = 'toast'), 2000);
  }

  countdown(value) {
    const node = this.nodes.countdown;
    node.textContent = value > 0 ? value : 'MULAI!';
    node.className = 'countdown';
    void node.offsetWidth; // ulang animasi
    node.className = `countdown show${value > 0 ? '' : ' go'}`;
  }

  showArea(name) {
    const node = this.nodes.area;
    node.textContent = name;
    node.className = 'area-banner show';
    clearTimeout(this.areaTimer);
    this.areaTimer = setTimeout(() => (node.className = 'area-banner'), 2600);
  }

  setFps(text) {
    this.set('fps', text);
  }

  // Peta mini berorientasi arah mobil (atas = depan). `others` = lawan atau teman.
  drawMap(player, others, checkpoint, path, minimap) {
    const ctx = this.map;
    const size = this.nodes.map.width;
    const half = size / 2;
    const scale = size / (230 * (minimap.scale || 1));
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12,13,17,0.72)';
    ctx.fill();
    ctx.clip();
    ctx.translate(half, half + size * 0.1);
    ctx.rotate(player.yaw);
    // Koordinat peta: (-x, -z).
    ctx.scale(scale, scale);
    ctx.translate(player.x, player.z);

    const trace = (points, closed) => {
      ctx.beginPath();
      points.forEach((p, i) => (i ? ctx.lineTo(-p.x, -p.z) : ctx.moveTo(-p.x, -p.z)));
      if (closed) ctx.closePath();
    };
    ctx.fillStyle = '#1f6f94';
    // Peta besar hanya memberikan jalan di sekitar pemain.
    const near = minimap.query?.(player.x, player.z, size / 2 / scale + 60) ?? minimap;
    for (const polygon of near.water) {
      trace(polygon, true);
      ctx.fill();
    }
    ctx.strokeStyle = '#6b707c';
    ctx.lineJoin = 'round';
    for (const road of near.roads) {
      ctx.lineWidth = road.width;
      trace(road.points, road.closed);
      ctx.stroke();
    }
    if (path) {
      ctx.strokeStyle = 'rgba(255,122,24,0.85)';
      ctx.lineWidth = 5;
      trace(path.points);
      ctx.stroke();
    }
    const dot = (x, z, color, radius) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(-x, -z, radius / scale, 0, Math.PI * 2);
      ctx.fill();
    };
    const finish = minimap.finish;
    if (finish) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(-finish.x - 6, -finish.z - 6, 12, 12);
      ctx.fillStyle = '#111';
      ctx.fillRect(-finish.x - 6, -finish.z - 6, 6, 6);
      ctx.fillRect(-finish.x, -finish.z, 6, 6);
    }
    if (checkpoint) {
      // Checkpoint di luar jangkauan ditempel di tepi lingkaran supaya arahnya tetap terlihat.
      const limit = (half * 0.74) / scale;
      const distance = Math.hypot(checkpoint.x - player.x, checkpoint.z - player.z);
      const k = distance > limit ? limit / distance : 1;
      dot(player.x + (checkpoint.x - player.x) * k, player.z + (checkpoint.z - player.z) * k,
        checkpoint.finish ? '#38e07b' : '#ffd21f', 8);
    }
    const reach = (half * 0.74) / scale;
    for (const other of others) {
      // Penanda penting di luar jangkauan ditempel di tepi lingkaran.
      const distance = Math.hypot(other.x - player.x, other.z - player.z);
      const k = other.edge && distance > reach ? reach / distance : 1;
      dot(player.x + (other.x - player.x) * k, player.z + (other.z - player.z) * k, other.color || '#4aa3ff',
        (other.radius ?? 5.5) * (k < 1 ? 0.75 : 1));
    }
    ctx.restore();

    ctx.save();
    ctx.translate(half, half + size * 0.1);
    ctx.fillStyle = '#ff2d20';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
