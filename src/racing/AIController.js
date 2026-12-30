// Lawan AI mengikuti waypoint (pure pursuit) dengan fisika yang sama seperti pemain.
import { advanceIndex, speedProfile } from './WaypointSystem.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class AIController {
  constructor(physics, path, { skill = 0.9, lane = 0, world = null } = {}) {
    this.physics = physics;
    this.world = world;
    this.path = path;
    this.lane = lane;
    const spec = physics.spec;
    this.speeds = speedProfile(
      path,
      (12 + spec.handling * 10) * 0.6 * skill,
      spec.brake * 0.45,
      (spec.topSpeed / 3.6) * 0.72 * skill
    );
    this.input = { throttle: 0, brake: 0, steer: 0 };
    this.reset();
  }

  reset() {
    this.index = 0;
    this.stuck = 0;
  }

  update(dt) {
    const car = this.physics;
    const { points } = this.path;
    this.index = advanceIndex(this.path, car.x, car.z, this.index);
    const speed = Math.max(0, car.forwardSpeed);
    const look = Math.min(points.length - 1, this.index + 3 + Math.round(speed * 0.14));
    const p = points[look];
    // Lajur menyamping (positif = kiri), mengecil saat menikung.
    const lane = p.curvature > 0.01 ? this.lane * 0.3 : this.lane;
    const tx = p.x + p.dz * lane;
    const tz = p.z - p.dx * lane;
    const dx = tx - car.x;
    const dz = tz - car.z;
    const sin = Math.sin(car.yaw);
    const cos = Math.cos(car.yaw);
    const angle = Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos);
    this.input.steer = clamp(-angle * 2.6, -1, 1);

    const target = this.speeds[Math.min(points.length - 1, this.index + 2)];
    this.input.throttle = speed < target ? 1 : 0;
    this.input.brake = speed > target + 2.5 ? clamp((speed - target) / 8, 0.3, 1) : 0;

    // Tersangkut: kembalikan ke jalur.
    this.stuck = speed < 2 ? this.stuck + dt : 0;
    const off = Math.hypot(points[this.index].x - car.x, points[this.index].z - car.z);
    if (this.stuck > 2.5 || off > 22) this.recover();
    return this.input;
  }

  recover() {
    const p = this.path.points[Math.min(this.path.points.length - 1, this.index + 2)];
    this.physics.reset(p.x + p.dz * this.lane * 0.5, p.z - p.dx * this.lane * 0.5, Math.atan2(p.dx, p.dz), this.world);
    this.stuck = 0;
  }
}
