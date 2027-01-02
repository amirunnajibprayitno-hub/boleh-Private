// Server khusus uji browser Extreme Pursuit online: item cepat jatuh, aturan diam dilonggarkan,
// dan perintah "level" lewat stdin untuk menaikkan tingkat ancaman.
import { createGameServer } from '../server/index.js';

const server = createGameServer({ pursuitRules: { firstDrop: 3, idle: 600 } });
const port = await server.listen(Number(process.argv[2]) || 3102);
console.log(`siap ${port}`);

process.stdin.on('data', (chunk) => {
  const command = String(chunk).trim();
  if (command !== 'level') return;
  for (const room of server.rooms.rooms.values()) {
    const match = room.session?.match;
    if (!match) continue;
    for (const player of match.alive()) {
      const level = player.threat.force(player.threat.level + 1);
      match.push('level', { level: level.level }, player.id);
    }
  }
});
process.stdin.on('end', () => process.exit(0));
