import { createScreen, bindActions, setActive, html } from './dom.js';

const CHOICES = {
  quality: { label: 'Grafis', options: [['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH']] },
  timeOfDay: { label: 'Waktu', options: [['pagi', 'PAGI'], ['siang', 'SIANG'], ['sore', 'SORE'], ['malam', 'MALAM']] },
  showFps: { label: 'Tampilkan FPS', options: [['false', 'MATI'], ['true', 'NYALA']] }
};
const SLIDERS = {
  master: { label: 'Volume utama', min: 0, max: 1, step: 0.05 },
  music: { label: 'Musik', min: 0, max: 1, step: 0.05 },
  sfx: { label: 'Efek suara', min: 0, max: 1, step: 0.05 },
  ambient: { label: 'Suara alam', min: 0, max: 1, step: 0.05 },
  cameraDistance: { label: 'Jarak kamera', min: 0.7, max: 1.5, step: 0.05 },
  cameraHeight: { label: 'Tinggi kamera', min: 0.7, max: 1.5, step: 0.05 }
};

export class SettingsUI {
  constructor(root, { onChange, onResetCamera, onResetData, onBack }) {
    this.element = createScreen(root, 'settings', `
      <div class="panel">
        <h2>PENGATURAN</h2>
        <div class="settings-list"></div>
        <p class="settings-note"></p>
        <div class="panel-row">
          <button class="btn ghost" data-action="camera">RESET KAMERA</button>
          <button class="btn ghost" data-action="data">HAPUS PROGRES</button>
          <button class="btn primary" data-action="back">SELESAI</button>
        </div>
      </div>`);
    const list = this.element.querySelector('.settings-list');
    for (const [key, def] of Object.entries(CHOICES)) {
      list.appendChild(html('div', 'setting', `<span>${def.label}</span><div class="segments">${def.options
        .map(([value, label]) => `<button data-action="choose" data-key="${key}" data-value="${value}">${label}</button>`)
        .join('')}</div>`));
    }
    for (const [key, def] of Object.entries(SLIDERS)) {
      list.appendChild(html('label', 'setting', `<span>${def.label}</span>
        <input type="range" data-key="${key}" min="${def.min}" max="${def.max}" step="${def.step}"><b></b>`));
    }
    list.addEventListener('input', (event) => {
      const input = event.target.closest('input[type="range"]');
      if (!input) return;
      onChange(input.dataset.key, Number(input.value));
      this.refresh();
    });
    bindActions(this.element, {
      choose: (value, target) => {
        const key = target.dataset.key;
        onChange(key, key === 'showFps' ? value === 'true' : value);
        this.refresh();
      },
      camera: () => {
        onResetCamera();
        this.refresh();
        this.note('Kamera dikembalikan ke pengaturan awal.');
      },
      data: (_, button) => {
        // Ketuk dua kali agar tidak terhapus tidak sengaja.
        if (button.dataset.confirm) {
          delete button.dataset.confirm;
          button.textContent = 'HAPUS PROGRES';
          onResetData();
          this.refresh();
          this.note('Koin, rekor, dan pengaturan sudah dihapus.');
        } else {
          button.dataset.confirm = '1';
          button.textContent = 'KETUK LAGI';
        }
      },
      back: () => onBack()
    });
  }

  note(text) {
    this.element.querySelector('.settings-note').textContent = text;
  }

  refresh() {
    const settings = this.settings();
    for (const button of this.element.querySelectorAll('[data-action="choose"]')) {
      button.classList.toggle('selected', String(settings[button.dataset.key]) === button.dataset.value);
    }
    for (const input of this.element.querySelectorAll('input[type="range"]')) {
      input.value = settings[input.dataset.key];
      input.nextElementSibling.textContent = `${Math.round(settings[input.dataset.key] * 100)}%`;
    }
  }

  open(getSettings, persistent) {
    this.settings = getSettings;
    this.refresh();
    this.note(persistent ? '' : 'Penyimpanan browser tidak tersedia: pengaturan hanya berlaku sesi ini.');
    setActive(this.element, true);
  }

  close() {
    setActive(this.element, false);
  }
}
