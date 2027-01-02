# Uji multiplayer dengan DUA sesi browser terpisah terhadap server sungguhan.
# Pakai: python3 tests/multiplayer_e2e.py <url-server> [folder-screenshot]
#   (server menyajikan dist/, jadi jalankan `npm run build` lalu `npm start` dulu)
import asyncio
import sys
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright

URL = sys.argv[1].rstrip('/') + '/'
SHOTS = Path(sys.argv[2] if len(sys.argv) > 2 else tempfile.mkdtemp(prefix='rd3d-mp-'))
SHOTS.mkdir(parents=True, exist_ok=True)
RESULTS = []
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']

# Tanpa GPU, dua browser hanya sanggup beberapa FPS dan simulasinya melambat, jadi selama
# autopilot penggambaran dimatikan (tampilan diperiksa lewat screenshot di bagian lain).
NO_RENDER = "() => { window.__rd3d.renderer.render = () => {}; }"
RENDER = "() => { delete window.__rd3d.renderer.render; window.__rd3d.dirty = true; }"
AUTOPILOT = """([lane]) => { const g = window.__rd3d;
  const ai = new window.__AI(g.car.physics, g.rules.path, { skill: 0.92, lane });
  ai.recover = () => {};
  const original = Object.getPrototypeOf(g).fixedUpdate;
  g.fixedUpdate = (dt) => { if (!g.race.locked && g.race.player.finishTime === null) Object.assign(g.input.state, ai.update(dt)); original.call(g, dt); };
}"""
STOP_AUTOPILOT = "() => { const g = window.__rd3d; delete g.fixedUpdate; g.input.releaseAll(); }"
CAR = "() => { const p = window.__rd3d.car.physics; return [p.x, p.z, p.speedKmh]; }"
REMOTE = "() => [...window.__rd3d.mp.remotes.values()].map(r => [r.physics.x, r.physics.z, r.name, r.carId, r.color])"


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
        await self.load()

    async def load(self):
        await self.page.goto(URL + '#debug')
        await self.page.wait_for_function('window.__rd3d !== undefined', timeout=60000)
        await self.page.evaluate("() => { const g = window.__rd3d; g.changeSetting('quality', 'low'); }")

    async def tap(self, selector):
        await self.page.tap(selector, timeout=15000)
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
        await self.page.screenshot(path=str(SHOTS / f'{self.label}-{name}.png'))

    async def text(self, selector):
        return await self.page.locator(selector).inner_text()

    async def hold_gas(self, seconds):
        box = await self.page.locator("[data-control='gas']").bounding_box()
        point = {'x': box['x'] + box['width'] / 2, 'y': box['y'] + box['height'] / 2, 'id': 1}
        await self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [point]})
        await self.page.wait_for_timeout(int(seconds * 1000))
        await self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


