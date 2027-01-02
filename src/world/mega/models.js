// Model prosedural peta Metropolis: benda berulang (untuk instancing) dan landmark.
// Ini placeholder berbentuk benar; dapat diganti model GLB tanpa mengubah collision.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { colorize, canvasTexture } from '../BuildingFactory.js';
import { MeshWriter, linear } from './MeshWriter.js';

// Gabungan bagian berwarna menjadi satu geometri (satu draw call untuk semua salinannya).
function combine(parts) {
  const list = parts.map(([geometry, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0]) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    if (rx) flat.rotateX(rx);
    if (rz) flat.rotateZ(rz);
    if (ry) flat.rotateY(ry);
    flat.translate(x, y, z);
    return colorize(flat, color);
  });
  const merged = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  if (!merged) throw new Error('Gagal menggabungkan model peta');
  merged.computeBoundingSphere();
  merged.userData.shared = true;
  return merged;
}

const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cylinder = (top, bottom, height, sides = 6) => new THREE.CylinderGeometry(top, bottom, height, sides);
const cone = (radius, height, sides = 6) => new THREE.ConeGeometry(radius, height, sides);
const ball = (radius) => new THREE.IcosahedronGeometry(radius, 0);

function wheels(width, length, radius = 0.36) {
  const parts = [];
  for (const x of [-width / 2, width / 2]) {
    for (const z of [-length / 2, length / 2]) parts.push([cylinder(radius, radius, 0.28, 8), 0x141416, x, radius, z, 0, 0, Math.PI / 2]);
  }
  return parts;
}

export function createSharedModels() {
  const leaf = 0x3f7a32;
  return {
    broad: combine([
      [cylinder(0.18, 0.28, 2.6, 5), 0x6b4a2f, 0, 1.3, 0],
      [ball(1.8), leaf, 0, 3.7, 0],
      [ball(1.2), 0x4d8c3a, 0.9, 3.1, 0.4],
      [ball(1.1), 0x366a2b, -0.8, 3.2, -0.5]
    ]),
    pine: combine([
      [cylinder(0.14, 0.24, 1.6, 5), 0x5a3d28, 0, 0.8, 0],
      [cone(1.8, 3.2, 6), 0x2f5d33, 0, 2.9, 0],
      [cone(1.25, 2.6, 6), 0x386b3a, 0, 4.5, 0]
    ]),
    palm: combine([
      [cylinder(0.14, 0.24, 5, 5), 0x8a7352, 0, 2.5, 0],
      ...[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2;
        return [box(0.5, 0.06, 2.6), 0x4f8f34, Math.sin(a) * 1.2, 4.9, Math.cos(a) * 1.2, 0.28, a, 0];
      })
    ]),
    pole: combine([
      [cylinder(0.08, 0.13, 6, 5), 0x4a4e55, 0, 3, 0],
      [box(0.1, 0.1, 1.5), 0x4a4e55, 0, 5.95, 0.7]
    ]),
    bulb: combine([[box(0.3, 0.12, 0.55), 0xffffff, 0, 5.86, 1.35]]),
    car: combine([
      [box(1.9, 0.62, 4.4), 0xffffff, 0, 0.72, 0],
      [box(1.7, 0.56, 2.3), 0x26303c, 0, 1.3, -0.15],
      [box(1.72, 0.08, 1.9), 0xffffff, 0, 1.6, -0.2],
      ...wheels(1.8, 2.8)
    ]),
    truck: combine([
      [box(2.35, 2.1, 1.9), 0xffffff, 0, 1.55, 2.7],
      [box(2.2, 0.7, 0.05), 0x26303c, 0, 2.05, 3.66],
      [box(2.55, 2.5, 5.1), 0xd9dce0, 0, 1.95, -1.05],
      [box(2.2, 0.35, 7.2), 0x26282c, 0, 0.62, 0],
      ...wheels(2.3, 5, 0.46)
    ]),
    container: combine([
      [box(2.55, 2.45, 12.1), 0xffffff, 0, 1.28, 0],
      [box(2.62, 0.14, 12.2), 0x6a6a6a, 0, 0.07, 0],
      [box(2.62, 0.14, 12.2), 0x8a8a8a, 0, 2.53, 0],
      [box(2.62, 2.5, 0.16), 0x777777, 0, 1.3, 6.05],
      [box(2.62, 2.5, 0.16), 0x777777, 0, 1.3, -6.05]
    ]),
    hut: combine([
      ...[[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]].map(([x, z]) => [box(0.16, 2.3, 0.16), 0x7a5a36, x, 1.15, z]),
      [box(3, 0.16, 3), 0x9a7a4e, 0, 0.7, 0],
      [cone(2.6, 1.3, 4), 0x8a6f45, 0, 2.95, 0, 0, Math.PI / 4, 0]
    ]),
    stack: combine([[cylinder(0.7, 1, 1, 8), 0x9a5a44, 0, 0.5, 0], [cylinder(0.74, 0.74, 0.06, 8), 0xe8e8e8, 0, 0.9, 0]])
  };
}

