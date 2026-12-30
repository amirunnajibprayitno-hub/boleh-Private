import { createScreen, setActive } from './dom.js';

export class LoadingScreen {
  constructor(root) {
    this.element = createScreen(root, 'loading', `
      <h1 class="logo">REAL DRIVE <em>3D</em></h1>
      <div class="progress"><i></i></div>
      <p><b data-percent>0%</b> <span data-label></span></p>
      <p class="loading-tip">Tahan REM saat mobil berhenti untuk mundur.</p>`);
  }

  show() {
    this.progress(0, 'Memulai');
    setActive(this.element, true);
  }

  progress(fraction, label) {
    const percent = Math.round(fraction * 100);
    this.element.querySelector('.progress i').style.width = `${percent}%`;
    this.element.querySelector('[data-percent]').textContent = `${percent}%`;
    this.element.querySelector('[data-label]').textContent = label;
  }

  hide() {
    setActive(this.element, false);
  }
}
