// Jalankan dengan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CarPhysics } from '../src/vehicle/CarPhysics.js';
import { CARS } from '../src/vehicle/CarCatalog.js';
import { CollisionWorld } from '../src/world/CollisionWorld.js';
import { heightAt, nearestRoadPose, CANAL } from '../src/world/RoadSystem.js';
import { createCheckpoints } from '../src/racing/Checkpoint.js';
import { RaceManager } from '../src/racing/RaceManager.js';
import { RaceTimer } from '../src/racing/RaceTimer.js';
import { AIController } from '../src/racing/AIController.js';
import { buildPath } from '../src/racing/WaypointSystem.js';
import { StorageManager } from '../src/core/StorageManager.js';

const DT = 1 / 120;
const IDLE = { throttle: 0, brake: 0, steer: 0 };
const GAS = { throttle: 1, brake: 0, steer: 0 };
const BRAKE = { throttle: 0, brake: 1, steer: 0 };
const run = (car, input, seconds, world) => {
  for (let t = 0; t < seconds; t += DT) car.step(DT, input, world);
};

test('mobil diam tanpa input', () => {
  for (const spec of CARS) {
    const car = new CarPhysics(spec);
    run(car, IDLE, 5);
    assert.equal(car.x, 0);
    assert.equal(car.z, 0);
    assert.equal(car.speed, 0);
  }
});

test('akselerasi bertahap dan tidak melewati kecepatan maksimum', () => {
  for (const spec of CARS) {
    const car = new CarPhysics(spec);
    run(car, GAS, 1);
    assert.ok(car.speedKmh > 15 && car.speedKmh < 60, `${spec.name} 1 dtk: ${car.speedKmh}`);
    run(car, GAS, 120);
    assert.ok(car.speedKmh <= spec.topSpeed + 0.01);
    assert.ok(car.speedKmh > spec.topSpeed - 8, `${spec.name}: ${car.speedKmh}`);
  }
});

test('rem lebih cepat daripada melepas gas, lalu berhenti total', () => {
  const a = new CarPhysics(CARS[0]);
  const b = new CarPhysics(CARS[0]);
  run(a, GAS, 6);
  run(b, GAS, 6);
  run(a, IDLE, 1);
  run(b, BRAKE, 1);
  assert.ok(b.speed < a.speed - 10);
  run(a, IDLE, 60);
  assert.equal(a.speed, 0);
});

test('mundur hanya setelah rem ditahan saat berhenti', () => {
  const car = new CarPhysics(CARS[0]);
  run(car, BRAKE, 0.2);
  assert.equal(car.speed, 0);
  run(car, BRAKE, 2);
  assert.ok(car.forwardSpeed < -3 && car.forwardSpeed >= -40 / 3.6 - 0.01);
  assert.ok(car.z < 0);
  assert.equal(car.reversing, true);
});

test('arah kemudi benar dan lebih stabil di kecepatan tinggi', () => {
  const right = new CarPhysics(CARS[0]);
  run(right, GAS, 1);
  run(right, { ...GAS, steer: 1 }, 1);
  assert.ok(right.yaw < 0, 'kanan memutar yaw negatif');
  assert.ok(right.x < 0, 'kanan bergerak ke -X');
  const turn = (seconds) => {
    const car = new CarPhysics(CARS[0]);
    run(car, GAS, seconds);
    run(car, { ...GAS, steer: -1 }, 0.5);
    return car.yawRate;
  };
  assert.ok(turn(1.5) > turn(15), 'yaw rate turun pada kecepatan tinggi');
});

test('mobil tidak menembus tembok walau pada kecepatan tertinggi', () => {
  for (const spec of CARS) {
    for (const angle of [0, 0.3, -0.6, 1.2]) {
      const world = new CollisionWorld();
      world.addBox(-500, 500, 100, 101.2, 5);
      const car = new CarPhysics(spec);
      car.reset(0, 0, angle);
      car.vx = Math.sin(angle) * (spec.topSpeed / 3.6);
      car.vz = Math.cos(angle) * (spec.topSpeed / 3.6);
      const before = car.speed;
      let hit = 0;
      for (let t = 0; t < 8; t += DT) {
        car.step(DT, GAS, world);
        hit = Math.max(hit, car.impact);
        assert.ok(car.z < 100, `${spec.name} menembus tembok (sudut ${angle}) z=${car.z}`);
      }
      assert.ok(hit > 0);
      if (angle === 0) assert.ok(car.speed < before * 0.5, 'tabrakan mengurangi kecepatan');
    }
  }
});

