// Semua angka permainan Extreme Pursuit dikumpulkan di sini agar mudah diatur.

export const SCORE = {
  survivalPerSecond: 10,
  combo: { maxMultiplier: 5, window: 6, actionsPerStep: 2, heavyCrash: 9 },
  drift: { minSpeed: 11, minSlip: 0.12, minTime: 0.6, minTravel: 9, perSecond: 90, riskRadius: 30, riskBonus: 1.5, crash: 5 },
  nearMiss: { gap: 2.2, minRelativeSpeed: 11, rearm: 15, points: 150, pursuerPoints: 250, staticGap: 1.1, staticSpeed: 24, staticPoints: 90 },
  jump: { minAirtime: 0.35, perMeter: 6, perSecond: 220, perSpeed: 3, cleanBonus: 150 },
  escape: { near: 70, far: 170, hold: 4, points: 500, surroundRadius: 26, breakRadius: 65, surroundPoints: 400 },
  highSpeed: { minKmh: 140, delay: 2, perSecond: 40, actionEvery: 5 }
};

// Poin ancaman = waktu×time + skor×score + lolos×escape + near miss×nearMiss.
export const THREAT = {
  weights: { time: 1, score: 1 / 120, escape: 20, nearMiss: 1.5 },
  levels: [
    { level: 1, name: 'POLICE', banner: 'POLICE APPROACHING', points: 0, minTime: 0, color: '#3a7bff',
      units: ['police', 'patrol', 'policeSuv'], initial: 2 },
    { level: 2, name: 'FBI', banner: 'FBI DEPLOYED', points: 80, minTime: 35, color: '#ffb020',
      units: ['interceptor', 'tactical', 'police', 'patrol'], initial: 4 },
    { level: 3, name: 'MILITARY', banner: 'MILITARY RESPONSE', points: 190, minTime: 45, color: '#8fbf3f',
      units: ['milJeep', 'milApc', 'milSupport', 'interceptor', 'milJeep'], initial: 5 },
    { level: 4, name: 'ALIEN', banner: 'ALIEN INVASION', points: 330, minTime: 45, color: '#37f7c8',
      units: ['alienHover', 'alienSaucer', 'alienHover', 'interceptor', 'milJeep', 'alienSaucer'], initial: 6 }
  ]
};

export const UNITS = {
  police: { name: 'Polisi', family: 'police', kind: 'sedan', color: 0x16181d, accent: 0xf2f4f7,
    topSpeed: 170, accel: 8.6, brake: 24, handling: 0.76, mass: 1500, role: 'chaser' },
  patrol: { name: 'Polisi Patroli', family: 'police', kind: 'hatch', color: 0xf2f4f7, accent: 0x1c3f94,
    topSpeed: 160, accel: 8.2, brake: 24, handling: 0.82, mass: 1300, role: 'flanker' },
  policeSuv: { name: 'SUV Polisi', family: 'police', kind: 'suv', color: 0x1c3f94, accent: 0xf2f4f7,
    topSpeed: 155, accel: 7.8, brake: 22, handling: 0.66, mass: 2300, role: 'blocker' },
  interceptor: { name: 'Interceptor FBI', family: 'fbi', kind: 'sport', color: 0x0a0b0f, accent: 0xd3141c,
    topSpeed: 235, accel: 11.5, brake: 28, handling: 0.92, mass: 1450, role: 'interceptor' },
  tactical: { name: 'SUV Taktis FBI', family: 'fbi', kind: 'suv', color: 0x0d0f13, accent: 0x2f3640,
    topSpeed: 195, accel: 9.6, brake: 25, handling: 0.74, mass: 2500, role: 'flanker' },
  milJeep: { name: 'Jip Militer', family: 'military', kind: 'jeep', color: 0x4f5b35, accent: 0x2c3320,
    topSpeed: 190, accel: 9.4, brake: 24, handling: 0.7, mass: 2200, role: 'chaser' },
  milApc: { name: 'Lapis Baja', family: 'military', kind: 'apc', color: 0x5b603e, accent: 0x23271a,
    topSpeed: 150, accel: 7, brake: 20, handling: 0.52, mass: 4600, role: 'blocker' },
  milSupport: { name: 'Truk Pendukung', family: 'military', kind: 'support', color: 0x41492d, accent: 0x6f7750,
    topSpeed: 165, accel: 7.6, brake: 21, handling: 0.6, mass: 3400, role: 'flanker' },
  alienHover: { name: 'Hover Alien', family: 'alien', kind: 'hover', color: 0x4a22b8, accent: 0x37f7c8,
    topSpeed: 250, accel: 12.5, brake: 28, handling: 0.98, mass: 1400, role: 'interceptor', hover: true },
  alienSaucer: { name: 'Piring Terbang', family: 'alien', kind: 'saucer', color: 0x9aa3b8, accent: 0x37f7c8,
    topSpeed: 260, accel: 14, role: 'aerial', flying: true }
};

