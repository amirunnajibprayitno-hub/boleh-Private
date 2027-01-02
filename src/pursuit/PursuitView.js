// Tampilan 3D pengejaran: pengejar, piring terbang, lalu lintas, item jatuh, dan efek.
import * as THREE from 'three';
import { canvasTexture } from '../world/BuildingFactory.js';
import { pursuerModel, saucerModel, trafficModel } from './models.js';
import { Particles } from './effects.js';
import { AI, POWERUPS, TRAFFIC } from './config.js';

const TRAFFIC_CAP = 28;
const mix = (a, b, t) => a + (b - a) * t;
const mixAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
const additive = (color, opacity) => basic(color, {
  transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
});

export class PursuitView {
  constructor(scene, { quality = 'medium', world }) {
    this.scene = scene;
    this.world = world;
    this.quality = quality;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.time = 0;
    this.units = new Map();
    this.remote = new Map(); // id pemain -> pengejarnya (hanya gambar)
    this.drops = new Map();
    this.rings = [];
    this.disposables = [];
    const keep = (item) => (this.disposables.push(item), item);
    this.keep = keep;
    this.materials = {
      body: keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.35 })),
      glow: keep(new THREE.MeshBasicMaterial({ vertexColors: true })),
      off: keep(basic(0x222428)),
      ice: keep(basic(0x9fe4ff, { transparent: true, opacity: 0.38, depthWrite: false })),
      traffic: keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.3 })),
      lamps: new Map()
    };
    this.buildTraffic();
    const scale = quality === 'low' ? 0.5 : 1;
    this.smoke = new Particles(Math.round(240 * scale), { gravity: 0.6, drag: 1.4 });
    this.sparks = new Particles(Math.round(200 * scale), { additive: true, gravity: -14, drag: 0.8 });
    this.flares = new Particles(Math.round(240 * scale), { additive: true, drag: 2.5 });
    this.group.add(this.smoke.object, this.sparks.object, this.flares.object);

    this.shield = new THREE.Mesh(keep(new THREE.IcosahedronGeometry(2.9, 2)), keep(additive(0x2a7bff, 0.16)));
    const wire = new THREE.Mesh(this.shield.geometry, keep(basic(0x8fc4ff, {
      wireframe: true, transparent: true, opacity: 0.35, depthWrite: false
    })));
    this.shield.add(wire);
    this.shield.visible = false;
    this.group.add(this.shield);
    // Pantulan lampu rotator: satu lampu saja, dimatikan pada kualitas LOW.
    this.light = quality === 'low' ? null : new THREE.PointLight(0xff2020, 0, 26, 1.6);
    if (this.light) this.group.add(this.light);
    this.iceGeometry = keep(new THREE.BoxGeometry(2.5, 1.9, 5));
  }

  lamp(color) {
    let material = this.materials.lamps.get(color);
    if (!material) {
      material = this.keep(basic(color));
      material.toneMapped = false;
      this.materials.lamps.set(color, material);
    }
    return material;
  }

  buildTraffic() {
    this.traffic = new Map();
    for (const kind of Object.keys(TRAFFIC.kinds)) {
      const { body, glow } = trafficModel(kind);
      const meshes = [new THREE.InstancedMesh(body, this.materials.traffic, TRAFFIC_CAP)];
      if (glow) meshes.push(new THREE.InstancedMesh(glow, this.materials.glow, TRAFFIC_CAP));
      for (const mesh of meshes) {
        mesh.count = 0;
        mesh.frustumCulled = false;
        this.group.add(mesh);
      }
      // Warna per instance harus ada sebelum shader pertama kali dikompilasi.
      meshes[0].setColorAt(0, new THREE.Color(0xffffff));
      this.traffic.set(kind, meshes);
    }
    this.matrix = new THREE.Matrix4();
    this.quaternion = new THREE.Quaternion();
    this.position = new THREE.Vector3();
    this.one = new THREE.Vector3(1, 1, 1);
    this.up = new THREE.Vector3(0, 1, 0);
    this.color = new THREE.Color();
  }

  // Dipanggil sebelum tiap langkah fisika agar gerak bisa diinterpolasi.
  savePrevious(session) {
    const save = (o, s) => {
      const p = (o.previous ??= {});
      p.x = s.x;
      p.y = s.y;
      p.z = s.z;
      p.yaw = s.yaw ?? 0;
    };
    for (const unit of session.director.units) save(unit, unit.physics);
    for (const saucer of session.director.saucers) save(saucer, saucer);
    for (const vehicle of session.traffic.vehicles) save(vehicle, vehicle);
  }

  createUnit(unit) {
    const saucer = unit.type === 'alienSaucer';
    const group = new THREE.Group();
    const entry = { group, lamps: [], saucer };
    const model = saucer ? saucerModel() : pursuerModel(unit.type);
    const body = new THREE.Mesh(model.body, this.materials.body);
    body.castShadow = true;
    group.add(body);
    if (model.glow) group.add(new THREE.Mesh(model.glow, this.materials.glow));
    if (!saucer) {
      entry.colors = model.colors;
      entry.lamps = model.lamps.map((geometry, i) => {
        const mesh = new THREE.Mesh(geometry, this.lamp(model.colors[i]));
        group.add(mesh);
        return mesh;
      });
      group.rotation.order = 'YXZ';
    }
    entry.ice = new THREE.Mesh(this.iceGeometry, this.materials.ice);
    entry.ice.position.y = saucer ? 0 : 1;
    if (saucer) entry.ice.scale.set(2.8, 0.9, 1.4);
    entry.ice.visible = false;
    group.add(entry.ice);
    this.group.add(group);
    return entry;
  }

  updateUnits(alpha, session) {
    const seen = new Set();
    const flash = Math.floor(this.time * 5) % 2;
    let nearest = null;
    for (const unit of [...session.director.units, ...session.director.saucers]) {
      seen.add(unit.id);
      let entry = this.units.get(unit.id);
      if (!entry) this.units.set(unit.id, (entry = this.createUnit(unit)));
      const now = entry.saucer ? unit : unit.physics;
      const from = unit.previous ?? now;
      const x = mix(from.x, now.x, alpha);
      const y = mix(from.y, now.y, alpha);
      const z = mix(from.z, now.z, alpha);
      entry.group.position.set(x, y, z);
      if (entry.saucer) {
        entry.group.rotation.y = this.time * 1.4;
        const charging = unit.charge > 0 ? 1 + Math.sin(this.time * 30) * 0.06 : 1;
        entry.group.scale.setScalar(charging);
      } else {
        const hover = unit.cfg.hover ? 0.32 + Math.sin(this.time * 5 + unit.id) * 0.09 : 0;
        entry.group.position.y += hover;
        entry.group.rotation.set(-(unit.physics.pitch || 0), mixAngle(from.yaw ?? now.yaw, now.yaw, alpha), 0);
        entry.lamps.forEach((lamp, i) => {
          lamp.material = i === flash && !unit.retire ? this.lamp(entry.colors[i]) : this.materials.off;
        });
        if (!unit.retire && unit.distance < 45 && (!nearest || unit.distance < nearest.distance)) {
          nearest = { distance: unit.distance, x, y, z, color: entry.colors[flash] };
        }
        if (unit.cfg.hover && Math.random() < 0.35) {
          this.flares.emit(x, y + 0.25, z, { vy: -1.5, spread: 1.5, life: 0.35, size: 0.9, hex: 0x37f7c8, alpha: 0.6 });
        }
      }
      entry.ice.visible = unit.frozen > 0;
    }
    for (const [id, entry] of this.units) {
      if (seen.has(id)) continue;
      this.group.remove(entry.group);
      this.units.delete(id);
    }
    if (this.light) {
      this.light.intensity = nearest ? 40 * (1 - nearest.distance / 45) : 0;
      if (nearest) {
        this.light.position.set(nearest.x, nearest.y + 2.4, nearest.z);
        this.light.color.setHex(nearest.color);
      }
    }
  }

  // Pengejar milik pemain lain: hanya digambar, tidak bisa menabrak siapa pun.
  setRemoteUnits(owner, units) {
    const old = this.remote.get(owner) ?? [];
    const next = [];
    for (const [type, x, y, z, yaw] of units) {
      // Cocokkan dengan unit sejenis yang paling dekat agar geraknya mulus.
      let best = -1;
      let bestDistance = 40;
      old.forEach((entry, i) => {
        if (entry?.type !== type) return;
        const distance = Math.hypot(entry.x - x, entry.z - z);
        if (distance < bestDistance) {
          best = i;
          bestDistance = distance;
        }
      });
      let entry = best < 0 ? null : old[best];
      if (entry) old[best] = null;
      else {
        entry = this.createUnit({ type, id: 0 });
        entry.type = type;
        entry.group.position.set(x, y, z);
        entry.group.rotation.y = yaw;
      }
      Object.assign(entry, { x, y, z, yaw, age: 0 });
      next.push(entry);
    }
    for (const entry of old) if (entry) this.group.remove(entry.group);
    if (next.length) this.remote.set(owner, next);
    else this.remote.delete(owner);
  }

  updateRemoteUnits(dt, car) {
    const flash = Math.floor(this.time * 5) % 2;
    const blend = Math.min(1, dt * 8);
    for (const [owner, list] of this.remote) {
      for (const entry of list) {
        entry.age += dt;
        const position = entry.group.position;
        position.x += (entry.x - position.x) * blend;
        position.y += (entry.y - position.y) * blend;
        position.z += (entry.z - position.z) * blend;
        entry.group.visible = Math.hypot(position.x - car.x, position.z - car.z) < 320;
        if (entry.saucer) entry.group.rotation.y = this.time * 1.4;
        else {
          entry.group.rotation.y = mixAngle(entry.group.rotation.y, entry.yaw, blend);
          entry.lamps.forEach((lamp, i) => {
            lamp.material = i === flash ? this.lamp(entry.colors[i]) : this.materials.off;
          });
        }
      }
      // Kiriman terhenti (pemain terputus): hilangkan.
      if (list.every((entry) => entry.age > 2)) this.setRemoteUnits(owner, []);
    }
  }

  updateTraffic(alpha, session) {
    const counts = new Map();
    const ghost = session.powerups.has('ghost');
    const material = this.materials.traffic;
    if (material.transparent !== ghost) {
      material.transparent = ghost;
      material.opacity = ghost ? 0.35 : 1;
      material.depthWrite = !ghost;
      material.needsUpdate = true;
    }
    for (const v of session.traffic.vehicles) {
      const meshes = this.traffic.get(v.kind);
      const i = counts.get(v.kind) ?? 0;
      if (i >= TRAFFIC_CAP) continue;
      counts.set(v.kind, i + 1);
      const from = v.previous ?? v;
      this.position.set(mix(from.x, v.x, alpha), mix(from.y, v.y, alpha), mix(from.z, v.z, alpha));
      this.quaternion.setFromAxisAngle(this.up, mixAngle(from.yaw ?? v.yaw, v.yaw, alpha));
      this.matrix.compose(this.position, this.quaternion, this.one);
      for (const mesh of meshes) mesh.setMatrixAt(i, this.matrix);
      meshes[0].setColorAt(i, this.color.setHex(v.color));
    }
    for (const [kind, meshes] of this.traffic) {
      for (const mesh of meshes) {
        mesh.count = counts.get(kind) ?? 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
      meshes[0].instanceColor.needsUpdate = true;
    }
  }

  label(text, color) {
    const texture = this.keep(canvasTexture(256, 64, (ctx) => {
      ctx.fillStyle = 'rgba(10,11,15,0.82)';
      ctx.fillRect(4, 8, 248, 48);
      ctx.strokeStyle = `#${color.toString(16).padStart(6, '0')}`;
      ctx.lineWidth = 5;
      ctx.strokeRect(4, 8, 248, 48);
      ctx.fillStyle = '#fff';
      ctx.font = '800 italic 30px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 128, 34, 236);
    }, { repeat: false }));
    const sprite = new THREE.Sprite(this.keep(new THREE.SpriteMaterial({ map: texture, depthWrite: false })));
    sprite.scale.set(4, 1, 1);
    return sprite;
  }

  // Wadah item dibuat sekali per jenis lalu disalin.
  dropTemplate(type) {
    this.templates ??= new Map();
    let template = this.templates.get(type);
    if (template) return template;
    const def = POWERUPS[type];
    const keep = this.keep;
    const solid = keep(new THREE.MeshStandardMaterial({ color: def.color, emissive: def.color, emissiveIntensity: 0.55, roughness: 0.4 }));
    const dark = keep(new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.6, metalness: 0.5 }));
    const box = new THREE.Group();
    const add = (geometry, material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(keep(geometry), material);
      mesh.position.set(x, y, z);
      box.add(mesh);
      return mesh;
    };
    let chute = null;
    let flame = null;
    if (def.drop === 'parachute') {
      add(new THREE.BoxGeometry(1, 0.85, 1), solid);
      chute = new THREE.Group();
      const canopy = new THREE.Mesh(keep(new THREE.SphereGeometry(1.9, 14, 6, 0, Math.PI * 2, 0, 1.15)),
        keep(new THREE.MeshStandardMaterial({ color: def.color, side: THREE.DoubleSide, roughness: 0.8 })));
      canopy.position.y = 1.9;
      chute.add(canopy);
      for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const line = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.02, 0.02, 2.6, 4)), dark);
        line.position.set(x * 0.72, 1.5, z * 0.72);
        line.rotation.set(-z * 0.4, 0, x * 0.4);
        chute.add(line);
      }
      box.add(chute);
    } else if (def.drop === 'crate') {
      add(new THREE.BoxGeometry(1.25, 1.1, 1.25), solid);
      for (const y of [-0.58, 0.58]) add(new THREE.BoxGeometry(1.36, 0.12, 1.36), dark, 0, y);
      for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) add(new THREE.BoxGeometry(0.14, 1.2, 0.14), dark, x * 0.62, 0, z * 0.62);
    } else if (def.drop === 'energy') {
      add(new THREE.IcosahedronGeometry(0.65, 1), keep(basic(def.color)));
      add(new THREE.IcosahedronGeometry(1.15, 0), keep(basic(def.color, { wireframe: true })));
    } else {
      add(new THREE.CylinderGeometry(0.55, 0.55, 1.25, 12), dark);
      add(new THREE.CylinderGeometry(0.58, 0.58, 0.4, 12), solid);
      add(new THREE.ConeGeometry(0.55, 0.6, 12), solid, 0, 0.92);
      for (let i = 0; i < 3; i++) {
        const fin = add(new THREE.BoxGeometry(0.08, 0.5, 0.6), solid, Math.sin((i * Math.PI * 2) / 3) * 0.7, -0.5, Math.cos((i * Math.PI * 2) / 3) * 0.7);
        fin.rotation.y = (i * Math.PI * 2) / 3;
      }
      flame = add(new THREE.ConeGeometry(0.35, 1.4, 10), keep(additive(0xff9a30, 0.85)), 0, -1.35);
      flame.rotation.x = Math.PI;
    }
    const beam = keep(new THREE.CylinderGeometry(0.45, 1.1, 40, 12, 1, true));
    const ring = keep(new THREE.RingGeometry(1.7, 2.3, 24).rotateX(-Math.PI / 2));
    template = { def, box, chute, flame, beam, ring, glow: keep(additive(def.color, 0.2)), ringMaterial: keep(additive(def.color, 0.75)) };
    template.icon = this.label(def.name, def.color);
    this.templates.set(type, template);
    return template;
  }

  createDrop(drop) {
    const t = this.dropTemplate(drop.type);
    const group = new THREE.Group();
    const box = t.box.clone(true);
    const beam = new THREE.Mesh(t.beam, t.glow);
    beam.position.y = 20;
    const ring = new THREE.Mesh(t.ring, t.ringMaterial);
    ring.position.y = 0.25;
    const icon = t.icon.clone();
    group.add(box, beam, ring, icon);
    this.group.add(group);
    // Bagian yang berubah saat mendarat dicari lewat urutan anak hasil salinan.
    const chute = t.chute ? box.children[t.box.children.indexOf(t.chute)] : null;
    const flame = t.flame ? box.children[t.box.children.indexOf(t.flame)] : null;
    return { group, box, beam, ring, icon, chute, flame };
  }

  updateDrops(session) {
    const seen = new Set();
    for (const drop of session.powerups.drops) {
      seen.add(drop.id);
      let entry = this.drops.get(drop.id);
      if (!entry) this.drops.set(drop.id, (entry = this.createDrop(drop)));
      entry.group.position.set(drop.x, drop.y, drop.z);
      const bob = drop.landed ? Math.sin(this.time * 3 + drop.id) * 0.18 : 0;
      entry.box.position.y = drop.height + 1.15 + bob;
      const sway = !drop.landed && drop.kind === 'parachute' ? Math.sin(this.time * 2 + drop.id) * 0.22 : 0;
      entry.box.rotation.set(sway * 0.6, drop.kind === 'parachute' ? 0 : this.time * 1.6, sway);
      if (entry.chute) entry.chute.visible = !drop.landed;
      if (entry.flame) entry.flame.visible = !drop.landed;
      entry.icon.position.y = drop.height + (drop.kind === 'parachute' && !drop.landed ? 5.6 : 3.1) + bob;
      // Berkedip menjelang hilang.
      const blink = drop.expire - drop.age > 8 || Math.floor(this.time * 7) % 2 === 0;
      entry.box.visible = entry.icon.visible = entry.beam.visible = blink;
      entry.ring.scale.setScalar(drop.landed ? 1 : 1 + drop.height / 25);
      if (!drop.landed && drop.kind === 'energy' && Math.random() < 0.6) {
        this.flares.emit(drop.x, drop.y + drop.height + 1.2, drop.z, { spread: 1, life: 0.5, size: 1.4, hex: POWERUPS[drop.type].color });
      }
    }
    for (const [id, entry] of this.drops) {
      if (seen.has(id)) continue;
      this.group.remove(entry.group);
      this.drops.delete(id);
    }
  }

  // Titik di dekat mobil pemain dalam koordinat dunia (x kiri, z depan).
  at(car, x, y, z) {
    const s = Math.sin(car.yaw);
    const c = Math.cos(car.yaw);
    return [car.x + c * x + s * z, car.y + y, car.z - s * x + c * z];
  }

  updatePlayerEffects(dt, session, car, physics) {
    const speed = physics.speed;
    const forwardX = Math.sin(car.yaw);
    const forwardZ = Math.cos(car.yaw);
    this.shield.visible = session.powerups.has('shield');
    if (this.shield.visible) {
      this.shield.position.set(car.x, car.y + 0.8, car.z);
      this.shield.rotation.y += dt * 1.3;
    }
    if (!physics.airborne && speed > 8) {
      const drifting = !!session.score.drift;
      const dirt = (this.world.dragAt?.(car.x, car.z, car.y) ?? 0) > 0;
      if (drifting || dirt) {
        for (const side of [-0.85, 0.85]) {
          const [x, y, z] = this.at(car, side, 0.2, -1.5);
          this.smoke.emit(x, y, z, dirt
            ? { vy: 0.8, spread: 2.5, life: 0.9, size: 1.1, grow: 2.2, hex: 0x9a7a52, alpha: 0.55 }
            : { vy: 0.5, spread: 1.4, life: 0.8, size: 0.8, grow: 2.4, hex: 0xdfe3ea, alpha: 0.4 });
        }
      }
    }
    const nitro = session.powerups.has('nitro');
    const boost = session.powerups.has('speed');
    if (nitro || boost) {
      for (const side of [-0.55, 0.55]) {
        const [x, y, z] = this.at(car, side, 0.45, -2.35);
        this.flares.emit(x, y, z, {
          vx: physics.vx - forwardX * 9, vz: physics.vz - forwardZ * 9, spread: 0.6, life: 0.16, size: nitro ? 1 : 0.7,
          hex: nitro ? 0x4aa8ff : 0xffa526, alpha: 0.95
        });
      }
    }
    const smoke = session.damage.smoke;
    if (smoke && Math.random() < (smoke === 2 ? 0.8 : 0.35)) {
      const [x, y, z] = this.at(car, (Math.random() - 0.5) * 0.8, 1, 1.5);
      this.smoke.emit(x, y, z, {
        vx: physics.vx * 0.4, vy: 2, vz: physics.vz * 0.4, spread: 0.8, life: 1.3, size: 0.6, grow: 1.8,
        hex: smoke === 2 ? 0x1c1c1e : 0x77787d, alpha: 0.65
      });
      if (smoke === 2 && Math.random() < 0.4) this.flares.emit(x, y - 0.1, z, { vy: 1.5, spread: 0.5, life: 0.3, size: 0.8, hex: 0xff7a18 });
    }
  }

  updateRings(dt) {
    for (const ring of this.rings) {
      ring.age += dt;
      const t = Math.min(1, ring.age / ring.time);
      if (ring.flash) {
        ring.mesh.scale.setScalar(1 + t * 0.8);
        ring.mesh.material.opacity = (1 - t) * 0.9;
      } else {
        ring.fill.scale.setScalar(Math.max(0.05, t));
        ring.mesh.material.opacity = 0.45 + 0.4 * Math.abs(Math.sin(ring.age * 12));
      }
      if (ring.age >= ring.time) {
        this.group.remove(ring.mesh);
        ring.mesh.material.dispose();
        ring.fill?.material.dispose();
        ring.done = true;
      }
    }
    this.rings = this.rings.filter((r) => !r.done);
  }

  addRing(x, y, z, time, flash, color) {
    this.ringGeometry ??= this.keep(new THREE.RingGeometry(AI.pulse.radius - 0.8, AI.pulse.radius, 40).rotateX(-Math.PI / 2));
    this.discGeometry ??= this.keep(new THREE.CircleGeometry(AI.pulse.radius, 40).rotateX(-Math.PI / 2));
    const mesh = new THREE.Mesh(this.ringGeometry, additive(color, 0.8));
    mesh.position.set(x, y + 0.3, z);
    const ring = { mesh, time, flash, age: 0, fill: null };
    if (!flash) {
      ring.fill = new THREE.Mesh(this.discGeometry, additive(color, 0.22));
      mesh.add(ring.fill);
    }
    this.group.add(mesh);
    this.rings.push(ring);
  }

  // Kejadian dari logika permainan.
  event(name, data, car) {
    if (name === 'sparks') {
      const count = Math.min(22, Math.round(data.strength));
      this.sparks.burst(data.x, data.y + 0.6, data.z, count, { vy: 4, spread: 11, life: 0.5, size: 0.28, hex: 0xffc24a });
    } else if (name === 'pickup') {
      const color = POWERUPS[data.type].color;
      this.flares.burst(data.x, data.y + 1.3, data.z, 30, { vy: 3, spread: 9, life: 0.7, size: 1.1, hex: color });
    } else if (name === 'powerup' && data.type === 'freeze') {
      for (let i = 0; i < 70; i++) {
        const a = (i / 70) * Math.PI * 2;
        this.flares.emit(car.x, car.y + 0.8, car.z, { vx: Math.sin(a) * 45, vz: Math.cos(a) * 45, vy: 1, life: 0.9, size: 1.6, hex: 0x9fe4ff });
      }
    } else if (name === 'powerup' && data.type === 'repair') {
      this.flares.burst(car.x, car.y + 1, car.z, 26, { vy: 3, spread: 4, life: 0.9, size: 0.9, hex: 0x38e07b });
    } else if (name === 'landed') {
      this.smoke.burst(data.x, data.y + 0.3, data.z, 12, { vy: 1, spread: 6, life: 0.9, size: 1.2, grow: 2, hex: 0xb9b2a4, alpha: 0.5 });
    } else if (name === 'pulseWarn') {
      this.addRing(data.x, data.y, data.z, data.time, false, 0x37f7c8);
    } else if (name === 'pulse') {
      this.addRing(data.x, data.y, data.z, 0.45, true, 0xc86bff);
      this.flares.burst(data.x, data.y + 0.6, data.z, 36, { vy: 7, spread: 16, life: 0.55, size: 1.5, hex: 0x8af7e0 });
    } else if (name === 'jump') {
      this.smoke.burst(car.x, car.y + 0.2, car.z, 14, { vy: 1, spread: 8, life: 0.7, size: 1, grow: 2.5, hex: 0xc9c2b4, alpha: 0.5 });
    } else if (name === 'shieldHit') {
      this.flares.burst(car.x, car.y + 1, car.z, 18, { vy: 2, spread: 10, life: 0.45, size: 1, hex: 0x8fc4ff });
    }
  }

  update(dt, alpha, session, car, physics, viewportHeight) {
    this.time += dt;
    this.updateUnits(alpha, session);
    this.updateTraffic(alpha, session);
    this.updateDrops(session);
    if (dt > 0) {
      this.updateRemoteUnits(dt, car);
      this.updatePlayerEffects(dt, session, car, physics);
      this.updateRings(dt);
      this.smoke.update(dt, viewportHeight);
      this.sparks.update(dt, viewportHeight);
      this.flares.update(dt, viewportHeight);
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const ring of this.rings) {
      ring.mesh.material.dispose();
      ring.fill?.material.dispose();
    }
    for (const meshes of this.traffic.values()) for (const mesh of meshes) mesh.dispose();
    this.smoke.dispose();
    this.sparks.dispose();
    this.flares.dispose();
    for (const item of this.disposables) item.dispose();
    this.disposables = [];
  }
}
