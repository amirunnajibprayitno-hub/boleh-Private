// Spesifikasi lima mobil. Untuk memakai model GLB, isi `model` dengan path di folder public,
// contoh: model: 'models/sport-red.glb' (lihat public/models/README.md).
export const CARS = [
  {
    id: 'sport-red', name: 'Sport Red', tagline: 'Coupe seimbang untuk pemula', style: 'sport',
    color: 0xc8141c, accent: 0x14161a, topSpeed: 220, accel: 9.2, brake: 24, handling: 0.86, mass: 1350, model: null
  },
  {
    id: 'super-blue', name: 'Super Blue', tagline: 'Supercar mesin tengah', style: 'super',
    color: 0x1554d8, accent: 0x0b0d10, topSpeed: 260, accel: 11, brake: 27, handling: 0.92, mass: 1250, model: null
  },
  {
    id: 'muscle-black', name: 'Muscle Black', tagline: 'Bertenaga, berat, suka drift', style: 'muscle',
    color: 0x0e0f12, accent: 0xff6a13, topSpeed: 240, accel: 10.2, brake: 20, handling: 0.68, mass: 1750, model: null
  },
  {
    id: 'hyper-yellow', name: 'Hyper Yellow', tagline: 'Tercepat di kota', style: 'hyper',
    color: 0xf2bd00, accent: 0x0c0c0c, topSpeed: 290, accel: 12.6, brake: 30, handling: 0.95, mass: 1200, model: null
  },
  {
    id: 'sport-white', name: 'Sport White', tagline: 'Lincah di tikungan', style: 'sedan',
    color: 0xe9ecef, accent: 0xc8141c, topSpeed: 210, accel: 8.6, brake: 26, handling: 1, mass: 1300, model: null
  }
];

export function getCar(id) {
  return CARS.find((car) => car.id === id) ?? CARS[0];
}

// Persentase untuk grafik statistik di garasi.
export function statBars(car) {
  return [
    { label: 'Kecepatan', value: (car.topSpeed / 300) * 100, text: `${car.topSpeed} km/h` },
    { label: 'Akselerasi', value: (car.accel / 13) * 100, text: car.accel.toFixed(1) },
    { label: 'Handling', value: car.handling * 100, text: `${Math.round(car.handling * 100)}` },
    { label: 'Pengereman', value: (car.brake / 31) * 100, text: `${car.brake}` },
    { label: 'Bobot', value: (car.mass / 1800) * 100, text: `${car.mass} kg` }
  ];
}
