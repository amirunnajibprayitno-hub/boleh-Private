// Memuat model GLB opsional. Gagal memuat = pakai model prosedural.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export class AssetManager {
  constructor() {
    this.loader = new GLTFLoader();
    this.cache = new Map();
  }

  async loadCarModel(spec) {
    if (!spec.model) return null;
    if (!this.cache.has(spec.model)) {
      const request = this.loader
        .loadAsync(spec.model)
        .then((gltf) => gltf.scene)
        .catch((error) => {
          console.warn(`Model ${spec.model} gagal dimuat, memakai model prosedural.`, error);
          return null;
        });
      this.cache.set(spec.model, request);
    }
    return this.cache.get(spec.model);
  }
}
