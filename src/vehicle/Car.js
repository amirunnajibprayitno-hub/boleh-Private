// Satu kendaraan: fisika + model visual, dengan interpolasi agar gerakan halus.
import { CarPhysics } from './CarPhysics.js';
import { createCarModel, createGlbModel, disposeCarModel } from './CarFactory.js';
import { WheelAnimation } from './WheelAnimation.js';

export class Car {
  constructor(spec, gltfScene = null) {
    this.spec = spec;
    this.physics = new CarPhysics(spec);
    this.animation = new WheelAnimation();
    this.model = gltfScene ? createGlbModel(gltfScene) : createCarModel(spec);
    this.lightsOn = false;
    this.previous = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this.render = { x: 0, y: 0, z: 0, yaw: 0 };
  }

  get group() {
    return this.model.group;
  }

  // Ganti model dan karakteristik tanpa kehilangan posisi.
  setSpec(spec, gltfScene = null) {
    const parent = this.model.group.parent;
    disposeCarModel(this.model);
    this.spec = spec;
    this.physics.setSpec(spec);
    this.model = gltfScene ? createGlbModel(gltfScene) : createCarModel(spec);
    parent?.add(this.model.group);
    this.setLights(this.lightsOn);
    this.updateVisual(1, 0);
  }

  place(x, z, yaw, world, y = 0) {
    this.physics.reset(x, z, yaw, world, y);
    this.savePrevious();
    this.updateVisual(1, 0);
  }

  savePrevious() {
    const p = this.physics;
    const s = this.previous;
    s.x = p.x;
    s.y = p.y;
    s.z = p.z;
    s.yaw = p.yaw;
    s.pitch = p.pitch;
  }

  setLights(on) {
    this.lightsOn = on;
    this.model.headMaterial.emissiveIntensity = on ? 2.4 : 0.35;
    this.model.beam.visible = on;
  }

  updateVisual(alpha, dt) {
    const p = this.physics;
    const s = this.previous;
    const r = this.render;
    r.x = s.x + (p.x - s.x) * alpha;
    r.y = s.y + (p.y - s.y) * alpha;
    r.z = s.z + (p.z - s.z) * alpha;
    r.yaw = s.yaw + (p.yaw - s.yaw) * alpha;
    const pitch = s.pitch + (p.pitch - s.pitch) * alpha;
    const group = this.model.group;
    group.position.set(r.x, r.y, r.z);
    group.rotation.order = 'YXZ';
    group.rotation.set(-pitch, r.yaw, 0);
    if (dt > 0) this.animation.update(this.model, p, dt);
    this.model.tailMaterial.emissiveIntensity = p.braking ? 3.2 : this.lightsOn ? 1.1 : 0.3;
  }

  dispose() {
    disposeCarModel(this.model);
  }
}
