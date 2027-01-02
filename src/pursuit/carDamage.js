// Kerusakan bodi yang terlihat: penyok dan goresan muncul satu per satu di mobil pemain.
import * as THREE from 'three';

// [titik asal, titik tuju] dalam koordinat mobil; urutan = urutan kemunculan.
// Bagian yang terlihat dari kamera belakang didahulukan.
const TARGETS = [
  [[-0.55, 0.72, -6], [-0.55, 0.72, 0]],
  [[6, 0.72, -1.2], [0, 0.72, -1.2]],
  [[-6, 0.75, 0.4], [0, 0.75, 0.4]],
  [[0.5, 6, -1.9], [0.5, 0, -1.9]],
  [[0.6, 0.62, -6], [0.6, 0.62, 0]],
  [[6, 0.68, 1.6], [0, 0.68, 1.6]],
  [[-6, 0.65, -1.7], [0, 0.65, -1.7]],
  [[-0.45, 6, 1.6], [-0.45, 0, 1.6]],
  [[6, 0.75, 0], [0, 0.75, 0]],
  [[-6, 0.68, 1.7], [0, 0.68, 1.7]],
  [[0.45, 6, 1.3], [0.45, 0, 1.3]],
  [[0.5, 0.62, 6], [0.5, 0.62, 0]]
];

// Bentuk penyok tak beraturan dengan dua goresan; angka acak tetap per titik.
function dentGeometry(seed) {
  let value = seed * 7919 + 13;
  const random = () => ((value = (value * 48271) % 2147483647) / 2147483647);
  const shape = new THREE.Shape();
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const radius = 0.16 + random() * 0.17;
    const x = Math.cos(angle) * radius * 1.35;
    const y = Math.sin(angle) * radius * 0.75;
    if (i) shape.lineTo(x, y);
    else shape.moveTo(x, y);
  }
  const dent = new THREE.ShapeGeometry(shape);
  const scratches = [];
  for (let i = 0; i < 2; i++) {
    const scratch = new THREE.PlaneGeometry(0.34 + random() * 0.2, 0.022);
    scratch.rotateZ((random() - 0.5) * 1.2);
    scratch.translate((random() - 0.5) * 0.16, (random() - 0.5) * 0.14, 0.006);
    scratches.push(scratch);
  }
  return { dent, scratches };
}

export class CarDamageLook {
  constructor(car) {
    this.car = car;
    this.model = null;
    this.group = null;
    this.materials = [
      new THREE.MeshBasicMaterial({ color: 0x121214, transparent: true, opacity: 0.86, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      new THREE.MeshBasicMaterial({ color: 0xaab0b8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
    ];
    this.attach();
  }

  // Tempelkan penyok pada permukaan bodi dengan menembakkan sinar ke model.
  attach() {
    this.clear();
    this.model = this.car.model;
    const root = this.model.group;
    this.group = new THREE.Group();
    this.group.name = 'kerusakan';
    // Hanya bodi padat: kaca, bayangan, lampu sorot (transparan) dan roda dilewati.
    const body = root.children.filter((child) => child.isMesh && !child.material.transparent);
    const meshes = body.length ? body : [root];
    root.updateMatrixWorld(true);
    const inverse = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const raycaster = new THREE.Raycaster();
    const forward = new THREE.Vector3(0, 0, 1);
    TARGETS.forEach(([from, to], index) => {
      const origin = root.localToWorld(new THREE.Vector3(...from));
      const direction = root.localToWorld(new THREE.Vector3(...to)).sub(origin).normalize();
      raycaster.set(origin, direction);
      const hit = raycaster.intersectObjects(meshes, !body.length)[0];
      if (!hit?.face) return;
      const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      if (normal.dot(direction) > 0) normal.negate();
      normal.applyQuaternion(inverse);
      const { dent, scratches } = dentGeometry(index + 1);
      const mark = new THREE.Group();
      mark.add(new THREE.Mesh(dent, this.materials[0]), ...scratches.map((g) => new THREE.Mesh(g, this.materials[1])));
      mark.position.copy(root.worldToLocal(hit.point.clone())).addScaledVector(normal, 0.02);
      mark.quaternion.setFromUnitVectors(forward, normal);
      mark.visible = false;
      this.group.add(mark);
    });
    root.add(this.group);
  }

  // body: kondisi bodi 0-100.
  update(body) {
    // Model berganti (mis. lewat garasi saat jeda): tempelkan ulang.
    if (this.car.model !== this.model) this.attach();
    const marks = this.group.children;
    const shown = body >= 95 ? 0 : Math.ceil(((100 - body) / 100) * marks.length);
    for (let i = 0; i < marks.length; i++) marks[i].visible = i < shown;
    return shown;
  }

  clear() {
    this.group?.traverse((child) => child.geometry?.dispose());
    this.group?.removeFromParent();
    this.group = null;
  }

  dispose() {
    this.clear();
    this.materials.forEach((m) => m.dispose());
  }
}
