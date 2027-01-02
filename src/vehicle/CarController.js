// Menghubungkan input pemain ke mobil, serta reset otomatis bila keluar area atau tersangkut.
const IDLE = Object.freeze({ throttle: 0, brake: 0, steer: 0 });

export class CarController {
  constructor(car, input, collision, emit = () => {}) {
    this.car = car;
    this.input = input;
    this.collision = collision;
    this.emit = emit;
    this.stuckTime = 0;
  }

  step(dt, { locked = false, autoBrake = false } = {}) {
    const physics = this.car.physics;
    let command = this.input.state;
    if (autoBrake) command = { throttle: 0, brake: physics.forwardSpeed > 1 ? 0.5 : 0, steer: 0 };
    if (locked) command = IDLE;
    physics.step(dt, command, this.collision);

    if (this.collision.isOutOfBounds(physics.x, physics.z)) {
      this.reset();
      this.emit('message', 'Mobil keluar area, dikembalikan ke jalan');
      return;
    }
    if (this.collision.waterAt?.(physics.x, physics.z, physics.y)) {
      this.reset();
      this.emit('message', 'Mobil tercebur, dikembalikan ke jalan');
      return;
    }
    const pushing = !locked && (command.throttle > 0 || command.brake > 0);
    this.stuckTime = pushing && physics.speed < 0.8 ? this.stuckTime + dt : 0;
    if (this.stuckTime > 2.5) {
      this.stuckTime = 0;
      this.emit('message', 'Tersangkut? Tekan tombol RESET');
    }
  }

  reset() {
    const p = this.car.physics;
    const pose = this.collision.nearestRoadPose(p.x, p.z, p.yaw, p.y);
    this.car.place(pose.x, pose.z, pose.yaw, this.collision, pose.y ?? 0);
    this.stuckTime = 0;
    this.emit('reset');
  }
}
