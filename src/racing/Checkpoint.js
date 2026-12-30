import * as THREE from 'three';
import { Checkpoint, createCityCheckpoints as createCheckpoints } from '../../shared/checkpoints.js';

export { Checkpoint, createCheckpoints };

// Penanda visual: dua pilar cahaya, tirai tipis, dan panah melayang.
export function createCheckpointMarker() {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({
    color: 0xff7a18, transparent: true, opacity: 0.85, depthWrite: false, fog: false
  });
  const curtainMaterial = material.clone();
  curtainMaterial.opacity = 0.22;
  curtainMaterial.side = THREE.DoubleSide;
  curtainMaterial.blending = THREE.AdditiveBlending;

  const pillarGeometry = new THREE.CylinderGeometry(0.35, 0.35, 9, 10);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeometry, material);
    pillar.position.set(side * 9.5, 4.5, 0);
    group.add(pillar);
  }
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(19, 4), curtainMaterial);
  curtain.position.y = 2;
  group.add(curtain);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2, 4), material);
  arrow.rotation.x = Math.PI;
  arrow.position.y = 9;
  group.add(arrow);

  return {
    object: group,
    place(checkpoint, y) {
      group.position.set(checkpoint.x, y, checkpoint.z);
      group.rotation.y = Math.atan2(checkpoint.dirX, checkpoint.dirZ);
      const color = checkpoint.finish ? 0x38e07b : 0xff7a18;
      material.color.setHex(color);
      curtainMaterial.color.setHex(color);
    },
    animate(time) {
      arrow.position.y = 9 + Math.sin(time * 4) * 0.5;
      arrow.rotation.y = time * 2;
    }
  };
}
