// Menggabungkan input sentuh dan keyboard menjadi satu state.
const KEYS = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'brake',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right'
};
const ACTIONS = { KeyC: 'camera', KeyR: 'reset', KeyL: 'lights', KeyP: 'pause', Escape: 'pause' };

export class InputManager {
  constructor() {
    this.touch = new Set();
    this.keys = new Map();
    this.state = { throttle: 0, brake: 0, steer: 0 };
    this.listeners = new Set();
    this.releasers = new Set();

    window.addEventListener('keydown', (event) => {
      // Saat mengetik nama atau kode room, tombol tidak boleh menggerakkan mobil.
      if (event.target?.matches?.('input[type="text"], input[type="url"], input:not([type]), textarea')) return;
      if (KEYS[event.code]) {
        this.keys.set(event.code, KEYS[event.code]);
        this.refresh();
        event.preventDefault();
      } else if (ACTIONS[event.code] && !event.repeat) {
        this.action(ACTIONS[event.code]);
      }
    });
    window.addEventListener('keyup', (event) => {
      if (this.keys.delete(event.code)) this.refresh();
    });
    window.addEventListener('blur', () => this.releaseAll());
  }

  onAction(listener) {
    this.listeners.add(listener);
  }

  action(name) {
    this.listeners.forEach((l) => l(name));
  }

  setTouch(name, active) {
    if (active) this.touch.add(name);
    else this.touch.delete(name);
    this.refresh();
  }

  releaseAll() {
    this.releasers.forEach((release) => release());
    this.touch.clear();
    this.keys.clear();
    this.refresh();
  }

  refresh() {
    const held = new Set([...this.touch, ...this.keys.values()]);
    this.state.throttle = held.has('gas') ? 1 : 0;
    this.state.brake = held.has('brake') ? 1 : 0;
    this.state.steer = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
  }
}
