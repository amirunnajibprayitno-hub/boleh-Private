// State machine permainan dengan transisi yang sah saja.
const TRANSITIONS = {
  menu: ['loading'],
  loading: ['countdown', 'playing', 'menu'],
  countdown: ['playing', 'paused', 'results', 'loading', 'menu'],
  playing: ['paused', 'results', 'loading', 'menu'],
  paused: ['playing', 'countdown', 'loading', 'menu'],
  results: ['loading', 'menu']
};

export class GameState {
  constructor() {
    this.current = 'menu';
    this.listeners = new Set();
  }

  onChange(listener) {
    this.listeners.add(listener);
  }

  is(...states) {
    return states.includes(this.current);
  }

  set(next) {
    if (next === this.current) return true;
    if (!TRANSITIONS[this.current].includes(next)) return false;
    const previous = this.current;
    this.current = next;
    this.listeners.forEach((l) => l(next, previous));
    return true;
  }
}
