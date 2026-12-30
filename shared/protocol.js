// Kesepakatan klien ↔ server: nama event, batasan, dan normalisasi input.
export const PROTOCOL_VERSION = 1;

export const LIMITS = {
  minPlayers: 2,
  maxPlayers: 8,
  nameMin: 2,
  nameMax: 16,
  sendHz: 18, // kiriman posisi per detik dari tiap klien
  countdownMs: 3600,
  loadTimeoutMs: 25000,
  reconnectGraceMs: 30000,
  finishGraceMs: 60000, // waktu tunggu setelah finisher pertama
  raceMaxMs: 600000
};

export const ROOM_CODE = /^RD\d{4}$/;
export const MULTI_MODES = { race: 'RACE', free: 'FREE RIDE' };
export const CAR_COLORS = [0xc8141c, 0x1554d8, 0x0e0f12, 0xf2bd00, 0xe9ecef, 0x1f9d55, 0x8b2fc9, 0xff6a13];
export const REWARDS = [300, 180, 120, 60];
export const rewardFor = (position) => REWARDS[position - 1] ?? 40;

// Klien → server.
export const C = {
  createRoom: 'createRoom',
  joinRoom: 'joinRoom',
  leaveRoom: 'leaveRoom',
  requestReconnect: 'requestReconnect',
  setReady: 'setReady',
  selectCar: 'selectCar',
  selectMap: 'selectMap',
  updateSettings: 'updateSettings',
  kickPlayer: 'kickPlayer',
  startRace: 'startRace',
  loaded: 'loaded',
  playerInput: 'playerInput', // keadaan mobil hasil input pemain
  returnToLobby: 'returnToLobby',
  timeSync: 'timeSync',
  serverStatus: 'serverStatus'
};

// Server → klien.
export const S = {
  roomCreated: 'roomCreated',
  roomJoined: 'roomJoined',
  roomUpdated: 'roomUpdated',
  playerJoined: 'playerJoined',
  playerLeft: 'playerLeft',
  playerUpdated: 'playerUpdated', // snapshot posisi semua pemain
  raceProgress: 'raceProgress',
  gameStarted: 'gameStarted',
  raceCountdown: 'raceCountdown',
  raceFinished: 'raceFinished',
  correction: 'correction',
  connectionError: 'connectionError',
  reconnectAccepted: 'reconnectAccepted'
};

export const ERRORS = {
  ROOM_NOT_FOUND: 'ROOM NOT FOUND — periksa lagi kodenya.',
  ROOM_IS_FULL: 'ROOM IS FULL — room sudah penuh.',
  RACE_STARTED: 'Balapan sudah berjalan. Tunggu sampai kembali ke lobby.',
  INVALID_NAME: `Nama harus ${LIMITS.nameMin}–${LIMITS.nameMax} karakter.`,
  INVALID_DATA: 'Data tidak valid.',
  NOT_IN_ROOM: 'Kamu tidak sedang berada di room.',
  ALREADY_IN_ROOM: 'Kamu sudah berada di sebuah room.',
  NOT_HOST: 'Hanya HOST yang bisa melakukan itu.',
  NOT_READY: 'Masih ada pemain yang belum READY.',
  NEED_PLAYERS: 'Balapan butuh minimal 2 pemain.',
  PLAYER_OFFLINE: 'Masih menunggu pemain yang terputus.',
  WRONG_STATE: 'Belum bisa dilakukan sekarang.',
  SESSION_INVALID: 'Sesi lama sudah berakhir.',
  SESSION_REPLACED: 'Sesi ini dibuka di tab atau perangkat lain.',
  KICKED: 'Kamu dikeluarkan oleh host.',
  RATE_LIMITED: 'Terlalu sering. Tunggu sebentar.',
  SERVER_BUSY: 'Server sedang penuh.',
  VERSION: 'Versi game dan server berbeda. Muat ulang halaman.'
};

export function normalizeName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFKC').replace(/[\p{C}<>&"'`]/gu, '').replace(/\s+/g, ' ').trim();
  const length = [...name].length;
  return length >= LIMITS.nameMin && length <= LIMITS.nameMax ? name : null;
}

// Menerima "rd 4821", "RD4821", atau "4821".
export function normalizeCode(raw) {
  if (typeof raw !== 'string') return null;
  let code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^\d{4}$/.test(code)) code = `RD${code}`;
  return ROOM_CODE.test(code) ? code : null;
}
