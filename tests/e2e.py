"""Uji otomatis di Chromium dengan viewport HP dan sentuhan multitouch.

Persiapan : pip install playwright && playwright install chromium
Jalankan  : npm run build && npm run preview   (terminal 1)
            python tests/e2e.py                (terminal 2)
Opsi      : python tests/e2e.py <url> <folder-screenshot>
"""
import asyncio
import json
import struct
import sys
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
SHOTS = Path(sys.argv[2] if len(sys.argv) > 2 else tempfile.mkdtemp(prefix="rd3d-"))
SHOTS.mkdir(parents=True, exist_ok=True)
RESULTS = []

# Autopilot memakai AIController milik game untuk menyelesaikan balapan secara cepat.
AUTOPILOT = """([seconds]) => {
  const g = window.__rd3d;
  g.loop.stop();
  const AI = window.__AI;
  const ai = new AI(g.car.physics, g.rules.path, { skill: 0.95, lane: -2 });
  let recovered = 0;
  ai.recover = () => { recovered++; };
  let steps = 0;
  for (; steps < seconds * 120 && g.state.current !== 'results'; steps++) {
    Object.assign(g.input.state, ai.update(1 / 120));
    g.fixedUpdate(1 / 120);
    if (steps % 12 === 0) g.map.update(g.car.physics.x, g.car.physics.z, steps / 120);
  }
  g.input.releaseAll();
  g.loop.start();
  return { state: g.state.current, recovered, simulated: steps / 120, next: g.race.player?.next,
           rivals: g.race.racers.filter(r => !r.isPlayer).map(r => r.next) };
}"""

FUZZ = """() => {
  const g = window.__rd3d; g.loop.stop();
  const world = g.map.collision, Physics = g.car.physics.constructor;
  let seed = 7; const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const car = new Physics(g.car.spec);
  let inside = 0, outside = 0, hits = 0, input = { throttle: 1, brake: 0, steer: 0 };
  for (let run = 0; run < 40; run++) {
    const axis = run % 2, line = [-288,-192,-96,0,96,192,288][run % 7];
    const s = rand() * 90 + 20;
    car.reset(axis ? s : line, axis ? line : s, rand() * 6.28, world);
    for (let i = 0; i < 30 * 120; i++) {
      if (i % 90 === 0) input = { throttle: rand() < 0.85 ? 1 : 0, brake: rand() < 0.08 ? 1 : 0, steer: Math.round(rand() * 2 - 1) };
      car.step(1 / 120, input, world);
      if (car.impact > 2) hits++;
      if (Math.abs(car.x) > 302 || Math.abs(car.z) > 302) outside++;
      for (const c of world.query(car.x, car.x, car.z, car.z)) {
        if (!c.circle && car.x > c.minX && car.x < c.maxX && car.z > c.minZ && car.z < c.maxZ) inside++;
      }
    }
  }
  g.loop.start();
  return { inside, outside, hits };
}"""

CAMERA_SWEEP = """() => {
  const g = window.__rd3d; g.loop.stop();
  const world = g.map.collision, cam = g.scenes.camera;
  let seed = 11; const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let inside = 0, pulled = 0, samples = 0;
  for (let mode = 0; mode < 3; mode++) {
    g.settings.cameraMode = mode;
    for (let i = 0; i < 600; i++) {
      const line = [-288,-192,-96,0,96,192,288][i % 7], s = rand() * 560 - 280, side = rand() * 16 - 8;
      g.car.place(i % 2 ? s : line + side, i % 2 ? line + side : s, rand() * 6.28, world);
      for (const c of world.query(g.car.physics.x - 1, g.car.physics.x + 1, g.car.physics.z - 1, g.car.physics.z + 1)) world.resolveCar(g.car.physics);
      g.car.savePrevious(); g.car.updateVisual(1, 0);
      g.cameras.snap(g.car); g.cameras.update(1 / 60, g.car);
      samples++; if (g.cameras.follow.pull < 1) pulled++;
      const p = cam.position;
      for (const c of world.query(p.x, p.x, p.z, p.z)) {
        if (!c.circle && p.x > c.minX && p.x < c.maxX && p.z > c.minZ && p.z < c.maxZ && p.y < c.height) inside++;
      }
    }
  }
  g.settings.cameraMode = 0;
  g.car.place(-3.5, -58, 0, world);
  g.loop.start();
  return { samples, inside, pulled };
}"""


