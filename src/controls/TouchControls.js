// Tombol sentuh multitouch berbasis Pointer Events.
// Tiap jari dilacak lewat pointerId; jari boleh digeser KIRI<->KANAN atau REM<->GAS.
const GROUPS = [
  {
    className: 'pad pad-steer',
    buttons: [
      { id: 'left', label: 'KIRI', icon: 'M15 5 6 12l9 7z' },
      { id: 'right', label: 'KANAN', icon: 'M9 5l9 7-9 7z' }
    ]
  },
  {
    className: 'pad pad-pedal',
    buttons: [
      { id: 'brake', label: 'REM', icon: 'M7 7h10v10H7z' },
      { id: 'gas', label: 'GAS', icon: 'M12 5l8 11H4z' }
    ]
  }
];

export class TouchControls {
  constructor(container, input) {
    this.input = input;
    this.pointers = new Map(); // pointerId -> { id, group }
    this.elements = new Map();
    this.root = document.createElement('div');
    this.root.className = 'touch-controls';
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());

    for (const group of GROUPS) {
      const pad = document.createElement('div');
      pad.className = group.className;
      for (const def of group.buttons) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `touch-button touch-${def.id}`;
        button.dataset.control = def.id;
        button.setAttribute('aria-label', def.label);
        button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${def.icon}"/></svg><span>${def.label}</span>`;
        this.bind(button, group);
        this.elements.set(def.id, button);
        pad.appendChild(button);
      }
      this.root.appendChild(pad);
    }
    container.appendChild(this.root);
    input.releasers.add(() => this.releaseAll());
  }

  bind(button, group) {
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Pointer sudah tidak aktif; input tetap diproses lewat pointerup.
      }
      this.pointers.set(event.pointerId, { id: button.dataset.control, group });
      this.sync();
    });
    button.addEventListener('pointermove', (event) => {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      for (const def of pointer.group.buttons) {
        const rect = this.elements.get(def.id).getBoundingClientRect();
        if (event.clientX >= rect.left && event.clientX <= rect.right &&
            event.clientY >= rect.top && event.clientY <= rect.bottom && pointer.id !== def.id) {
          pointer.id = def.id;
          this.sync();
        }
      }
    });
    const release = (event) => {
      if (this.pointers.delete(event.pointerId)) this.sync();
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  }

  sync() {
    const active = new Set([...this.pointers.values()].map((p) => p.id));
    for (const [id, element] of this.elements) {
      element.classList.toggle('pressed', active.has(id));
      this.input.setTouch(id, active.has(id));
    }
  }

  releaseAll() {
    if (!this.pointers.size) return;
    this.pointers.clear();
    this.sync();
  }

  setReverseLabel(reversing) {
    const label = this.elements.get('brake').querySelector('span');
    const text = reversing ? 'MUNDUR' : 'REM';
    if (label.textContent !== text) label.textContent = text;
  }
}
