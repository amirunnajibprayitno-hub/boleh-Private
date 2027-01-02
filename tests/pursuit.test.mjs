// Uji logika Extreme Pursuit di Node: skor, combo, near miss, drift, kerusakan, level,
// titik muncul, 10 item bantuan, lalu lintas, tertangkap, dan simulasi kejaran panjang.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork, RoadGraph } from '../src/world/mega/roads.js';
import { generateLayout } from '../src/world/mega/layout.js';
import { MegaWorld } from '../src/world/mega/MegaWorld.js';
import { CarPhysics } from '../src/vehicle/CarPhysics.js';
import { PursuitSession } from '../src/pursuit/PursuitSession.js';
import { ScoreSystem } from '../src/pursuit/ScoreSystem.js';
import { DamageModel } from '../src/pursuit/DamageModel.js';
import { ThreatSystem } from '../src/pursuit/ThreatSystem.js';
import { AI, POWERUPS, UNITS, THREAT } from '../src/pursuit/config.js';

const graph = new RoadGraph(buildNetwork());
const world = new MegaWorld(graph, generateLayout(graph));
const SPEC = { topSpeed: 220, accel: 9.2, brake: 24, handling: 0.86, mass: 1350 };
const DT = 1 / 120;

const seeded = (seed) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

function makeSession(seed = 7) {
  const player = new CarPhysics(SPEC);
  player.reset(5, -150, 0, world);
  const events = [];
  const session = new PursuitSession({
    world, graph, player, rng: seeded(seed), emit: (name, payload) => events.push({ name, payload })
  });
  return { session, player, events };
}

// Sampel skor saat mobil diam menghadap +Z.
const sample = (extra = {}) => ({ yaw: 0, vx: 0, vz: 0, airborne: false, landed: null, impact: 0, ground: [], ...extra });
const run = (seconds, step) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) step(DT);
};

test('skor bertahan 10 poin per detik dan digandakan Double Points', () => {
  const score = new ScoreSystem();
  run(10, (dt) => score.update(dt, sample()));
  assert.ok(Math.abs(score.total - 100) < 0.5);
  score.bonus = 2;
  run(10, (dt) => score.update(dt, sample()));
  assert.ok(Math.abs(score.total - 300) < 1);
});

test('combo naik sampai x5 lalu hilang bila diam atau tabrakan berat', () => {
  const score = new ScoreSystem();
  const gains = [];
  for (let i = 0; i < 12; i++) gains.push(score.action(100, 'UJI'));
  assert.deepEqual(gains.slice(0, 4), [100, 200, 200, 300]);
  assert.equal(score.multiplier, 5);
  assert.equal(Math.max(...gains), 500);
  run(6.2, (dt) => score.update(dt, sample()));
  assert.equal(score.multiplier, 1);
  for (let i = 0; i < 4; i++) score.action(100, 'UJI');
  assert.equal(score.multiplier, 3);
  score.crash(12);
  assert.equal(score.multiplier, 1);
  assert.equal(score.stats.bestCombo, 5);
});

test('drift dihitung saat melaju, tidak saat berputar di tempat', () => {
  const sliding = new ScoreSystem();
  run(1.2, (dt) => sliding.update(dt, sample({ vz: 24, vx: 7 })));
  run(0.5, (dt) => sliding.update(dt, sample({ vz: 24 })));
  assert.equal(sliding.stats.drifts, 1);
  assert.ok(sliding.stats.driftPoints > 60, String(sliding.stats.driftPoints));

  const spinning = new ScoreSystem();
  // Laju lateral kecil tanpa gerak maju: berputar di tempat.
  run(3, (dt) => spinning.update(dt, sample({ vz: 1, vx: 4 })));
  run(0.5, (dt) => spinning.update(dt, sample()));
  assert.equal(spinning.stats.drifts, 0);
});

test('lompatan, kecepatan tinggi, dan lolos memberi poin', () => {
  const score = new ScoreSystem();
  score.update(DT, sample({ landed: { airtime: 1.1, distance: 28, takeoffSpeed: 30, clean: true } }));
  assert.equal(score.stats.jumps, 1);
  assert.ok(score.total > 500);
  const fast = new ScoreSystem();
  run(9, (dt) => fast.update(dt, sample({ vz: 45 })));
  assert.ok(fast.total > 90 + 150, String(fast.total));
  const escape = new ScoreSystem();
  escape.update(DT, sample({ ground: [30, 40] }));
  run(5, (dt) => escape.update(dt, sample({ ground: [220, 300] })));
  assert.equal(escape.stats.escapes, 1);
  run(5, (dt) => escape.update(dt, sample({ ground: [220, 300] })));
  assert.equal(escape.stats.escapes, 1, 'tidak berulang tanpa dikejar lagi');
});

