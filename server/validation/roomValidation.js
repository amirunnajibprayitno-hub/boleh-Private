// Validasi payload untuk semua event lobby. Data dari klien tidak pernah dipercaya.
import { LIMITS, MULTI_MODES, CAR_COLORS, normalizeName, normalizeCode } from '../../shared/protocol.js';
import { MAP_IDS } from '../../shared/maps.js';
import { CARS } from '../../src/vehicle/CarCatalog.js';

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isCarId = (id) => CARS.some((car) => car.id === id);
export const isColor = (color) => CAR_COLORS.includes(color);
export const isMapId = (id) => MAP_IDS.includes(id);
export const isMode = (mode) => typeof mode === 'string' && Object.hasOwn(MULTI_MODES, mode);
export const isMaxPlayers = (n) => Number.isInteger(n) && n >= LIMITS.minPlayers && n <= LIMITS.maxPlayers;

// Profil pemain saat membuat atau bergabung ke room.
export function parseProfile(data) {
  if (!isObject(data)) return { error: 'INVALID_DATA' };
  const name = normalizeName(data.name);
  if (!name) return { error: 'INVALID_NAME' };
  const car = CARS.find((c) => c.id === data.carId) ?? CARS[0];
  return { name, carId: car.id, color: isColor(data.color) ? data.color : car.color };
}

export function parseCreate(data) {
  const profile = parseProfile(data);
  if (profile.error) return profile;
  return {
    ...profile,
    mapId: isMapId(data.mapId) ? data.mapId : 'mountain',
    mode: isMode(data.mode) ? data.mode : 'race',
    maxPlayers: isMaxPlayers(data.maxPlayers) ? data.maxPlayers : LIMITS.maxPlayers
  };
}

export function parseJoin(data) {
  const profile = parseProfile(data);
  if (profile.error) return profile;
  const code = normalizeCode(data.code);
  if (!code) return { error: 'ROOM_NOT_FOUND' };
  return { ...profile, code };
}
