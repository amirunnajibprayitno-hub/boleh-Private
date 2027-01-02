// Skor, combo, drift, lompatan, lolos, dan kecepatan tinggi. Murni (tanpa Three.js/DOM).
import { SCORE } from './config.js';

export class ScoreSystem {
  constructor(config = SCORE, emit = () => {}) {
    this.config = config;
    this.emit = emit;
    this.report = null; // online: aksi dikirim ke server untuk dihitung
    this.reset();
  }

  reset() {
    this.total = 0;
    this.bonus = 1; // 2 selama Double Points
    this.comboCount = 0;
    this.comboTimer = 0;
    this.drift = null;
    this.highTime = 0;
    this.highPending = 0;
    this.highStep = 0;
    this.engaged = false;
    this.surrounded = false;
    this.farTime = 0;
    this.stats = { drifts: 0, driftPoints: 0, bestDrift: 0, nearMisses: 0, jumps: 0, bestCombo: 1, escapes: 0, topSpeed: 0 };
  }

  get multiplier() {
    if (!this.comboCount) return 1;
    const { maxMultiplier, actionsPerStep } = this.config.combo;
    return Math.min(maxMultiplier, 1 + Math.floor(this.comboCount / actionsPerStep));
  }

  // Sisa waktu combo (0..1) untuk HUD.
  get comboLeft() {
    return this.comboCount ? Math.max(0, this.comboTimer / this.config.combo.window) : 0;
  }

  // Satu aksi keren: memperpanjang combo lalu memberi poin dikali multiplier.
  action(points, label) {
    this.comboCount++;
    this.comboTimer = this.config.combo.window;
    const multiplier = this.multiplier;
    if (multiplier > this.stats.bestCombo) this.stats.bestCombo = multiplier;
    const gained = Math.round(points * multiplier * this.bonus);
    this.total += gained;
    this.emit('popup', { label, points: gained, multiplier });
    return gained;
  }

  breakCombo() {
    if (this.multiplier > 1) this.emit('comboLost');
    this.comboCount = 0;
    this.comboTimer = 0;
  }

  crash(impact) {
    if (impact > this.config.drift.crash && this.drift) this.drift = null;
    if (impact > this.config.combo.heavyCrash) {
      this.breakCombo();
      this.report?.({ type: 'crash' });
    }
  }

  nearMiss(points, label = 'NEAR MISS', kind = 'traffic') {
    this.stats.nearMisses++;
    this.report?.({ type: 'nearMiss', kind });
    return this.action(points, label);
  }

  // Poin bertahan dan sisa waktu combo (dipakai juga oleh server).
  passive(dt) {
    this.total += this.config.survivalPerSecond * this.bonus * dt;
    if (this.comboCount) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }
  }

  // sample: { x, z, yaw, vx, vz, airborne, landed, impact, ground: [jarak pengejar darat] }
  update(dt, sample) {
    this.passive(dt);
    if (sample.impact) this.crash(sample.impact);
    const sin = Math.sin(sample.yaw);
    const cos = Math.cos(sample.yaw);
    const vf = sample.vx * sin + sample.vz * cos;
    const vl = sample.vx * cos - sample.vz * sin;
    const speed = Math.hypot(sample.vx, sample.vz);
    if (speed * 3.6 > this.stats.topSpeed) this.stats.topSpeed = speed * 3.6;
    this.updateDrift(dt, sample, speed, vf, vl);
    this.updateJump(sample.landed);
    this.updateHighSpeed(dt, speed, sample.airborne);
    this.updateEscape(dt, sample.ground);
  }

  updateDrift(dt, sample, speed, vf, vl) {
    const config = this.config.drift;
    const slip = speed > 1 ? Math.atan2(Math.abs(vl), Math.abs(vf)) : 0;
    // Berputar di tempat tidak dihitung: butuh laju maju dan jarak tempuh.
    const sliding = !sample.airborne && speed > config.minSpeed && slip > config.minSlip && vf > 0;
    if (sliding) {
      this.drift ??= { time: 0, travel: 0, points: 0, grace: 0 };
      const d = this.drift;
      const risk = sample.ground.some((distance) => distance < config.riskRadius) ? config.riskBonus : 1;
      d.time += dt;
      d.travel += speed * dt;
      d.grace = 0;
      d.points += config.perSecond * (speed / 30) * Math.min(2.5, slip / 0.2) * risk * dt;
    } else if (this.drift) {
      this.drift.grace += dt;
      if (this.drift.grace > 0.25) this.finishDrift();
    }
  }

  finishDrift() {
    const d = this.drift;
    this.drift = null;
    if (!d || d.time < this.config.drift.minTime || d.travel < this.config.drift.minTravel) return;
    this.report?.({ type: 'drift', points: Math.round(d.points), seconds: +d.time.toFixed(2) });
    const gained = this.action(d.points, 'DRIFT');
    this.stats.drifts++;
    this.stats.driftPoints += gained;
    if (gained > this.stats.bestDrift) this.stats.bestDrift = gained;
  }

  updateJump(landed) {
    const config = this.config.jump;
    if (!landed || landed.airtime < config.minAirtime) return;
    let points = landed.distance * config.perMeter + landed.airtime * config.perSecond
      + landed.takeoffSpeed * config.perSpeed;
    points = landed.clean ? points + config.cleanBonus : points * 0.6;
    this.stats.jumps++;
    this.report?.({ type: 'jump', airtime: landed.airtime, distance: landed.distance, takeoffSpeed: landed.takeoffSpeed, clean: !!landed.clean });
    this.action(points, landed.clean ? 'PERFECT JUMP' : 'JUMP');
  }

  updateHighSpeed(dt, speed, airborne) {
    const config = this.config.highSpeed;
    if (speed * 3.6 >= config.minKmh && !airborne) {
      this.highTime += dt;
      if (this.highTime > config.delay) {
        this.highPending += config.perSecond * dt;
        this.highStep += dt;
        if (this.highStep >= config.actionEvery) this.flushHighSpeed();
      }
    } else if (!airborne) {
      if (this.highStep > 1) this.flushHighSpeed();
      this.highTime = 0;
      this.highPending = 0;
      this.highStep = 0;
    }
  }

  flushHighSpeed() {
    if (this.highPending > 0) {
      this.report?.({ type: 'highSpeed', points: Math.round(this.highPending) });
      this.action(this.highPending, 'HIGH SPEED');
    }
    this.highPending = 0;
    this.highStep = 0;
  }

  // Lolos dari kejaran atau menembus kepungan.
  updateEscape(dt, ground) {
    const config = this.config.escape;
    const near = ground.filter((d) => d < config.surroundRadius).length;
    if (near >= 2) this.surrounded = true;
    else if (this.surrounded && ground.every((d) => d > config.breakRadius)) {
      this.surrounded = false;
      this.stats.escapes++;
      this.report?.({ type: 'surround' });
      this.action(config.surroundPoints, 'TEMBUS KEPUNGAN');
    }
    if (ground.some((d) => d < config.near)) {
      this.engaged = true;
      this.farTime = 0;
    } else if (this.engaged && ground.every((d) => d > config.far)) {
      this.farTime += dt;
      if (this.farTime >= config.hold) {
        this.engaged = false;
        this.farTime = 0;
        this.stats.escapes++;
        this.report?.({ type: 'escape' });
        this.action(config.points, 'ESCAPE');
      }
    } else {
      this.farTime = 0;
    }
  }
}
