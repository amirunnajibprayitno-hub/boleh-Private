import { createScreen, bindActions, setActive } from './dom.js';
import { MAPS, recordKey } from '../world/MapCatalog.js';

export const MODES = {
  free: { name: 'FREE DRIVE', description: 'Jelajahi peta bebas tanpa batas waktu.' },
  timetrial: { name: 'TIME TRIAL', description: 'Lewati 11 checkpoint secepat mungkin dan pecahkan rekor.' },
  race: { name: 'RACE', description: 'Balapan satu putaran melawan 3 mobil AI.' },
  pursuit: { name: 'EXTREME PURSUIT', description: 'Bertahan dari polisi, FBI, militer, dan alien. Raih skor setinggi mungkin.' }
};

export class MainMenu {
  constructor(root, { onStart, onGarage, onMode, onSettings, onFullscreen, onMaps, onMultiplayer, onPursuit }) {
    this.startAfterMode = false;
    this.element = createScreen(root, 'menu', `
      <header class="menu-top">
        <div class="coins" aria-label="Koin"><i></i><b data-coins>0</b> KOIN</div>
        <button class="btn small ghost" data-action="fullscreen">LAYAR PENUH</button>
        <claude-share></claude-share>
      </header>
      <div class="menu-column">
        <h1 class="logo">REAL DRIVE <em>3D</em></h1>
        <p class="tagline">ULTIMATE URBAN RACING EXPERIENCE</p>
        <nav>
          <button class="btn primary big" data-action="start">MULAI<small data-mode-label></small></button>
          <button class="btn pursuit" data-action="pursuit">EXTREME PURSUIT</button>
          <button class="btn" data-action="garage">GARASI</button>
          <button class="btn" data-action="modes">PILIH MODE</button>
          <button class="btn" data-action="maps">PILIH MAP</button>
          <button class="btn online" data-action="multiplayer">MULTIPLAYER</button>
          <button class="btn" data-action="settings">PENGATURAN</button>
          <button class="btn" data-action="info">INFORMASI</button>
        </nav>
      </div>`);

    this.modePanel = createScreen(root, 'panel', `
      <div class="panel">
        <h2>PILIH MODE</h2>
        <div class="mode-list">
          ${Object.entries(MODES).map(([id, m]) => `
            <button class="mode-card" data-action="mode" data-value="${id}">
              <b>${m.name}</b><span>${m.description}</span><small data-record="${id}"></small>
            </button>`).join('')}
        </div>
        <button class="btn ghost" data-action="close">KEMBALI</button>
      </div>`);

    this.infoPanel = createScreen(root, 'panel', `
      <div class="panel">
        <h2>INFORMASI</h2>
        <div class="info-text">
          <h3>Kontrol sentuh</h3>
          <p><b>GAS</b> maju. <b>REM</b> mengerem; tahan saat berhenti untuk mundur. <b>KIRI/KANAN</b> belok. Rem sambil belok di kecepatan tinggi untuk drift ringan.</p>
          <p>Tombol atas: jeda, ganti kamera, reset mobil, dan lampu.</p>
          <h3>Keyboard</h3>
          <p>WASD / panah, C kamera, R reset, L lampu, P jeda.</p>
          <h3>Extreme Pursuit</h3>
          <p>Bertahan selama mungkin. Skor dari waktu, drift (rem + belok, boleh sambil gas), nyaris menabrak, lompatan, ngebut, dan lolos dari pengejar. Aksi beruntun menaikkan combo sampai x5. Ambil kiriman dari langit (titik kuning di peta mini). Berhenti di dekat pengejar berarti tertangkap.</p>
          <h3>Balapan</h3>
          <p>Ikuti pilar oranye dan panah penunjuk secara berurutan. Pilar hijau adalah garis finish. Koin didapat setiap kali finish.</p>
          <h3>Tentang</h3>
          <p>REAL DRIVE 3D v1.0 — dibuat dengan Three.js. Huruf Barlow Condensed (SIL OFL). Semua model, tekstur, dan suara dibuat secara prosedural.</p>
        </div>
        <button class="btn ghost" data-action="close">KEMBALI</button>
      </div>`);

    bindActions(this.element, {
      start: () => onStart(),
      pursuit: () => onPursuit(),
      garage: () => onGarage(),
      modes: () => this.openModes(false),
      settings: () => onSettings(),
      maps: () => onMaps(),
      multiplayer: () => onMultiplayer(),
      info: () => setActive(this.infoPanel, true),
      fullscreen: () => onFullscreen()
    });
    bindActions(this.modePanel, {
      mode: (mode) => {
        setActive(this.modePanel, false);
        onMode(mode);
        if (this.startAfterMode) onStart();
      },
      close: () => setActive(this.modePanel, false)
    });
    bindActions(this.infoPanel, { close: () => setActive(this.infoPanel, false) });
  }

  openModes(startAfter) {
    this.startAfterMode = startAfter;
    setActive(this.modePanel, true);
  }

  refresh({ coins, mode, records, selectedMap, pursuit }, format) {
    this.element.querySelector('[data-coins]').textContent = coins.toLocaleString('id-ID');
    // Extreme Pursuit selalu dimainkan di METROPOLIS.
    const map = MAPS[mode === 'pursuit' ? 'mega' : selectedMap].name;
    this.element.querySelector('[data-mode-label]').textContent = mode ? `${MODES[mode].name} · ${map}` : `PILIH MODE · ${map}`;
    for (const node of this.modePanel.querySelectorAll('[data-record]')) {
      const record = records[recordKey(selectedMap, node.dataset.record)];
      node.textContent = record ? `Rekor: ${format(record.time)}` : '';
      if (node.dataset.record === 'pursuit' && pursuit.score) {
        node.textContent = `Skor tertinggi: ${Math.floor(pursuit.score).toLocaleString('id-ID')}`;
      }
    }
    for (const card of this.modePanel.querySelectorAll('.mode-card')) {
      card.classList.toggle('selected', card.dataset.value === mode);
    }
  }

  show() {
    setActive(this.element, true);
  }

  hide() {
    setActive(this.element, false);
    setActive(this.modePanel, false);
    setActive(this.infoPanel, false);
  }
}
