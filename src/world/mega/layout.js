// Isi kota Metropolis (gedung, pohon, lampu, ramp, sawah, landmark) dibuat sekali dari seed tetap.
// Modul murni: hasilnya berupa data, dipakai untuk collision dan untuk membangun tampilan per chunk.
import { districtAt, waterDistance, naturalHeight, noise, clamp, BOUND } from './terrain.js';
import { ROAD_TYPES } from './roads.js';

export function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const LANDMARKS = [
  { kind: 'tower', name: 'Menara Kota', x: 140, z: -135, r: 34 },
  { kind: 'mall', name: 'Mall Sentral', x: -188, z: 152, r: 78 },
  { kind: 'monument', name: 'Bundaran', x: 0, z: 0, r: 16 },
  { kind: 'stadium', name: 'Stadion', x: 420, z: 1727, r: 80 },
  { kind: 'bridge', name: 'Jembatan Utama', x: -1132, z: 0, r: 0, pylons: [[-30, -15], [-30, 15], [30, -15], [30, 15]] },
  { kind: 'dam', name: 'Bendungan', x: -2045, z: 3228, r: 0, length: 96, yaw: Math.atan2(0.84, 0.54) },
  { kind: 'chimney', name: 'Area Industri', x: -1880, z: -780, r: 8 },
  { kind: 'chimney', name: 'Area Industri', x: -1840, z: -760, r: 8 },
  { kind: 'chimney', name: 'Area Industri', x: -2220, z: 470, r: 8 },
  { kind: 'hill', name: 'Bukit Hijau', x: -2350, z: 2050, r: 0 },
  ...[-1350, -700, 30, 640, 1180].map((x) => ({ kind: 'crane', name: 'Pelabuhan', x, z: -3388, r: 0 }))
];

const TINTS = {
  glass: [0x9fc4e8, 0xb7d9d2, 0xc7d3ea, 0x8fb0d6],
  band: [0xe8e4da, 0xd9c8b0, 0xcfd8dc],
  office: [0xd8d0c4, 0xc4ccd6, 0xe6d6bd, 0xbfc3b4],
  brick: [0xd99a7a, 0xc98468, 0xe0b090],
  house: [0xf2e6cf, 0xd8ecd8, 0xf6d6c8, 0xd4e2f4, 0xfff0b8, 0xe8e8e8]
};
const ROOFS = [0xa8452f, 0x7a3b2e, 0x3f6b52, 0x34506b, 0x8a5a33, 0xb0573a];
const CONTAINERS = [0xb33a2b, 0x2b5fa8, 0x2f7d4f, 0xd28a1c, 0x6b6f76, 0x8b2f63];
const PARKED = [0xd23b30, 0x2859c5, 0xe8e8e8, 0x23262b, 0xc9a227, 0x3a8f62];

const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const between = (rng, a, b) => a + rng() * (b - a);

// Kotak berorientasi: sumbu lokal x = lebar (searah jalan), sumbu lokal z = kedalaman.
export function makeBox(x, z, w, d, yaw) {
  return { x, z, hw: w / 2, hd: d / 2, ux: Math.sin(yaw), uz: Math.cos(yaw) };
}

export function boxesOverlap(a, b, gap = 0) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const axes = [[a.ux, a.uz], [-a.uz, a.ux], [b.ux, b.uz], [-b.uz, b.ux]];
  for (const [ax, az] of axes) {
    const ra = a.hw * Math.abs(a.ux * ax + a.uz * az) + a.hd * Math.abs(-a.uz * ax + a.ux * az);
    const rb = b.hw * Math.abs(b.ux * ax + b.uz * az) + b.hd * Math.abs(-b.uz * ax + b.ux * az);
    if (Math.abs(dx * ax + dz * az) > ra + rb + gap) return false;
  }
  return true;
}

function corners(box) {
  const out = [];
  for (const a of [-1, 0, 1]) {
    for (const b of [-1, 0, 1]) {
      out.push([box.x + box.ux * a * box.hw - box.uz * b * box.hd, box.z + box.uz * a * box.hw + box.ux * b * box.hd]);
    }
  }
  return out;
}