test('segmen kamera mendeteksi bangunan', () => {
  const world = new CollisionWorld();
  world.addBox(-5, 5, -10, -6, 20);
  const t = world.segmentHit(0, 1, 0, 0, 3, -20);
  assert.ok(t > 0.2 && t < 0.35);
  assert.equal(world.segmentHit(20, 1, 0, 20, 3, -20), 1);
});

test('jembatan mulus dan reset kembali ke jalan', () => {
  assert.equal(heightAt(0, CANAL.z), CANAL.height);
  assert.equal(heightAt(0, CANAL.z - CANAL.ramp), 0);
  assert.equal(heightAt(48, CANAL.z), 0);
  const pose = nearestRoadPose(40, 10, 0);
  assert.ok(Math.abs(pose.z - 0) <= 5 || Math.abs(pose.x) <= 5 || Math.abs(pose.x - 96) <= 5);
  const lost = nearestRoadPose(NaN, 9999, NaN);
  assert.ok(Number.isFinite(lost.x) && Math.abs(lost.z) <= 292);
});

test('checkpoint hanya sah bila berurutan', () => {
  const events = [];
  const race = new RaceManager(createCheckpoints(), (e, p) => events.push([e, p]));
  const physics = { x: 500, z: 500 };
  race.setup('timetrial', [{ name: 'Kamu', physics, isPlayer: true }]);
  for (let i = 0; i < 600; i++) race.step(DT);
  assert.equal(race.phase, 'running');
  const [first, second] = race.checkpoints;
  Object.assign(physics, { x: second.x, z: second.z });
  race.step(DT);
  assert.equal(race.player.next, 0);
  // Garis finish sebelum semua checkpoint juga diabaikan.
  Object.assign(physics, { x: 0, z: -48 });
  race.step(DT);
  assert.equal(race.phase, 'running');
  Object.assign(physics, { x: first.x, z: first.z });
  race.step(DT);
  assert.equal(race.player.next, 1);
  for (const cp of race.checkpoints.slice(1)) {
    Object.assign(physics, { x: cp.x, z: cp.z });
    race.step(DT);
  }
  assert.equal(race.phase, 'finished');
  assert.equal(events.filter(([e]) => e === 'finish').length, 1);
  const time = race.timer.ms;
  for (let i = 0; i < 100; i++) race.step(DT);
  assert.equal(race.timer.ms, time, 'timer berhenti setelah finish');
});

test('AI setiap mobil menyelesaikan rute tanpa perlu dikembalikan', () => {
  const path = buildPath();
  for (const spec of CARS) {
    const car = new CarPhysics(spec);
    car.reset(0, -56, 0);
    const ai = new AIController(car, path, { skill: 0.95, lane: 2 });
    let recovered = 0;
    ai.recover = () => recovered++;
    const race = new RaceManager(createCheckpoints());
    race.setup('timetrial', [{ name: 'Kamu', physics: car, isPlayer: true }]);
    for (let t = 0; t < 200 && race.phase !== 'finished'; t += DT) {
      car.step(DT, race.locked ? IDLE : ai.update(DT));
      race.step(DT);
    }
    assert.equal(race.phase, 'finished', `${spec.name} berhenti di checkpoint ${race.player.next}`);
    assert.equal(recovered, 0, spec.name);
  }
});

test('format waktu', () => {
  assert.equal(RaceTimer.format(0), '00:00.00');
  assert.equal(RaceTimer.format(83456), '01:23.46');
});

test('penyimpanan: data rusak, tanpa LocalStorage, dan rekor', () => {
  const memory = new Map();
  const storage = {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, v) => memory.set(k, v),
    removeItem: (k) => memory.delete(k)
  };
  memory.set('realdrive3d.v1', '{rusak');
  const originalWarn = console.warn;
  console.warn = () => {};
  const a = new StorageManager(storage);
  console.warn = originalWarn;
  assert.equal(a.data.settings.quality, 'medium');
  a.data.selectedCar = 'hyper-yellow';
  a.data.coins = 250;
  a.save();
  assert.equal(new StorageManager(storage).data.selectedCar, 'hyper-yellow');
  assert.equal(a.submitRecord('race', 90000, 'x'), true);
  assert.equal(a.submitRecord('race', 95000, 'x'), false);
  assert.equal(new StorageManager(storage).data.records.race.time, 90000);
  const broken = new StorageManager({ getItem: () => null, setItem: () => { throw new Error('penuh'); } });
  console.warn = () => {};
  assert.equal(broken.save(), false);
  console.warn = originalWarn;
});