// ---------- Landmark ----------
function meshFrom(writer, material, shadow = false) {
  const mesh = new THREE.Mesh(writer.geometry(), material);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function solid(geometry, color, x, y, z, ry = 0) {
  if (ry) geometry.rotateY(ry);
  geometry.translate(x, y, z);
  return colorize(geometry, color);
}

function paintMesh(parts, material) {
  const list = parts.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    return flat;
  });
  const merged = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  if (!merged) throw new Error('Gagal menggabungkan landmark');
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function nameBoard(text, width, height, x, y, z, yaw) {
  const map = canvasTexture(512, 96, (ctx) => {
    ctx.fillStyle = '#12151c';
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 52, 492);
  }, { repeat: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.25 }));
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  return mesh;
}

const builders = {
  tower(mark, m) {
    const y = mark.y;
    const walls = new MeshWriter();
    walls.walls(mark.x, y, mark.z, 40, 14, 40, 0, linear(0xc7d3ea));
    walls.walls(mark.x, y + 128, mark.z, 24, 12, 24, Math.PI / 4, linear(0x9fc4e8));
    const paint = [
      solid(box(40, 0.6, 40), 0x8a8f98, mark.x, y + 14.2, mark.z),
      solid(cylinder(6, 9.5, 116, 12), 0xc9ccd2, mark.x, y + 72, mark.z),
      solid(cylinder(15, 12, 3, 16), 0x6b7280, mark.x, y + 127, mark.z),
      solid(cylinder(12, 15, 3, 16), 0x6b7280, mark.x, y + 141.5, mark.z),
      solid(cylinder(1.2, 3.5, 30, 8), 0xd8dade, mark.x, y + 158, mark.z),
      solid(cylinder(0.3, 0.5, 20, 6), 0xb9252b, mark.x, y + 182, mark.z)
    ];
    const glow = [solid(ball(1.2), 0xff3b30, mark.x, y + 193, mark.z)];
    return [meshFrom(walls, m.glass, true), paintMesh(paint, m.paint), paintMesh(glow, m.redLight)];
  },

  mall(mark, m) {
    const y = mark.y;
    const walls = new MeshWriter();
    walls.walls(mark.x, y, mark.z, 116, 18, 92, 0, linear(0xe8e4da));
    const paint = [
      solid(box(116, 0.8, 92), 0x7a7f87, mark.x, y + 18.3, mark.z),
      solid(box(44, 5, 26), 0xc0392f, mark.x, y + 21, mark.z - 12),
      solid(box(30, 0.8, 9), 0x2b2f38, mark.x, y + 5.4, mark.z + 49),
      solid(box(1, 5.4, 1), 0x2b2f38, mark.x - 14, y + 2.7, mark.z + 52),
      solid(box(1, 5.4, 1), 0x2b2f38, mark.x + 14, y + 2.7, mark.z + 52)
    ];
    return [meshFrom(walls, m.band, true), paintMesh(paint, m.paint),
      nameBoard('MALL SENTRAL', 42, 8, mark.x, y + 12, mark.z + 46.3, 0),
      nameBoard('MALL SENTRAL', 42, 8, mark.x + 58.3, y + 12, mark.z, Math.PI / 2)];
  },

  monument(mark, m) {
    const y = mark.y;
    const paint = [
      solid(cylinder(12.5, 13, 1, 20), 0xbfc3c9, mark.x, y + 0.5, mark.z),
      solid(cylinder(7, 8, 2, 16), 0xd6d9de, mark.x, y + 2, mark.z),
      solid(cylinder(1.6, 3, 34, 4), 0xf0ede4, mark.x, y + 20, mark.z, Math.PI / 4)
    ];
    const gold = [solid(cone(2.4, 5, 8), 0xffc531, mark.x, y + 39.5, mark.z)];
    return [paintMesh(paint, m.paint), paintMesh(gold, m.gold)];
  },

  stadium(mark, m) {
    const y = mark.y;
    const writer = new MeshWriter();
    const sides = 32;
    const wall = linear(0xd7d9de);
    const seats = [linear(0xc0392f), linear(0x2859c5), linear(0xe8e8e8)];
    const ring = (radius, height, a) => [mark.x + Math.cos(a) * radius, y + height, mark.z + Math.sin(a) * radius];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const b = ((i + 1) / sides) * Math.PI * 2;
      writer.quad(ring(75, 0, b), ring(75, 0, a), ring(75, 20, a), ring(75, 20, b), wall);
      writer.quad(ring(46, 1.2, b), ring(72, 18, b), ring(72, 18, a), ring(46, 1.2, a), seats[Math.floor(i / 3) % 3]);
      writer.quad(ring(72, 18, b), ring(75, 20, b), ring(75, 20, a), ring(72, 18, a), wall);
      writer.triangle(ring(46, 0.25, b), ring(46, 0.25, a), [mark.x, y + 0.25, mark.z], linear(i % 2 ? 0x3f9142 : 0x4aa34e));
      writer.quad(ring(46, 0.25, a), ring(46, 0.25, b), ring(46, 1.2, b), ring(46, 1.2, a), wall);
    }
    const paint = [];
    // Pilar luar dan pita atap agar dinding stadion tidak polos.
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      paint.push(solid(box(1.6, 21, 1.6), 0x9aa0aa, mark.x + Math.cos(a) * 75.6, y + 10.5, mark.z + Math.sin(a) * 75.6, -a));
      const b = a + Math.PI / sides;
      paint.push(solid(box(1, 4.2, 14.2), i % 2 ? 0xc0392f : 0x2859c5, mark.x + Math.cos(b) * 75.3, y + 17.4, mark.z + Math.sin(b) * 75.3, -b));
      paint.push(solid(box(0.6, 3.4, 9), 0x2b3240, mark.x + Math.cos(b) * 75.2, y + 5, mark.z + Math.sin(b) * 75.2, -b));
    }
    for (const a of [0.8, 2.35, 3.95, 5.5]) {
      const x = mark.x + Math.cos(a) * 73;
      const z = mark.z + Math.sin(a) * 73;
      paint.push(solid(cylinder(0.5, 0.8, 38, 6), 0x8a8f98, x, y + 19, z), solid(box(6, 3, 1), 0xf4f6fa, x, y + 39, z, -a + Math.PI / 2));
    }
    return [meshFrom(writer, m.paintDouble), paintMesh(paint, m.paint),
      nameBoard('STADION KOTA', 30, 6, mark.x, y + 12, mark.z - 77, Math.PI)];
  },

  bridge(mark, m) {
    const y = mark.deck;
    const parts = [];
    for (const [dx, dz] of mark.pylons) {
      parts.push(solid(box(1.8, 32, 1.8), 0xc8322b, mark.x + dx, y + 14, mark.z + dz));
    }
    for (const dz of [-15, 15]) {
      for (const sx of [-1, 1]) {
        const top = new THREE.Vector3(mark.x + sx * 30, y + 29, mark.z + dz);
        for (const reach of [6, 18, 28]) {
          const foot = new THREE.Vector3(mark.x + sx * (30 - reach), y + 1, mark.z + dz * 0.86);
          const length = top.distanceTo(foot);
          const cable = new THREE.CylinderGeometry(0.12, 0.12, length, 4);
          cable.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), foot.clone().sub(top).normalize()));
          cable.translate((top.x + foot.x) / 2, (top.y + foot.y) / 2, (top.z + foot.z) / 2);
          parts.push(colorize(cable, 0xe8e8ea));
        }
      }
    }
    return [paintMesh(parts, m.paint)];
  },

  dam(mark, m) {
    const y = mark.y;
    const parts = [solid(box(5, 9, mark.length), 0xb9b6ae, mark.x, y + 4, mark.z, mark.yaw)];
    for (let t = -mark.length / 2 + 8; t <= mark.length / 2 - 8; t += 16) {
      const x = mark.x + Math.sin(mark.yaw) * t;
      const z = mark.z + Math.cos(mark.yaw) * t;
      parts.push(solid(box(6.4, 11, 3), 0x9d9a92, x, y + 5, z, mark.yaw));
    }
    parts.push(solid(box(3, 1, mark.length), 0x6b6f76, mark.x, y + 9.4, mark.z, mark.yaw));
    return [paintMesh(parts, m.paint)];
  },

  chimney(mark, m) {
    const y = mark.y;
    const parts = [];
    for (let i = 0; i < 7; i++) {
      const r = 4.4 - i * 0.2;
      parts.push(solid(cylinder(r - 0.2, r, 10, 12), i % 2 ? 0xe9e6df : 0xb5432f, mark.x, y + 5 + i * 10, mark.z));
    }
    return [paintMesh(parts, m.paint)];
  },

  crane(mark, m) {
    const y = mark.y;
    const parts = [];
    for (const [dx, dz] of [[-9, -7], [9, -7], [-9, 7], [9, 7]]) parts.push(solid(box(1.6, 40, 1.6), 0xd9a21f, mark.x + dx, y + 20, mark.z + dz));
    parts.push(
      solid(box(20, 2.4, 2.4), 0xd9a21f, mark.x, y + 39, mark.z - 7),
      solid(box(20, 2.4, 2.4), 0xd9a21f, mark.x, y + 39, mark.z + 7),
      solid(box(3, 3, 54), 0xc8322b, mark.x, y + 42, mark.z - 14),
      solid(box(5, 4, 6), 0x2b2f38, mark.x, y + 36.5, mark.z + 4),
      solid(box(0.2, 18, 0.2), 0x2b2f38, mark.x, y + 31.5, mark.z - 32),
      solid(box(7, 3, 3), 0x2f7d4f, mark.x, y + 21, mark.z - 32)
    );
    return [paintMesh(parts, m.paint)];
  },

  // Bukit hijau terbentuk dari medan; puncaknya diberi menara pemancar sebagai penanda.
  hill(mark, m) {
    const y = mark.y;
    const parts = [];
    for (let i = 0; i < 5; i++) parts.push(solid(cylinder(1.4 - i * 0.22, 1.6 - i * 0.22, 7, 6), i % 2 ? 0xf0f0f0 : 0xc8322b, mark.x, y + 3.5 + i * 7, mark.z));
    parts.push(solid(box(6, 3, 6), 0xcfd3d8, mark.x + 7, y + 1.2, mark.z));
    return [paintMesh(parts, m.paint)];
  }
};

export function createLandmark(mark, materials) {
  const build = builders[mark.kind];
  if (!build) return null;
  const group = new THREE.Group();
  group.add(...build(mark, materials));
  return group;
}