export const AI = {
  spawnMin: 140, spawnMax: 260, despawnDistance: 430, spawnEvery: 4, farDistance: 190,
  catchUpDistance: 130, catchUpBoost: 1.12, directRange: 70, replan: 1.3, searchAfter: 9,
  // Ledakan energi piring terbang: tanda muncul dulu, pemain sempat menghindar.
  pulse: { every: 10, gap: 4.5, warn: 1.4, radius: 7.5, damage: 8, slow: 0.65, range: 75 },
  maxSaucers: 2
};

export const BUST = { speed: 2.5, radius: 7.5, time: 3, pairTime: 2, drain: 0.8 };

export const DAMAGE = {
  threshold: 7, perSpeed: 1.7, maxHit: 20, engineShare: 0.7, tireShare: 0.45,
  contactThreshold: 7, contactPerSpeed: 0.8, contactMax: 12, smokeBelow: 45, heavyBelow: 22
};

export const POWERUPS = {
  double: { name: 'DOUBLE POINTS', short: '×2', color: 0xffc531, duration: 20, drop: 'crate', weight: 1.1 },
  speed: { name: 'DOUBLE SPEED', short: 'SPEED', color: 0xff7a18, duration: 10, drop: 'pod', weight: 1 },
  freeze: { name: 'FREEZE', short: 'FREEZE', color: 0x6fd3ff, duration: 8, drop: 'energy', weight: 1, radius: 95 },
  shield: { name: 'SHIELD', short: 'SHIELD', color: 0x3a8dff, duration: 10, drop: 'parachute', weight: 1 },
  repair: { name: 'REPAIR', short: 'REPAIR', color: 0x38e07b, duration: 0, drop: 'parachute', weight: 0.8, amount: 55 },
  nitro: { name: 'NITRO', short: 'NITRO', color: 0xff3b6b, duration: 6, drop: 'pod', weight: 1.1 },
  magnet: { name: 'MAGNET', short: 'MAGNET', color: 0xc86bff, duration: 15, drop: 'crate', weight: 0.7, radius: 130, pull: 26 },
  ghost: { name: 'GHOST MODE', short: 'GHOST', color: 0xdfe6f2, duration: 8, drop: 'energy', weight: 0.7 },
  slowmo: { name: 'SLOW MOTION', short: 'SLOW', color: 0x7dffef, duration: 8, drop: 'energy', weight: 0.8, factor: 0.4 },
  radar: { name: 'ESCAPE RADAR', short: 'RADAR', color: 0xb8ff5a, duration: 20, drop: 'crate', weight: 0.8 }
};

export const DROPS = {
  first: 7, every: 10, jitter: 4, maxActive: 3, minDistance: 55, maxDistance: 190, spacing: 45,
  height: 55, expire: 40, typeCooldown: 18, pickupRadius: 3.4,
  fall: { parachute: 6, crate: 4.5, energy: 2.4, pod: 3.4 }
};

export const TRAFFIC = {
  // Jumlah dasar menurut kualitas grafis; dikalikan kepadatan distrik.
  count: { low: 9, medium: 15, high: 22 },
  density: { downtown: 1, residential: 0.45, industrial: 0.45, park: 0.06, harbor: 0.4, rice: 0.18, outskirts: 0.22, rural: 0.2 },
  highway: 1,
  spawnMin: 90, spawnMax: 260, despawn: 320,
  kinds: {
    sedan: { length: 4.4, mass: 1350, speed: 1, weight: 4 },
    suv: { length: 4.6, mass: 1900, speed: 0.95, weight: 2 },
    hatch: { length: 3.9, mass: 1100, speed: 1, weight: 3 },
    van: { length: 5, mass: 2100, speed: 0.85, weight: 1.4 },
    truck: { length: 6.2, mass: 3600, speed: 0.72, weight: 1 },
    bus: { length: 9.5, mass: 7000, speed: 0.7, weight: 0.7 }
  },
  colors: [0xd23b30, 0x2859c5, 0xe8e8e8, 0x23262b, 0xc9a227, 0x3a8f62, 0x8a8f98, 0xd96f1e]
};

export const RANKS = [
  [40000, 'S'], [25000, 'A'], [12000, 'B'], [5000, 'C'], [0, 'D']
];

// Sebab berakhirnya ronde.
export const CAUSES = {
  wrecked: 'MOBIL HANCUR', caught: 'TERTANGKAP', surrender: 'MENYERAH',
  left: 'KELUAR', timeup: 'WAKTU HABIS', ended: 'DIHENTIKAN HOST'
};