test('kerusakan: benturan kecil diabaikan, perbaikan memulihkan, nol berarti hancur', () => {
  const damage = new DamageModel();
  assert.equal(damage.hit(5), 0);
  assert.equal(damage.durability, 100);
  assert.ok(damage.hit(15) > 0);
  assert.equal(damage.hit(15), 0, 'benturan yang sama tidak dihitung dua kali');
  assert.ok(damage.mods().top < 1 && damage.mods().grip < 1);
  damage.repair(55);
  assert.equal(damage.durability, 100);
  for (let i = 0; i < 20; i++) {
    damage.update(1);
    damage.hit(30);
  }
  assert.equal(damage.wrecked, true);
  assert.equal(damage.smoke, 2);
});

test('level ancaman naik satu per satu sesuai poin dan waktu minimum', () => {
  const threat = new ThreatSystem();
  const seen = [];
  let time = 0;
  run(600, () => {
    time += DT;
    const level = threat.update(DT, { time, score: time * 30, escapes: 0, nearMisses: 0 });
    if (level) seen.push([level.name, Math.round(time)]);
  });
  assert.deepEqual(seen.map((s) => s[0]), ['FBI', 'MILITARY', 'ALIEN']);
  assert.ok(seen[0][1] >= 35 && seen[1][1] - seen[0][1] >= 45 && seen[2][1] - seen[1][1] >= 45, JSON.stringify(seen));
});

test('pengejar tidak muncul di depan pemain, di air, atau terlalu dekat', () => {
  const { session, player } = makeSession(11);
  const places = [[5, -150, 0], [2000, 1500, 1.5], [-2300, -900, 3], [900, -2400, -1]];
  let found = 0;
  for (const [x, z, yaw] of places) {
    const pose = world.nearestRoadPose(x, z, yaw, 0);
    player.reset(pose.x, pose.z, pose.yaw, world, pose.y);
    for (let i = 0; i < 40; i++) {
      const spawn = session.director.findSpawn(player);
      if (!spawn) continue;
      found++;
      const dx = spawn.x - player.x;
      const dz = spawn.z - player.z;
      const front = (dx * Math.sin(player.yaw) + dz * Math.cos(player.yaw)) / Math.hypot(dx, dz);
      assert.ok(front < 0.5, `muncul di depan: ${front.toFixed(2)}`);
      assert.ok(Math.hypot(dx, dz) > AI.spawnMin - 10, `terlalu dekat: ${Math.hypot(dx, dz).toFixed(0)}`);
      assert.ok(!world.waterAt(spawn.x, spawn.z, spawn.y));
    }
  }
  assert.ok(found > 100, `titik muncul ditemukan: ${found}`);
});

test('semua jenis pengejar punya definisi dan tiap level memakai jenisnya sendiri', () => {
  for (const level of THREAT.levels) for (const type of level.units) assert.ok(UNITS[type], type);
  const families = THREAT.levels.map((level) => new Set(level.units.map((t) => UNITS[t].family)));
  assert.deepEqual([...families[0]], ['police']);
  assert.ok(families[1].has('fbi') && families[2].has('military') && families[3].has('alien'));
});

// Letakkan pemain tepat di bawah item lalu tunggu sampai terambil.
function collectDrop(session, player, type) {
  const point = session.powerups.findPoint(player);
  assert.ok(point, 'ada titik jatuh');
  const drop = session.powerups.spawn(type, point);
  player.reset(drop.x, drop.z, 0, world, drop.y);
  let waited = 0;
  while (session.powerups.drops.includes(drop) && waited < 12) {
    player.vx = 0;
    player.vz = 0;
    session.powerups.update(DT, { player });
    waited += DT;
  }
  assert.ok(!session.powerups.drops.includes(drop), `${type} terambil`);
  return waited;
}

