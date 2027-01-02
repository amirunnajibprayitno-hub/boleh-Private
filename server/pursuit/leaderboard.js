// Leaderboard online: hanya diisi dari hasil pertandingan yang dihitung server.
// Disimpan sebagai berkas JSON; di hosting gratis berdisk sementara datanya bisa hilang saat restart.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const LIMIT = 20;

export class Leaderboard {
  constructor(file = null) {
    this.file = file; // null = hanya di memori
    this.entries = [];
    this.writing = Promise.resolve();
    this.ready = this.load();
  }

  async load() {
    if (!this.file) return;
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8'));
      if (Array.isArray(data)) {
        this.entries = data
          .filter((e) => e && typeof e.name === 'string' && Number.isFinite(e.score))
          .slice(0, LIMIT);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Leaderboard lama tidak bisa dibaca, mulai kosong:', error.message);
    }
  }

  // Mengembalikan peringkat entri baru (mulai 1), atau null bila di luar daftar.
  add({ name, score, time, level }) {
    if (!(score > 0)) return null;
    const entry = { name, score, time: Math.floor(time), level, date: new Date().toISOString().slice(0, 10) };
    this.entries.push(entry);
    this.entries.sort((a, b) => b.score - a.score || b.time - a.time);
    this.entries.length = Math.min(this.entries.length, LIMIT);
    const place = this.entries.indexOf(entry);
    if (place < 0) return null;
    this.save();
    return place + 1;
  }

  top(count = 10) {
    return this.entries.slice(0, count);
  }

  // Tulis ke berkas sementara lalu ganti nama agar tidak rusak bila server mati di tengah jalan.
  save() {
    if (!this.file) return;
    this.writing = this.writing.then(async () => {
      try {
        await mkdir(dirname(this.file), { recursive: true });
        await writeFile(`${this.file}.tmp`, JSON.stringify(this.entries));
        await rename(`${this.file}.tmp`, this.file);
      } catch (error) {
        console.error('Leaderboard tidak bisa disimpan:', error.message);
      }
    });
  }
}
