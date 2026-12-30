// Putaran roda, arah roda depan, dan suspensi visual (angguk/oleng bodi).
import { WHEEL_RADIUS } from './CarFactory.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class WheelAnimation {
  constructor() {
    this.spin = 0;
    this.pitch = 0;
    this.roll = 0;
    this.pitchVelocity = 0;
    this.rollVelocity = 0;
  }

  update(model, physics, dt) {
    this.spin = (this.spin + (physics.forwardSpeed * dt) / WHEEL_RADIUS) % (Math.PI * 2);
    // Steer positif = kanan; yaw positif di Three.js = kiri.
    const angle = -physics.steer * 0.5;
    for (const wheel of model.wheels) {
      if (wheel.front) wheel.steer.rotation.y = angle;
      wheel.spin.rotation.x = this.spin;
    }

    // Pegas-peredam sederhana; mobil berat bergerak lebih banyak.
    const softness = physics.spec.mass / 1400;
    const targetPitch = clamp(-physics.accelLong * 0.0016 * softness, -0.035, 0.035);
    const targetRoll = clamp(physics.accelLat * 0.0024 * softness, -0.05, 0.05);
    const h = Math.min(dt, 1 / 30);
    this.pitchVelocity += ((targetPitch - this.pitch) * 90 - this.pitchVelocity * 12) * h;
    this.rollVelocity += ((targetRoll - this.roll) * 90 - this.rollVelocity * 12) * h;
    this.pitch += this.pitchVelocity * h;
    this.roll += this.rollVelocity * h;
    model.body.rotation.x = this.pitch;
    model.body.rotation.z = this.roll;
  }
}
