"""Uji peta Mountain Lake di Chromium dengan viewport HP.

Persiapan : pip install playwright && playwright install chromium
Jalankan  : npm run build && npm start        (terminal 1)
            python tests/e2e_mountain.py      (terminal 2)
Opsi      : python tests/e2e_mountain.py <url> <folder-screenshot>
"""
import asyncio
import sys
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3001/"
SHOTS = Path(sys.argv[2] if len(sys.argv) > 2 else tempfile.mkdtemp(prefix="rd3d-gunung-"))
SHOTS.mkdir(parents=True, exist_ok=True)
RESULTS = []

# Delapan area wajib beserta titik acuannya (sama dengan shared/mountainTrack.js).
AREAS = [("LAKE VIEW ROAD", 60, -261), ("FOREST PASS", 275, -60), ("ALPINE HAIRPIN", 345, 165),
         ("SUMMIT VIEWPOINT", 240, 292), ("MOUNTAIN TUNNEL", 95, 306), ("SKY BRIDGE", -110, 278),
         ("WATERFALL ROAD", -298, 110), ("LAKESIDE PARKING", -169, -255)]

# AIController milik game menyelesaikan balapan tanpa merender agar cepat.
AUTOPILOT = """([seconds]) => {
  const g = window.__rd3d;
  g.loop.stop();
  const ai = new window.__AI(g.car.physics, g.rules.path, { skill: 0.95, lane: -2, world: g.map.collision });
  let recovered = 0;
  ai.recover = () => { recovered++; };
  let steps = 0;
  for (; steps < seconds * 120 && g.state.current !== 'results'; steps++) {
    Object.assign(g.input.state, ai.update(1 / 120));
    g.fixedUpdate(1 / 120);
  }
  g.input.releaseAll();
  g.loop.start();
  return { state: g.state.current, recovered, simulated: Math.round(steps / 12) / 10,
           next: g.race.player?.next, rivals: g.race.racers.filter(r => !r.isPlayer).map(r => r.next) };
}"""

# Kamera tiga mode di seluruh lintasan: tidak di bawah tanah, di terowongan tidak menembus dinding/atap.
CAMERA_SWEEP = """() => {
  const g = window.__rd3d; g.loop.stop();
  const world = g.map.collision, cam = g.scenes.camera, points = world.points;
  let seed = 11; const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let samples = 0, under = 0, wall = 0, far = 0, tunnelSamples = 0;
  for (let mode = 0; mode < 3; mode++) {
    g.settings.cameraMode = mode;
    for (let i = 0; i < points.length; i += 3) {
      const p = points[i], lateral = rand() * 10 - 5;
      const yaw = Math.atan2(p.dx, p.dz) + (i % 2 ? Math.PI : 0) + (rand() - 0.5) * 2.4;
      g.car.physics.trackIndex = i;
      g.car.place(p.x + p.dz * lateral, p.z - p.dx * lateral, yaw, world);
      world.resolveCar(g.car.physics);
      g.car.savePrevious(); g.car.updateVisual(1, 0);
      g.cameras.snap(g.car); g.cameras.update(1 / 60, g.car);
      samples++;
      const c = cam.position;
      if (c.y < world.heightAt(c.x, c.z) + 0.15) under++;
      if (Math.hypot(c.x - g.car.physics.x, c.z - g.car.physics.z) > 16) far++;
      const near = world.nearest(c.x, c.z, 1);
      if (near >= 0 && points[near].tunnel) {
        tunnelSamples++;
        const q = world.project(c.x, c.z, near);
        if (Math.abs(q.lateral) > q.halfL || c.y > q.y + 6.8) wall++;
      }
    }
  }
  g.settings.cameraMode = 0;
  g.car.place(g.rules.start.x, g.rules.start.z, g.rules.start.yaw, world);
  g.loop.start();
  return { samples, under, wall, far, tunnelSamples };
}"""


