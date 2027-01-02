// Satu pengejar darat: berpikir ~10 kali per detik, menyetir tiap langkah fisika.
// Perilaku: pursue, follow, intercept, reposition, search, regroup, recover, patrol.
import { CarPhysics, NO_MODS } from '../vehicle/CarPhysics.js';
import { UNITS, AI } from './config.js';

const THINK = 0.1;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const usable = (e) => e.type !== 'path' && e.type !== 'alley';

export class Pursuer {
  constructor(id, type, pose, world, rng) {
    const cfg = UNITS[type];
    this.id = id;
    this.type = type;
    this.cfg = cfg;
    this.family = cfg.family;
    // Hover tidak terhambat lumpur/air dan tidak melompat.
    this.world = cfg.hover
      ? { resolveCar: (car) => world.resolveCar(car), heightAt: (x, z, y) => world.heightAt(x, z, y) }
      : world;
    this.physics = new CarPhysics({ topSpeed: cfg.topSpeed, accel: cfg.accel, brake: cfg.brake, handling: cfg.handling, mass: cfg.mass });
    this.physics.reset(pose.x, pose.z, pose.yaw, this.world, pose.y);
    this.rng = rng;
    this.state = 'pursue';
    this.path = null;
    this.index = 0;
    this.thinkTimer = rng() * THINK;
    this.replanTimer = 0;
    this.unseen = 0;
    this.lastSeen = null;
    this.stuck = 0;
    this.reverse = 0;
    this.reverseSteer = 1;
    this.backoff = 0;
    this.frozen = 0;
    this.kinematic = false;
    this.retire = false;
    this.distance = 999;
    this.avoid = 0;
    this.avoidCap = Infinity;
    this.boost = 1;
    this.command = { throttle: 0, brake: 0, steer: 0 };
    this.aim = { x: pose.x, z: pose.z };
    this.targetSpeed = 0;
    this.direct = null; // titik tuju langsung relatif terhadap pemain
  }

  get maxSpeed() {
    return (this.cfg.topSpeed / 3.6) * this.boost;
  }

  // Sinyal dari benturan dengan pemain: mundur sebentar, jangan menempel terus.
  onContact(impact) {
    if (impact > 3) this.backoff = 1.6;
  }

