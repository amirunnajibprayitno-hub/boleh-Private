import { createScreen, bindActions, setActive } from './dom.js';
import { CARS, getCar, statBars } from '../vehicle/CarCatalog.js';

const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;

export class GarageUI {
  constructor(root, { onPreview, onSelect, onBack }) {
    this.onPreview = onPreview;
    this.preview = null;
    this.selected = null;
    this.element = createScreen(root, 'garage', `
      <header class="garage-top">
        <button class="btn small ghost" data-action="back">‹ KEMBALI</button>
        <h2>GARASI</h2>
      </header>
      <div class="garage-panel">
        <div class="car-list">
          ${CARS.map((car) => `
            <button class="car-card" data-action="preview" data-value="${car.id}">
              <i style="background:${hex(car.color)}"></i><b>${car.name}</b><small></small>
            </button>`).join('')}
        </div>
        <div class="car-detail">
          <div class="car-title"><h3></h3><p></p></div>
          <div class="stats"></div>
          <button class="btn primary" data-action="select">PILIH</button>
        </div>
      </div>`);

    bindActions(this.element, {
      preview: (id) => this.show(id),
      select: () => {
        onSelect(this.preview);
        this.selected = this.preview;
        this.show(this.preview);
      },
      back: () => onBack()
    });
  }

  open(selectedId) {
    this.selected = selectedId;
    setActive(this.element, true);
    this.show(selectedId);
  }

  close() {
    setActive(this.element, false);
  }

  show(id) {
    this.preview = id;
    const car = getCar(id);
    this.element.querySelector('.car-title h3').textContent = car.name;
    this.element.querySelector('.car-title p').textContent = car.tagline;
    this.element.querySelector('.stats').innerHTML = statBars(car).map((s) => `
      <div class="stat"><span>${s.label}</span><div><i style="width:${Math.round(s.value)}%"></i></div><b>${s.text}</b></div>`).join('');
    for (const card of this.element.querySelectorAll('.car-card')) {
      const used = card.dataset.value === this.selected;
      card.classList.toggle('previewing', card.dataset.value === id);
      card.classList.toggle('used', used);
      card.querySelector('small').textContent = used ? 'DIPAKAI' : 'TERSEDIA';
    }
    const button = this.element.querySelector('[data-action="select"]');
    button.disabled = id === this.selected;
    button.textContent = id === this.selected ? '✓ DIPAKAI' : 'PILIH';
    this.onPreview(id);
  }
}
