import { FollowCamera } from './FollowCamera.js';

export const CAMERA_MODES = [
  { name: 'Dekat', distance: 6.6, height: 2.7, lookAhead: 4, fov: 58, turnRate: 6 },
  { name: 'Jauh', distance: 10.5, height: 4.4, lookAhead: 6, fov: 60, turnRate: 4.5 },
  { name: 'Sinematik', distance: 8, height: 1.7, lookAhead: 2, fov: 48, turnRate: 2.5, orbit: 0.85 }
];

export class CameraManager {
  constructor(camera, collision, settings) {
    this.follow = new FollowCamera(camera, collision);
    this.settings = settings;
  }

  get mode() {
    return CAMERA_MODES[this.settings.cameraMode] ?? CAMERA_MODES[0];
  }

  cycle() {
    this.settings.cameraMode = (this.settings.cameraMode + 1) % CAMERA_MODES.length;
    return this.mode.name;
  }

  // Kembalikan kamera ke posisi bawaan.
  restoreDefaults(car) {
    this.settings.cameraMode = 0;
    this.settings.cameraDistance = 1;
    this.settings.cameraHeight = 1;
    if (car) this.follow.reset(car);
  }

  snap(car) {
    this.follow.reset(car);
  }

  update(dt, car) {
    this.follow.update(dt, car, this.mode, this.settings.cameraDistance, this.settings.cameraHeight);
  }
}
