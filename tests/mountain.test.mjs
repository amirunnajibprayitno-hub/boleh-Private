// Uji peta Mountain Lake dan penghalus gerak pemain lain (tanpa browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACK, lakeDistance } from '../shared/mountainTrack.js';
import { getMapRules } from '../shared/maps.js';
import { HeightGrid } from '../src/world/MountainTerrain.js';
import { TrackWorld, TUNNEL_HEIGHT } from '../src/world/TrackWorld.js';
import { CarPhysics } from '../src/vehicle/CarPhysics.js';
import { CARS } from '../src/vehicle/CarCatalog.js';
import { AIController } from '../src/racing/AIController.js';
import { SnapshotBuffer, MAX_EXTRAPOLATION } from '../src/net/Interpolation.js';

const DT = 1 / 120;
const heights = new HeightGrid();
const rules = getMapRules('mountain');
const n = TRACK.points.length;
const at = (i) => TRACK.points[(i + n) % n];

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Titik menyamping dari sampel jalan (positif = kiri).
const offset = (p, lateral) => ({ x: p.x + p.dz * lateral, z: p.z - p.dx * lateral });

test('jalur tertutup, tidak patah, tanjakan dan tikungan wajar, di luar danau', () => {
  let bridge = 0;
  let tunnel = 0;
  let overWater = 0;
  for (let i = 0; i < n; i++) {
    const a = at(i);
    const b = at(i + 1);
    const step = Math.hypot(b.x - a.x, b.z - a.z);
    assert.ok(step > 2.5 && step < 3.5, `jarak sampel ${i}: ${step}`);
    assert.ok(Math.abs(b.y - a.y) / step < 0.1, `tanjakan sampel ${i}`);
    assert.ok(a.curvature <= 1 / 20, `tikungan sampel ${i}: radius ${1 / a.curvature}`);
    if (!a.bridge) assert.ok(lakeDistance(a.x, a.z) - a.halfR > 4, `sampel ${i} terlalu dekat danau`);
    else if (lakeDistance(a.x, a.z) < 0) overWater++;
    if (a.bridge) bridge++;
    if (a.tunnel) tunnel++;
  }
  assert.ok(bridge > 30, `jembatan ${bridge}`);
  assert.ok(overWater > 15, `bagian jembatan di atas air ${overWater}`);
  assert.ok(tunnel > 25, `terowongan ${tunnel}`);
});

test('checkpoint berada tepat di jalan dan berurutan sepanjang lintasan', () => {
  let previous = 0;
  rules.checkpoints.forEach((checkpoint, i) => {
    let best = 0;
    for (let k = 1; k < n; k++) {
      if (Math.hypot(at(k).x - checkpoint.x, at(k).z - checkpoint.z)
        < Math.hypot(at(best).x - checkpoint.x, at(best).z - checkpoint.z)) best = k;
    }
    assert.ok(Math.hypot(at(best).x - checkpoint.x, at(best).z - checkpoint.z) < 2, `checkpoint ${i} di luar jalan`);
    if (!checkpoint.finish) {
      assert.ok(at(best).dist > previous, `urutan checkpoint ${i}`);
      previous = at(best).dist;
    }
  });
  assert.equal(rules.checkpoints.length, 11);
  assert.equal(rules.checkpoints.at(-1).finish, true);
});

test('medan tidak menembus jalan, jalan darat tidak melayang, jembatan benar-benar tinggi', () => {
  let high = 0;
  let bridge = 0;
  for (let i = 0; i < n; i++) {
    const p = at(i);
    for (let lateral = -p.halfR; lateral <= p.halfL; lateral += 1) {
      const { x, z } = offset(p, lateral);
      const gap = p.y - heights.at(x, z);
      assert.ok(gap > 0.05, `medan menembus jalan di sampel ${i}, geser ${lateral}: celah ${gap.toFixed(2)}`);
      if (!p.bridge) assert.ok(gap < 3, `jalan melayang di sampel ${i}, geser ${lateral}: celah ${gap.toFixed(2)}`);
    }
    if (p.bridge) {
      bridge++;
      if (p.y - heights.at(p.x, p.z) > 8) high++;
    }
  }
  assert.ok(high > bridge * 0.6, `jembatan tinggi ${high}/${bridge}`);
});

test('setiap mobil menuntaskan satu putaran penuh tanpa tersangkut atau keluar pagar', () => {
  for (const spec of CARS) {
    const world = new TrackWorld((x, z) => heights.at(x, z));
    const car = new CarPhysics(spec);
    const slot = rules.grid[0];
    car.reset(slot.x, slot.z, slot.yaw, world);
    const ai = new AIController(car, rules.path, { skill: 0.95, lane: 0, world });
    let recovered = 0;
    const recover = ai.recover.bind(ai);
    ai.recover = () => { recovered++; recover(); };
    let next = 0;
    let time = 0;
    while (next < rules.checkpoints.length && time < 150) {
      car.step(DT, ai.update(DT), world);
      time += DT;
      const p = world.project(car.x, car.z, car.trackIndex);
      assert.ok(p.lateral < p.halfL && p.lateral > -p.halfR, `${spec.name} keluar jalan`);
      if (rules.checkpoints[next].contains(car.x, car.z)) next++;
    }
    assert.equal(next, rules.checkpoints.length, `${spec.name}: ${next} checkpoint`);
    assert.equal(recovered, 0, spec.name);
  }
});

