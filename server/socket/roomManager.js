// Membuat, mencari, dan menghapus room serta mengatur host.
import { randomInt } from 'node:crypto';
import { createPlayer, publicPlayer, uniqueName } from './playerManager.js';

const MAX_ROOMS = 400;

export class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  get playerCount() {
    let total = 0;
    for (const room of this.rooms.values()) total += room.players.size;
    return total;
  }

  get(code) {
    return this.rooms.get(code);
  }

  newCode() {
    for (let i = 0; i < 100; i++) {
      const code = `RD${String(randomInt(10000)).padStart(4, '0')}`;
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }

  create(profile, socketId) {
    if (this.rooms.size >= MAX_ROOMS) return null;
    const code = this.newCode();
    if (!code) return null;
    const player = createPlayer(profile, socketId);
    const room = {
      code,
      hostId: player.id,
      mapId: profile.mapId,
      mode: profile.mode,
      maxPlayers: profile.maxPlayers,
      players: new Map([[player.id, player]]), // urutan sisip = urutan bergabung
      status: 'lobby', // lobby | loading | countdown | racing
      session: null
    };
    this.rooms.set(code, room);
    return { room, player };
  }

  addPlayer(room, profile, socketId) {
    const name = uniqueName(profile.name, room.players.values());
    const player = createPlayer({ ...profile, name }, socketId);
    room.players.set(player.id, player);
    return player;
  }

  removePlayer(room, playerId) {
    const player = room.players.get(playerId);
    if (!player) return null;
    room.players.delete(playerId);
    if (!room.players.size) this.rooms.delete(room.code);
    else if (room.hostId === playerId) this.migrateHost(room);
    return player;
  }

  // Host pindah ke pemain tersambung yang paling lama berada di room.
  migrateHost(room) {
    const next = [...room.players.values()].find((p) => p.connected) ?? room.players.values().next().value;
    if (next) room.hostId = next.id;
  }

  snapshot(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      mapId: room.mapId,
      mode: room.mode,
      maxPlayers: room.maxPlayers,
      status: room.status,
      players: [...room.players.values()].map(publicPlayer)
    };
  }
}
