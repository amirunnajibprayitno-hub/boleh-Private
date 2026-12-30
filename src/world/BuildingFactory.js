// Geometri dan tekstur bangunan. Semua digabung per chunk agar draw call tetap rendah.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function createRandom(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(width, height, draw, { repeat = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

// Ubin fasad 4x4 jendela. Mengembalikan tekstur warna dan tekstur lampu malam.
function facadeTextures(style, random) {
  const size = 256;
  const cell = size / 4;
  const lit = [];
  for (let i = 0; i < 16; i++) lit.push(random() < 0.4 ? ['#ffd27a', '#fff0c4', '#bcdcff'][Math.floor(random() * 3)] : null);

  const windowRect = (col, row) => {
    const x = col * cell;
    const y = row * cell;
    if (style === 'glass') return [x + 3, y + 3, cell - 6, cell - 10];
    if (style === 'band') return [x + 1, y + 16, cell - 2, cell - 30];
    if (style === 'house') return [x + 16, y + 14, cell - 32, cell - 30];
    return [x + 13, y + 11, cell - 26, cell - 22];
  };

  const map = canvasTexture(size, size, (ctx) => {
    ctx.fillStyle = style === 'glass' ? '#8d99a6' : '#d9d5cd';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = `rgba(0,0,0,${random() * 0.07})`;
      ctx.fillRect(random() * size, random() * size, 3, 3);
    }
    if (style === 'brick') {
      ctx.strokeStyle = 'rgba(90,50,35,0.35)';
      for (let y = 0; y < size; y += 8) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        for (let x = (y % 16) / 2; x < size; x += 16) {
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + 8);
        }
        ctx.stroke();
      }
    }
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const [x, y, w, h] = windowRect(col, row);
        if (style !== 'glass') {
          ctx.fillStyle = '#f4f4f2';
          ctx.fillRect(x - 3, y - 3, w + 6, h + 7);
        }
        const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
        gradient.addColorStop(0, style === 'glass' ? '#6f9cc4' : '#53687e');
        gradient.addColorStop(0.5, style === 'glass' ? '#27465f' : '#232f3d');
        gradient.addColorStop(1, style === 'glass' ? '#45708f' : '#31404f');
        ctx.fillStyle = gradient;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x + w * 0.5 - 1, y, 2, h);
      }
    }
  });

  const emissive = canvasTexture(size, size, (ctx) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const color = lit[row * 4 + col];
        if (!color) continue;
        const [x, y, w, h] = windowRect(col, row);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.55 + random() * 0.4;
        ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
      }
    }
  });
  return { map, emissive };
}

function asphaltTexture(random) {
  return canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#55585d';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5000; i++) {
      const v = 55 + Math.floor(random() * 75);
      ctx.fillStyle = `rgb(${v},${v},${v + 4})`;
      ctx.fillRect(random() * 256, random() * 256, 1 + random() * 2, 1 + random() * 2);
    }
    ctx.strokeStyle = 'rgba(20,20,22,0.35)';
    for (let i = 0; i < 6; i++) {
      let x = random() * 256;
      let y = random() * 256;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += random() * 30 - 15;
        y += random() * 20;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
}

export const SIGN_TEXTS = [
  ['TOKO MAKMUR', '#b3261e'],
  ['WARUNG KOPI', '#5a3a22'],
  ['BENGKEL JAYA', '#1d4e89'],
  ['APOTEK SEHAT', '#1f7a4d'],
  ['SPBU 24 JAM', '#c8141c'],
  ['RUMAH MAKAN', '#9a5b00']
];

// Semua papan nama berbagi satu tekstur atlas (satu draw call per chunk).
function signAtlas() {
  return canvasTexture(256, 64 * SIGN_TEXTS.length, (ctx) => {
    SIGN_TEXTS.forEach(([text, background], i) => {
      const y = i * 64;
      ctx.fillStyle = background;
      ctx.fillRect(0, y, 256, 64);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, y + 4, 248, 56);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 128, y + 34, 232);
    });
  }, { repeat: false });
}

export function signPlane(index, width, height) {
  const geometry = new THREE.PlaneGeometry(width, height);
  const uv = geometry.attributes.uv;
  const rows = SIGN_TEXTS.length;
  for (let i = 0; i < uv.count; i++) uv.setY(i, (rows - 1 - index + uv.getY(i)) / rows);
  return geometry;
}

export const FACADES = ['glass', 'band', 'office', 'brick', 'house'];

