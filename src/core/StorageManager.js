const KEY = 'realdrive3d.v1';

export const DEFAULT_DATA = Object.freeze({
  coins: 0,
  selectedCar: 'sport-red',
  selectedMap: 'city',
  playerName: '',
  serverUrl: '',
  carColor: null,
  mode: null,
  settings: {
    quality: 'medium',
    timeOfDay: 'siang',
    master: 0.8,
    music: 0.5,
    sfx: 0.8,
    ambient: 0.6,
    cameraMode: 0,
    cameraDistance: 1,
    cameraHeight: 1,
    showFps: false
  },
  records: { timetrial: null, race: null, mountain_timetrial: null, mountain_race: null },
  // Rekor Extreme Pursuit dan 10 skor teratas di perangkat ini.
  pursuit: { score: 0, time: 0, combo: 0, level: 0, drift: 0, board: [] }
});

const clone = (v) => JSON.parse(JSON.stringify(v));
const num = (v, min, max, fallback) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);

// Data rusak atau versi lama tidak boleh membuat game gagal: setiap nilai divalidasi.
function sanitize(raw) {
  const data = clone(DEFAULT_DATA);
  if (!raw || typeof raw !== 'object') return data;
  data.coins = Math.floor(num(raw.coins, 0, 1e9, 0));
  if (typeof raw.selectedCar === 'string') data.selectedCar = raw.selectedCar;
  data.mode = oneOf(raw.mode, ['free', 'timetrial', 'race', 'pursuit'], null);
  data.selectedMap = oneOf(raw.selectedMap, ['city', 'mountain', 'mega'], 'city');
  if (typeof raw.playerName === 'string') data.playerName = raw.playerName.slice(0, 16);
  if (typeof raw.serverUrl === 'string') data.serverUrl = raw.serverUrl.slice(0, 200);
  if (Number.isInteger(raw.carColor) && raw.carColor >= 0 && raw.carColor <= 0xffffff) data.carColor = raw.carColor;
  const s = raw.settings || {};
  const d = data.settings;
  d.quality = oneOf(s.quality, ['low', 'medium', 'high'], d.quality);
  d.timeOfDay = oneOf(s.timeOfDay, ['pagi', 'siang', 'sore', 'malam'], d.timeOfDay);
  d.master = num(s.master, 0, 1, d.master);
  d.music = num(s.music, 0, 1, d.music);
  d.sfx = num(s.sfx, 0, 1, d.sfx);
  d.ambient = num(s.ambient, 0, 1, d.ambient);
  d.cameraMode = Math.floor(num(s.cameraMode, 0, 2, 0));
  d.cameraDistance = num(s.cameraDistance, 0.7, 1.5, 1);
  d.cameraHeight = num(s.cameraHeight, 0.7, 1.5, 1);
  d.showFps = s.showFps === true;
  const p = raw.pursuit || {};
  for (const key of ['score', 'time', 'combo', 'level', 'drift']) data.pursuit[key] = num(p[key], 0, 1e9, 0);
  if (Array.isArray(p.board)) {
    data.pursuit.board = p.board
      .filter((e) => e && [e.score, e.time, e.level].every((v) => Number.isFinite(v) && v >= 0))
      .map((e) => ({ score: e.score, time: e.time, level: e.level }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
  }
  for (const mode of Object.keys(data.records)) {
    const rec = raw.records?.[mode];
    if (rec && Number.isFinite(rec.time) && rec.time > 0) {
      data.records[mode] = { time: rec.time, car: String(rec.car || '') };
    }
  }
  return data;
}

export class StorageManager {
  constructor(storage) {
    this.storage = storage ?? StorageManager.detect();
    this.data = this.load();
  }

  static detect() {
    try {
      const s = window.localStorage;
      s.setItem(`${KEY}.probe`, '1');
      s.removeItem(`${KEY}.probe`);
      return s;
    } catch (error) {
      console.warn('LocalStorage tidak tersedia, progres tidak disimpan.', error);
      return null;
    }
  }

  get available() {
    return this.storage !== null;
  }

  load() {
    if (!this.storage) return clone(DEFAULT_DATA);
    try {
      return sanitize(JSON.parse(this.storage.getItem(KEY)));
    } catch (error) {
      console.warn('Data simpanan rusak, memakai pengaturan awal.', error);
      return clone(DEFAULT_DATA);
    }
  }

  save() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(KEY, JSON.stringify(this.data));
      return true;
    } catch (error) {
      console.warn('Gagal menyimpan data.', error);
      return false;
    }
  }

  reset() {
    this.data = clone(DEFAULT_DATA);
    this.save();
  }

  // Menyimpan hasil Extreme Pursuit. Mengembalikan rekor yang pecah dan peringkat di papan skor.
  submitPursuit({ score, time, bestCombo, level, bestDrift }) {
    const best = this.data.pursuit;
    const values = { score, time, combo: bestCombo, level, drift: bestDrift };
    const flags = {};
    for (const [key, value] of Object.entries(values)) {
      flags[key] = value > best[key];
      if (flags[key]) best[key] = value;
    }
    const entry = { score, time, level };
    best.board.push(entry);
    best.board.sort((a, b) => b.score - a.score);
    best.board.length = Math.min(best.board.length, 10);
    const index = best.board.indexOf(entry);
    this.save();
    return { flags, place: index < 0 ? null : index + 1, board: best.board };
  }

  // Mengembalikan true bila waktu ini menjadi rekor baru.
  submitRecord(mode, time, car) {
    const best = this.data.records[mode];
    if (best && best.time <= time) return false;
    this.data.records[mode] = { time, car };
    this.save();
    return true;
  }
}
