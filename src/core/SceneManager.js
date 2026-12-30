// Dua scene: showroom (menu & garasi) dan dunia permainan.
import * as THREE from 'three';
import { Environment } from '../world/Environment.js';
import { canvasTexture } from '../world/BuildingFactory.js';

export class SceneManager {
  constructor(renderer) {
    this.renderer = renderer;
    this.world = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, 1500);
    this.environment = new Environment(this.world, renderer.webgl);
    this.headlight = new THREE.SpotLight(0xfff0d0, 0, 70, 0.55, 0.6, 1.2);
    this.world.add(this.headlight, this.headlight.target);
    this.showroom = this.createShowroom();
    this.showroomCamera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    this.showroomAngle = 0.7;
    this.layout = 'menu';
  }

  createShowroom() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0c10);
    scene.fog = new THREE.Fog(0x0b0c10, 16, 42);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(40, 48),
      new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.55, metalness: 0.5 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.12;
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 3.7, 0.12, 64),
      new THREE.MeshStandardMaterial({ color: 0x23262f, roughness: 0.3, metalness: 0.7 })
    );
    platform.position.y = -0.065;
    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xff3b1f });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.55, 0.035, 8, 96), ringMaterial);
    ring.rotation.x = Math.PI / 2;
    scene.add(floor, platform, ring);

    const stripe = canvasTexture(16, 128, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 16, 128);
    }, { repeat: false });
    for (let i = 0; i < 10; i++) {
      const bar = new THREE.Mesh(
        new THREE.PlaneGeometry(0.18, 7),
        new THREE.MeshBasicMaterial({ map: stripe, color: i % 3 === 0 ? 0xff5a1f : 0x9fb4d8, transparent: true, depthWrite: false })
      );
      const a = (i / 10) * Math.PI * 2;
      bar.position.set(Math.cos(a) * 14, 3, Math.sin(a) * 14);
      bar.lookAt(0, 3, 0);
      scene.add(bar);
    }

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(5, 9, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const c = key.shadow.camera;
    c.left = c.bottom = -5;
    c.right = c.top = 5;
    const rim = new THREE.DirectionalLight(0xff6a2a, 1);
    rim.position.set(-7, 3, -5);
    scene.add(key, rim, new THREE.HemisphereLight(0xc8d8ff, 0x201810, 0.8));
    platform.receiveShadow = true;
    return scene;
  }

  // Studio memakai pantulan langit siang supaya cat tetap mengilap.
  initShowroomReflections(preset) {
    this.showroom.environment = this.environment.environmentMap('siang', preset);
    this.showroom.environmentIntensity = 0.8;
  }

  setLayout(layout) {
    this.layout = layout;
    this.resize();
  }

  resize() {
    const { width, height } = this.renderer;
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    // Mobil digeser agar tidak tertutup panel menu/garasi.
    const camera = this.showroomCamera;
    camera.aspect = aspect;
    camera.fov = aspect < 1 ? 50 : 34;
    const portrait = aspect < 1;
    let dx = 0;
    let dy = 0;
    if (portrait) dy = this.layout === 'garage' ? 0.24 : this.layout === 'lobby' ? 0.3 : 0.06;
    else dx = { garage: 0.2, lobby: 0.32 }[this.layout] ?? -0.17;
    camera.setViewOffset(width, height, width * dx, height * dy, width, height);
    camera.updateProjectionMatrix();
  }

  updateShowroom(dt) {
    this.showroomAngle += dt * 0.28;
    const distance = this.showroomCamera.aspect < 1 ? 11.5 : 10.4;
    this.showroomCamera.position.set(Math.sin(this.showroomAngle) * distance, 2.7, Math.cos(this.showroomAngle) * distance);
    this.showroomCamera.lookAt(0, 0.6, 0);
  }

  // Lampu sorot mengikuti mobil pemain saat malam.
  updateHeadlight(car, on) {
    const light = this.headlight;
    light.intensity = on && car ? 120 : 0;
    if (!car) return;
    const { x, y, z, yaw } = car.render;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    light.position.set(x + sin * 1.8, y + 1.1, z + cos * 1.8);
    light.target.position.set(x + sin * 18, y, z + cos * 18);
  }
}