test('sepuluh item: jatuh, terambil, aktif, lalu berakhir tepat waktu tanpa menumpuk', () => {
  const { session, player, events } = makeSession(3);
  const power = session.powerups;
  power.timer = 1e9;
  assert.equal(Object.keys(POWERUPS).length, 10);
  for (const [type, def] of Object.entries(POWERUPS)) {
    player.reset(5, -150, 0, world);
    session.damage.damage(60);
    const before = session.damage.durability;
    const waited = collectDrop(session, player, type);
    assert.ok(waited > 1, `${type} jatuh dari langit dulu`);
    assert.ok(events.some((e) => e.name === 'powerup' && e.payload.type === type));
    if (type === 'repair') assert.ok(session.damage.durability > before + 30);
    else {
      assert.equal(power.has(type), true, type);
      power.activate(type); // ambil lagi: durasi disegarkan, tidak dijumlah
      assert.equal(power.remaining(type), def.duration);
      run(def.duration - 0.2, (dt) => power.update(dt, { player }));
      assert.equal(power.has(type), true, `${type} masih aktif sebelum habis`);
      run(0.4, (dt) => power.update(dt, { player }));
      assert.equal(power.has(type), false, `${type} berakhir`);
    }
    session.damage.reset();
  }
});

test('efek item terasa: kecepatan, freeze, shield, ghost, slow motion, magnet, radar', () => {
  const { session, player } = makeSession(5);
  const power = session.powerups;
  power.timer = 1e9;
  power.activate('speed');
  power.activate('nitro');
  assert.ok(power.mods().top > 1.4 && power.mods().top <= 1.6, 'batas kecepatan tetap ada');
  assert.ok(power.mods().thrust > 0);

  run(6, (dt) => session.update(dt));
  assert.ok(session.director.units.length >= 2, 'polisi muncul');
  const unit = session.director.units[0];
  unit.physics.reset(player.x + 25, player.z, 0, world, player.y);
  unit.physics.vx = 20;
  unit.distance = 25;
  power.activate('freeze');
  run(1.5, (dt) => session.update(dt));
  assert.ok(unit.frozen > 0 && unit.physics.speed < 1, `beku, laju ${unit.physics.speed.toFixed(2)}`);

  power.activate('shield');
  const durability = session.damage.durability;
  session.playerImpact(25, false);
  session.onPulseHit();
  assert.equal(session.damage.durability, durability, 'shield menahan kerusakan');

  power.activate('radar');
  run(1, (dt) => session.update(dt));
  assert.ok(session.radar, 'radar menunjuk tujuan aman');

  const point = power.findPoint(player);
  const drop = power.spawn('double', point);
  drop.landed = true;
  drop.height = 0;
  const far = Math.hypot(drop.x - player.x, drop.z - player.z);
  power.activate('magnet');
  run(1, (dt) => power.update(dt, { player }));
  assert.ok(!power.drops.includes(drop) || Math.hypot(drop.x - player.x, drop.z - player.z) < far - 15, 'magnet menarik item');

  power.activate('slowmo');
  const other = session.director.units.find((u) => u !== unit);
  if (other) {
    other.frozen = 0;
    other.kinematic = false;
    const start = { x: other.physics.x, z: other.physics.z };
    other.physics.vx = 0;
    other.physics.vz = 30;
    other.physics.yaw = 0;
    run(0.2, (dt) => session.update(dt));
    const moved = Math.hypot(other.physics.x - start.x, other.physics.z - start.z);
    assert.ok(moved < 30 * 0.2 * 0.75, `slow motion memperlambat pengejar (${moved.toFixed(1)} m)`);
  }
});

test('near miss dihitung sekali per kendaraan dan batal bila bersentuhan', () => {
  const { session, player } = makeSession(9);
  session.powerups.timer = 1e9;
  const vehicle = { x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, distance: 0 };
  session.traffic.vehicles = [vehicle];
  player.reset(5, -150, 0, world);
  const place = (dx, dz) => {
    vehicle.x = player.x + dx;
    vehicle.z = player.z + dz;
    vehicle.y = player.y;
    session.checkNearMiss(0);
  };
  player.vz = 30;
  for (let dz = 15; dz >= -12; dz -= 0.5) place(3, dz);
  assert.equal(session.score.stats.nearMisses, 1);
  for (let dz = -12; dz <= 8; dz += 0.5) place(3, dz);
  for (let dz = 8; dz >= -8; dz -= 0.5) place(3, dz);
  assert.equal(session.score.stats.nearMisses, 1, 'kendaraan yang sama belum menjauh cukup');
  for (let dz = -8; dz >= -30; dz -= 1) place(3, dz);
  for (let dz = 15; dz >= -15; dz -= 0.5) place(3, dz);
  assert.equal(session.score.stats.nearMisses, 2, 'kejadian baru setelah menjauh');
  for (let dz = -15; dz >= -30; dz -= 1) place(3, dz);
  for (let dz = 15; dz >= -15; dz -= 0.5) place(Math.abs(dz) < 2 ? 1.2 : 3, dz);
  assert.equal(session.score.stats.nearMisses, 2, 'bersentuhan tidak dihitung');
});

