// Halaman pemilihan peta, dipakai menu utama dan host di lobby multiplayer.
import { createScreen, bindActions, setActive } from './dom.js';
import { MAPS } from '../world/MapCatalog.js';
import cityPreview from '../assets/map-city.jpg';
import mountainPreview from '../assets/map-mountain.jpg';

const PREVIEWS = { city: cityPreview, mountain: mountainPreview };
const SOLO_MODES = 'Free Drive · Time Trial · Race AI · Multiplayer';

export class MapSelect {
  constructor(root) {
    this.element = createScreen(root, 'maps', `
      <div class="panel wide">
        <h2>PILIH MAP</h2>
        <div class="map-list">
          ${Object.entries(MAPS).map(([id, map]) => `
            <article class="map-card" data-map="${id}">
              <img src="${PREVIEWS[id]}" alt="Pratinjau ${map.name}" />
              <div>
                <b>${map.name}</b>
                <p>${map.description}</p>
                <small>${map.checkpoints} checkpoint · ${SOLO_MODES}</small>
              </div>
              <button class="btn" data-action="pick" data-value="${id}">PILIH MAP</button>
            </article>`).join('')}
        </div>
        <button class="btn ghost" data-action="close">KEMBALI</button>
      </div>`);
    bindActions(this.element, {
      pick: (id) => {
        this.close();
        this.onPick?.(id);
      },
      close: () => this.close()
    });
  }

  open(selected, onPick) {
    this.onPick = onPick;
    for (const card of this.element.querySelectorAll('.map-card')) {
      const current = card.dataset.map === selected;
      card.classList.toggle('selected', current);
      const button = card.querySelector('button');
      button.textContent = current ? '✓ DIPILIH' : 'PILIH MAP';
      button.classList.toggle('primary', !current);
    }
    setActive(this.element, true);
  }

  close() {
    setActive(this.element, false);
  }
}
