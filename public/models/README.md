# Model GLB (opsional)

Game berjalan penuh tanpa berkas apa pun di folder ini: kelima mobil dibuat prosedural
oleh `src/vehicle/CarFactory.js`.

Untuk memakai model sendiri:

1. Salin berkas ke folder ini, misalnya `sport-red.glb`.
2. Di `src/vehicle/CarCatalog.js`, ubah `model: null` menjadi `model: 'models/sport-red.glb'`.
3. Model menghadap sumbu +Z (model yang memanjang di sumbu X diputar otomatis).
   Ukuran diskalakan otomatis ke panjang 4,6 m.
4. Agar roda berputar dan berbelok, beri nama node roda `wheel_fl`, `wheel_fr`,
   `wheel_rl`, `wheel_rr`, dengan titik pusat di tengah roda.

Bila berkas gagal dimuat, game otomatis memakai model prosedural.
Gunakan hanya model yang lisensinya mengizinkan. GLB berkompresi Draco/Meshopt
belum didukung. Versi satu berkas (`npm run build:single`) tidak menyertakan folder ini.
