// Daftar peta yang tampil di halaman pemilihan peta dan lobby.
export const MAPS = {
  city: {
    name: 'CITY RACING', short: 'KOTA', checkpoints: 11,
    description: 'Jalan kota, gedung tinggi, taman, dan jembatan kanal. Tikungan 90 derajat yang tegas.'
  },
  mountain: {
    name: 'MOUNTAIN LAKE', short: 'DANAU', checkpoints: 11,
    description: 'Lingkar danau alpen 2,5 km: hairpin, tanjakan, jembatan gantung, terowongan, dan air terjun.'
  },
  mega: {
    name: 'METROPOLIS', short: 'METRO', checkpoints: 0, soloOnly: true,
    description: 'Dunia terbuka 8 × 8 km: pusat kota, perumahan, industri, pelabuhan, sawah, taman, jalan tol, dan bukit.'
  }
};

// Rekor kota memakai nama lama supaya data pemain sebelumnya tetap berlaku.
export const recordKey = (mapId, mode) => (mapId === 'city' ? mode : `${mapId}_${mode}`);