def check(name, ok, detail=""):
    RESULTS.append(ok)
    print(f"{'LOLOS' if ok else 'GAGAL'}  {name}" + (f"  [{detail}]" if detail else ""), flush=True)


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        context = await browser.new_context(
            viewport={"width": 844, "height": 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = await context.new_page()
        page.set_default_timeout(120000)
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("requestfailed", lambda r: errors.append(f"request gagal: {r.url}"))

        async def js(expression, arg=None):
            return await page.evaluate(expression, arg)

        async def until(expression, timeout=120000):
            try:
                await page.wait_for_function(f"(() => {{ const g = window.__rd3d; return {expression}; }})()",
                                             timeout=timeout)
                return True
            except Exception:
                return False

        async def tap(selector, settle=400):
            await page.tap(selector)
            await page.wait_for_timeout(settle)

        async def shot(name):
            await page.screenshot(path=str(SHOTS / f"{name}.png"))

        async def start(mode):
            await tap(".screen-menu [data-action='modes']")
            await tap(f"[data-action='mode'][data-value='{mode}']")
            await page.tap(".screen-menu [data-action='start']")
            return await until("g.state.current === 'playing' && g.mapId === 'mountain'", 180000)

        async def to_menu():
            await js("window.__rd3d.toMenu()")
            await until("g.state.current === 'menu'")
            await page.wait_for_timeout(600)

        await page.goto(URL + "#debug")
        await page.wait_for_function("window.__rd3d !== undefined")
        await page.wait_for_timeout(1500)

        # Pilih peta lewat UI.
        await tap(".screen-menu [data-action='maps']")
        cards = await page.locator(".screen-maps.active .map-card, .active .map-card").count()
        check("Halaman pilih map (solo) menampilkan tiga peta", cards == 3, str(cards))
        loaded = await js("""() => [...document.querySelectorAll('.map-card img')]
            .every((img) => img.complete && img.naturalWidth > 0)""")
        check("Gambar pratinjau peta termuat", loaded)
        await shot("01-pilih-map")
        await tap("[data-action='pick'][data-value='mountain']")
        check("MOUNTAIN LAKE terpilih", await js("window.__rd3d.data.selectedMap") == "mountain")
        await page.reload()
        await page.wait_for_function("window.__rd3d !== undefined")
        await page.wait_for_timeout(1500)
        check("Pilihan peta tersimpan setelah muat ulang", await js("window.__rd3d.data.selectedMap") == "mountain")
        await shot("02-menu")

        # Time Trial satu putaran.
        coins = await js("window.__rd3d.data.coins")
        check("Time Trial di Mountain Lake siap", await start("timetrial"))
        await page.wait_for_timeout(1200)
        await shot("03-time-trial")
        outcome = await js(AUTOPILOT, [200])
        check("Time Trial selesai melewati 11 checkpoint",
              outcome["state"] == "results" and outcome["recovered"] == 0 and outcome["next"] == 11, str(outcome))
        await page.wait_for_timeout(800)
        await shot("04-hasil-time-trial")
        data = await js("window.__rd3d.data")
        check("Rekor gunung disimpan terpisah, koin bertambah",
              bool(data["records"].get("mountain_timetrial")) and not data["records"].get("timetrial")
              and data["coins"] > coins, str(data["records"]))
        await to_menu()

        # Balapan melawan AI.
        check("Race di Mountain Lake siap", await start("race"))
        await page.wait_for_timeout(1500)
        await shot("05-race")
        outcome = await js(AUTOPILOT, [240])
        check("Race selesai dan lawan AI ikut melaju",
              outcome["state"] == "results" and outcome["recovered"] == 0
              and len(outcome["rivals"]) >= 2 and min(outcome["rivals"]) >= 6, str(outcome))
        await page.wait_for_timeout(800)
        await shot("06-hasil-race")
        check("Rekor race gunung disimpan", bool(await js("window.__rd3d.data.records.mountain_race")))
        await to_menu()

        # Free Drive: delapan area, nama area, kamera, dan suara alam.
        check("Free Drive di Mountain Lake siap", await start("free"))
        levels = {}
        for index, (name, x, z) in enumerate(AREAS):
            info = await js("""async ([x, z]) => {
                const g = window.__rd3d, world = g.map.collision;
                const pose = world.nearestRoadPose(x, z, 0);
                g.car.physics.trackIndex = -1;
                g.car.place(pose.x, pose.z, pose.yaw, world);
                g.cameras.snap(g.car);
                await new Promise((r) => setTimeout(r, 1800));
                const c = g.scenes.camera.position;
                return { banner: document.querySelector('.area-banner').textContent, area: g.area,
                         above: c.y - world.heightAt(c.x, c.z), levels: g.map.ambientAt(pose.x, pose.z, g.car.physics.y ?? 0),
                         calls: g.renderer.webgl.info.render.calls, triangles: g.renderer.webgl.info.render.triangles };
            }""", [x, z])
            levels[name] = info["levels"]
            await shot(f"07-{index + 1}-{name.lower().replace(' ', '-')}")
            check(f"Area {name}", info["area"] == name and info["banner"] == name and info["above"] > 0.3,
                  f"draw call {info['calls']}, segitiga {info['triangles']}")
        check("Suara air terjun menguat di WATERFALL ROAD, riak di tepi danau",
              levels["WATERFALL ROAD"]["waterfall"] > 0.5 > levels["LAKE VIEW ROAD"]["waterfall"]
              and levels["LAKE VIEW ROAD"]["water"] > 0.6, str(levels["WATERFALL ROAD"]))

        sound = """async () => { const a = window.__rd3d.audio; const n = a.ctx.createAnalyser(); n.fftSize = 8192;
            a.ambient.connect(n); const d = new Float32Array(n.fftSize); let max = 0;
            for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 200)); n.getFloatTimeDomainData(d);
              for (const v of d) max = Math.max(max, Math.abs(v)); }
            a.ambient.disconnect(n); return { max, gain: a.ambient.gain.value }; }"""
        loud = await js(sound)
        await tap("[data-action='pause']")
        await tap(".screen-pause [data-action='settings']")
        await page.locator(".screen-settings [data-key='ambient']").fill("0")
        await page.locator(".screen-settings [data-key='ambient']").dispatch_event("input")
        await tap(".screen-settings [data-action='back']")
        await tap(".screen-pause [data-action='resume']")
        await page.wait_for_timeout(600)
        quiet = await js(sound)
        check("Suara alam terdengar dan bisa dimatikan",
              loud["max"] > 0.003 and quiet["gain"] == 0 and quiet["max"] < 0.0005,
              f"nyala {loud['max']:.4f}, mati {quiet['max']:.5f}")

        sweep = await js(CAMERA_SWEEP)
        check("Kamera di seluruh lintasan tidak di bawah tanah atau menembus terowongan",
              sweep["under"] == 0 and sweep["wall"] == 0 and sweep["far"] == 0 and sweep["tunnelSamples"] > 40, str(sweep))

        # Malam di terowongan dan jembatan.
        await tap("[data-action='pause']")
        await tap(".screen-pause [data-action='settings']")
        await tap(".screen-settings [data-value='malam']")
        await tap(".screen-settings [data-action='back']")
        await tap(".screen-pause [data-action='resume']")
        for name, x, z in (("terowongan", 120, 306), ("jembatan", -100, 280)):
            await js("""([x, z]) => { const g = window.__rd3d, w = g.map.collision, q = w.nearestRoadPose(x, z, -1.57);
                g.car.physics.trackIndex = -1; g.car.place(q.x, q.z, q.yaw, w); g.cameras.snap(g.car); }""", [x, z])
            await page.wait_for_timeout(2000)
            await shot(f"08-malam-{name}")
        check("Malam di gunung: lampu mobil menyala", await js("window.__rd3d.lightsOn"))
        await tap("[data-action='pause']")
        await tap(".screen-pause [data-action='settings']")
        await tap(".screen-settings [data-value='siang']")
        await tap(".screen-settings [data-action='back']")
        await tap(".screen-pause [data-action='resume']")
        await to_menu()

        # Ganti peta berulang: objek GPU tidak boleh menumpuk.
        memory = []
        for _ in range(3):
            for map_id in ("city", "mountain"):
                await js("(id) => window.__rd3d.selectMap(id)", map_id)
                await js("window.__rd3d.startSession('free')")
                await until(f"g.state.current === 'playing' && g.mapId === '{map_id}'", 180000)
                await page.wait_for_timeout(2000)
                memory.append([map_id] + await js("""(() => { const g = window.__rd3d, m = g.renderer.webgl.info.memory;
                    return [m.geometries, m.textures, g.scenes.world.children.length]; })()"""))
                await to_menu()
        check("Berpindah peta berulang tidak menumpuk geometri atau tekstur",
              memory[2][1:] == memory[4][1:] and memory[3][1:] == memory[5][1:], str(memory))

        check("Tidak ada error console atau request gagal", not errors, " | ".join(errors[:4]))
        await browser.close()

    print(f"\n{sum(RESULTS)}/{len(RESULTS)} lolos. Screenshot: {SHOTS}")
    sys.exit(0 if all(RESULTS) else 1)


asyncio.run(main())
