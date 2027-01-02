# Uji Extreme Pursuit online dengan DUA sesi browser terpisah terhadap server sungguhan.
# Pakai: npm run build && python3 tests/pursuit_e2e.py [folder-screenshot]
#   (server uji dijalankan sendiri oleh skrip ini dan menyajikan dist/)
import asyncio
import subprocess
import sys
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 3102
URL = f'http://localhost:{PORT}/'
SHOTS = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='rd3d-px-'))
SHOTS.mkdir(parents=True, exist_ok=True)
RESULTS = []
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
# Tanpa GPU, menggambar dua dunia besar sekaligus terlalu lambat: dimatikan kecuali untuk screenshot.
NO_RENDER = "() => { window.__rd3d.renderer.render = () => {}; }"
RENDER = "() => { delete window.__rd3d.renderer.render; window.__rd3d.dirty = true; }"
# Selama langkah yang bukan soal tertangkap/hancur, pengejar tidak boleh mengakhiri ronde uji.
TOUGH = "() => { const s = window.__rd3d.pursuit.session; s.updateBust = () => {}; s.damage.damage = () => 0; }"


def check(name, ok, detail=''):
    RESULTS.append(bool(ok))
    print(f"{'LULUS' if ok else 'GAGAL'}  {name}" + (f'  [{detail}]' if detail else ''), flush=True)


class Player:
    def __init__(self, label, browser):
        self.label = label
        self.browser = browser
        self.errors = []

    async def open(self):
        self.context = await self.browser.new_context(viewport={'width': 800, 'height': 370}, has_touch=True, is_mobile=True)
        self.page = await self.context.new_page()
        self.page.on('console', lambda m: m.type == 'error' and self.errors.append(m.text))
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.cdp = await self.context.new_cdp_session(self.page)
        await self.page.goto(URL + '#debug')
        await self.ready()

    async def ready(self):
        await self.page.wait_for_function('window.__rd3d !== undefined', timeout=60000)
        await self.page.evaluate("() => { window.__rd3d.changeSetting('quality', 'low'); }")

    async def tap(self, selector):
        await self.page.tap(selector, timeout=20000)
        await self.page.wait_for_timeout(250)

    async def js(self, expression, arg=None):
        return await self.page.evaluate(expression, arg)

    async def until(self, expression, timeout=60000):
        try:
            await self.page.wait_for_function(f'(() => {{ const g = window.__rd3d; return {expression}; }})()', timeout=timeout)
            return True
        except Exception:
            return False

    async def shot(self, name):
        await self.js(RENDER)
        await self.page.wait_for_timeout(2500)
        await self.page.screenshot(path=str(SHOTS / f'{self.label}-{name}.png'), timeout=90000)
        await self.js(NO_RENDER)

    async def text(self, selector):
        return await self.page.locator(selector).inner_text()

    async def hold_gas(self, seconds):
        box = await self.page.locator("[data-control='gas']").bounding_box()
        point = {'x': box['x'] + box['width'] / 2, 'y': box['y'] + box['height'] / 2, 'id': 1}
        await self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [point]})
        await self.page.wait_for_timeout(int(seconds * 1000))
        await self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

    # Baris papan skor pertandingan milik server: id -> [skor, tingkat, status]
    async def rows(self):
        return await self.js("() => Object.fromEntries([...window.__rd3d.pursuit.online.rows].map(([id, r]) => [window.__rd3d.pursuit.online.names.get(id), [r.score, r.level, r.status]]))")


async def start_round(a, b):
    await b.tap(".screen-lobby [data-action='ready']")
    await a.until("g.mp.room.players[1].ready === true")
    await a.tap(".screen-lobby [data-action='start']")
    ok = (await a.until("g.mp.stage === 'race' && g.state.current === 'playing' && !!g.pursuit.online", 240000)
          and await b.until("g.mp.stage === 'race' && g.state.current === 'playing' && !!g.pursuit.online", 240000))
    for p in (a, b):
        await p.js(NO_RENDER)
        await p.js(TOUGH)
    return ok