test('tertangkap bila berhenti di dekat polisi, menyerah juga mengakhiri ronde', () => {
  const { session, player, events } = makeSession(13);
  session.powerups.timer = 1e9;
  run(10, (dt) => session.update(dt));
  const unit = session.director.units[0];
  assert.ok(unit, 'ada polisi');
  run(4, (dt) => {
    player.vx = 0;
    player.vz = 0;
    unit.physics.reset(player.x, player.z - 5.5, player.yaw, world, player.y);
    unit.distance = 5.5;
    session.damage.reset();
    session.updateBust(dt);
  });
  assert.equal(session.over, 'caught');
  assert.equal(events.filter((e) => e.name === 'gameover').length, 1);
  assert.equal(session.result.level, 1);

  const other = makeSession(14);
  other.session.surrender();
  assert.equal(other.session.result.cause, 'surrender');
});

test('lalu lintas bergerak di lajurnya, jumlahnya terbatas, dan berhenti di belakang penghalang', () => {
  const { session, player } = makeSession(21);
  const traffic = session.traffic;
  assert.ok(traffic.vehicles.length > 4 && traffic.vehicles.length <= 15, String(traffic.vehicles.length));
  const start = traffic.vehicles.map((v) => [v, v.x, v.z]);
  run(8, (dt) => traffic.update(dt, { player }));
  const moved = start.filter(([v, x, z]) => Math.hypot(v.x - x, v.z - z) > 15).length;
  assert.ok(moved > start.length / 2, `bergerak: ${moved}/${start.length}`);
  for (const v of traffic.vehicles) {
    assert.ok([v.x, v.y, v.z, v.yaw].every(Number.isFinite));
    assert.ok(graph.nearest(v.x, v.z, v.y, 40), 'tetap di dekat jalan');
  }
});

test('simulasi kejaran 4 level: pengejar mendekat, tetap di atas tanah, tanpa NaN', () => {
  for (const level of [1, 2, 3, 4]) {
    const { session, player } = makeSession(100 + level);
    const def = session.threat.force(level);
    session.director.setLevel(def);
    session.director.opening = def.initial;
    let closest = Infinity;
    // Pemain melaju pelan lurus di bulevar pusat kota.
    run(30, (dt) => {
      player.step(dt, { throttle: player.forwardSpeed < 8 ? 1 : 0, brake: 0, steer: 0 }, world);
      session.update(dt);
      session.damage.reset();
      session.bust = 0;
      session.over = null;
      for (const unit of session.director.units) closest = Math.min(closest, unit.distance);
    });
    const families = new Set([...session.director.units, ...session.director.saucers].map((u) => u.family));
    assert.ok(families.has(def.units.map((t) => UNITS[t].family)[0]), `level ${level}: ${[...families]}`);
    assert.ok(session.director.active.length >= def.initial - 1, `level ${level}: ${session.director.active.length} pengejar`);
    assert.ok(closest < 30, `level ${level}: terdekat ${closest.toFixed(0)} m`);
    for (const unit of session.director.units) {
      const p = unit.physics;
      assert.ok([p.x, p.y, p.z, p.yaw].every(Number.isFinite));
      assert.ok(p.y > world.terrain(p.x, p.z) - 1.5, `level ${level}: ${unit.type} di bawah tanah`);
      for (const item of world.query(p.x - 1, p.x + 1, p.z - 1, p.z + 1)) {
        if (item.circle || Math.max(item.hw, item.hd) < 2.5 || p.y + 0.5 < item.y0 || p.y + 0.5 > item.y1) continue;
        const fx = p.x - item.x;
        const fz = p.z - item.z;
        const inside = Math.abs(fx * item.ux + fz * item.uz) < item.hw - 0.4 && Math.abs(-fx * item.uz + fz * item.ux) < item.hd - 0.4;
        assert.ok(!inside, `level ${level}: ${unit.type} di dalam gedung`);
      }
    }
    if (level === 4) assert.ok(session.director.saucers.length >= 1 && session.director.saucers.length <= 2);
  }
});
