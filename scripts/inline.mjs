// Menggabungkan hasil build "single" menjadi satu berkas release/real-drive-3d.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist-single';
let html = readFileSync(join(dir, 'index.html'), 'utf8');

html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/g, (_, file) =>
  `<style>${readFileSync(join(dir, file), 'utf8')}</style>`
);
const scripts = [];
html = html.replace(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/g, (_, file) => {
  scripts.push(readFileSync(join(dir, file), 'utf8').replace(/<\/script/gi, '<\\/script'));
  return '';
});
if (!scripts.length) throw new Error('Script hasil build tidak ditemukan.');
// Skrip diletakkan di akhir body supaya DOM sudah siap.
html = html.replace('</body>', () => `${scripts.map((s) => `<script type="module">${s}</script>`).join('')}</body>`);

mkdirSync('release', { recursive: true });
writeFileSync('release/real-drive-3d.html', html);
console.log(`release/real-drive-3d.html ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
