// Uji dunia Metropolis: jalan tersambung, 8 distrik terisi, dan tidak ada rintangan di badan jalan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork, RoadGraph } from '../src/world/mega/roads.js';
import { generateLayout } from '../src/world/mega/layout.js';
import { MegaWorld } from '../src/world/mega/MegaWorld.js';
import { districtAt, DISTRICTS } from '../src/world/mega/terrain.js';

const graph = new RoadGraph(buildNetwork());
const world = new MegaWorld(graph, generateLayout(graph));

// Titik di sepanjang setiap ruas, tiap `step` meter, beserta arah melintangnya.
function* samples(edge, step) {
  for (let s = 1; s < edge.length - 1; s += step) yield graph.pointAt(edge, s);
}

test('semua ruas jalan (kecuali jalur taman) saling tersambung', () => {
  const edges = graph.edges.filter((e) => e.type !== 'path');
  const parent = graph.nodes.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const e of edges) parent[find(e.a)] = find(e.b);
  const groups = new Set(edges.map((e) => find(e.a)));
  assert.equal(groups.size, 1, `${groups.size} kelompok jalan terpisah`);
});

test('kedelapan distrik punya jalan yang bisa dijelajahi', () => {
  const length = Object.fromEntries(Object.keys(DISTRICTS).map((k) => [k, 0]));
  for (const e of graph.edges) {
    for (const p of samples(e, 20)) length[districtAt(p.x, p.z)] += 20;
  }
  assert.equal(Object.keys(length).length, 8);
  for (const [district, metres] of Object.entries(length)) assert.ok(metres > 2000, `${district}: ${metres} m jalan`);
});

test('tidak ada gedung, pohon, atau tiang di badan jalan', () => {
  const problems = [];
  for (const e of graph.edges) {
    if (e.type === 'path') continue;
    const half = Math.max(0, e.width / 2 - 1.5);
    for (const p of samples(e, 4)) {
      for (const offset of [-half, 0, half]) {
        const x = p.x + p.dz * offset;
        const z = p.z - p.dx * offset;
        for (const item of world.query(x - 1, x + 1, z - 1, z + 1)) {
          if (item.rail || p.y + 0.6 < item.y0 || p.y + 0.6 > item.y1) continue;
          let inside;
          if (item.circle) inside = Math.hypot(x - item.x, z - item.z) < item.r;
          else {
            const fx = x - item.x;
            const fz = z - item.z;
            inside = Math.abs(fx * item.ux + fz * item.uz) < item.hw && Math.abs(-fx * item.uz + fz * item.ux) < item.hd;
          }
          if (inside) problems.push(`${e.type} di (${x.toFixed(0)}, ${z.toFixed(0)}) kena ${item.circle ? `lingkaran r=${item.r}` : `kotak ${item.hw}×${item.hd}`}`);
        }
      }
    }
  }
  assert.deepEqual(problems.slice(0, 8), [], `${problems.length} titik terhalang`);
});

test('jalan tidak terendam air', () => {
  const wet = [];
  for (const e of graph.edges) {
    for (const p of samples(e, 6)) if (world.waterAt(p.x, p.z, p.y)) wet.push(`${e.type} (${p.x.toFixed(0)}, ${p.z.toFixed(0)}) y=${p.y.toFixed(1)}`);
  }
  assert.deepEqual(wet.slice(0, 8), [], `${wet.length} titik terendam`);
});
