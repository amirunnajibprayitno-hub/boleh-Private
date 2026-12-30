// Checkpoint murni (tanpa Three.js): dipakai klien, server, dan unit test.

// Gerbang checkpoint: kotak berorientasi searah laju balapan.
export class Checkpoint {
  constructor(index, x, z, dirX, dirZ, { halfWidth = 12, halfDepth = 4, finish = false } = {}) {
    Object.assign(this, { index, x, z, dirX, dirZ, halfWidth, halfDepth, finish });
  }

  contains(px, pz) {
    const dx = px - this.x;
    const dz = pz - this.z;
    const along = dx * this.dirX + dz * this.dirZ;
    const across = dx * this.dirZ - dz * this.dirX;
    return Math.abs(along) <= this.halfDepth && Math.abs(across) <= this.halfWidth;
  }

  // Apakah garis gerak (x0,z0)->(x1,z1) melewati gerbang. Dipakai server yang
  // hanya menerima posisi belasan kali per detik.
  crossedBy(x0, z0, x1, z1) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / this.halfDepth));
    for (let i = 0; i <= steps; i++) {
      if (this.contains(x0 + ((x1 - x0) * i) / steps, z0 + ((z1 - z0) * i) / steps)) return true;
    }
    return false;
  }
}

// Urutan checkpoint kota mengikuti RACE_ROUTE; yang terakhir adalah garis finish.
export function createCityCheckpoints() {
  const list = [
    [0, 48, 0, 1],
    [0, 144, 0, 1],
    [96, 192, 1, 0],
    [192, 240, 0, 1],
    [96, 288, -1, 0],
    [-192, 288, -1, 0],
    [-288, 144, 0, -1],
    [-288, -48, 0, -1],
    [-192, -192, 1, 0],
    [0, -144, 0, 1],
    [0, -48, 0, 1]
  ];
  return list.map(([x, z, dx, dz], i) => new Checkpoint(i, x, z, dx, dz, { finish: i === list.length - 1 }));
}
