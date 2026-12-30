// Pembantu kecil untuk membuat elemen UI.
export function html(tag, className, content = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.innerHTML = content;
  return element;
}

// Semua layar memakai kelas .screen; kelas .active memicu transisi CSS.
export function createScreen(root, name, content) {
  const element = html('section', `screen screen-${name}`, content);
  root.appendChild(element);
  return element;
}

export function bindActions(element, actions) {
  element.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || !element.contains(target)) return;
    actions[target.dataset.action]?.(target.dataset.value, target);
  });
}

export const setActive = (element, active) => element.classList.toggle('active', active);
