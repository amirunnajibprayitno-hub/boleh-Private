// Mobil pemain lain: digerakkan dari snapshot server, dengan label nama.
import * as THREE from 'three';
import { Car } from '../vehicle/Car.js';
import { getCar } from '../vehicle/CarCatalog.js';
import { SnapshotBuffer } from '../net/Interpolation.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const hexColor = (color) => `#${color.toString(16).padStart(6, '0')}`;

function createLabel(name, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 34px sans-serif';
  const width = Math.min(250, ctx.measureText(name).width + 44);
  ctx.fillStyle = 'rgba(10,11,15,0.72)';
  ctx.fillRect((256 - width) / 2, 8, width, 48);
  ctx.fillStyle = color;
  ctx.fillRect((256 - width) / 2, 52, width, 6);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 128, 31, 230);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
  sprite.position.y = 2.5;
  sprite.scale.set(3.6, 0.9, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export class RemoteCar {
  constructor(info, gltf, world) {
    this.id = info.id;
    this.name = info.name;
    this.carId = info.carId;
    this.color = hexColor(info.color);
    this.next = info.next ?? 0;
    this.finishTime = info.finishTime ?? null;
    this.car = new Car({ ...getCar(info.carId), color: info.color }, gltf);
    this.car.physics.fixed = true; // tidak terdorong oleh mobil lokal; posisinya milik pemiliknya
    this.car.place(info.pose.x, info.pose.z, info.pose.yaw, world);
    this.buffer = new SnapshotBuffer();
    this.label = createLabel(info.name, this.color);
    this.car.group.add(this.label);
  }

  get physics() {
    return this.car.physics;
  }

  update(serverNow, dt, world, camera) {
    const s = this.buffer.sample(serverNow);
    const p = this.car.physics;
    if (s && dt > 0) {
      const turn = Math.atan2(Math.sin(s.yaw - p.yaw), Math.cos(s.yaw - p.yaw)) / dt;
      p.accelLong = clamp((s.v - p.forwardSpeed) / dt, -20, 12);
      p.accelLat = s.v * turn;
      p.steer += (clamp((-turn * 2.7) / Math.max(Math.abs(s.v), 4) / 0.4, -1, 1) - p.steer) * Math.min(1, dt * 8);
      p.x = s.x;
      p.y = s.y;
      p.z = s.z;
      p.yaw = s.yaw;
      p.forwardSpeed = s.v;
      p.vx = Math.sin(s.yaw) * s.v;
      p.vz = Math.cos(s.yaw) * s.v;
      p.braking = (s.f & 1) !== 0;
      const sin = Math.sin(s.yaw) * 1.35;
      const cos = Math.cos(s.yaw) * 1.35;
      p.pitch = Math.atan2(world.heightAt(s.x + sin, s.z + cos) - world.heightAt(s.x - sin, s.z - cos), 2.7);
      const lights = (s.f & 4) !== 0;
      if (lights !== this.car.lightsOn) this.car.setLights(lights);
    }
    this.car.savePrevious();
    this.car.updateVisual(1, dt);
    this.label.visible = camera.position.distanceToSquared(this.car.group.position) < 160 * 160;
  }

  dispose() {
    this.label.removeFromParent();
    this.label.material.map.dispose();
    this.label.material.dispose();
    this.car.dispose();
  }
}
