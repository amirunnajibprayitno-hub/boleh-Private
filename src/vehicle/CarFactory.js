// Model mobil prosedural dari profil samping yang di-extrude, plus detail eksterior dan interior.
// Semua bagian digabung per material agar tiap mobil hanya memakai sedikit draw call.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { canvasTexture } from '../world/BuildingFactory.js';

export const WHEEL_RADIUS = 0.37;

// Titik profil dalam (z, y). z positif = depan mobil.
const STYLES = {
  sport: {
    width: 1.96, axle: 1.38,
    body: [[2.28, 0.46], [2.24, 0.72], [1.9, 0.83], [0.85, 0.98], [-1.35, 1.03], [-2.16, 1.0], [-2.3, 0.76]],
    cabin: [[0.85, 0.96], [0.12, 1.4], [-0.82, 1.43], [-1.6, 1.0]],
    stripes: false, spoiler: 'lip', lights: 'slim'
  },
  super: {
    width: 2.04, axle: 1.4,
    body: [[2.34, 0.38], [2.28, 0.52], [1.9, 0.72], [1.45, 0.89], [0.9, 0.91], [-0.9, 1.04], [-2.05, 1.08], [-2.28, 0.82]],
    cabin: [[1.0, 0.89], [0.12, 1.28], [-0.55, 1.3], [-1.45, 1.03]],
    stripes: false, spoiler: 'wing', lights: 'slim', intakes: true
  },
  muscle: {
    width: 2.04, axle: 1.45,
    body: [[2.36, 0.52], [2.36, 0.94], [2.1, 1.02], [0.55, 1.07], [-1.45, 1.1], [-2.3, 1.08], [-2.36, 0.8]],
    cabin: [[0.55, 1.05], [0.0, 1.53], [-1.05, 1.54], [-1.65, 1.08]],
    stripes: true, spoiler: 'duck', lights: 'quad', scoop: true
  },
  hyper: {
    width: 2.08, axle: 1.42,
    body: [[2.38, 0.34], [2.3, 0.47], [1.92, 0.68], [1.46, 0.87], [0.9, 0.85], [-0.8, 0.98], [-2.1, 1.02], [-2.3, 0.74]],
    cabin: [[1.05, 0.83], [0.15, 1.2], [-0.45, 1.22], [-1.55, 0.97]],
    stripes: true, spoiler: 'big', lights: 'slim', intakes: true
  },
  sedan: {
    width: 1.92, axle: 1.36,
    body: [[2.24, 0.5], [2.22, 0.82], [1.95, 0.91], [1.0, 1.02], [-1.6, 1.08], [-2.12, 1.05], [-2.24, 0.78]],
    cabin: [[1.0, 1.0], [0.3, 1.52], [-1.15, 1.54], [-1.95, 1.06]],
    stripes: true, spoiler: 'roof', lights: 'slim'
  }
};

const shared = {};

function sharedMaterials() {
  if (shared.materials) return shared.materials;
  const std = (params) => new THREE.MeshStandardMaterial(params);
  shared.materials = {
    black: std({ color: 0x111317, roughness: 0.55, metalness: 0.2 }),
    chrome: std({ color: 0xd9dde3, roughness: 0.18, metalness: 1 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x14283a, roughness: 0.04, metalness: 0.5, transparent: true, opacity: 0.74,
      clearcoat: 1, depthWrite: false
    }),
    interior: std({ color: 0x2a2320, roughness: 0.9 }),
    tire: std({ color: 0x0c0d0e, roughness: 0.92 }),
    rim: std({ color: 0xc9ced6, roughness: 0.28, metalness: 0.95 }),
    caliper: std({ color: 0xd3141c, roughness: 0.4, metalness: 0.4 })
  };
  return shared.materials;
}

function plateTexture() {
  shared.plate ??= canvasTexture(128, 40, (ctx) => {
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, 128, 40);
    ctx.fillStyle = '#111';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('B 3D RD', 64, 22);
  }, { repeat: false });
  return shared.plate;
}