async def main():
    server = subprocess.Popen(['node', str(ROOT / 'tests' / 'pursuit_e2e_server.mjs'), str(PORT)],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, cwd=ROOT)
    try:
        assert server.stdout.readline().startswith('siap'), 'server uji gagal dijalankan'
        await run(server)
    finally:
        server.terminate()
        server.wait(timeout=10)
    print(f'\n{sum(RESULTS)}/{len(RESULTS)} pemeriksaan lulus. Screenshot: {SHOTS}')
    sys.exit(0 if all(RESULTS) else 1)


async def run(server):
    async with async_playwright() as pw:
        browsers = [await pw.chromium.launch(args=ARGS), await pw.chromium.launch(args=ARGS)]
        a, b = Player('A', browsers[0]), Player('B', browsers[1])
        await a.open()
        await b.open()

        # --- Room -------------------------------------------------------------
        await a.tap(".screen-menu [data-action='multiplayer']")
        await a.until("g.mp.net.status === 'ONLINE'", 20000)
        await a.page.fill('.screen-mp [data-name]', 'Andi')
        await a.tap(".screen-mp [data-group='mode'] [data-value='pursuit']")
        check('Pilihan mode EXTREME PURSUIT menampilkan METROPOLIS dan menyembunyikan peta lain',
              await a.page.locator('.screen-mp .mp-fixed-map').is_visible()
              and await a.page.locator(".screen-mp [data-group='mapId']").is_hidden())
        await a.page.screenshot(path=str(SHOTS / 'A-01-buat-room.png'))
        await a.tap(".screen-mp [data-action='create']")
        check('Room pengejaran dibuat', await a.until("g.mp.stage === 'lobby' && g.mp.room.mode === 'pursuit'", 20000))
        code = (await a.text('.screen-lobby [data-code]')).strip()
        await b.tap(".screen-menu [data-action='multiplayer']")
        await b.until("g.mp.net.status === 'ONLINE'", 20000)
        await b.page.fill('.screen-mp [data-name]', 'Budi')
        await b.tap(".screen-mp [data-value='join']")
        await b.page.fill('.screen-mp [data-code]', code)
        await b.tap(".screen-mp [data-action='join']")
        await a.until("g.mp.room.players.length === 2")
        await b.until("g.mp.stage === 'lobby'")
        check('Lobby menampilkan METROPOLIS tanpa tombol ganti peta',
              (await b.text('.screen-lobby [data-map]')).strip() == 'METROPOLIS'
              and await b.page.locator(".screen-lobby [data-action='map']").is_hidden())
        await a.page.screenshot(path=str(SHOTS / 'A-02-lobby.png'))

        # --- Ronde 1 -----------------------------------------------------------
        check('Kedua pemain masuk ronde pengejaran online di METROPOLIS', await start_round(a, b))
        check('Ronde memakai aturan server (remote)',
              await a.js("() => window.__rd3d.pursuit.session.remote && window.__rd3d.mapId === 'mega'"))
        check('Papan skor langsung berisi 2 pemain',
              await a.until("document.querySelectorAll('.px-live li').length === 2", 30000)
              and await b.until("document.querySelectorAll('.px-live li').length === 2", 30000))
        check('Skor bertahan dari server naik di kedua HP',
              await a.until("[...g.pursuit.online.rows.values()].every(r => r.score >= 20)", 30000)
              and await a.until("Number(document.querySelector('.px-score').textContent.replace(/\\D/g, '')) >= 20", 10000))

        remote = "() => { const r = [...window.__rd3d.mp.remotes.values()][0]; return [r.physics.x, r.physics.z]; }"
        before = await a.js(remote)
        await b.hold_gas(3)
        await a.page.wait_for_timeout(1500)
        after = await a.js(remote)
        moved = ((after[0] - before[0]) ** 2 + (after[1] - before[1]) ** 2) ** 0.5
        check('Gerak mobil teman terlihat', moved > 4, f'{moved:.1f} m')

        base = (await a.rows())['Budi'][0] - (await a.rows())['Andi'][0]
        await b.js("() => { window.__rd3d.pursuit.session.score.nearMiss(150, 'NEAR MISS'); }")
        gained = await a.until(
            f"(() => {{ const o = g.pursuit.online, s = new Map([...o.rows].map(([id, r]) => [o.names.get(id), r.score])); return s.get('Budi') - s.get('Andi') >= {base} + 100; }})()", 15000)
        check('Aksi berpoin pemain dihitung server dan terlihat oleh teman', gained)

        check('Pengejar milik teman terlihat (tanpa tabrakan)',
              await a.until("g.pursuit.view.remote.size >= 1 && [...g.pursuit.view.remote.values()][0].length >= 1", 90000))

        # Item dari server: B mendatangi, hanya B yang mendapatkannya.
        await b.until('g.pursuit.session.powerups.drops.length >= 1', 60000)
        drop = await b.js("() => { const d = window.__rd3d.pursuit.session.powerups.drops[0]; return { id: d.id, type: d.type, x: d.x, z: d.z }; }")
        check('Item yang sama dijatuhkan di kedua HP',
              await a.until(f"g.pursuit.session.powerups.drops.some(d => d.id === {drop['id']} && d.type === '{drop['type']}')", 10000), drop['type'])
        await b.page.wait_for_timeout(3000)
        await b.js("d => { const g = window.__rd3d; g.car.place(d.x, d.z, g.car.physics.yaw, g.map.collision); g.cameras.snap(g.car); }", drop)
        got = await b.until("g.pursuit.session.powerups.collected >= 1", 90000)
        check('Item diambil lewat server', got, drop['type'])
        check('Item hilang di HP teman dan tidak ikut didapat',
              await a.until(f"!g.pursuit.session.powerups.drops.some(d => d.id === {drop['id']})", 10000)
              and await a.js('() => window.__rd3d.pursuit.session.powerups.collected') == 0)

        server.stdin.write('level\n')
        server.stdin.flush()
        check('Kenaikan tingkat ancaman dari server diterapkan di kedua HP',
              await a.until('g.pursuit.session.threat.level === 2 && g.pursuit.session.director.level.level === 2', 15000)
              and await b.until('g.pursuit.session.threat.level === 2 && g.pursuit.session.director.level.level === 2', 15000))
        await a.shot('03-hud')
        await b.shot('03-hud')

        # Mobil B hancur: hasil resmi, menunggu pemain lain.
        await b.js("() => { window.__rd3d.pursuit.session.damage.durability = 0; }")
        check('Yang hancur melihat layar hasil sambil menunggu',
              await b.until("!!document.querySelector('.px-result.active') && document.querySelector('.px-wait').textContent.startsWith('MENUNGGU')", 60000))
        check('Hasil dikonfirmasi server', await b.js('() => !!window.__rd3d.pursuit.online.result'))
        check('Tombol KEMBALI KE LOBBY belum muncul saat teman masih bermain',
              await b.page.locator(".px-result [data-action='again']").is_hidden())
        check('Teman diberi tahu dan papan skor menandai yang gugur',
              await a.until("document.querySelector('.feed').textContent.includes('Budi: MOBIL HANCUR')", 10000)
              and await a.until("[...document.querySelectorAll('.px-live li.out')].length === 1", 10000))
        await b.shot('04-menunggu')

        await a.tap(".hud-button[data-action='pause']")
        await a.tap(".screen-pause [data-action='surrender']")
        check('Keduanya mendapat hasil pertandingan',
              await a.until("!!document.querySelector('.px-result.active') && document.querySelector('.px-wait').textContent === 'HASIL PERTANDINGAN'", 60000)
              and await b.until("document.querySelector('.px-wait').textContent === 'HASIL PERTANDINGAN'", 30000))
        rank = "() => [...document.querySelectorAll('.px-match-board li')].map(li => [...li.children].map(c => c.textContent).join('|'))"
        ranking_a, ranking_b = await a.js(rank), await b.js(rank)
        check('Peringkat sama di kedua HP', ranking_a == ranking_b and len(ranking_a) == 2, str(ranking_a))
        check('Tombol KEMBALI KE LOBBY muncul setelah selesai',
              await a.page.locator(".px-result [data-action='again']").is_visible()
              and await b.page.locator(".px-result [data-action='again']").is_visible())
        await a.shot('05-hasil')
        await a.tap(".px-result [data-action='board']")
        check('VIEW LEADERBOARD menampilkan papan skor server',
              await a.until("document.querySelector('.px-board-title').textContent === 'PAPAN SKOR ONLINE' && document.querySelectorAll('.px-board.named li').length === 2", 15000))
        await a.page.screenshot(path=str(SHOTS / 'A-06-leaderboard.png'), timeout=90000)
        await a.js(RENDER)
        await b.js(RENDER)
        await a.tap(".px-result [data-action='again']")
        await b.tap(".px-result [data-action='again']")
        check('Keduanya kembali ke lobby yang sama',
              await a.until("g.mp.stage === 'lobby' && g.mp.room.status === 'lobby' && g.mp.room.players.length === 2")
              and await b.until(f"g.mp.stage === 'lobby' && g.mp.room.code === '{code}'"))

        # --- Ronde 2: keadaan baru, muat ulang, host menghentikan ronde -------------
        check('Ronde kedua dimulai', await start_round(a, b))
        check('Ronde kedua mulai dari nol',
              await a.js('() => { const s = window.__rd3d.pursuit.session; return s.threat.level === 1 && s.powerups.collected === 0 && s.time < 60; }')
              and await a.until("[...g.pursuit.online.rows.values()].every(r => r.status === 'alive' && r.score < 500)", 10000))
        server.stdin.write('level\n')
        server.stdin.flush()
        await b.until('g.pursuit.session.threat.level === 2', 15000)
        await b.until("[...g.pursuit.online.rows.values()].every(r => r.score >= 60)", 30000)
        score = (await b.rows())['Budi'][0]

        # Koneksi putus sebentar di tengah ronde: tersambung lagi tanpa memuat ulang.
        await b.js('window.__rd3d.mp.net.socket.io.engine.close()')
        dropped = await b.until("g.mp.net.status !== 'ONLINE'", 5000)
        back = await b.until("g.mp.net.status === 'ONLINE' && g.mp.stage === 'race' && g.pursuit.session.over === null", 30000)
        mine = f"[...g.pursuit.online.rows].find(([id]) => id === g.mp.you.id)[1]"
        check('Koneksi putus di tengah ronde: tersambung lagi dan skor berlanjut',
              dropped and back and await b.until(f"{mine}.score >= {score + 30} && {mine}.status === 'alive'", 30000))
        score = (await b.rows())['Budi'][0]
        await b.page.reload()
        await b.ready()
        check('Muat ulang halaman: kembali ke ronde yang sama',
              await b.until("g.mp.stage === 'race' && !!g.pursuit.online && g.state.current === 'playing'", 240000))
        await b.js(NO_RENDER)
        await b.js(TOUGH)
        check('Skor dan tingkat ancaman dipulihkan dari server',
              await b.until(f"g.pursuit.session.threat.level === 2 && [...g.pursuit.online.rows].find(([id]) => id === g.mp.you.id)[1].score >= {score}", 20000),
              f'sebelum {score}')
        check('Tidak ada pemain ganda', await a.until('g.mp.room.players.length === 2 && g.mp.remotes.size === 1', 30000))

        await a.tap(".hud-button[data-action='pause']")
        await a.tap(".screen-pause [data-action='lobby']")
        check('SEMUA KE LOBBY mengakhiri ronde dengan hasil untuk semua',
              await a.until("document.querySelector('.px-wait').textContent === 'HASIL PERTANDINGAN' && !!document.querySelector('.px-result.active')", 60000)
              and await b.until("!!document.querySelector('.px-result.active') && document.querySelector('.px-wait').textContent === 'HASIL PERTANDINGAN'", 60000)
              and (await b.text('.px-result .px-cause')).startswith('DIHENTIKAN HOST'))
        await a.js(RENDER)
        await b.js(RENDER)
        await b.tap(".px-result [data-action='menu']")
        check('KELUAR DARI ROOM dari layar hasil', await b.until("g.mp.stage === 'menu' && !g.mp.room && !g.pursuit.active", 30000))
        check('Host tinggal sendirian', await a.until('g.mp.room.players.length === 1', 20000))

        errors = [f'{p.label}: {e}' for p in (a, b) for e in p.errors]
        check('Tidak ada error di console browser', not errors, '; '.join(errors[:5]))
        for browser in browsers:
            await browser.close()


asyncio.run(main())