export function generateLayout(graph) {
  const rng = createRng(3107);
  const buildings = [];
  const trees = [];
  const lamps = [];
  const signals = [];
  const ramps = [];
  const props = [];
  const paddies = [];
  const lots = [];
  const solidCells = new Map();
  const CELL = 48;
  const key = (ix, iz) => (ix + 512) * 1024 + (iz + 512);

  const register = (box) => {
    const r = Math.hypot(box.hw, box.hd);
    for (let ix = Math.floor((box.x - r) / CELL); ix <= Math.floor((box.x + r) / CELL); ix++) {
      for (let iz = Math.floor((box.z - r) / CELL); iz <= Math.floor((box.z + r) / CELL); iz++) {
        const k = key(ix, iz);
        if (!solidCells.has(k)) solidCells.set(k, []);
        solidCells.get(k).push(box);
      }
    }
  };
  const occupied = (box, gap = 0.5) => {
    const r = Math.hypot(box.hw, box.hd) + gap;
    for (let ix = Math.floor((box.x - r) / CELL); ix <= Math.floor((box.x + r) / CELL); ix++) {
      for (let iz = Math.floor((box.z - r) / CELL); iz <= Math.floor((box.z + r) / CELL); iz++) {
        for (const other of solidCells.get(key(ix, iz)) ?? []) if (boxesOverlap(box, other, gap)) return true;
      }
    }
    return false;
  };

  // Jarak dari titik ke tepi jalan terdekat (termasuk jalan layang).
  const clearance = (x, z) => {
    let best = 100;
    for (const seg of graph.segmentsAt(x, z)) {
      const d = graph.project(seg, x, z).dist - seg.e.width / 2;
      if (d < best) best = d;
    }
    return best;
  };
  const free = (box, roadGap) => {
    if (Math.abs(box.x) > BOUND - 60 || Math.abs(box.z) > BOUND - 60) return false;
    const radius = Math.hypot(box.hw, box.hd);
    for (const [x, z] of corners(box)) if (clearance(x, z) < roadGap || waterDistance(x, z) < 6) return false;
    // Ruas pendek atau tikungan bisa lolos dari sembilan titik uji pada kotak besar.
    if (radius > 14) {
      for (let a = -box.hw; a <= box.hw; a += 7) {
        for (let b = -box.hd; b <= box.hd; b += 7) {
          if (clearance(box.x + box.ux * a - box.uz * b, box.z + box.uz * a + box.ux * b) < roadGap) return false;
        }
      }
    }
    return !occupied(box);
  };

  // Area khusus yang tidak boleh diisi bangunan atau pohon.
  for (const mark of LANDMARKS) if (mark.r) register(makeBox(mark.x, mark.z, mark.r * 1.8, mark.r * 1.8, 0));
  register(makeBox(-160, 1730, 200, 120, 0)); // lintasan jogging

  const addBuilding = (box, yaw, w, d, h, kind, style, color, roof = 0) => {
    register(box);
    buildings.push({ x: box.x, z: box.z, yaw, w, d, h, kind, style, color, roof });
  };

  // Jenis bangunan menurut distrik. Mengembalikan null jika lahan sengaja dikosongkan.
  const recipe = (district, x, z) => {
    if (district === 'downtown') {
      const center = Math.hypot(x, z);
      const roll = rng();
      if (center < 560 && roll < 0.55) {
        const style = pick(rng, ['glass', 'glass', 'band', 'office']);
        return { kind: 'tower', w: between(rng, 20, 34), d: between(rng, 18, 30), h: between(rng, 46, 128), style, setback: 2 };
      }
      if (roll < 0.34) return { kind: 'shop', w: between(rng, 10, 18), d: between(rng, 10, 15), h: between(rng, 7, 12), style: 'brick', setback: 0.5 };
      if (roll < 0.5) return { kind: 'hotel', w: between(rng, 24, 34), d: between(rng, 16, 24), h: between(rng, 28, 56), style: 'band', setback: 4 };
      return { kind: 'office', w: between(rng, 18, 32), d: between(rng, 16, 28), h: between(rng, 16, 42), style: pick(rng, ['office', 'band', 'glass']), setback: 1.5 };
    }
    if (district === 'residential') {
      if (rng() < 0.05) return { kind: 'shop', w: 9, d: 8, h: 5, style: 'brick', setback: 1.5 };
      return { kind: 'house', w: between(rng, 9, 13), d: between(rng, 8.5, 11.5), h: between(rng, 3.6, 6.4), style: 'house', setback: between(rng, 2, 4) };
    }
    if (district === 'industrial' || district === 'harbor') {
      const roll = rng();
      if (roll < 0.18) return null;
      if (district === 'industrial' && roll < 0.34) return { kind: 'factory', w: between(rng, 34, 48), d: between(rng, 24, 34), h: between(rng, 11, 16), style: 'brick', setback: 8 };
      return { kind: 'warehouse', w: between(rng, 28, 52), d: between(rng, 20, 36), h: between(rng, 7.5, 12), style: 'band', setback: 6 };
    }
    if (district === 'rice' || district === 'rural' || district === 'outskirts') {
      if (rng() > (district === 'outskirts' ? 0.07 : 0.16)) return null;
      return { kind: 'house', w: between(rng, 8, 12), d: between(rng, 7, 10), h: between(rng, 3.4, 4.8), style: 'house', setback: between(rng, 4, 8) };
    }
    return null;
  };

  // Bangunan berderet di kedua sisi jalan.
  for (const e of graph.edges) {
    if (e.elevated || e.type === 'path' || e.type === 'pier' || e.type === 'alley') continue;
    const sidewalk = ROAD_TYPES[e.type].sidewalk ?? 1;
    for (const side of [-1, 1]) {
      let s = 8 + rng() * 6;
      while (s < e.length - 8) {
        const p = graph.pointAt(e, s);
        const district = districtAt(p.x + p.dz * side * 20, p.z - p.dx * side * 20);
        const r = recipe(district, p.x, p.z);
        if (!r) {
          s += 18;
          continue;
        }
        const offset = e.width / 2 + sidewalk + r.setback + r.d / 2;
        const x = p.x + p.dz * side * offset;
        const z = p.z - p.dx * side * offset;
        const yaw = Math.atan2(p.dx, p.dz);
        const box = makeBox(x, z, r.w, r.d, yaw);
        if (naturalHeight(x, z) < 1.2 && free(box, sidewalk + 0.6)) {
          const color = pick(rng, TINTS[r.style]);
          addBuilding(box, yaw, r.w, r.d, r.h, r.kind, r.style, color, pick(rng, ROOFS));
          if (r.kind === 'factory') {
            props.push({ kind: 'stack', x: x + box.ux * r.w * 0.32, z: z + box.uz * r.w * 0.32, h: r.h + between(rng, 8, 16) });
          }
          s += r.w + (district === 'residential' ? between(rng, 2, 5) : between(rng, 2, 8));
        } else {
          s += 7;
        }
      }
    }
  }

  // Mengisi bagian dalam blok: kompleks rumah, lapangan parkir, halaman kontainer.
  const fill = (minX, maxX, minZ, maxZ, step, fn) => {
    for (let x = minX + step / 2; x < maxX; x += step) {
      for (let z = minZ + step / 2; z < maxZ; z += step) fn(x + (rng() - 0.5) * step * 0.2, z + (rng() - 0.5) * step * 0.2);
    }
  };
  const headingNear = (x, z) => {
    const hit = graph.nearest(x, z, null, 120, (e) => !e.elevated);
    if (!hit) return 0;
    const p = graph.pointAt(hit.edge, hit.s);
    return Math.atan2(p.dx, p.dz);
  };
  fill(910, 2590, -1290, 1090, 21, (x, z) => {
    if (noise(x / 130, z / 130) > 0.7) {
      if (rng() < 0.22 && clearance(x, z) > 3 && !occupied(makeBox(x, z, 3, 3, 0))) trees.push({ x, z, kind: 'broad', s: between(rng, 0.8, 1.2) });
      return;
    }
    const w = between(rng, 9, 13);
    const d = between(rng, 8.5, 11);
    const yaw = headingNear(x, z);
    const box = makeBox(x, z, w, d, yaw);
    if (free(box, 4)) addBuilding(box, yaw, w, d, between(rng, 3.6, 6), 'house', 'house', pick(rng, TINTS.house), pick(rng, ROOFS));
  });
  fill(-890, 890, -1290, 1090, 26, (x, z) => {
    if (districtAt(x, z) !== 'downtown' || clearance(x, z) < 8) return;
    const roll = noise(x / 90 + 7, z / 90);
    const car = makeBox(x, z, 4.6, 2.1, 0);
    // Lahan kosong di dalam blok: lapangan parkir bergaris atau pelataran pejalan kaki.
    if (clearance(x, z) > 17 && !occupied(makeBox(x, z, 23, 23, 0), 0)) {
      const kind = roll > 0.47 ? 'parking' : 'plaza';
      lots.push({ x, z, kind });
      if (kind === 'parking') {
        for (const row of [-6.5, 6.5]) {
          for (let i = -3; i <= 3; i++) {
            if (rng() > 0.3) continue;
            const slot = makeBox(x + i * 3.1, z + row, 4.6, 2.1, 0);
            register(slot);
            props.push({ kind: 'car', x: slot.x, z: slot.z, yaw: rng() < 0.5 ? 0 : Math.PI, color: pick(rng, PARKED) });
          }
        }
      } else {
        for (const [dx, dz] of [[-9, -9], [9, 9]]) {
          if (rng() < 0.7) trees.push({ x: x + dx, z: z + dz, kind: 'broad', s: between(rng, 0.7, 1) });
        }
      }
    } else if (roll > 0.56) {
      if (rng() < 0.55 && !occupied(car, 2)) {
        register(car);
        props.push({ kind: 'car', x, z, yaw: rng() < 0.5 ? 0 : Math.PI, color: pick(rng, PARKED) });
      }
    } else if (roll < 0.38 && rng() < 0.6 && !occupied(makeBox(x, z, 3, 3, 0), 2)) {
      trees.push({ x, z, kind: 'broad', s: between(rng, 0.7, 1) });
    }
  });
  const yards = [[-2590, -910, -1290, 1090], [-2090, 1440, -3300, -1320]];
  for (const [minX, maxX, minZ, maxZ] of yards) {
    fill(minX, maxX, minZ, maxZ, 34, (x, z) => {
      const district = districtAt(x, z);
      if (district !== 'industrial' && district !== 'harbor') return;
      const roll = noise(x / 150, z / 150 + 3);
      if (roll > (district === 'harbor' ? 0.55 : 0.66)) {
        const levels = 1 + Math.floor(rng() * 3);
        for (let row = -1; row <= 1; row++) {
          const box = makeBox(x + row * 3.4, z, 12.2, 2.6, 0);
          if (rng() < 0.8 && free(box, 4)) {
            register(box);
            for (let k = 0; k < levels - (rng() < 0.3 ? 1 : 0); k++) {
              props.push({ kind: 'container', x: box.x, z, yaw: 0, level: k, color: pick(rng, CONTAINERS) });
            }
          }
        }
      } else if (roll < 0.36 && rng() < 0.3) {
        const box = makeBox(x, z, 7.5, 2.6, 0);
        if (free(box, 4)) {
          register(box);
          props.push({ kind: 'truck', x, z, yaw: rng() < 0.5 ? 0 : Math.PI, color: pick(rng, PARKED) });
        }
      }
    });
  }

  // Ramp lompatan di lahan terbuka, dengan landasan pacu dan pendaratan yang bersih.
  const rampZones = [[-2500, -950, -1250, 1050, 9], [-2000, 1400, -3280, -1350, 9], [-760, 760, 1330, 2100, 7], [-3300, -1200, 1200, 3100, 7], [950, 3300, 1150, 3400, 6], [-3350, -2700, -2600, 900, 5]];
  for (const [minX, maxX, minZ, maxZ, wanted] of rampZones) {
    let placed = 0;
    for (let tries = 0; tries < 900 && placed < wanted; tries++) {
      const x = between(rng, minX, maxX);
      const z = between(rng, minZ, maxZ);
      const yaw = Math.floor(rng() * 4) * (Math.PI / 2) + (rng() - 0.5) * 0.3;
      if (naturalHeight(x, z) > 2) continue;
      const run = makeBox(x, z, 11, 84, yaw);
      // Kotak dengan sumbu x lokal = arah lebar, jadi panjang ramp ada di sumbu z lokal.
      run.hw = 42;
      run.hd = 6;
      if (!free(run, 3)) continue;
      const long = rng() < 0.35;
      register(run);
      ramps.push({ x, z, yaw, length: long ? 15 : 11, width: 7, height: long ? 3 : 2 });
      placed++;
    }
  }

  // Pohon: taman, hutan pinggir kota, tepi jalan, dan pembatas peta.
  const plant = (x, z, kind, s) => {
    if (clearance(x, z) < 2.2 || waterDistance(x, z) < 4 || occupied(makeBox(x, z, 1.4, 1.4, 0), 0.6)) return;
    trees.push({ x, z, kind, s });
  };
  fill(-890, 890, 1120, 2290, 15, (x, z) => {
    if (noise(x / 95, z / 95) > 0.52 && rng() < 0.85) plant(x, z, rng() < 0.75 ? 'broad' : 'pine', between(rng, 0.9, 1.5));
  });
  fill(-3990, -910, 1130, 3990, 17, (x, z) => {
    const forest = noise(x / 210 + 31, z / 210);
    if (forest > 0.5 && rng() < 0.8) plant(x, z, rng() < 0.6 ? 'pine' : 'broad', between(rng, 0.9, 1.7));
    else if (rng() < 0.03) plant(x, z, 'broad', between(rng, 0.8, 1.2));
  });
  // Deretan pohon rapat di tepi peta.
  for (const [minX, maxX, minZ, maxZ] of [[-3990, -3720, -3300, 1100], [3720, 3990, -3300, 3990], [-900, 3720, 3850, 3990]]) {
    fill(minX, maxX, minZ, maxZ, 19, (x, z) => {
      if (rng() < 0.7) plant(x, z, 'pine', between(rng, 1.1, 1.8));
    });
  }
  for (const e of graph.edges) {
    if (e.elevated) continue;
    const mid = graph.pointAt(e, e.length / 2);
    const district = districtAt(mid.x, mid.z);
    const urban = district === 'downtown' || district === 'residential';
    const rural = district === 'rice' || district === 'rural';
    if ((urban && (e.type === 'avenue' || e.type === 'street')) || (rural && e.type === 'rural')) {
      for (let s = 14; s < e.length - 10; s += urban ? 26 : 34) {
        const p = graph.pointAt(e, s);
        const side = rng() < 0.5 ? -1 : 1;
        const offset = e.width / 2 + 2.4;
        if (rng() < 0.7) plant(p.x + p.dz * side * offset, p.z - p.dx * side * offset, urban ? 'broad' : 'palm', between(rng, 0.7, 1.1));
      }
    }
    // Lampu jalan berselang-seling.
    if (e.type === 'avenue' || e.type === 'street' || e.type === 'highway') {
      let side = 1;
      for (let s = 20; s < e.length - 12; s += 42) {
        const p = graph.pointAt(e, s);
        const offset = e.width / 2 + 1;
        const x = p.x + p.dz * side * offset;
        const z = p.z - p.dx * side * offset;
        if (p.y < 0.5 && clearance(x, z) > 0.4 && waterDistance(x, z) > 2 && !occupied(makeBox(x, z, 0.5, 0.5, 0), 0.2)) {
          lamps.push({ x, z, yaw: Math.atan2(-p.dz * side, p.dx * side) });
        }
        side = -side;
      }
    }
  }

  // Lampu lalu lintas di persimpangan boulevard downtown.
  for (const node of graph.nodes) {
    if (node.edges.length < 4 || districtAt(node.x, node.z) !== 'downtown' || node.y > 0.5) continue;
    const roads = node.edges.map((i) => graph.edges[i]);
    if (!roads.some((e) => e.type === 'avenue')) continue;
    const reach = Math.max(...roads.map((e) => e.width)) / 2 + 1.4;
    for (const [sx, sz] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const x = node.x + sx * reach;
      const z = node.z + sz * reach;
      if (clearance(x, z) > 0.3 && !occupied(makeBox(x, z, 0.5, 0.5, 0), 0.1)) signals.push({ x, z, axis: sx === sz ? 0 : 1 });
    }
  }

  // Sawah: petak beraneka warna dipisahkan pematang.
  const shades = [0x6fae3c, 0x83bd45, 0xa9c24f, 0xc9b650, 0x5c9a46, 0x7f9f8c];
  for (let x = -880; x < 3660; x += 40) {
    for (let z = 1140; z < 3830; z += 28) {
      const cx = x + 20;
      const cz = z + 14;
      const district = districtAt(cx, cz);
      if (district !== 'rice' && !(cx > 2650 && cx < 3350 && cz > -2500 && cz < 900)) continue;
      const box = makeBox(cx, cz, 37, 25, Math.PI / 2);
      if (noise(cx / 230, cz / 230) < 0.3 || !free(box, 3)) continue;
      const shade = shades[Math.floor(noise(cx / 120 + 9, cz / 120) * 0.999 * shades.length * 1.7) % shades.length];
      paddies.push({ x: cx, z: cz, w: 37, d: 25, color: shade, rise: (noise(cx / 60, cz / 60) - 0.5) * 0.16 });
      // Gubuk sawah sesekali.
      if (rng() < 0.035) {
        const hut = makeBox(cx + 14, cz + 8, 3.4, 3.4, 0);
        if (!occupied(hut, 0.2)) {
          register(hut);
          props.push({ kind: 'hut', x: hut.x, z: hut.z });
        }
      }
    }
  }
  // Petak sawah pedesaan barat daya.
  for (let x = 1700; x < 3300; x += 40) {
    for (let z = -3000; z < -1360; z += 28) {
      const box = makeBox(x + 20, z + 14, 37, 25, Math.PI / 2);
      if (noise(x / 210, z / 210) > 0.42 && free(box, 3)) {
        paddies.push({ x: box.x, z: box.z, w: 37, d: 25, color: shades[Math.floor(rng() * 4)], rise: 0 });
      }
    }
  }

  return { buildings, trees, lamps, signals, ramps, props, paddies, lots, landmarks: LANDMARKS };
}

export const clampToMap = (v) => clamp(v, -BOUND + 20, BOUND - 20);
