# REAL DRIVE 3D

**Ultimate Urban Racing Experience** — game balap dan jelajah 3D untuk browser Android
(Three.js + Vite), dengan multiplayer online lewat server Node.js + Socket.IO milik sendiri.

- Peta **City Racing**, **Mountain Lake** (lingkar danau pegunungan 2,5 km), dan
  **METROPOLIS** (dunia terbuka 8 × 8 km).
- Mode **Free Drive**, **Time Trial**, **Race** lawan AI, **Extreme Pursuit** (kejar-kejaran),
  dan **Multiplayer** (Race / Free Ride / Extreme Pursuit, maks. 8 pemain).

> Multiplayer lewat internet baru bisa dipakai setelah servernya dipasang di hosting
> (lihat [Memasang di internet](#memasang-di-internet)). Tanpa itu, multiplayer hanya
> berjalan di jaringan Wi-Fi yang sama.

## Menjalankan di komputer

Butuh Node.js 20.19+ atau 22.12+.

```bash
npm install
npm run build
npm start          # game dan server multiplayer: http://localhost:3001
```

**Main bersama di Wi-Fi yang sama:** jalankan perintah di atas pada satu komputer, lalu
semua HP membuka `http://IP-KOMPUTER:3001` (cari IP dengan `ipconfig` di Windows atau
`ip addr` / `ifconfig` di Linux/macOS; izinkan port 3001 di firewall). Jangan memakai
`localhost` di HP — itu berarti HP itu sendiri.

**Mode pengembangan:** `npm run server` di satu terminal dan `npm run dev` di terminal
lain, lalu buka alamat *Network* (port 5173). Game otomatis mencari server di port 3001.

Perintah lain: `npm run preview` (coba hasil build tanpa server) dan `npm run build:single`
(satu berkas `release/real-drive-3d.html` untuk main sendiri; multiplayer tidak bisa
dipakai dari berkas yang dibuka langsung).

## Cara bermain

| Sentuh | Keyboard | Fungsi |
|---|---|---|
| GAS | W / ↑ | Maju |
| REM | S / ↓ / Spasi | Rem; tahan saat berhenti untuk mundur |
| KIRI, KANAN | A D / ← → | Belok |
| REM + belok | | Drift ringan pada kecepatan tinggi |
| JEDA | P / Esc | Menu jeda (saat online, balapan tetap berjalan) |
| KAMERA | C | Dekat → Jauh → Sinematik |
| RESET | R | Kembalikan mobil ke jalan terdekat |
| LAMPU | L | Lampu depan |

- **PILIH MAP:** City Racing atau Mountain Lake. Rekor disimpan terpisah per peta.
- **PILIH MODE:** Free Drive, Time Trial (11 checkpoint), atau Race (1 putaran, 3 lawan AI).
- **Mountain Lake:** Lake View Road, Forest Pass, Alpine Hairpin, Summit Viewpoint,
  Mountain Tunnel, Sky Bridge, Waterfall Road, dan Lakeside Parking.
- **Koin:** Race 300 / 180 / 120 / 60 menurut posisi; Time Trial 100, ditambah 50 bila rekor
  baru. Race multiplayer memberi 300 / 180 / 120 / 60 (posisi 5 ke bawah 40) kepada yang
  finish, bila sedikitnya dua pemain ikut start. Koin belum bisa dibelanjakan.

## Extreme Pursuit

Bertahan selama mungkin dikejar di METROPOLIS. Bisa sendiri (tombol di menu utama) atau
online sampai 8 pemain (room dengan mode Extreme Pursuit).

- **Delapan distrik:** Downtown, Perumahan, Kawasan Industri, Taman Hijau, Pelabuhan,
  Persawahan, Pinggiran Kota, Pedesaan. Peta METROPOLIS juga bisa dijelajahi di Free Drive.
- **Tingkat ancaman:** L1 POLICE → L2 FBI → L3 MILITARY → L4 ALIEN. Naik dari waktu bertahan,
  skor, lolos, dan near miss (tiap tingkat punya waktu minimum).
- **Skor:** bertahan 10 per detik, drift (tidak dihitung bila hanya berputar di tempat), near
  miss, lompatan, lolos, dan kecepatan tinggi. Combo x1–x5 putus bila lama tanpa aksi atau
  menabrak keras.
- **10 item dari langit:** Double Points, Double Speed, Freeze, Shield, Repair, Nitro, Magnet,
  Ghost, Slow Motion, Escape Radar. Item sejenis tidak menumpuk.
- **Selesai** bila mobil hancur, tertangkap, atau menyerah. Online: batas 10 menit, dan hampir
  diam 30 detik (termasuk pindah aplikasi) dianggap tertangkap.

Semua angka bisa diatur di `src/pursuit/config.js`.

**Online:** server memegang skor, tingkat ancaman, penjatuhan dan pengambilan item (hanya satu
pemain yang mendapat), status pemain, peringkat pertandingan, dan papan skor. Fisika mobil,
pengejar, lalu lintas, dan kerusakan disimulasikan di HP masing-masing: pengejar teman terlihat
tetapi tidak bisa menabrakmu, dan lalu lintas berbeda di tiap HP.

## Multiplayer

1. Semua pemain membuka game dari alamat server yang sama, lalu memilih **MULTIPLAYER**.
2. Tuan rumah: isi nama → **CREATE ROOM** → pilih peta, mode, jumlah pemain → **BUAT ROOM**.
3. Bagikan kode (mis. `RD7284`) dengan **SALIN KODE** atau **BAGIKAN**.
4. Teman: isi nama → **JOIN ROOM** → masukkan kode → **GABUNG**.
5. Pilih mobil dan warna, tekan **READY**. Setelah semua siap, host menekan **START GAME**
   (mode Race butuh minimal dua pemain). Extreme Pursuit selalu di METROPOLIS.

- Koneksi yang putus dipertahankan 30 detik. Muat ulang halaman di HP yang sama memulihkan
  sesi. Bila host keluar, host pindah ke pemain lain.
- Kolom **SERVER** boleh dibiarkan (server = alamat game). Isi hanya bila server multiplayer
  berada di alamat lain.

## Memasang di internet

Butuh hosting yang menjalankan Node.js dan mendukung WebSocket (Render, Railway, Fly.io,
atau VPS). Unggah **seluruh repo**, bukan hanya folder `server/`, karena server memakai
kode di `shared/` dan `src/vehicle/`.

### Cara A — satu layanan untuk game dan server (disarankan)

| Pengaturan | Nilai |
|---|---|
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Variabel lingkungan | `NODE_ENV=production` |
| Health check | `/health` |

Hosting tersebut memberi alamat HTTPS, sehingga koneksi otomatis memakai WSS. Bagikan
alamat itu ke teman; tidak ada pengaturan server di game.

**Render:** berkas `render.yaml` sudah disiapkan (belum pernah diuji di Render). Unggah
repo ke GitHub, lalu di Render pilih *New → Blueprint*. Pada paket gratis Render, layanan
tidur setelah 15 menit tanpa permintaan atau pesan WebSocket, butuh sekitar satu menit
untuk bangun, dan room hilang saat server mati. Periksa ketentuan terbaru di
<https://render.com/docs/free>.

**VPS:** jalankan `npm start` (misalnya dengan systemd atau pm2) di belakang Caddy, yang
mengurus HTTPS dan WebSocket:

```
game.domain-kamu.com {
    reverse_proxy localhost:3001
}
```

### Cara B — situs statis dan server terpisah

1. Server: pasang seperti di atas, tambahkan `CLIENT_ORIGIN=https://alamat-game-kamu`
   (beberapa asal dipisah koma).
2. Game: `VITE_SERVER_URL=https://alamat-server-kamu npm run build`, lalu unggah `dist/`
   ke hosting statis (Netlify, GitHub Pages, dan sejenisnya).

Halaman HTTPS hanya bisa tersambung ke server HTTPS/WSS.

### Variabel lingkungan

| Variabel | Dipakai | Default | Arti |
|---|---|---|---|
| `PORT` | server | `3001` | Port HTTP/WebSocket |
| `CLIENT_ORIGIN` | server | kosong | Asal halaman game yang diizinkan; `*` = semua |
| `NODE_ENV` | server | kosong | `production`: tanpa `CLIENT_ORIGIN` hanya asal yang sama |
| `VITE_SERVER_URL` | saat build | kosong | Alamat server yang ditanam ke dalam game |
| `LEADERBOARD_FILE` | server | `server/data/leaderboard.json` | Berkas papan skor Extreme Pursuit |

Di hosting berdisk sementara (termasuk paket gratis Render) papan skor hilang saat server
dimulai ulang, di-deploy ulang, atau tertidur. Butuh disk permanen bila ingin disimpan.

Tidak ada kata sandi atau kunci rahasia di kode maupun pengaturan.

## Yang diperiksa server

- Nama, kode room, mobil, warna, peta, mode, dan hak host.
- Kecepatan, jarak tempuh, batas peta, keluar jalan (Mountain Lake), dan posisi grid saat
  hitung mundur; gerakan yang tidak masuk akal dikoreksi.
- Checkpoint, urutan finish, waktu, dan hadiah dihitung server; pesan "menang" buatan klien
  tidak dipercaya.
- Batas laju pesan, ukuran paket 4 KB, pembatasan tebakan kode, dan token sesi untuk
  menyambung kembali.
- Extreme Pursuit: poin tiap aksi dihitung ulang dan dibatasi laju serta kewajarannya; item
  hanya bisa diambil dari jarak dekat; papan skor hanya diisi dari hitungan server.
- Yang disimpan ke disk hanya papan skor: nama pemain, skor, lama bertahan, tingkat, tanggal.

Ini pemeriksaan kewajaran, **bukan anti-cheat sempurna**: klien yang dimodifikasi masih bisa
mengemudi sempurna dalam batas kecepatan mobil. Di Extreme Pursuit, "hancur" dan
"tertangkap pengejar" dilaporkan oleh HP pemain. Koin disimpan di perangkat pemain.

## Struktur

```
src/
  game/          alur permainan, status, game loop (fisika 120 Hz)
  core/          renderer, scene, aset, audio, penyimpanan
  vehicle/       katalog, model, fisika, kontrol, tabrakan antarmobil
  world/         kota, Mountain Lake (lintasan, medan, air, dekorasi), lingkungan, collision
  camera/  controls/  racing/  ui/  styles/
  pursuit/       Extreme Pursuit: skor, ancaman, pengejar, item, lalu lintas, HUD
  net/           koneksi Socket.IO dan interpolasi posisi
  multiplayer/   room, lobby, mobil pemain lain
server/          Socket.IO: room, pemain, balapan, pengejaran, validasi, papan skor
shared/          aturan yang dipakai klien dan server (lintasan, checkpoint, protokol)
tests/           uji Node dan uji browser Playwright
```

Tekstur digambar dengan Canvas dan suara (mesin, ban, rem, angin, burung, air, air terjun)
disintesis dengan Web Audio. **Suara alam** bisa dimatikan di Pengaturan.

## Grafis

| | LOW | MEDIUM (awal) | HIGH |
|---|---|---|---|
| Resolusi (maks. pixel ratio) | 0,75 | 1,35 | 2 |
| Jarak pandang | 210 m | 340 m | 560 m |
| Bayangan | mati (bayangan kontak saja) | 1024 | 2048 |
| Detail dekorasi & cakrawala | mati | nyala | nyala |

Jika HP terasa berat, pilih LOW. Antialias baru berubah setelah halaman dimuat ulang.

## Pengujian

```bash
npm test                       # 53 uji: fisika, checkpoint, AI, peta, pengejaran, server
npm run build && npm start &   # untuk tiga uji browser pertama di bawah
pip install playwright && playwright install chromium
python tests/e2e.py http://localhost:3001/               # fitur lama, sentuh, multitouch
python tests/e2e_mountain.py http://localhost:3001/      # Mountain Lake
python tests/multiplayer_e2e.py http://localhost:3001    # dua pemain di dua browser
python tests/pursuit_e2e.py                              # Extreme Pursuit online, dua browser
```

Uji otomatis berjalan di Chromium desktop yang meniru HP, dengan grafis perangkat lunak.
**Belum diuji di HP Android asli**, jadi FPS dan rasa kontrol belum diukur. Daftar periksa:

- [ ] Nyalakan "Tampilkan FPS", mainkan Race di Mountain Lake dengan grafis MEDIUM.
- [ ] Tahan GAS + KIRI/KANAN, lepas satu per satu; tidak ada tombol yang tersangkut.
- [ ] Putar layar potret ↔ lanskap; pindah aplikasi lalu kembali.
- [ ] Cek suara mesin, rem, tabrakan, suara alam, dan musik menu.
- [ ] Dua HP: CREATE ROOM dan JOIN ROOM, balapan sampai finish.
- [ ] Matikan Wi-Fi salah satu HP beberapa detik, lalu nyalakan lagi.
- [ ] Extreme Pursuit sampai L4 ALIEN: cek FPS, panas HP, dan ukuran tombol serta HUD.

## Batasan yang diketahui

- Model bergaya low-poly prosedural; fisika arcade (mobil tidak bisa terbalik).
- AI balap mengikuti lintasan dan tidak menghindari mobil lain secara aktif.
- Extreme Pursuit memakai model prosedural (kendaraan, piring terbang, item) dan suara sintesis.
  Level tinggi dengan banyak pemain berdekatan belum diukur FPS-nya.
- Room disimpan di memori satu proses server: hilang bila server dimulai ulang.
- Tidak ada akun maupun daftar teman; bermain bersama lewat kode room.
- Layar penuh dan kunci orientasi bergantung pada izin browser.

## Lisensi pihak ketiga

Three.js (MIT), Socket.IO (MIT), Barlow Condensed (SIL OFL 1.1, lewat
`@fontsource/barlow-condensed`).