  update(dt, ctx) {
    if (this.frozen > 0) {
      this.updateFrozen(dt);
      return;
    }
    this.thinkTimer -= dt;
    this.replanTimer -= dt;
    if (this.backoff > 0) this.backoff -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer += THINK;
      this.think(ctx);
    }
    if (this.kinematic) this.glide(dt, ctx);
    else this.drive(dt, ctx);
  }

  updateFrozen(dt) {
    const p = this.physics;
    this.frozen -= dt;
    const keep = Math.exp(-7 * dt);
    p.vx *= keep;
    p.vz *= keep;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.forwardSpeed *= keep;
    p.impact = this.world.resolveCar(p);
  }

  think(ctx) {
    const p = this.physics;
    const player = ctx.player;
    const dx = player.x - p.x;
    const dz = player.z - p.z;
    const distance = Math.hypot(dx, dz);
    this.distance = distance;
    const sameLevel = Math.abs(player.y - p.y) < 3.5;
    const seen = distance < 45 || (sameLevel && distance < 230 && ctx.world.visible(p.x, p.z, player.x, player.z, p.y));
    // Posisi pemain juga dilaporkan lewat radio selama masih cukup dekat.
    if (seen || distance < 120) {
      this.lastSeen = { x: player.x, z: player.z, y: player.y };
      this.unseen = 0;
    } else {
      this.unseen += THINK;
      this.lastSeen ??= { x: player.x, z: player.z, y: player.y };
    }
    this.direct = null;
    const playerSpeed = Math.hypot(player.vx, player.vz);
    const role = this.cfg.role;

    if (this.retire) this.state = 'patrol';
    else if (this.reverse > 0) this.state = 'recover';
    else if (this.backoff > 0) this.state = 'reposition';
    else if (this.unseen > AI.searchAfter) this.state = 'search';
    else if (seen && sameLevel && distance < AI.directRange) this.state = role === 'flanker' ? 'regroup' : 'follow';
    else if ((role === 'interceptor' || role === 'flanker' || role === 'blocker') && distance > 75 && playerSpeed > 9) this.state = 'intercept';
    else this.state = 'pursue';

    this.boost = distance > AI.catchUpDistance && !this.retire ? AI.catchUpBoost : 1;
    this.kinematic = distance > AI.farDistance && !seen && this.path !== null;

    if (this.state === 'follow' || this.state === 'regroup' || this.state === 'reposition') this.aimDirect(ctx, playerSpeed);
    else if (this.state !== 'recover') this.plan(ctx, playerSpeed);
    this.sense(ctx);
  }

  // Dekat dan terlihat: setir langsung ke posisi relatif, tidak pernah ke titik tengah pemain.
  aimDirect(ctx, playerSpeed) {
    const player = ctx.player;
    const p = this.physics;
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    // Posisi kita menurut kerangka pemain: depan(+)/belakang, kiri(+)/kanan.
    const ahead = (p.x - player.x) * sin + (p.z - player.z) * cos;
    const left = (p.x - player.x) * cos - (p.z - player.z) * sin;
    const side = left >= 0 ? 1 : -1;
    let along = -7;
    let across = 0;
    if (this.cfg.role === 'flanker') {
      along = ahead < -6 ? -2 : 1.5;
      across = side * 3.6;
    } else if (this.cfg.role === 'blocker') {
      // Menyalip lewat samping lalu menghalangi dari depan.
      along = ahead > 3 ? 13 : 16;
      across = ahead > 3 ? 0 : side * 4;
    } else if (this.cfg.role === 'interceptor') {
      along = ahead > 0 ? 9 : 3;
      across = ahead > 4 ? 0 : side * 3.4;
    }
    // Berhadapan arah: lewati di samping, jangan menembus posisi pemain.
    if (ahead > 0 && Math.cos(p.yaw - player.yaw) < -0.2) {
      along = -10;
      across = side * 5;
    }
    if (this.state === 'reposition') {
      along = -16;
      across = side * 3;
    }
    const x = player.x + sin * along + cos * across;
    const z = player.z + cos * along - sin * across;
    this.direct = { x, z, along, ahead, playerSpeed };
    this.path = null;
  }

  plan(ctx, playerSpeed) {
    if (this.replanTimer > 0 && this.path) return;
    this.replanTimer = AI.replan * (0.85 + this.rng() * 0.3);
    const p = this.physics;
    const { graph, player } = ctx;
    let goal;
    if (this.state === 'intercept') {
      const t = clamp(this.distance / 45, 1.5, 4);
      goal = { x: player.x + player.vx * t, z: player.z + player.vz * t, y: player.y };
    } else if (this.state === 'search') {
      const last = this.lastSeen ?? player;
      if (Math.hypot(last.x - p.x, last.z - p.z) < 25) {
        this.lastSeen = { x: last.x + (this.rng() - 0.5) * 260, z: last.z + (this.rng() - 0.5) * 260, y: last.y };
      }
      goal = this.lastSeen;
    } else if (this.state === 'patrol') {
      const away = Math.atan2(p.x - player.x, p.z - player.z);
      goal = { x: p.x + Math.sin(away) * 200, z: p.z + Math.cos(away) * 200, y: p.y };
    } else {
      goal = { x: player.x, z: player.z, y: player.y };
    }
    const from = graph.nearest(p.x, p.z, p.y, 70, usable);
    const to = graph.nearest(goal.x, goal.z, goal.y ?? null, 120, usable);
    const path = from && to ? graph.route(from, to) : null;
    this.path = path && path.length > 1 ? path : null;
    this.index = 0;
    if (!this.path) this.direct = { x: goal.x, z: goal.z, along: 0, ahead: 0, playerSpeed };
  }

  // Sensor rintangan dan kendaraan di depan.
  sense(ctx) {
    const p = this.physics;
    const speed = Math.abs(p.forwardSpeed);
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    this.avoid = 0;
    this.avoidCap = Infinity;
    if (speed > 5 && !this.kinematic) {
      const length = 6 + speed * 0.45;
      const feel = (yaw) => ctx.world.segmentHit(p.x, p.y + 1, p.z, p.x + Math.sin(yaw) * length, p.y + 1, p.z + Math.cos(yaw) * length, 0.9, true);
      const ahead = feel(p.yaw);
      if (ahead < 1) {
        const left = feel(p.yaw + 0.5);
        const right = feel(p.yaw - 0.5);
        this.avoid = (left >= right ? 1 : -1) * (1.2 - ahead);
        if (ahead < 0.45 && Math.max(left, right) < 0.7) this.avoidCap = 9;
      }
    }
    for (const other of ctx.vehicles) {
      if (other === p) continue;
      const dx = other.x - p.x;
      const dz = other.z - p.z;
      const front = dx * sin + dz * cos;
      if (front <= 0 || front > 8 + speed * 0.6) continue;
      const side = dx * cos - dz * sin;
      if (Math.abs(side) > 2.6 || Math.abs((other.y ?? 0) - p.y) > 2) continue;
      this.avoid += side >= 0 ? -0.55 : 0.55;
      const otherSpeed = other.vx * sin + other.vz * cos;
      if (front < 6 + speed * 0.3) this.avoidCap = Math.min(this.avoidCap, Math.max(3, otherSpeed + (front - 5)));
    }
    this.avoid = clamp(this.avoid, -1, 1);
  }

  // Titik jalur berikutnya di lajur kiri + batas laju untuk tikungan di depan.
  follow() {
    const p = this.physics;
    const path = this.path;
    const speed = Math.abs(p.forwardSpeed);
    const look = 7 + speed * 0.42;
    while (this.index < path.length - 1 && Math.hypot(path[this.index].x - p.x, path[this.index].z - p.z) < look) this.index++;
    const i = clamp(this.index, 1, path.length - 1);
    const a = path[i - 1];
    const b = path[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const lane = 2.2;
    this.aim.x = b.x + ((b.z - a.z) / length) * lane;
    this.aim.z = b.z - ((b.x - a.x) / length) * lane;

    let limit = this.maxSpeed;
    let distance = Math.hypot(a.x - p.x, a.z - p.z);
    let heading = Math.atan2(b.x - a.x, b.z - a.z);
    let turn = 0;
    const horizon = 25 + (speed * speed) / this.cfg.brake;
    for (let k = i + 1; k < path.length && distance < horizon; k++) {
      const dx = path[k].x - path[k - 1].x;
      const dz = path[k].z - path[k - 1].z;
      const span = Math.hypot(dx, dz);
      const next = Math.atan2(dx, dz);
      const change = Math.abs(Math.atan2(Math.sin(next - heading), Math.cos(next - heading)));
      heading = next;
      distance += span;
      // Akumulasi belokan sepanjang jendela pendek = tajamnya tikungan.
      turn = turn * Math.exp(-span / 22) + change;
      const corner = turn > 1.2 ? 11 : turn > 0.7 ? 16 : turn > 0.38 ? 25 : Infinity;
      if (corner < Infinity) limit = Math.min(limit, Math.sqrt(corner * corner + this.cfg.brake * Math.max(0, distance - 8)));
    }
    return limit;
  }

  drive(dt, ctx) {
    const p = this.physics;
    const command = this.command;
    let target = this.maxSpeed;
    if (this.reverse > 0) {
      this.reverse -= dt;
      command.throttle = 0;
      command.brake = 1;
      command.steer = this.reverseSteer;
    } else {
      if (this.path) {
        target = this.follow();
        if (this.state === 'patrol' || this.state === 'search') target = Math.min(target, this.maxSpeed * 0.55);
      } else if (this.direct) {
        const d = this.direct;
        this.aim.x = d.x;
        this.aim.z = d.z;
        const front = (d.x - p.x) * Math.sin(p.yaw) + (d.z - p.z) * Math.cos(p.yaw);
        // Samakan laju dengan pemain, lalu kejar selisih jarak. Titik jauh di belakang: putar balik.
        target = front < -7 ? 10 : clamp(d.playerSpeed + front * 0.75, 0, this.maxSpeed);
        if (this.state === 'reposition') target = Math.min(target, Math.max(4, d.playerSpeed - 4));
        if (d.playerSpeed < 2.5) target = Math.min(target, Math.max(0, Math.hypot(d.x - p.x, d.z - p.z) * 0.9 - 1));
      }
      const dx = this.aim.x - p.x;
      const dz = this.aim.z - p.z;
      const sin = Math.sin(p.yaw);
      const cos = Math.cos(p.yaw);
      const angle = Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos);
      if (Math.abs(angle) > 1) target = Math.min(target, 11);
      else if (Math.abs(angle) > 0.45) target = Math.min(target, 22);
      target = Math.min(target, this.avoidCap);
      let dodge = this.avoid;
      // Hindari adu banteng: bila melaju cepat ke arah pemain, rem dan banting ke samping.
      const px = ctx.player.x - p.x;
      const pz = ctx.player.z - p.z;
      const front = px * sin + pz * cos;
      const side = px * cos - pz * sin;
      const closing = ((p.vx - ctx.player.vx) * px + (p.vz - ctx.player.vz) * pz) / (Math.hypot(px, pz) || 1);
      if (front > 0 && closing > 13 && Math.abs(side) < 4.5 && front < closing * 1.1 + 5) {
        target = Math.min(target, Math.max(4, p.forwardSpeed - closing + 9));
        dodge = side >= 0 ? -0.8 : 0.8;
      }
      command.steer = clamp(-angle * 2.3 - dodge, -1, 1);
      const speed = p.forwardSpeed;
      if (speed > target + 3) {
        command.throttle = 0;
        command.brake = clamp((speed - target) / 9, 0.15, 1);
      } else {
        command.brake = 0;
        command.throttle = speed < target - 0.5 ? 1 : target > 1 ? 0.25 : 0;
      }
      // Tersangkut: mundur lalu cari jalur lagi.
      this.stuck = command.throttle > 0.5 && Math.abs(speed) < 1.3 ? this.stuck + dt : Math.max(0, this.stuck - dt);
      if (this.stuck > 1.4) {
        this.stuck = 0;
        this.reverse = 1.3;
        this.reverseSteer = angle > 0 ? 1 : -1;
        this.replanTimer = 0;
      }
    }
    this.targetSpeed = target;
    p.mods = this.boost === 1 ? NO_MODS : { accel: this.boost * this.boost, top: this.boost, grip: 1, thrust: 0 };
    p.step(dt, command, this.world);
  }

  // Jauh dan tak terlihat: meluncur mengikuti jalur tanpa fisika penuh (hemat CPU).
  glide(dt, ctx) {
    const p = this.physics;
    if (!this.path || this.index >= this.path.length) {
      // Ujung jalur tercapai: rencanakan ulang.
      this.path = null;
      this.kinematic = false;
      this.replanTimer = 0;
      return;
    }
    const speed = this.maxSpeed * 0.62;
    const point = this.path[this.index];
    const dx = point.x - p.x;
    const dz = point.z - p.z;
    const distance = Math.hypot(dx, dz);
    const move = speed * dt;
    if (distance <= move) {
      this.index++;
      return;
    }
    p.x += (dx / distance) * move;
    p.z += (dz / distance) * move;
    p.yaw = Math.atan2(dx, dz);
    p.y = ctx.world.heightAt(p.x, p.z, point.y);
    p.vx = (dx / distance) * speed;
    p.vz = (dz / distance) * speed;
    p.vy = 0;
    p.airborne = false;
    p.air = null;
    p.forwardSpeed = speed;
  }
}