function shadowTexture() {
  shared.shadow ??= canvasTexture(64, 128, (ctx) => {
    ctx.filter = 'blur(7px)';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(12, 14, 40, 100);
  }, { repeat: false });
  return shared.shadow;
}

// Extrude profil (z, y) selebar `width`, hasilnya terpusat di x = 0.
function extrudeProfile(shape, width, bevel = 0.06) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
    curveSegments: 10
  });
  geometry.rotateY(-Math.PI / 2);
  geometry.translate((width - bevel * 2) / 2, 0, 0);
  return geometry;
}

const polygon = (points) => new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));

function bodyShape(style) {
  const { axle, body } = style;
  const floor = 0.32;
  const arch = 0.44;
  const front = body[0];
  const rear = body[body.length - 1];
  const shape = new THREE.Shape();
  shape.moveTo(rear[0] + 0.08, floor + 0.06);
  shape.lineTo(-axle - arch, floor);
  shape.absarc(-axle, WHEEL_RADIUS, arch, Math.PI, 0, true);
  shape.lineTo(axle - arch, floor);
  shape.absarc(axle, WHEEL_RADIUS, arch, Math.PI, 0, true);
  shape.lineTo(front[0] - 0.12, floor);
  for (const [z, y] of body) shape.lineTo(z, y);
  return shape;
}

// Ketinggian permukaan atas bodi pada posisi z.
function deckHeight(style, z) {
  const points = style.body;
  for (let i = 0; i < points.length - 1; i++) {
    const [z0, y0] = points[i];
    const [z1, y1] = points[i + 1];
    if (z <= z0 && z >= z1 && z0 !== z1) return y1 + ((z - z1) / (z0 - z1)) * (y0 - y1);
  }
  return points[points.length - 2][1];
}

function part(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const geometry = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  geometry.translate(x, y, z);
  return geometry;
}

// Batang dari titik a ke b pada bidang samping (z, y).
function beam(x, a, b, thickness) {
  const dz = b[0] - a[0];
  const dy = b[1] - a[1];
  return part(thickness, thickness, Math.hypot(dz, dy), x, (a[1] + b[1]) / 2, (a[0] + b[0]) / 2, -Math.atan2(dy, dz));
}

// Strip mengikuti permukaan bodi dari zFrom ke zTo (untuk kap dan stripe).
function deckStrip(style, x, width, zFrom, zTo, lift, parts) {
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    const z0 = zFrom + ((zTo - zFrom) * i) / steps;
    const z1 = zFrom + ((zTo - zFrom) * (i + 1)) / steps;
    const y0 = deckHeight(style, z0) + lift;
    const y1 = deckHeight(style, z1) + lift;
    parts.push(part(width, 0.03, Math.hypot(z1 - z0, y1 - y0) + 0.01, x, (y0 + y1) / 2, (z0 + z1) / 2, -Math.atan2(y1 - y0, z1 - z0)));
  }
}

// Meruncingkan hidung dan buritan serta memiringkan sisi atas (tumblehome).
function sculpt(geometry, width) {
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const nose = Math.max(0, (z - 1.3) / 1.1);
    const tail = Math.max(0, (-z - 1.6) / 0.8);
    let k = 1 - 0.13 * nose * nose - 0.07 * tail * tail;
    k *= 1 - Math.max(0, y - 0.8) * 0.13;
    if (Math.abs(x) <= width) position.setX(i, x * k);
  }
  return geometry;
}

function merge(list, material, width, castShadow = true) {
  const flat = list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    n.deleteAttribute('uv');
    return n;
  });
  const merged = mergeGeometries(flat, false);
  flat.forEach((g) => g.dispose());
  // Segitiga panjang dipecah dulu agar bentuk lengkungnya mulus.
  const dense = new TessellateModifier(0.3, 8).modify(merged);
  merged.dispose();
  dense.computeVertexNormals();
  const geometry = toCreasedNormals(sculpt(dense, width), Math.PI / 5);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = false;
  return mesh;
}

