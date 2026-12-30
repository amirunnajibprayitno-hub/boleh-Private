// Pembungkus WebGLRenderer: preset kualitas, resize, dan pemulihan konteks.
import * as THREE from 'three';

export const QUALITY = {
  low: { pixelRatio: 0.75, renderDistance: 210, shadows: false, shadowSize: 512, detail: false, spotlight: false },
  medium: { pixelRatio: 1.35, renderDistance: 340, shadows: true, shadowSize: 1024, detail: true, spotlight: true },
  high: { pixelRatio: 2, renderDistance: 560, shadows: true, shadowSize: 2048, detail: true, spotlight: true }
};

export class Renderer {
  constructor(container, quality, { onContextLost, onContextRestored }) {
    this.container = container;
    this.webgl = new THREE.WebGLRenderer({
      antialias: quality !== 'low',
      powerPreference: 'high-performance'
    });
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFShadowMap;
    const canvas = this.webgl.domElement;
    canvas.className = 'game-canvas';
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      onContextLost();
    });
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    container.appendChild(canvas);
    this.quality = QUALITY[quality];
    this.width = 1;
    this.height = 1;
  }

  setQuality(name) {
    this.quality = QUALITY[name] ?? QUALITY.medium;
    this.resize();
    return this.quality;
  }

  resize() {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    const device = window.devicePixelRatio || 1;
    const ratio = this.quality === QUALITY.low
      ? Math.min(device, 1) * this.quality.pixelRatio
      : Math.min(device, this.quality.pixelRatio);
    this.webgl.setPixelRatio(ratio);
    this.webgl.setSize(this.width, this.height, false);
  }

  render(scene, camera) {
    this.webgl.render(scene, camera);
  }
}