export function createWorldMaterials() {
  const random = createRandom(77);
  const materials = {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04 }),
    asphalt: new THREE.MeshStandardMaterial({ map: asphaltTexture(random), roughness: 0.9, metalness: 0.02 }),
    glow: new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffd68a, emissiveIntensity: 0.1 })
  };
  FACADES.forEach((style) => {
    const { map, emissive } = facadeTextures(style, random);
    materials[style] = new THREE.MeshStandardMaterial({
      map,
      emissiveMap: emissive,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      vertexColors: true,
      roughness: style === 'glass' ? 0.2 : 0.78,
      metalness: style === 'glass' ? 0.55 : 0.05
    });
  });
  const atlas = signAtlas();
  materials.sign = new THREE.MeshStandardMaterial({
    map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.6
  });
  return materials;
}

// Garis kotak-kotak dan spanduk START/FINISH.
export function createStartMaterials() {
  const checker = new THREE.MeshStandardMaterial({
    roughness: 0.8,
    map: canvasTexture(256, 32, (ctx) => {
      for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 2; y++) {
          ctx.fillStyle = (x + y) % 2 ? '#f4f4f4' : '#111';
          ctx.fillRect(x * 16, y * 16, 16, 16);
        }
      }
    }, { repeat: false })
  });
  const bannerMap = canvasTexture(512, 64, (ctx) => {
    ctx.fillStyle = '#101114';
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = '#d3141c';
    ctx.fillRect(0, 54, 512, 10);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 40px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('START  •  FINISH', 256, 42);
  }, { repeat: false });
  const banner = new THREE.MeshStandardMaterial({
    map: bannerMap, emissiveMap: bannerMap, emissive: 0xffffff, emissiveIntensity: 0.25
  });
  return { checker, banner };
}

const tmpColor = new THREE.Color();

export function colorize(geometry, color) {
  tmpColor.set(color);
  const count = geometry.attributes.position.count;
  const array = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tmpColor.toArray(array, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(array, 3));
  return geometry;
}

export function box(w, h, d, x, y, z, color, rotationY = 0) {
  const geometry = new THREE.BoxGeometry(w, h, d);
  if (rotationY) geometry.rotateY(rotationY);
  geometry.translate(x, y, z);
  return colorize(geometry, color);
}

// Bidang datar menghadap atas.
export function slab(w, d, x, y, z, color) {
  const geometry = new THREE.PlaneGeometry(w, d);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(x, y, z);
  return colorize(geometry, color);
}

// Empat dinding dengan UV mengikuti ukuran dunia (1 ubin = 12 m x 12 m).
export function facadeWalls(w, h, d, x, y, z, tint, tileW = 12, tileH = 12) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const faces = [
    { n: [0, 0, 1], a: [-w / 2, d / 2], b: [w / 2, d / 2], len: w },
    { n: [1, 0, 0], a: [w / 2, d / 2], b: [w / 2, -d / 2], len: d },
    { n: [0, 0, -1], a: [w / 2, -d / 2], b: [-w / 2, -d / 2], len: w },
    { n: [-1, 0, 0], a: [-w / 2, -d / 2], b: [-w / 2, d / 2], len: d }
  ];
  faces.forEach((face, i) => {
    const u = Math.max(1, Math.round(face.len / (tileW / 4))) / 4;
    const v = Math.max(1, Math.round(h / (tileH / 4))) / 4;
    const corners = [[face.a, 0, 0, 0], [face.b, 0, u, 0], [face.b, h, u, v], [face.a, h, 0, v]];
    for (const [p, py, cu, cv] of corners) {
      positions.push(x + p[0], y + py, z + p[1]);
      normals.push(...face.n);
      uvs.push(cu, cv);
    }
    const o = i * 4;
    indices.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return colorize(geometry, tint);
}

// Atap pelana untuk rumah.
export function gableRoof(w, h, d, x, y, z, color) {
  const shape = new THREE.Shape([
    new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)
  ]);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geometry.translate(x, y, z - d / 2);
  return colorize(geometry, color);
}

// Mengumpulkan geometri per material dan per chunk, lalu menggabungkannya.
export class GeometryBatcher {
  constructor(chunkOf) {
    this.chunkOf = chunkOf;
    this.buckets = new Map();
  }

  add(material, geometry, x, z, detail = false) {
    const id = `${this.chunkOf(x, z)}|${detail ? 1 : 0}|${material}`;
    if (!this.buckets.has(id)) this.buckets.set(id, []);
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    this.buckets.get(id).push(flat);
  }

  build(materials, chunks) {
    for (const [id, list] of this.buckets) {
      const [chunk, detail, material] = id.split('|');
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) throw new Error(`Gagal menggabungkan geometri ${id}`);
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, materials[material]);
      mesh.receiveShadow = true;
      mesh.castShadow = material !== 'asphalt' && material !== 'glow';
      mesh.matrixAutoUpdate = false;
      const target = chunks[Number(chunk)];
      (detail === '1' ? target.detail : target.group).add(mesh);
    }
    this.buckets.clear();
  }
}