function wheelGeometries() {
  if (shared.wheel) return shared.wheel;
  const r = WHEEL_RADIUS;
  const profile = [
    [0.25, -0.15], [r - 0.05, -0.17], [r, -0.11], [r, 0.11], [r - 0.05, 0.17], [0.25, 0.15]
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const tire = new THREE.LatheGeometry(profile, 24);
  tire.rotateZ(Math.PI / 2);

  const cylinder = (radius, depth, x, open = false) => {
    const g = new THREE.CylinderGeometry(radius, radius, depth, 20, 1, open);
    g.rotateZ(Math.PI / 2);
    g.translate(x, 0, 0);
    return g;
  };
  // Pelek dibuat menghadap +X (sisi luar).
  const rim = [cylinder(0.075, 0.06, 0.14), cylinder(0.265, 0.05, 0.12, true)];
  for (let i = 0; i < 5; i++) {
    for (const offset of [-0.09, 0.09]) {
      const spoke = new THREE.BoxGeometry(0.035, 0.23, 0.04);
      spoke.translate(0, 0.14, 0);
      spoke.rotateX((i / 5) * Math.PI * 2 + offset);
      spoke.translate(0.13, 0, 0);
      rim.push(spoke);
    }
  }
  const lip = new THREE.TorusGeometry(0.262, 0.018, 6, 24);
  lip.rotateY(Math.PI / 2);
  lip.translate(0.145, 0, 0);
  rim.push(lip);
  const merged = mergeGeometries(rim.map((g) => g.toNonIndexed()), false);
  rim.forEach((g) => g.dispose());

  // Digabung per material: karet (ban + dudukan) dan logam (pelek + cakram).
  const join = (list) => {
    const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
    const out = mergeGeometries(flat, false);
    flat.forEach((g) => g.dispose());
    return out;
  };
  shared.wheel = {
    tire: join([tire, cylinder(0.25, 0.02, -0.02)]),
    rim: join([merged, cylinder(0.19, 0.03, 0.02)]),
    caliper: part(0.06, 0.12, 0.16, 0.06, 0.02, -0.16)
  };
  return shared.wheel;
}

function createWheel(style, side, front, materials) {
  const g = wheelGeometries();
  const steer = new THREE.Group();
  steer.position.set(side * (style.width / 2 - 0.17), WHEEL_RADIUS, front * style.axle);
  const spin = new THREE.Group();
  const face = new THREE.Group();
  if (side < 0) face.rotation.y = Math.PI;
  const tire = new THREE.Mesh(g.tire, materials.tire);
  tire.castShadow = true;
  face.add(tire, new THREE.Mesh(g.rim, materials.rim));
  spin.add(face);
  const caliper = new THREE.Mesh(g.caliper, materials.caliper);
  if (side < 0) caliper.rotation.y = Math.PI;
  steer.add(spin, caliper);
  return { steer, spin, front: front > 0 };
}

// Bagian yang dipakai bersama model prosedural maupun GLB: bayangan kontak dan cahaya lampu depan.
function addGroundEffects(group) {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 5.6),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.7 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  shadow.renderOrder = 1;
  group.add(shadow);

  shared.beam ??= canvasTexture(64, 128, (ctx) => {
    // Elips lembut yang habis sebelum tepi tekstur agar tidak tampak kotak.
    ctx.translate(32, 66);
    ctx.scale(30, 60);
    const g = ctx.createRadialGradient(0, 0.25, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(255,240,205,0.4)');
    g.addColorStop(0.5, 'rgba(255,240,205,0.18)');
    g.addColorStop(1, 'rgba(255,240,205,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
  }, { repeat: false });
  const beamMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 14),
    new THREE.MeshBasicMaterial({ map: shared.beam, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  beamMesh.rotation.x = -Math.PI / 2;
  beamMesh.position.set(0, 0.07, 9);
  beamMesh.visible = false;
  group.add(beamMesh);
  return beamMesh;
}

export function createCarModel(spec) {
  const style = STYLES[spec.style] ?? STYLES.sport;
  const materials = sharedMaterials();
  const W = style.width;
  const paint = new THREE.MeshPhysicalMaterial({
    color: spec.color, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06
  });
  const accent = new THREE.MeshPhysicalMaterial({
    color: spec.accent, metalness: 0.4, roughness: 0.34, clearcoat: 1
  });
  const headMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d6, emissiveIntensity: 0.35, roughness: 0.15 });
  const tailMaterial = new THREE.MeshStandardMaterial({ color: 0x7a0408, emissive: 0xff1208, emissiveIntensity: 0.35, roughness: 0.25 });

  const p = { paint: [], accent: [], black: [], chrome: [], glass: [], interior: [], head: [], tail: [] };
  const front = style.body[0][0];
  const back = style.body[style.body.length - 1][0];
  const [cowl, roofFront, roofBack, deck] = style.cabin;
  const cabinW = W - 0.34;

  // Bodi utama, kaca, atap, dan pilar.
  p.paint.push(extrudeProfile(bodyShape(style), W, 0.09));
  p.glass.push(extrudeProfile(polygon(style.cabin), cabinW, 0.04));
  p.paint.push(extrudeProfile(polygon([
    [roofFront[0] + 0.04, roofFront[1] - 0.04], [roofFront[0], roofFront[1] + 0.035],
    [roofBack[0], roofBack[1] + 0.035], [roofBack[0] - 0.05, roofBack[1] - 0.04]
  ]), cabinW + 0.03, 0.02));
  for (const side of [-1, 1]) {
    const x = side * (cabinW / 2);
    p.paint.push(beam(x, cowl, roofFront, 0.075));
    p.paint.push(beam(x, roofBack, deck, 0.13));
    const bz = (roofFront[0] + roofBack[0]) / 2 - 0.1;
    p.black.push(beam(x, [bz, cowl[1]], [bz - 0.06, roofFront[1]], 0.08));
  }

  // Interior terlihat lewat kaca.
  const seatZ = (roofFront[0] + roofBack[0]) / 2 - 0.05;
  for (const x of [-0.42, 0.42]) {
    p.interior.push(part(0.5, 0.42, 0.16, x, roofFront[1] - 0.42, seatZ - 0.25, -0.15));
    p.interior.push(part(0.24, 0.14, 0.12, x, roofFront[1] - 0.18, seatZ - 0.3));
  }
  p.interior.push(part(cabinW - 0.2, 0.08, 0.22, 0, cowl[1] + 0.02, cowl[0] - 0.3));
  const steering = new THREE.TorusGeometry(0.17, 0.028, 6, 18);
  steering.translate(0.42, cowl[1] + 0.06, cowl[0] - 0.5);
  p.black.push(steering);

  // Kap mesin: panel terangkat di atas bodi.
  const hoodEnd = front - 0.45;
  deckStrip(style, 0, W * 0.56, cowl[0] + 0.08, hoodEnd, 0.012, p.paint);
  if (!style.stripes) {
    for (const x of [-W * 0.3, W * 0.3]) deckStrip(style, x, 0.025, cowl[0] + 0.08, hoodEnd, 0.02, p.black);
  }
  if (style.scoop) {
    const z = (cowl[0] + hoodEnd) / 2;
    p.accent.push(part(0.56, 0.16, 0.85, 0, deckHeight(style, z) + 0.08, z));
    p.black.push(part(0.46, 0.1, 0.06, 0, deckHeight(style, z) + 0.09, z + 0.43));
  }
  if (style.stripes) {
    for (const x of [-0.2, 0.2]) {
      deckStrip(style, x, 0.16, cowl[0] + 0.1, front - 0.14, 0.04, p.accent);
      deckStrip(style, x, 0.16, back + 0.14, deck[0] - 0.05, 0.028, p.accent);
      p.accent.push(beam(x, [roofFront[0], roofFront[1] + 0.05], [roofBack[0], roofBack[1] + 0.05], 0.02));
      p.accent.push(part(0.16, 0.012, roofFront[0] - roofBack[0], x, (roofFront[1] + roofBack[1]) / 2 + 0.052, (roofFront[0] + roofBack[0]) / 2));
    }
  }

  // Bumper, splitter, grille, diffuser, dan knalpot.
  p.black.push(part(W * 0.86, 0.2, 0.3, 0, 0.42, front - 0.13));
  p.black.push(part(W * 0.92, 0.05, 0.36, 0, 0.3, front - 0.12));
  p.black.push(part(W * 0.46, 0.16, 0.06, 0, 0.56, front - 0.01));
  for (let i = -2; i <= 2; i++) p.chrome.push(part(0.02, 0.13, 0.02, i * 0.15, 0.56, front + 0.025));
  p.black.push(part(W * 0.86, 0.24, 0.28, 0, 0.44, back + 0.14));
  for (let i = -2; i <= 2; i++) p.black.push(part(0.04, 0.13, 0.34, i * 0.2, 0.3, back + 0.1));
  for (const x of [-0.55, 0.55]) {
    const pipe = new THREE.CylinderGeometry(0.085, 0.085, 0.16, 12, 1, true);
    pipe.rotateX(Math.PI / 2);
    pipe.translate(x, 0.42, back - 0.02);
    p.chrome.push(pipe);
  }

  // Lampu depan dan belakang.
  const headY = deckHeight(style, front - 0.12) - 0.1;
  for (const x of [-1, 1]) {
    if (style.lights === 'quad') {
      for (const o of [0.5, 0.76]) p.head.push(part(0.18, 0.18, 0.08, x * o, 0.76, front - 0.005));
      p.black.push(part(0.56, 0.28, 0.05, x * 0.63, 0.76, front - 0.025));
    } else {
      p.head.push(part(0.46, 0.09, 0.12, x * 0.6, headY, front - 0.035, 0, x * 0.22));
      p.black.push(part(0.5, 0.15, 0.1, x * 0.6, headY, front - 0.06, 0, x * 0.22));
    }
    p.tail.push(part(0.5, 0.1, 0.08, x * 0.6, 0.83, back - 0.015));
  }
  if (style.lights === 'quad' || style.spoiler === 'big') p.tail.push(part(0.7, 0.045, 0.06, 0, 0.83, back - 0.012));

  // Detail sisi: skirt, garis pintu, gagang, spion.
  for (const side of [-1, 1]) {
    const x = side * (W / 2);
    p.black.push(part(0.06, 0.13, style.axle * 2 - 1.0, x - side * 0.015, 0.36, 0));
    for (const z of [cowl[0] - 0.2, seatZ - 0.62]) p.black.push(part(0.012, 0.5, 0.016, x + side * 0.001, 0.68, z));
    p.chrome.push(part(0.025, 0.035, 0.16, x, 0.83, seatZ - 0.45));
    p.black.push(part(0.2, 0.05, 0.08, side * (cabinW / 2 + 0.11), cowl[1] + 0.03, cowl[0] - 0.14));
    p.paint.push(part(0.16, 0.13, 0.2, side * (cabinW / 2 + 0.25), cowl[1] + 0.09, cowl[0] - 0.14));
    p.chrome.push(part(0.14, 0.1, 0.012, side * (cabinW / 2 + 0.25), cowl[1] + 0.09, cowl[0] - 0.246));
    if (style.intakes) p.black.push(part(0.05, 0.3, 0.6, x - side * 0.005, 0.7, -0.72));
  }

  // Spoiler sesuai gaya.
  const tailY = deckHeight(style, back + 0.25);
  if (style.spoiler === 'lip') p.paint.push(part(W * 0.78, 0.06, 0.24, 0, tailY + 0.06, back + 0.2, 0.25));
  if (style.spoiler === 'duck') p.paint.push(part(W * 0.88, 0.1, 0.34, 0, tailY + 0.05, back + 0.22, 0.35));
  if (style.spoiler === 'roof') p.black.push(part(cabinW - 0.1, 0.05, 0.3, 0, roofBack[1] + 0.02, roofBack[0] - 0.12, -0.08));
  if (style.spoiler === 'wing' || style.spoiler === 'big') {
    const height = style.spoiler === 'big' ? 0.38 : 0.24;
    p.black.push(part(W * (style.spoiler === 'big' ? 0.98 : 0.86), 0.05, 0.36, 0, tailY + height, back + 0.26, 0.1));
    for (const x of [-0.55, 0.55]) p.black.push(part(0.06, height, 0.16, x, tailY + height / 2, back + 0.3));
    if (style.spoiler === 'big') {
      for (const x of [-1, 1]) p.accent.push(part(0.04, 0.2, 0.42, x * W * 0.49, tailY + height, back + 0.26));
    }
  }

  const bodyGroup = new THREE.Group();
  const materialFor = { paint, accent, black: materials.black, chrome: materials.chrome, glass: materials.glass, interior: materials.interior, head: headMaterial, tail: tailMaterial };
  for (const [name, list] of Object.entries(p)) {
    if (list.length) bodyGroup.add(merge(list, materialFor[name], W, name !== 'glass' && name !== 'interior'));
  }
  for (const [z, ry] of [[front + 0.04, 0], [back - 0.06, Math.PI]]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.16), new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5 }));
    plate.position.set(0, ry ? 0.64 : 0.41, z);
    plate.rotation.y = ry;
    bodyGroup.add(plate);
  }

  const group = new THREE.Group();
  group.add(bodyGroup);
  const wheels = [];
  for (const frontAxle of [1, -1]) {
    for (const side of [-1, 1]) {
      const wheel = createWheel(style, side, frontAxle, materials);
      wheels.push(wheel);
      group.add(wheel.steer);
    }
  }
  const beamMesh = addGroundEffects(group);

  return { group, body: bodyGroup, wheels, headMaterial, tailMaterial, beam: beamMesh, ownMaterials: [paint, accent, headMaterial, tailMaterial] };
}