async def main():
    async with async_playwright() as pw:
        # Dua proses browser agar keduanya sama-sama dianggap tab aktif.
        browsers = [await pw.chromium.launch(args=ARGS), await pw.chromium.launch(args=ARGS)]
        a, b = Player('A', browsers[0]), Player('B', browsers[1])
        await a.open()
        await b.open()

        # --- Buat room dan bergabung ---------------------------------------
        await a.tap(".screen-menu [data-action='multiplayer']")
        check('Menu MULTIPLAYER terbuka dan status ONLINE', await a.until("g.mp.net.status === 'ONLINE'", 20000))
        await a.page.fill('.screen-mp [data-name]', 'Andi')
        await a.shot('01-menu-multiplayer')
        await a.tap(".screen-mp [data-action='create']")
        check('CREATE ROOM membuka lobby', await a.until("g.mp.stage === 'lobby'", 20000))
        code = (await a.text('.screen-lobby [data-code]')).strip()
        check('Server memberi kode room', len(code) == 6 and code.startswith('RD') and code[2:].isdigit(), code)

        await b.tap(".screen-menu [data-action='multiplayer']")
        await b.until("g.mp.net.status === 'ONLINE'", 20000)
        await b.page.fill('.screen-mp [data-name]', 'Budi')
        await b.tap(".screen-mp [data-value='join']")
        wrong = 'RD0000' if code != 'RD0000' else 'RD0001'
        await b.page.fill('.screen-mp [data-code]', wrong)
        await b.tap(".screen-mp [data-action='join']")
        await b.page.wait_for_timeout(600)
        message = await b.text('.screen-mp .mp-error')
        check('Kode salah menampilkan ROOM NOT FOUND', 'ROOM NOT FOUND' in message, message)
        await b.shot('01-kode-salah')
        await b.page.fill('.screen-mp [data-code]', code[2:])
        await b.tap(".screen-mp [data-action='join']")
        check('JOIN ROOM dengan kode berhasil', await b.until("g.mp.stage === 'lobby'", 20000))
        check('Kedua lobby berisi 2 pemain',
              await a.until("g.mp.room.players.length === 2") and await b.until("g.mp.room.players.length === 2"))
        names = await a.page.locator('.lobby-players .who b').all_inner_texts()
        check('Daftar pemain host menampilkan nama', names == ['Andi (kamu)', 'Budi'], str(names))

        # --- Lobby -------------------------------------------------------------
        await b.tap(".screen-lobby [data-action='car'][data-value='1']")
        await b.tap(".screen-lobby [data-action='color'][data-value='2071893']")
        await a.until("g.mp.room.players[1].color === 2071893")
        second = await a.text('.lobby-players li:nth-child(2)')
        check('Ganti mobil dan warna terlihat oleh teman', 'Super Blue' in second, second.replace('\n', ' '))
        check('START mati sebelum semua READY', await a.page.locator(".screen-lobby [data-action='start']").is_disabled())
        check('Pemain non-host tidak bisa ganti peta',
              await b.page.locator(".screen-lobby [data-action='map']").is_disabled())
        await b.tap(".screen-lobby [data-action='ready']")
        await a.until("g.mp.room.players[1].ready === true")
        await a.shot('02-lobby-host')
        await b.shot('02-lobby-tamu')
        await b.tap(".screen-lobby [data-action='ready']")
        check('Batal READY tersinkron', await a.until("g.mp.room.players[1].ready === false"))
        await b.tap(".screen-lobby [data-action='ready']")
        await a.until("g.mp.room.players[1].ready === true")

        # --- Balapan Mountain Lake ----------------------------------------------
        await a.tap(".screen-lobby [data-action='start']")
        loaded = await a.until("g.mp.stage === 'race' && g.mapId === 'mountain'", 180000)
        loaded = loaded and await b.until("g.mp.stage === 'race' && g.mapId === 'mountain'", 180000)
        check('Kedua pemain memuat Mountain Lake', loaded)
        check('Kedua pemain menerima jadwal start yang sama', await a.until('!!g.mp.session.startAt') and
              await b.until('!!g.mp.session.startAt') and
              await a.js('window.__rd3d.mp.session.startAt') == await b.js('window.__rd3d.mp.session.startAt'))
        started = await asyncio.gather(
            a.page.wait_for_function("window.__rd3d.race.phase === 'running' && Date.now()", timeout=30000),
            b.page.wait_for_function("window.__rd3d.race.phase === 'running' && Date.now()", timeout=30000))
        gap = abs(await started[0].json_value() - await started[1].json_value())
        check('Hitung mundur selesai hampir bersamaan', gap < 600, f'selisih {gap} ms')
        remote = await a.js(REMOTE)
        check('Host melihat mobil teman dengan mobil & warna pilihannya',
              len(remote) == 1 and remote[0][2:] == ['Budi', 'super-blue', '#1f9d55'], str(remote))

        for driver, watcher, label in ((a, b, 'A→B'), (b, a, 'B→A')):
            before = await driver.js(CAR)
            await driver.hold_gas(2.5)
            await driver.until('g.car.physics.speed < 1', 40000)
            await driver.page.wait_for_timeout(1200)
            after = await driver.js(CAR)
            seen = (await watcher.js(REMOTE))[0]
            moved = ((after[0] - before[0]) ** 2 + (after[1] - before[1]) ** 2) ** 0.5
            error = ((after[0] - seen[0]) ** 2 + (after[1] - seen[1]) ** 2) ** 0.5
            check(f'Gerakan {label} tersinkron', moved > 8 and error < 2, f'bergerak {moved:.1f} m, selisih {error:.2f} m')
        await a.shot('03-balapan')
        await b.shot('03-balapan')

        for player, lane in ((a, 2.5), (b, -2.5)):
            await player.js(NO_RENDER)
            await player.js(AUTOPILOT, [lane])
        passed = await a.until('g.mp.serverProgress.next >= 2', 120000)
        near = await a.js('() => { const g = window.__rd3d; return [g.race.player.next, g.mp.serverProgress.next]; }')
        check('Server mencatat checkpoint yang sama dengan lokal', passed and abs(near[0] - near[1]) <= 1, str(near))
        await a.js(RENDER)
        await a.page.wait_for_timeout(1500)
        await a.shot('04-balapan-jalan')
        await a.js(NO_RENDER)
        done = await a.until("g.mp.stage === 'results'", 240000) and await b.until("g.mp.stage === 'results'", 90000)
        check('Balapan selesai dan hasil tampil di kedua pemain', done)
        table_a = await a.page.locator('.result-table li').all_inner_texts()
        table_b = await b.page.locator('.result-table li').all_inner_texts()
        check('Urutan finish sama di kedua pemain', table_a == table_b and len(table_a) == 2,
              ' | '.join(t.replace('\n', ' ') for t in table_a))
        coins = [await p.js('window.__rd3d.data.coins') for p in (a, b)]
        check('Hadiah diberikan sesuai posisi dari server', sorted(coins) == [180, 300], str(coins))
        for player in (a, b):
            await player.js(STOP_AUTOPILOT)
            await player.js(RENDER)
            await player.page.wait_for_timeout(1500)
            await player.shot('05-hasil')

        # --- Kembali ke lobby, ganti peta, keluar di tengah balapan --------------
        await a.tap(".screen-result [data-action='again']")
        await b.tap(".screen-result [data-action='again']")
        check('Keduanya kembali ke lobby yang sama',
              await a.until("g.mp.stage === 'lobby' && g.mp.room.players.length === 2") and
              await b.until("g.mp.stage === 'lobby' && g.mp.room.code === '%s'" % code))
        await a.tap(".screen-lobby [data-action='map']")
        await a.shot('06-pilih-map')
        online_cards = await a.page.locator('.screen-maps.active .map-card:visible, .active .map-card:visible').count()
        check('Pilih map online tidak menawarkan METROPOLIS', online_cards == 2, str(online_cards))
        await a.tap(".screen-maps [data-action='pick'][data-value='city']")
        check('Ganti peta oleh host tersinkron', await b.until("g.mp.room.mapId === 'city'"))
        await b.tap(".screen-lobby [data-action='ready']")
        await a.until("g.mp.room.players[1].ready === true")
        await a.tap(".screen-lobby [data-action='start']")
        check('Balapan kota online dimulai',
              await a.until("g.mapId === 'city' && g.race.phase === 'running'", 180000) and
              await b.until("g.mapId === 'city' && g.race.phase === 'running'", 180000))
        await b.shot('07-kota')
        await b.tap(".hud-button[data-action='pause']")
        await b.shot('07-menu-online')
        check('Menu jeda online tidak menghentikan balapan',
              await b.js('window.__rd3d.state.current') == 'playing' and
              await b.page.locator(".screen-pause [data-action='restart']").is_hidden())
        await b.tap(".screen-pause [data-action='menu']")
        check('KELUAR DARI ROOM kembali ke menu multiplayer', await b.until("g.mp.stage === 'menu' && !g.mp.room"))
        check('Host diberi tahu dan mobil teman hilang',
              await a.until("g.mp.room.players.length === 1 && g.mp.remotes.size === 0"))
        await a.tap(".hud-button[data-action='pause']")
        await a.tap(".screen-pause [data-action='lobby']")
        check('Host membawa room kembali ke lobby', await a.until("g.mp.stage === 'lobby'"))

        # --- FREE RIDE, gabung belakangan, putus-sambung, muat ulang --------------
        await a.tap(".screen-lobby [data-action='mode'][data-value='free']")
        await a.until("g.mp.room.mode === 'free'")
        await a.tap(".screen-lobby [data-action='start']")
        check('FREE RIDE bisa dimulai sendiri', await a.until("g.mp.stage === 'race' && g.state.current === 'playing'", 180000))
        await b.tap(".screen-mp [data-value='join']")
        await b.page.fill('.screen-mp [data-code]', code)
        await b.tap(".screen-mp [data-action='join']")
        check('Pemain menyusul ke FREE RIDE yang berjalan',
              await b.until("g.mp.stage === 'race' && g.mp.remotes.size === 1", 180000) and
              await a.until("g.mp.remotes.size === 1", 60000))

        await b.hold_gas(1.5)
        await b.until('g.car.physics.speed < 1', 40000)
        await b.page.wait_for_timeout(800)
        before = await b.js(CAR)
        await b.js('window.__rd3d.mp.net.socket.io.engine.close()')
        check('Koneksi putus ditandai RECONNECTING', await b.until("g.mp.net.status !== 'ONLINE'", 5000))
        check('Pemberitahuan CONNECTION LOST tampil',
              await b.until("document.querySelector('.feed').textContent.includes('CONNECTION LOST')", 3000))
        check('Tersambung kembali otomatis', await b.until("g.mp.net.status === 'ONLINE'", 20000))
        await b.page.wait_for_timeout(1500)
        after = await b.js(CAR)
        check('Posisi dipertahankan setelah reconnect',
              ((after[0] - before[0]) ** 2 + (after[1] - before[1]) ** 2) ** 0.5 < 3)
        check('Tetap dua pemain, tanpa sesi ganda',
              await a.until("g.mp.room.players.length === 2 && g.mp.room.players.every(p => p.connected)"))

        await b.load()
        check('Muat ulang halaman: sesi dipulihkan ke permainan yang sama',
              await b.until("g.mp.stage === 'race' && g.mp.room.code === '%s'" % code, 180000))
        check('Pemain tidak terduplikasi setelah muat ulang',
              await a.until("g.mp.room.players.length === 2 && g.mp.remotes.size === 1", 60000))
        await b.page.wait_for_timeout(1000)
        await b.shot('08-free-ride')

        # --- Host keluar -----------------------------------------------------------
        await a.tap(".hud-button[data-action='pause']")
        await a.tap(".screen-pause [data-action='menu']")
        check('HOST pindah ke pemain yang tersisa', await b.until("g.mp.isHost && g.mp.room.players.length === 1"))

        errors = [f'{p.label}: {e}' for p in (a, b) for e in p.errors]
        check('Tidak ada error di console browser', not errors, '; '.join(errors[:5]))
        for browser in browsers:
            await browser.close()

    print(f'\n{sum(RESULTS)}/{len(RESULTS)} pemeriksaan lulus. Screenshot: {SHOTS}')
    sys.exit(0 if all(RESULTS) else 1)


asyncio.run(main())