test('mengemudi acak: pagar tidak tertembus dan mobil selalu bisa lepas darinya', () => {
  const world = new TrackWorld((x, z) => heights.at(x, z));
  const random = seeded(7);
  const car = new CarPhysics(CARS[1]);
  let worst = 0;
  let impacts = 0;
  const run = (input, seconds) => {
    for (let t = 0; t < seconds; t += DT) {
      car.step(DT, input, world);
      if (car.impact > 3) impacts++;
      for (const along of [-1.35, 0, 1.35]) {
        const x = car.x + Math.sin(car.yaw) * along;
        const z = car.z + Math.cos(car.yaw) * along;
        const p = world.project(x, z, world.follow(x, z, car.trackIndex));
        worst = Math.max(worst, p.lateral - (p.halfL - 1), -p.lateral - (p.halfR - 1));
      }
    }
  };
  for (let trial = 0; trial < 60; trial++) {
    const i = Math.floor(random() * n);
    const start = offset(at(i), (random() - 0.5) * 10);
    car.trackIndex = i;
    car.reset(start.x, start.z, random() * Math.PI * 2, world);
    for (let part = 0; part < 6; part++) {
      run({ throttle: random() < 0.8 ? 1 : 0, brake: random() < 0.15 ? 1 : 0, steer: random() * 2 - 1 }, 2.5);
    }
    // Dari keadaan akhir (sering menempel pagar): maju atau mundur harus bisa melepaskan mobil.
    const state = { x: car.x, z: car.z, yaw: car.yaw };
    const escape = (input) => {
      car.reset(state.x, state.z, state.yaw, world);
      run(input, 3);
      return Math.hypot(car.x - state.x, car.z - state.z);
    };
    const forward = escape({ throttle: 1, brake: 0, steer: 0 });
    const moved = forward > 3 ? forward : escape({ throttle: 0, brake: 1, steer: 0 });
    assert.ok(moved > 3, `tersangkut di ${state.x.toFixed(1)}, ${state.z.toFixed(1)}`);
  }
  assert.ok(worst < 0.3, `badan mobil melewati pagar ${worst.toFixed(2)} m`);
  assert.ok(impacts > 20, 'pagar seharusnya terbentur');
});

test('kamera di terowongan ditahan di antara dinding dan di bawah atap', () => {
  const world = new TrackWorld((x, z) => heights.at(x, z));
  const inside = TRACK.points.map((p, i) => [p, i]).filter(([p]) => p.tunnel);
  for (const [p, i] of inside.slice(2, -2)) {
    for (const lateral of [-14, 0, 14]) {
      const { x, z } = offset(p, lateral);
      const position = { x, y: p.y + 12, z };
      world.clampCamera(position);
      const projected = world.project(position.x, position.z, i);
      assert.ok(Math.abs(projected.lateral) <= p.halfL, `dinding, sampel ${i}`);
      assert.ok(position.y < projected.y + TUNNEL_HEIGHT, `atap, sampel ${i}`);
    }
  }
});

const snapshot = (t, x, z, yaw, v = 10) => ({ t, x, y: 0, z, yaw, v, f: 0 });

test('posisi pemain lain diinterpolasi, sudut mengambil arah terpendek, paket lama dibuang', () => {
  const buffer = new SnapshotBuffer();
  assert.equal(buffer.at(0), null);
  buffer.push(snapshot(1000, 0, 0, 3.1));
  buffer.push(snapshot(1100, 1, 2, -3.1));
  assert.equal(buffer.push(snapshot(1100, 9, 9, 0)), false);
  assert.equal(buffer.push(snapshot(1050, 9, 9, 0)), false);
  const mid = buffer.at(1050);
  assert.ok(Math.abs(mid.x - 0.5) < 1e-9 && Math.abs(mid.z - 1) < 1e-9);
  assert.ok(Math.abs(Math.abs(mid.yaw) - Math.PI) < 0.05, `yaw ${mid.yaw}`);
});

test('ekstrapolasi dibatasi dan lompatan besar tidak digeser perlahan', () => {
  const buffer = new SnapshotBuffer();
  buffer.push(snapshot(1000, 0, 0, 0, 20));
  buffer.push(snapshot(1100, 0, 2, 0, 20));
  const late = buffer.at(1100 + 5000);
  assert.ok(Math.abs(late.z - (2 + 20 * MAX_EXTRAPOLATION / 1000)) < 1e-9, `z ${late.z}`);
  buffer.push(snapshot(1200, 0, 200, 0, 0));
  assert.equal(buffer.at(1140).z, 2);
  assert.equal(buffer.at(1160).z, 200);
});