// Membungkus model GLB. Node bernama wheel_fl/fr/rl/rr (opsional) akan ikut berputar.
export function createGlbModel(scene) {
  const model = scene.clone(true);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  const scale = 4.6 / Math.max(size.x, size.z, 0.001);
  model.scale.multiplyScalar(scale);
  if (size.x > size.z) model.rotation.y = -Math.PI / 2;
  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
  model.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });

  const bodyGroup = new THREE.Group();
  bodyGroup.add(model);
  const group = new THREE.Group();
  group.add(bodyGroup);
  const wheels = [];
  for (const name of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
    const node = model.getObjectByName(name);
    if (node) wheels.push({ steer: node, spin: node, front: name[6] === 'f' });
  }
  const tailMaterial = new THREE.MeshStandardMaterial({ color: 0x7a0408, emissive: 0xff1208, emissiveIntensity: 0.35 });
  const headMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d6, emissiveIntensity: 0.35 });
  for (const x of [-0.65, 0.65]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.1, 0.06), tailMaterial);
    tail.position.set(x, 0.8, -2.32);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.1, 0.06), headMaterial);
    head.position.set(x, 0.7, 2.32);
    bodyGroup.add(tail, head);
  }
  const beamMesh = addGroundEffects(group);
  return { group, body: bodyGroup, wheels, headMaterial, tailMaterial, beam: beamMesh, ownMaterials: [headMaterial, tailMaterial], external: true };
}

export function disposeCarModel(model) {
  model.group.removeFromParent();
  if (!model.external) {
    const wheel = wheelGeometries();
    const keep = new Set(Object.values(wheel));
    model.group.traverse((o) => {
      if (o.isMesh && !keep.has(o.geometry)) o.geometry.dispose();
    });
  }
  model.ownMaterials.forEach((m) => m.dispose());
}