def test_glb():
    """GLB minimal: satu kubus sebagai bodi dan empat node roda bernama."""
    corners = [(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    faces = [(0,1,3),(0,3,2),(4,6,7),(4,7,5),(0,4,5),(0,5,1),(2,3,7),(2,7,6),(0,2,6),(0,6,4),(1,5,7),(1,7,3)]
    positions = b"".join(struct.pack("<3f", *c) for c in corners)
    indices = b"".join(struct.pack("<3H", *f) for f in faces)
    blob = positions + indices
    blob += b"\0" * (-len(blob) % 4)
    nodes = [{"name": "body", "mesh": 0, "scale": [1, 0.5, 2.3], "translation": [0, 0.8, 0]}]
    for name, x, z in (("wheel_fl", 1, 1.4), ("wheel_fr", -1, 1.4), ("wheel_rl", 1, -1.4), ("wheel_rr", -1, -1.4)):
        nodes.append({"name": name, "mesh": 0, "scale": [0.15, 0.35, 0.35], "translation": [x, 0.35, z]})
    doc = json.dumps({
        "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": list(range(5))}], "nodes": nodes,
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
        "accessors": [{"bufferView": 0, "componentType": 5126, "count": 8, "type": "VEC3", "min": [-1,-1,-1], "max": [1,1,1]},
                      {"bufferView": 1, "componentType": 5123, "count": 36, "type": "SCALAR"}],
        "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": len(positions)},
                        {"buffer": 0, "byteOffset": len(positions), "byteLength": len(indices)}],
        "buffers": [{"byteLength": len(blob)}]}).encode()
    doc += b" " * (-len(doc) % 4)
    total = 12 + 8 + len(doc) + 8 + len(blob)
    return (struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<I4s", len(doc), b"JSON") + doc
            + struct.pack("<I4s", len(blob), b"BIN\0") + blob)


STATE = """() => { const g = window.__rd3d; const p = g.car?.physics; return {
  state: g.state.current, x: p?.x, z: p?.z, yaw: p?.yaw, v: p?.forwardSpeed, kmh: p?.speedKmh,
  braking: p?.braking, throttle: g.input.state.throttle, brake: g.input.state.brake, steer: g.input.state.steer,
  tail: g.car?.model.tailMaterial.emissiveIntensity, car: g.car?.spec.id, cam: g.settings.cameraMode,
  lights: g.lightsOn, coins: g.data.coins, fps: g.fps } }"""


