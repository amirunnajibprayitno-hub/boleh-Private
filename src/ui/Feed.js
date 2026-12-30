// Notifikasi multiplayer bertumpuk (teman bergabung, READY, finish, dan seterusnya).
import { html } from './dom.js';

export class Feed {
  constructor(root) {
    this.element = html('div', 'feed');
    this.element.setAttribute('aria-live', 'polite');
    root.appendChild(this.element);
  }

  add(message) {
    const node = document.createElement('p');
    node.textContent = message;
    this.element.appendChild(node);
    while (this.element.children.length > 3) this.element.firstChild.remove();
    setTimeout(() => node.remove(), 3600);
  }
}
