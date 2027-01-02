// Kamera third-person: halus, melihat ke depan, dan tidak menembus bangunan.
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export class FollowCamera {
  constructor(camera, collision) {
    this.camera = camera;
    this.collision = collision;
    this.yaw = 0;
    this.y = 0;
    this.pull = 1;
    this.time = 0;
    this.fov = 60;
  }

  reset(car) {
    this.yaw = car.render.yaw;
    this.y = car.render.y;
    this.pull = 1;
    this.time = 0;
  }

  update(dt, car, preset, distanceScale, heightScale) {
    const { x, y, z, yaw } = car.render;
    const speed = car.physics.speed;
    this.time += dt;
    this.yaw += wrap(yaw - this.yaw) * damp(preset.turnRate, dt);
    this.y += (y - this.y) * damp(9, dt);

    const orbit = preset.orbit ? Math.sin(this.time * 0.22) * preset.orbit : 0;
    const view = this.yaw + orbit;
    const portrait = this.camera.aspect < 1;
    const distance = preset.distance * distanceScale * (portrait ? 1.1 : 1) + Math.min(speed / 80, 1) * 1.2;
    const height = preset.height * heightScale;

    const fromY = y + 1.6;
    let px = x - Math.sin(view) * distance;
    let pz = z - Math.cos(view) * distance;
    let py = this.y + height;

    const hit = this.collision.segmentHit(x, fromY, z, px, py, pz);
    const wanted = hit < 1 ? Math.max(0.18, hit - 0.04) : 1;
    this.pull = wanted < this.pull ? wanted : this.pull + (wanted - this.pull) * damp(2.5, dt);
    px = x + (px - x) * this.pull;
    pz = z + (pz - z) * this.pull;
    // Saat ditarik mendekat, kamera naik sedikit agar mobil tetap terlihat.
    py = fromY + (py - fromY) * Math.max(this.pull, 0.5);
    py = Math.max(py, this.collision.heightAt(px, pz, y) + 0.7);
    this.camera.position.set(px, py, pz);
    this.collision.clampCamera?.(this.camera.position, car.render);

    const ahead = preset.lookAhead + Math.min(speed / 60, 1) * 3;
    this.camera.lookAt(x + Math.sin(yaw) * ahead, this.y + 1.05, z + Math.cos(yaw) * ahead);

    const fov = (portrait ? preset.fov + 16 : preset.fov) + Math.min(speed / 80, 1) * 9;
    this.fov += (fov - this.fov) * damp(3, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.05) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