def check(name, ok, detail=""):
    RESULTS.append(ok)
    print(f"{'LOLOS' if ok else 'GAGAL'}  {name}" + (f"  [{detail}]" if detail else ""))


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        context = await browser.new_context(
            viewport={"width": 844, "height": 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = await context.new_page()
        page.set_default_timeout(90000)
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("requestfailed", lambda r: errors.append(f"request gagal: {r.url}"))
        cdp = await context.new_cdp_session(page)

        async def state():
            return await page.evaluate(STATE)

        async def shot(name):
            await page.screenshot(path=str(SHOTS / f"{name}.png"))

        async def point(control, finger):
            box = await page.locator(f"[data-control='{control}']").bounding_box()
            return {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2, "id": finger}

        async def touch(kind, points=()):
            await cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": list(points)})
            await page.wait_for_timeout(60)

        async def until(expression, timeout=30000):
            try:
                await page.wait_for_function(f"(() => {{ const g = window.__rd3d; return {expression}; }})()", timeout=timeout)
                return True
            except Exception:
                return False

        async def tap(selector):
            await page.tap(selector)
            await page.wait_for_timeout(400)

        await page.goto(URL + "#debug")
        await page.wait_for_function("window.__rd3d !== undefined")
        await page.wait_for_timeout(1500)
        await shot("01-menu")
        check("Menu utama muncul", await page.locator(".screen-menu.active").count() == 1)
        check("Audio belum aktif sebelum ada interaksi", await page.evaluate("window.__rd3d.audio.ctx === null"))

        await tap(".screen-menu [data-action='info']")
        check("Informasi terbuka", await page.locator(".screen-panel.active").count() == 1)
        await tap(".screen-panel.active [data-action='close']")
        await tap(".screen-menu [data-action='settings']")
        await shot("02-pengaturan")
        check("Pengaturan terbuka, default MEDIUM",
              await page.locator(".screen-settings.active [data-value='medium'].selected").count() == 1)
        check("Semua pengaturan muat tanpa menggulir",
              await page.evaluate("(() => { const p = document.querySelector('.screen-settings .panel'); return p.scrollHeight <= p.clientHeight + 1; })()"))
        await tap(".screen-settings [data-action='back']")
        peak = """async () => { const a = window.__rd3d.audio; const n = a.ctx.createAnalyser(); n.fftSize = 8192; a.master.connect(n);
            const d = new Float32Array(n.fftSize); let max = 0;
            for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 200)); n.getFloatTimeDomainData(d); for (const v of d) max = Math.max(max, Math.abs(v)); }
            a.master.disconnect(n); return max; }"""
        level = await page.evaluate(peak)
        check("Musik menu menghasilkan sinyal audio", level > 0.01, f"puncak {level:.3f}")

        await tap(".screen-menu [data-action='start']")
        check("MULAI menampilkan pilihan mode (termasuk Extreme Pursuit)", await page.locator(".screen-panel.active .mode-card").count() == 4)
        await shot("03-mode")
        await page.tap("[data-action='mode'][data-value='free']")
        check("Loading lalu Free Drive siap", await until("g.state.current === 'playing'", 120000))
        await page.wait_for_timeout(1200)
        await shot("04-free-drive")
        start = await state()
        check("Audio aktif setelah interaksi", await page.evaluate("window.__rd3d.audio.ctx !== null"))

        await page.wait_for_timeout(1000)
        idle = await state()
        check("Mobil diam tanpa input", idle["x"] == start["x"] and idle["z"] == start["z"])

        gas = await point("gas", 1)
        await touch("touchStart", [gas])
        check("GAS menambah kecepatan", await until("g.car.physics.speedKmh > 30"))
        hud = await page.locator(".speed-value").inner_text()
        now = await state()
        level = await page.evaluate(peak)
        check("Suara mesin menghasilkan sinyal audio", level > 0.01, f"puncak {level:.3f}")
        hud = await page.locator(".speed-value").inner_text()
        now = await state()
        check("Speedometer menampilkan kecepatan nyata", abs(int(hud) - now["kmh"]) < 15, f"HUD {hud}, fisika {now['kmh']:.0f}")

        right = await point("right", 2)
        before = await state()
        await touch("touchStart", [gas, right])
        both = await state()
        check("Multitouch GAS + KANAN", both["throttle"] == 1 and both["steer"] == 1)
        await page.wait_for_timeout(500)
        await shot("05-belok")
        turned = await state()
        check("KANAN membelokkan ke kanan", turned["yaw"] < before["yaw"] - 0.05, f"{before['yaw']:.2f} -> {turned['yaw']:.2f}")
        await touch("touchEnd", [right])  # hanya jari KANAN yang diangkat
        one = await state()
        check("Melepas satu jari tidak melepas GAS", one["throttle"] == 1 and one["steer"] == 0)

        left = await point("left", 3)
        # Uji kiri dimulai lagi dari jalan lurus kosong agar tidak dipengaruhi tabrakan.
        await page.evaluate("() => { const g = window.__rd3d; g.car.place(92.5, -250, 0, g.map.collision); g.cameras.snap(g.car); }")
        await until("g.car.physics.speedKmh > 30")
        before = await state()
        await touch("touchStart", [gas, left])
        await page.wait_for_timeout(500)
        turned = await state()
        check("KIRI membelokkan ke kiri", turned["yaw"] > before["yaw"] + 0.05, f"{before['yaw']:.2f} -> {turned['yaw']:.2f}")
        await touch("touchEnd")
        released = await state()
        check("Semua tombol lepas setelah jari diangkat",
              released["throttle"] == 0 and released["steer"] == 0 and await page.locator(".touch-button.pressed").count() == 0)

        await touch("touchStart", [gas])
        await touch("touchCancel")
        check("pointercancel melepas input", (await state())["throttle"] == 0)

        await page.tap("[data-action='reset']")
        await page.wait_for_timeout(300)
        reset = await state()
        check("RESET mengembalikan mobil diam ke jalan", abs(reset["kmh"]) < 0.1)
        await touch("touchStart", [gas])
        await until("g.car.physics.speedKmh > 40")
        brake = await point("brake", 4)
        await touch("touchStart", [brake])
        await page.wait_for_timeout(100)
        braking = await state()
        check("REM mengerem dan lampu rem menyala", braking["braking"] and braking["tail"] > 2,
              f"tail={braking['tail']}")
        await touch("touchEnd", [gas])
        await touch("touchStart", [left])
        combo = await state()
        check("Multitouch REM + KIRI", combo["brake"] == 1 and combo["steer"] == -1)
        await touch("touchEnd", [left])
        check("Tahan REM saat berhenti = mundur", await until("g.car.physics.forwardSpeed < -2"))
        await page.wait_for_timeout(200)
        check("Label tombol berubah menjadi MUNDUR",
              await page.locator("[data-control='brake'] span").inner_text() == "MUNDUR")
        await touch("touchEnd")

        cam = (await state())["cam"]
        await tap("[data-action='camera']")
        check("Tombol kamera mengganti mode", (await state())["cam"] == (cam + 1) % 3)
        await page.wait_for_timeout(600)
        await shot("06-kamera-jauh")
        await tap("[data-action='camera']")
        await page.wait_for_timeout(600)
        await shot("07-kamera-sinematik")
        await tap("[data-action='camera']")
        lamp = (await state())["lights"]
        await tap("[data-action='lights']")
        check("Tombol lampu berfungsi", (await state())["lights"] != lamp)

        await page.tap("[data-action='reset']")
        await touch("touchStart", [gas])
        await until("g.car.physics.speedKmh > 30")
        await touch("touchEnd")
        await tap("[data-action='pause']")
        paused = await state()
        await page.wait_for_timeout(900)
        still = await state()
        check("JEDA menghentikan mobil",
              paused["state"] == "paused" and still["x"] == paused["x"] and still["z"] == paused["z"])
        await shot("08-jeda")

        await tap(".screen-pause [data-action='garage']")
        await tap(".car-card[data-value='hyper-yellow']")
        await page.wait_for_timeout(600)
        await shot("09-garasi")
        check("Garasi menampilkan 5 mobil", await page.locator(".car-card").count() == 5)
        await tap(".screen-garage [data-action='select']")
        await tap(".screen-garage [data-action='back']")
        swapped = await state()
        check("Ganti mobil dari jeda", swapped["car"] == "hyper-yellow")
        check("Posisi tetap saat ganti mobil", swapped["x"] == paused["x"] and swapped["z"] == paused["z"])
        await tap(".screen-pause [data-action='resume']")
        check("LANJUTKAN berfungsi", (await state())["state"] == "playing")

        await page.set_viewport_size({"width": 390, "height": 844})
        await page.wait_for_timeout(1200)
        await shot("10-potret")
        size = await page.evaluate("[innerWidth, document.querySelector('canvas').clientWidth, window.__rd3d.scenes.camera.aspect]")
        check("Resize ke potret memperbarui kanvas & kamera", size[1] == 390 and size[2] < 1, str(size))
        overlap = await page.evaluate("""() => { const r = [...document.querySelectorAll('.screen-hud .touch-button, .hud-button, .speedometer, .minimap')]
            .map(e => [e.className.baseVal ?? e.className, e.getBoundingClientRect()]).filter(([, b]) => b.width);
          const bad = [];
          for (let i = 0; i < r.length; i++) { const [n, a] = r[i];
            if (a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight) bad.push('terpotong ' + n);
            for (let j = i + 1; j < r.length; j++) { const [m, b] = r[j];
              if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(n + ' x ' + m); } }
          return bad; }""")
        check("Potret: kontrol & HUD tidak bertumpuk/terpotong", not overlap, str(overlap[:4]))
        for size in ({"width": 667, "height": 375}, {"width": 640, "height": 320}):
            await page.set_viewport_size(size)
            await page.wait_for_timeout(700)
            outside = await page.evaluate("""() => [...document.querySelectorAll('.touch-button, .hud-button')].filter(e => {
                const b = e.getBoundingClientRect(); return b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight; }).length""")
            check(f"Tombol utuh di layar {size['width']}x{size['height']}", outside == 0)
        await shot("11-layar-kecil")
        await page.set_viewport_size({"width": 844, "height": 390})
        check("Halaman tidak bergulir", await page.evaluate("scrollX === 0 && scrollY === 0"))

        # Reload: pilihan mobil dan mode tersimpan.
        await page.reload()
        await page.wait_for_function("window.__rd3d !== undefined")
        saved = await page.evaluate("[window.__rd3d.data.selectedCar, window.__rd3d.data.mode]")
        check("LocalStorage menyimpan mobil & mode setelah reload", saved == ["hyper-yellow", "free"], str(saved))

        # Race: simpan kelas AIController untuk autopilot.
        await tap(".screen-menu [data-action='modes']")
        await tap("[data-action='mode'][data-value='race']")
        await page.tap(".screen-menu [data-action='start']")
        check("Race: hitung mundur dimulai", await until("g.state.current === 'countdown'", 120000))
        await page.evaluate("() => { window.__AI = window.__rd3d.rivals[0].ai.constructor; }")
        check("Race punya 3 lawan AI", await page.evaluate("window.__rd3d.rivals.length") == 3)
        locked = await state()
        await touch("touchStart", [await point("gas", 1)])
        await page.wait_for_timeout(500)
        check("Mobil terkunci selama hitung mundur", (await state())["z"] == locked["z"])
        await touch("touchEnd")
        await shot("12-hitung-mundur")
        check("Hitung mundur selesai", await until("g.state.current === 'playing'", 30000))
        await page.wait_for_timeout(2500)
        await shot("13-race")
        outcome = await page.evaluate(AUTOPILOT, [200])
        check("Race selesai melewati semua checkpoint", outcome["state"] == "results" and outcome["next"] == 11, str(outcome))
        await page.wait_for_timeout(800)
        await shot("14-hasil-race")
        rows = await page.locator(".result-table li").count()
        check("Layar hasil race dengan klasemen & koin", rows == 4 and (await state())["coins"] > 0)

        await tap(".screen-result [data-action='again']")
        check("MAIN LAGI memulai balapan baru", await until("g.state.current === 'countdown' && g.race.player.next === 0", 60000))
        await tap("[data-action='pause']")
        await tap(".screen-pause [data-action='menu']")
        check("Kembali ke menu dari jeda", (await state())["state"] == "menu")

        # Time Trial, dua kali: rekor tersimpan.
        coins = (await state())["coins"]
        await tap(".screen-menu [data-action='modes']")
        await tap("[data-action='mode'][data-value='timetrial']")
        await page.tap(".screen-menu [data-action='start']")
        check("Time Trial siap", await until("g.state.current === 'playing'", 120000))
        await page.wait_for_timeout(800)
        await shot("15-time-trial")
        outcome = await page.evaluate(AUTOPILOT, [200])
        check("Time Trial selesai", outcome["state"] == "results" and outcome["recovered"] == 0, str(outcome))
        await page.wait_for_timeout(800)
        await shot("16-hasil-time-trial")
        record = await page.evaluate("window.__rd3d.data.records.timetrial")
        check("Rekor & reward tersimpan", bool(record) and (await state())["coins"] == coins + 150, str(record))
        await tap(".screen-result [data-action='menu']")
        check("KEMBALI KE MENU dari hasil", (await state())["state"] == "menu")

        # Semua waktu & kualitas, lewat UI.
        await tap(".screen-menu [data-action='modes']")
        await tap("[data-action='mode'][data-value='free']")
        await page.tap(".screen-menu [data-action='start']")
        await until("g.state.current === 'playing'", 120000)
        for when, quality in (("malam", "medium"), ("sore", "high"), ("pagi", "low"), ("siang", "medium")):
            await tap("[data-action='pause']")
            await tap(".screen-pause [data-action='settings']")
            await tap(f".screen-settings [data-value='{when}']")
            await tap(f".screen-settings [data-value='{quality}']")
            await tap(".screen-settings [data-action='back']")
            await tap(".screen-pause [data-action='resume']")
            await page.wait_for_timeout(1500)
            await shot(f"17-{when}-{quality}")
            info = await page.evaluate("(() => { const i = window.__rd3d.renderer.webgl.info; return [i.render.calls, i.render.triangles, i.memory.geometries, i.memory.textures]; })()")
            print(f"       {when}/{quality}: draw call {info[0]}, segitiga {info[1]}, geometri {info[2]}, tekstur {info[3]}")

        # Kebocoran memori: ulangi sesi dan bandingkan jumlah objek GPU.
        counts = []
        for _ in range(3):
            await page.evaluate("window.__rd3d.startSession('race')")
            await until("g.state.current === 'countdown'", 120000)
            await page.wait_for_timeout(1500)
            counts.append(await page.evaluate("[window.__rd3d.renderer.webgl.info.memory.geometries, window.__rd3d.scenes.world.children.length]"))
            await page.evaluate("window.__rd3d.toMenu()")
            await page.wait_for_timeout(400)
        check("Tidak ada geometri/objek yang menumpuk antar sesi", counts[1] == counts[2], str(counts))

        await page.evaluate("window.__rd3d.startSession('free')")
        await until("g.state.current === 'playing'", 120000)
        fuzz = await page.evaluate(FUZZ)
        check("Mengemudi acak 20 menit simulasi: tidak menembus rintangan / keluar kota",
              fuzz["inside"] == 0 and fuzz["outside"] == 0 and fuzz["hits"] > 20, str(fuzz))
        sweep = await page.evaluate(CAMERA_SWEEP)
        check("Kamera tidak pernah masuk ke bangunan", sweep["inside"] == 0 and sweep["pulled"] > 0, str(sweep))

        # Konteks WebGL hilang lalu pulih.
        await page.evaluate("() => { window.__lose = window.__rd3d.renderer.webgl.getContext().getExtension('WEBGL_lose_context'); window.__lose.loseContext(); }")
        await page.wait_for_timeout(600)
        check("Konteks WebGL hilang: game dijeda", (await state())["state"] == "paused")
        await page.evaluate("() => window.__lose.restoreContext()")
        await page.wait_for_timeout(1500)
        await tap(".screen-pause [data-action='resume']")
        await page.wait_for_timeout(800)
        await shot("18-setelah-pulih")
        check("Konteks pulih dan permainan berlanjut", (await state())["state"] == "playing")

        check("Tidak ada error console atau request gagal", not errors, " | ".join(errors[:4]))

        # Jalur GLB: model uji disajikan lewat intersepsi; model yang hilang memakai cadangan.
        await page.route("**/models/uji.glb", lambda route: route.fulfill(body=test_glb(), content_type="model/gltf-binary"))
        await page.route("**/models/hilang.glb", lambda route: route.fulfill(status=404, body=""))
        glb = await page.evaluate("""async () => { const g = window.__rd3d;
            const scene = await g.assets.loadCarModel({ model: 'models/uji.glb' });
            const car = new g.car.constructor(g.car.spec, scene);
            const missing = await g.assets.loadCarModel({ model: 'models/hilang.glb' });
            const fallback = new g.car.constructor(g.car.spec, missing);
            const out = { loaded: !!scene, wheels: car.model.wheels.length, external: !!car.model.external,
                          missing: missing === null, fallbackWheels: fallback.model.wheels.length };
            car.dispose(); fallback.dispose(); return out; }""")
        check("Model GLB dimuat bila tersedia", glb["loaded"] and glb["external"] and glb["wheels"] == 4, str(glb))
        check("GLB hilang memakai model prosedural", glb["missing"] and glb["fallbackWheels"] == 4)
        await browser.close()

    print(f"\n{sum(RESULTS)}/{len(RESULTS)} lolos. Screenshot: {SHOTS}")
    sys.exit(0 if all(RESULTS) else 1)


asyncio.run(main())
