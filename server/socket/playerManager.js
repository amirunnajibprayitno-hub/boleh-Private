// Identitas pemain: id publik + token rahasia untuk reconnect.
import { randomBytes, timingSafeEqual } from 'node:crypto';

export function createPlayer(profile, socketId) {
  return {
    id: `p_${randomBytes(6).toString('hex')}`,
    token: randomBytes(24).toString('base64url'),
    name: profile.name,
    carId: profile.carId,
    color: profile.color,
    ready: false,
    connected: true,
    socketId,
    disconnectedAt: null,
    race: null // diisi saat sesi permainan dimulai
  };
}

export function verifyToken(player, token) {
  if (typeof token !== 'string' || token.length !== player.token.length) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(player.token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Data yang boleh dilihat pemain lain (tanpa token dan id socket).
export const publicPlayer = (p) => ({
  id: p.id, name: p.name, carId: p.carId, color: p.color, ready: p.ready, connected: p.connected,
  inSession: !!p.race
});

export function uniqueName(name, players) {
  const taken = new Set([...players].map((p) => p.name.toLowerCase()));
  let result = name;
  for (let n = 2; taken.has(result.toLowerCase()); n++) result = `${[...name].slice(0, 13).join('')} ${n}`;
  return result;
}
