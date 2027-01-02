// Kondisi mobil: bodi, mesin, ban, dan durabilitas total.
import { DAMAGE } from './config.js';

export class DamageModel {
  constructor(config = DAMAGE) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.durability = 100;
    this.body = 100;
    this.engine = 100;
    this.tires = 100;
    this.grace = 0;
    this.lastHit = 0;
  }

  get wrecked() {
    return this.durability <= 0;
  }

  // 0 = normal, 1 = berasap, 2 = asap tebal.
  get smoke() {
    return this.durability < this.config.heavyBelow ? 2 : this.durability < this.config.smokeBelow ? 1 : 0;
  }

  update(dt) {
    if (this.grace > 0) this.grace -= dt;
  }

  // Benturan dengan kecepatan relatif `impact` (m/s). Mengembalikan kerusakan yang terjadi.
  hit(impact, { contact = false } = {}) {
    const c = this.config;
    const threshold = contact ? c.contactThreshold : c.threshold;
    if (impact <= threshold) return 0;
    const amount = Math.min(contact ? c.contactMax : c.maxHit, (impact - threshold) * (contact ? c.contactPerSpeed : c.perSpeed));
    // Satu kecelakaan menghasilkan beberapa langkah benturan: hanya selisih yang lebih keras dihitung.
    const extra = this.grace > 0 ? Math.max(0, amount - this.lastHit) : amount;
    if (amount > this.lastHit || this.grace <= 0) this.lastHit = amount;
    this.grace = 0.4;
    return this.damage(extra);
  }

  damage(amount) {
    if (amount <= 0 || this.wrecked) return 0;
    const c = this.config;
    this.durability = Math.max(0, this.durability - amount);
    this.body = Math.max(0, this.body - amount * 1.15);
    this.engine = Math.max(0, this.engine - amount * c.engineShare);
    this.tires = Math.max(0, this.tires - amount * c.tireShare);
    return amount;
  }

  repair(amount) {
    for (const part of ['durability', 'body', 'engine', 'tires']) this[part] = Math.min(100, this[part] + amount);
    this.lastHit = 0;
  }

  // Pengaruh kerusakan pada fisika mobil.
  mods() {
    return {
      top: 1 - 0.3 * (1 - this.engine / 100),
      accel: 1 - 0.35 * (1 - this.engine / 100),
      grip: 1 - 0.3 * (1 - this.tires / 100)
    };
  }
}
