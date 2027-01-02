import './styles/main.css';
import './styles/menu.css';
import './styles/game.css';
import './styles/controls.css';
import './styles/multiplayer.css';
import './styles/pursuit.css';
import { Game } from './game/Game.js';
import { AIController } from './racing/AIController.js';

const container = document.getElementById('app');
const uiRoot = document.getElementById('ui');

function showFatal(message, error) {
  console.error(message, error);
  if (document.querySelector('.fatal')) return;
  const box = document.createElement('div');
  box.className = 'fatal';
  box.innerHTML = '<div><h2>Terjadi kesalahan</h2><p></p><button class="btn primary" type="button">MUAT ULANG</button></div>';
  box.querySelector('p').textContent = `${message} ${error?.message ?? ''}`;
  box.querySelector('button').addEventListener('click', () => window.location.reload());
  document.body.appendChild(box);
}

function hasWebGL() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

async function start() {
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.getElementById('boot')?.remove();
  if (!hasWebGL()) {
    showFatal('Perangkat atau browser ini tidak mendukung WebGL 2. Perbarui Google Chrome lalu coba lagi.');
    return;
  }
  try {
    const game = new Game({ container, uiRoot, onFatal: showFatal });
    // Peringatan browser tanpa objek error (mis. ResizeObserver) tidak dianggap fatal.
    window.addEventListener('error', (e) => e.error && showFatal('Game mengalami gangguan.', e.error));
    window.addEventListener('unhandledrejection', (e) => showFatal('Game mengalami gangguan.', e.reason));
    await game.init();
    // Kait untuk pengujian otomatis: buka dengan #debug.
    if (window.location.hash.includes('debug')) {
      window.__rd3d = game;
      window.__AI = AIController; // autopilot untuk uji balapan penuh
    }
  } catch (error) {
    showFatal('Game gagal dimulai.', error);
  }
}

start();
