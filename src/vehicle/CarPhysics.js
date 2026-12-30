// Fisika arcade-simulator. Murni JavaScript (tanpa Three.js) agar bisa diuji di Node.
// Konvensi: yaw 0 menghadap +Z, sisi KIRI mobil adalah +X lokal, steer +1 = belok kanan.

const WHEELBASE = 2.7;
const ROLLING = 1.1;
const DRAG = 0.0007;
const ENGINE_BRAKE = 1.2;
const REVERSE_DELAY = 0.3;
const REVERSE_MAX = 40 / 3.6;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, target, step) =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);

export class CarPhysics {
  constructor(spec) {
    this.spec = spec;
    this.reset(0, 0, 0);
  }

  setSpec(spec) {
    this.spec = spec;
    const max = spec.topSpeed / 3.6;
    const speed = Math.hypot(this.vx, this.vz);
    if (speed > max) {
      this.vx *= max / speed;
      this.vz *= max / speed;
    }
  }

  reset(x, z, yaw, world = null) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.y = world ? world.heightAt(x, z) : 0;
    this.pitch = 0;
    this.vx = 0;
    this.vz = 0;
    this.forwardSpeed = 0;
    this.steer = 0;
    this.yawRate = 0;
    this.accelLong = 0;
    this.accelLat = 0;
    this.braking = false;
    this.reversing = false;
    this.drifting = false;
    this.reverseTimer = 0;
    this.impact = 0;
    this.trackIndex = -1;
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  get speedKmh() {
    return this.speed * 3.6;
  }

  step(dt, input, world) {
    const spec = this.spec;
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let vf = this.vx * sin + this.vz * cos;
    let vl = this.vx * cos - this.vz * sin;
    const before = vf;
    const vmax = spec.topSpeed / 3.6;

    this.braking = false;
    if (brake > 0 && throttle > 0) {
      vf = approach(vf, 0, spec.brake * brake * dt);
      this.braking = true;
    } else if (brake > 0) {
      if (vf > 0.6) {
        vf = approach(vf, 0, spec.brake * brake * dt);
        this.braking = true;
        this.reverseTimer = 0;
      } else if (this.reverseTimer < REVERSE_DELAY && vf > -0.6) {
        this.reverseTimer += dt;
        vf = approach(vf, 0, spec.brake * dt);
        this.braking = true;
      } else {
        const limit = Math.max(0, 1 - (vf / REVERSE_MAX) ** 2);
        vf -= (spec.accel * 0.55 * limit + ROLLING * 0.2) * brake * dt;
        vf = Math.max(vf, -REVERSE_MAX);
      }
    } else {
      this.reverseTimer = 0;
      if (throttle > 0) {
        if (vf < -0.6) {
          vf = approach(vf, 0, spec.brake * throttle * dt);
          this.braking = true;
        } else if (vf < vmax) {
          const curve = Math.max(0, 1 - (Math.max(vf, 0) / vmax) ** 2);
          vf = Math.min(vmax, vf + spec.accel * curve * throttle * dt);
        }
      } else {
        vf = approach(vf, 0, (ROLLING + ENGINE_BRAKE + DRAG * vf * vf) * dt);
        if (Math.abs(vf) < 0.25) vf = 0;
      }
    }
    // Gravitasi di tanjakan/turunan (hanya saat bergerak, agar mobil diam tidak menggelinding).
    if (world?.slope && Math.abs(vf) > 1) vf -= 9.81 * Math.sin(this.pitch) * 0.55 * dt;
    if (vf > vmax) vf = approach(vf, vmax, (ROLLING + DRAG * vf * vf) * dt);
    this.reversing = vf < -0.5;

    // Kemudi: lincah di kecepatan rendah, stabil di kecepatan tinggi.
    const speed = Math.abs(vf);
    const target = clamp(input.steer, -1, 1);
    const rate = target === 0 ? 7 : target * this.steer < 0 ? 9 : 4.2;
    this.steer = approach(this.steer, target, rate * dt);
    const t = Math.min(speed / 45, 1);
    const maxAngle = 0.6 - 0.5 * t * (2 - t);
    let yawRate = -(vf / WHEELBASE) * Math.tan(this.steer * maxAngle);
    const latLimit = 12 + spec.handling * 10;
    const maxYaw = Math.min(2.1, latLimit / Math.max(speed, 1));
    yawRate = clamp(yawRate, -maxYaw, maxYaw);

    // Drift ringan: rem sambil membelok pada kecepatan tinggi.
    this.drifting = brake > 0 && vf > 13 && Math.abs(this.steer) > 0.45;
    if (this.drifting) yawRate *= 1.22;
    this.yawRate = yawRate;

    const grip = this.drifting ? 1.6 + spec.handling * 1.6 : 5 + spec.handling * 6;
    vl *= Math.exp(-grip * dt);
    if (Math.abs(vl) < 0.02) vl = 0;

    this.vx = sin * vf + cos * vl;
    this.vz = cos * vf - sin * vl;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.yaw += yawRate * dt;

    this.impact = world ? world.resolveCar(this) : 0;

    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    this.forwardSpeed = this.vx * s + this.vz * c;
    this.accelLong = (this.forwardSpeed - before) / dt;
    this.accelLat = this.forwardSpeed * yawRate;

    if (world) {
      const front = world.heightAt(this.x + s * 1.35, this.z + c * 1.35);
      const back = world.heightAt(this.x - s * 1.35, this.z - c * 1.35);
      this.y = (front + back) / 2;
      this.pitch = Math.atan2(front - back, 2.7);
    }
  }
}
