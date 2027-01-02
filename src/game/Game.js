// Pengatur utama: alur menu → loading → balapan → hasil, dan pembaruan tiap frame.
import { StorageManager } from '../core/StorageManager.js';
import { Renderer } from '../core/Renderer.js';
import { SceneManager } from '../core/SceneManager.js';
import { AssetManager } from '../core/AssetManager.js';
import { AudioManager } from '../core/AudioManager.js';
import { CARS, getCar } from '../vehicle/CarCatalog.js';
import { Car } from '../vehicle/Car.js';
import { CarController } from '../vehicle/CarController.js';
import { CityBuilder } from '../world/CityBuilder.js';
import { MountainBuilder } from '../world/MountainBuilder.js';
import { MAPS, recordKey } from '../world/MapCatalog.js';
import { TIME_PRESETS } from '../world/Environment.js';
import { CameraManager } from '../camera/CameraManager.js';
import { InputManager } from '../controls/InputManager.js';
import { TouchControls } from '../controls/TouchControls.js';
import { RaceManager } from '../racing/RaceManager.js';
import { createCheckpointMarker } from '../racing/Checkpoint.js';
import { AIController } from '../racing/AIController.js';
import { RaceTimer } from '../racing/RaceTimer.js';
import { MainMenu, MODES } from '../ui/MainMenu.js';
import { GarageUI } from '../ui/GarageUI.js';
import { HUD } from '../ui/HUD.js';
import { PauseMenu } from '../ui/PauseMenu.js';
import { SettingsUI } from '../ui/SettingsUI.js';
import { ResultScreen } from '../ui/ResultScreen.js';
import { LoadingScreen } from '../ui/LoadingScreen.js';
import { MapSelect } from '../ui/MapSelect.js';
import { MultiplayerController } from '../multiplayer/MultiplayerController.js';
import { collideCars } from '../vehicle/collideCars.js';
import { getMapRules } from '../../shared/maps.js';
import { MegaBuilder } from '../world/mega/MegaBuilder.js';
import { PursuitMode } from '../pursuit/PursuitMode.js';
import { html } from '../ui/dom.js';
import { GameState } from './GameState.js';
import { GameLoop } from './GameLoop.js';

const RIVALS = [
  { name: 'AI Bima', skill: 0.82, lane: 3 },
  { name: 'AI Sari', skill: 0.9, lane: -3 },
  { name: 'AI Raka', skill: 0.98, lane: 0.5 }
];
const IDLE = { throttle: 0, brake: 0, steer: 0 };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Game {
  constructor({ container, uiRoot, onFatal }) {
    this.uiRoot = uiRoot;
    this.onFatal = onFatal;
    this.storage = new StorageManager();
    this.renderer = new Renderer(container, this.settings.quality, {
      onContextLost: () => {
        this.pause();
        this.notify('Grafis terhenti sementara, menunggu pemulihan…');
      },
      onContextRestored: () => {
        this.scenes.environment.invalidate();
        this.scenes.initShowroomReflections(TIME_PRESETS.siang);
        this.applySettings();
        this.dirty = true;
      }
    });
    this.scenes = new SceneManager(this.renderer);
    this.assets = new AssetManager();
    this.audio = new AudioManager(this.settings);
    this.input = new InputManager();
    this.state = new GameState();
    this.maps = {};
    this.map = null;
    this.mapId = 'city';
    this.rules = getMapRules('city');
    this.race = this.createRace();
    this.cameras = null;
    this.car = null;
    this.controller = null;
    this.rivals = [];
    this.showroomCar = null;
    this.mode = 'free';
    this.view = 'showroom';
    this.night = false;
    this.lightsOverride = null;
    this.resumeState = 'playing';
    this.starting = false;
    this.dirty = true;
    this.time = 0;
    this.frames = 0;
    this.fpsTime = 0;

    this.online = null; // MultiplayerController selama sesi online
    this.overlayPause = false;
    this.createUI();
    this.mp = new MultiplayerController(this, uiRoot);
    this.loop = new GameLoop({
      fixed: (dt) => this.fixedUpdate(dt),
      render: (alpha, dt) => this.renderFrame(alpha, dt)
    });
    this.bindEvents(container);
  }

  get data() {
    return this.storage.data;
  }

  get settings() {
    return this.storage.data.settings;
  }

  createUI() {
    const root = this.uiRoot;
    this.hud = new HUD(root, {
      pause: () => this.togglePause(),
      camera: () => this.cycleCamera(),
      reset: () => this.resetCar(),
      lights: () => this.toggleLights()
    });
    this.touch = new TouchControls(this.hud.element, this.input);
    this.menu = new MainMenu(root, {
      onStart: () => (this.data.mode ? this.startSession(this.data.mode) : this.menu.openModes(true)),
      onGarage: () => this.openGarage('menu'),
      onMode: (mode) => {
        this.data.mode = mode;
        this.storage.save();
        this.refreshMenu();
      },
      onSettings: () => this.openSettings('menu'),
      onFullscreen: () => this.toggleFullscreen(),
      onMaps: () => this.mapSelect.open(this.data.selectedMap, (id) => this.selectMap(id)),
      onMultiplayer: () => this.mp.openMenu(),
      onPursuit: () => {
        this.data.mode = 'pursuit';
        this.storage.save();
        this.refreshMenu();
        this.startSession('pursuit');
      }
    });
    this.pauseMenu = new PauseMenu(root, {
      resume: () => this.resume(),
      restart: () => this.startSession(this.mode),
      garage: () => this.openGarage('pause'),
      settings: () => this.openSettings('pause'),
      lobby: () => this.mp.returnAll(),
      surrender: () => this.surrender(),
      menu: () => this.toMenu()
    });
    this.results = new ResultScreen(root, {
      again: () => (this.online ? this.mp.toLobby() : this.startSession(this.mode)),
      menu: () => this.toMenu()
    });
    this.garage = new GarageUI(root, {
      onPreview: (id) => this.showShowroomCar(id),
      onSelect: (id) => this.selectCar(id),
      onBack: () => this.closeGarage()
    });
    this.settingsUI = new SettingsUI(root, {
      onChange: (key, value) => this.changeSetting(key, value),
      onResetCamera: () => {
        this.cameras?.restoreDefaults(this.car);
        Object.assign(this.settings, { cameraMode: 0, cameraDistance: 1, cameraHeight: 1 });
        this.storage.save();
        this.dirty = true;
      },
      onResetData: () => {
        this.storage.reset();
        this.audio.settings = this.settings;
        if (this.cameras) this.cameras.settings = this.settings;
        this.applySettings();
        this.selectCar(this.data.selectedCar);
        this.refreshMenu();
      },
      onBack: () => this.settingsUI.close()
    });
    this.mapSelect = new MapSelect(root);
    this.pursuit = new PursuitMode(this);
    this.loading = new LoadingScreen(root);
    this.noticeNode = html('div', 'notice');
    root.appendChild(this.noticeNode);
  }

  bindEvents(container) {
    this.input.onAction((action) => {
      if (action === 'pause') this.togglePause();
      else if (!this.overlayPause && this.state.is('playing', 'countdown')) {
        if (action === 'camera') this.cycleCamera();
        if (action === 'reset') this.resetCar();
        if (action === 'lights') this.toggleLights();
      }
    });
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('pointerup', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    this.uiRoot.addEventListener('click', (event) => {
      if (event.target.closest('button') && !event.target.closest('.touch-controls')) this.audio.click();
    });

    const resize = () => {
      this.renderer.resize();
      this.scenes.resize();
      this.dirty = true;
    };
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    new ResizeObserver(resize).observe(container);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.pause();
        this.input.releaseAll();
        this.audio.suspend();
        this.loop.stop();
      } else {
        this.audio.resume();
        this.dirty = true;
        this.loop.start();
      }
    });
  }

  async init() {
    this.applySettings();
    this.scenes.initShowroomReflections(TIME_PRESETS.siang);
    this.scenes.resize();
    await this.showShowroomCar(this.data.selectedCar);
    this.refreshMenu();
    this.menu.show();
    this.audio.startMusic();
    this.loop.start();
    this.mp.start();
  }

  refreshMenu() {
    this.menu.refresh(this.data, RaceTimer.format);
  }

  notify(message) {
    if (this.view === 'world' && this.state.is('playing', 'countdown')) {
      this.hud.toast(message);
      return;
    }
    this.noticeNode.textContent = message;
    this.noticeNode.classList.add('show');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.noticeNode.classList.remove('show'), 2400);
  }

  async toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await window.screen.orientation?.lock?.('landscape').catch(() => {});
    } catch (error) {
      console.warn('Layar penuh ditolak browser.', error);
      this.notify('Layar penuh tidak tersedia di tampilan ini');
    }
  }

  // --- Pengaturan -------------------------------------------------------------
  applySettings() {
    this.applyQuality();
    this.applyTime();
    this.audio.applyVolumes();
    if (!this.settings.showFps) this.hud.setFps('');
  }

  applyQuality() {
    const quality = this.renderer.setQuality(this.settings.quality);
    this.scenes.environment.setQuality(quality);
    this.map?.setQuality(quality);
    this.scenes.resize();
    this.dirty = true;
  }

  applyTime() {
    this.night = this.scenes.environment.setTime(this.settings.timeOfDay);
    this.map?.setNight(this.night);
    this.map?.applyTime(TIME_PRESETS[this.settings.timeOfDay] ?? TIME_PRESETS.siang);
    this.lightsOverride = null;
    this.applyLights();
    this.dirty = true;
  }

  changeSetting(key, value) {
    this.settings[key] = value;
    this.storage.save();
    if (key === 'quality') this.applyQuality();
    else if (key === 'timeOfDay') this.applyTime();
    else if (key === 'showFps') this.hud.setFps('');
    else this.audio.applyVolumes();
    this.dirty = true;
  }

  get lightsOn() {
    return this.lightsOverride ?? this.night;
  }

  applyLights() {
    const on = this.lightsOn;
    this.car?.setLights(on);
    for (const rival of this.rivals) rival.car.setLights(on);
    this.hud.setLightsActive(on);
  }

  toggleLights() {
    if (!this.state.is('playing', 'countdown')) return;
    this.lightsOverride = !this.lightsOn;
    this.applyLights();
    this.hud.toast(this.lightsOn ? 'Lampu menyala' : 'Lampu mati');
  }

  cycleCamera() {
    if (!this.cameras || !this.state.is('playing', 'countdown')) return;
    const name = this.cameras.cycle();
    this.storage.save();
    this.hud.toast(`Kamera ${name}`);
  }

  resetCar() {
    if (!this.controller || !this.state.is('playing')) return;
    // Saat dikejar, reset tidak boleh menjadi cara kabur.
    if (this.pursuit.active && this.car.physics.speed > 3.5) {
      this.hud.toast('Reset hanya saat mobil hampir berhenti');
      return;
    }
    if (this.online && !this.online.allowReset()) {
      this.hud.toast('Tunggu sebentar sebelum reset lagi');
      return;
    }
    this.controller.reset();
    this.cameras.snap(this.car);
    this.hud.toast('Mobil direset');
  }

  openSettings() {
    this.settingsUI.open(() => this.settings, this.storage.available);
  }

  // --- Garasi -------------------------------------------------------------------
  async showShowroomCar(id, color) {
    const base = getCar(id);
    const spec = color === undefined ? base : { ...base, color };
    const request = `${spec.id}:${spec.color}`;
    this.showroomRequest = request;
    const gltf = await this.assets.loadCarModel(spec);
    const shown = this.showroomCar?.spec;
    if (this.showroomRequest !== request || (shown && `${shown.id}:${shown.color}` === request)) return;
    this.showroomCar?.dispose();
    this.showroomCar = new Car(spec, gltf);
    this.scenes.showroom.add(this.showroomCar.group);
  }

  openGarage(from) {
    this.garageFrom = from;
    this.view = 'showroom';
    this.scenes.setLayout('garage');
    this.menu.hide();
    this.pauseMenu.hide();
    this.hud.hide();
    this.garage.open(this.data.selectedCar);
  }

  async selectCar(id) {
    const spec = getCar(id);
    this.data.selectedCar = spec.id;
    this.storage.save();
    this.showShowroomCar(spec.id);
    if (this.car && this.state.is('paused')) {
      this.car.setSpec(spec, await this.assets.loadCarModel(spec));
      this.dirty = true;
    }
  }

  closeGarage() {
    this.garage.close();
    this.showShowroomCar(this.data.selectedCar);
    if (this.garageFrom === 'pause') {
      this.view = 'world';
      this.hud.show();
      this.pauseMenu.show();
      this.dirty = true;
    } else {
      this.scenes.setLayout('menu');
      this.menu.show();
    }
  }

  // --- Sesi permainan ------------------------------------------------------------
  // `online` = MultiplayerController bila sesi dimulai oleh server.
  async startSession(mode, online = null) {
    if (this.starting) return false;
    this.starting = true;
    try {
      this.state.set('loading');
      this.mode = mode;
      this.online = online;
      this.overlayPause = false;
      this.pursuit.stop();
      this.pauseMenu.configure({ online: !!online, host: !!online?.isHost, pursuit: mode === 'pursuit' });
      this.menu.hide();
      this.pauseMenu.hide();
      this.results.hide();
      this.hud.hide();
      this.input.releaseAll();
      this.audio.stopMusic();
      this.loading.show();
      await wait(60);

      let mapId = online ? online.mapId : this.data.selectedMap;
      // Extreme Pursuit berlangsung di dunia terbuka METROPOLIS.
      // Peta itu tidak punya lintasan balap: balapan memakai peta kota.
      if (mode === 'pursuit') mapId = 'mega';
      else if (MAPS[mapId].soloOnly && mode !== 'free') mapId = 'city';
      await this.loadMap(mapId, (fraction, label) => this.loading.progress(fraction * 0.85, label));
      this.loading.progress(0.88, 'Menyiapkan mobil');
      await this.spawnCars(mode);
      if (online) await online.spawnRemotes();
      this.applySettings();
      // Peta besar: bangun dulu wilayah di sekitar titik start.
      await this.map.prime?.(this.car.physics.x, this.car.physics.z,
        (fraction) => this.loading.progress(0.88 + fraction * 0.07, 'Memuat wilayah sekitar'));

      this.loading.progress(0.95, 'Menghangatkan grafis');
      await wait(30);
      this.race = this.createRace();
      // Pengejaran tidak memakai checkpoint: RaceManager diam seperti Free Drive.
      this.race.setup(mode === 'pursuit' ? 'free' : mode, [
        { name: 'Kamu', physics: this.car.physics, isPlayer: true, ...online?.localProgress() },
        ...(online ? online.racers() : this.rivals.map((r) => ({ name: r.name, physics: r.car.physics })))
      ], { external: !!online });
      const record = this.data.records[recordKey(this.mapId, mode)];
      this.hud.configure({
        mode: `${online && mode === 'free' ? 'FREE RIDE' : MODES[mode].name} · ${MAPS[this.mapId].name}`,
        racing: mode !== 'free' && mode !== 'pursuit',
        hasRivals: mode === 'race',
        record: record ? RaceTimer.format(record.time) : ''
      });
      this.area = null;
      this.updateMarker();
      this.view = 'world';
      this.cameras.snap(this.car);
      this.time = 0;
      if (mode === 'pursuit') this.pursuit.start(online);
      this.renderWorld(1, 1 / 60);

      this.loading.progress(1, 'Siap!');
      await wait(150);
      this.loading.hide();
      this.hud.show();
      this.state.set(mode === 'free' || mode === 'pursuit' ? 'playing' : 'countdown');
      if (document.hidden) this.pause();
      if (mode === 'free') this.hud.toast('Selamat berkendara!');
      if (mode === 'pursuit') this.pursuit.hud.banner('EXTREME PURSUIT', 'SURVIVE THE CHASE', '#e0201b');
      return true;
    } catch (error) {
      this.onFatal('Permainan gagal dimuat.', error);
      return false;
    } finally {
      this.starting = false;
    }
  }

  createRace() {
    return new RaceManager(this.rules.checkpoints, (event, payload) => this.onRaceEvent(event, payload));
  }

  // Peta dibangun sekali lalu disimpan; berpindah peta hanya menukar grup di scene.
  async loadMap(id, onProgress) {
    let map = this.maps[id];
    if (!map) {
      map = id === 'mountain' ? new MountainBuilder() : id === 'mega' ? new MegaBuilder() : new CityBuilder();
      await map.build(onProgress);
      this.maps[id] = map;
    }
    if (this.map !== map) {
      if (this.map) this.scenes.world.remove(this.map.group);
      this.scenes.world.add(map.group);
      this.map = map;
      this.scenes.environment.fogRange = (distance) => map.fogRange(distance);
      if (this.controller) this.controller.collision = map.collision;
      if (this.cameras) this.cameras.follow.collision = map.collision;
      else this.cameras = new CameraManager(this.scenes.camera, map.collision, this.settings);
      if (!this.marker) {
        this.marker = createCheckpointMarker();
        this.scenes.world.add(this.marker.object);
      }
    }
    this.mapId = id;
    this.rules = getMapRules(id);
  }

  selectMap(id) {
    this.data.selectedMap = id;
    this.storage.save();
    this.refreshMenu();
    this.notify(`Peta: ${MAPS[id].name}`);
  }

  async spawnCars(mode) {
    const remote = this.online?.localPlayer(); // mobil & posisi ditentukan lobby/server
    const base = getCar(remote?.carId ?? this.data.selectedCar);
    const spec = remote ? { ...base, color: remote.color } : base;
    const gltf = await this.assets.loadCarModel(spec);
    if (!this.car) {
      this.car = new Car(spec, gltf);
      this.scenes.world.add(this.car.group);
      this.controller = new CarController(this.car, this.input, this.map.collision, (type, message) => {
        if (type === 'reset') {
          this.online?.markReset();
          this.pursuit.session?.onReset();
        } else this.hud.toast(message);
      });
    } else if (this.car.spec.id !== spec.id || this.car.spec.color !== spec.color) {
      this.car.setSpec(spec, gltf);
    }
    this.clearRivals();

    const world = this.map.collision;
    // Di balapan AI, lawan mengisi tiga slot terdepan dan pemain start di slot keempat.
    const start = remote ? remote.pose : mode === 'race' ? this.rules.grid[RIVALS.length] : this.rules.start;
    this.car.place(start.x, start.z, start.yaw, world);
    if (mode !== 'race' || this.online) return;

    const others = CARS.filter((c) => c.id !== spec.id);
    for (let i = 0; i < RIVALS.length; i++) {
      const config = RIVALS[i];
      const rivalSpec = others[i];
      const car = new Car(rivalSpec, await this.assets.loadCarModel(rivalSpec));
      const slot = this.rules.grid[i];
      car.place(slot.x, slot.z, slot.yaw, world);
      this.scenes.world.add(car.group);
      // Lawan memakai batas kemampuan mobil pemain agar balapan tetap seimbang.
      const balanced = { ...rivalSpec, topSpeed: spec.topSpeed, accel: spec.accel * config.skill };
      car.physics.spec = balanced;
      const ai = new AIController(car.physics, this.rules.path, { ...config, world });
      this.rivals.push({ name: config.name, car, ai });
    }
  }

  clearRivals() {
    for (const rival of this.rivals) rival.car.dispose();
    this.rivals = [];
  }

  onRaceEvent(event, payload) {
    if (event === 'count') {
      this.hud.countdown(payload);
      this.audio.countdown(payload);
    } else if (event === 'checkpoint') {
      this.audio.checkpoint();
      this.hud.toast(`Checkpoint ${payload}/${this.race.total}`);
      this.updateMarker();
    } else if (event === 'finish') {
      // Hasil dan hadiah online hanya dari server.
      if (this.online) this.online.onLocalFinish();
      else this.finishRace(payload);
    }
  }

  finishRace(result) {
    const key = recordKey(this.mapId, result.mode);
    const isRecord = this.storage.submitRecord(key, result.time, this.car.spec.id);
    const reward = result.reward + (isRecord && result.mode === 'timetrial' ? 50 : 0);
    this.data.coins += reward;
    this.storage.save();
    this.updateMarker();
    this.state.set('results');
    this.input.releaseAll();
    this.hud.hide();
    this.audio.victory();
    this.results.show({
      ...result, reward, isRecord, best: this.data.records[key].time, coins: this.data.coins
    });
  }

  showResults(data) {
    this.state.set('results');
    this.overlayPause = false;
    this.input.releaseAll();
    this.hud.hide();
    this.pauseMenu.hide();
    this.settingsUI.close();
    if (data.position === 1) this.audio.victory();
    this.results.show(data);
  }

  updateMarker() {
    if (!this.marker) return;
    const next = this.race.mode === 'free' || this.race.phase === 'finished' ? null : this.race.nextCheckpoint();
    this.marker.object.visible = !!next;
    if (next) this.marker.place(next, this.map.collision.heightAt(next.x, next.z));
  }

  togglePause() {
    if (this.overlayPause) {
      this.resume();
    } else if (this.state.is('paused')) {
      if (this.view === 'world') this.resume();
    } else {
      this.pause();
    }
  }

  pause() {
    // Ronde pengejaran yang sudah selesai langsung menuju layar hasil, tanpa menu jeda di atasnya.
    if (!this.state.is('playing', 'countdown') || this.pursuit.session?.over) return;
    if (this.online) {
      // Dunia online tidak bisa dihentikan: menu tampil di atasnya dan mobil mengerem sendiri.
      this.overlayPause = true;
      this.input.releaseAll();
      this.pauseMenu.show();
      return;
    }
    this.resumeState = this.state.current;
    this.state.set('paused');
    this.pursuit.pause();
    this.input.releaseAll();
    this.audio.updateEngine(this.car.physics, 0, false);
    this.audio.updateAmbient(null);
    this.pauseMenu.show();
    this.dirty = true;
  }

  resume() {
    if (this.overlayPause) {
      this.overlayPause = false;
      this.pauseMenu.hide();
      this.settingsUI.close();
      return;
    }
    if (!this.state.is('paused')) return;
    this.pauseMenu.hide();
    this.settingsUI.close();
    this.state.set(this.resumeState);
  }

  surrender() {
    this.resume();
    this.pursuit.surrender();
  }

  // Layar hasil Extreme Pursuit menggantikan HUD.
  showPursuitResult() {
    this.state.set('results');
    this.input.releaseAll();
    this.hud.hide();
    this.pauseMenu.hide();
    this.settingsUI.close();
  }

  toMenu() {
    if (this.online) {
      this.mp.leave();
      return;
    }
    this.leaveWorld();
    this.menu.show();
  }

  // Tutup dunia permainan dan kembali ke showroom (menu atau lobby ditampilkan pemanggil).
  leaveWorld() {
    this.state.set('menu');
    this.pursuit.stop();
    this.race.stop();
    this.clearRivals();
    this.online?.clearRemotes();
    this.online = null;
    this.overlayPause = false;
    this.input.releaseAll();
    if (this.car) this.audio.updateEngine(this.car.physics, 0, false);
    this.audio.updateAmbient(null);
    this.pauseMenu.hide();
    this.results.hide();
    this.settingsUI.close();
    this.hud.hide();
    this.view = 'showroom';
    this.scenes.setLayout('menu');
    this.refreshMenu();
    this.audio.startMusic();
  }

  // --- Simulasi & render ----------------------------------------------------------
  fixedUpdate(dt) {
    if (!this.state.is('playing', 'countdown', 'results')) return;
    const collision = this.map.collision;
    this.car.savePrevious();
    for (const rival of this.rivals) rival.car.savePrevious();

    const locked = this.race.locked;
    const autoBrake = this.state.is('results') || this.overlayPause || !!this.online?.finished;
    this.controller.step(dt, { locked, autoBrake });
    for (const rival of this.rivals) {
      const racer = this.race.racers.find((r) => r.physics === rival.car.physics);
      let command = IDLE;
      if (!locked) {
        command = racer?.finishTime !== null
          ? { throttle: 0, brake: rival.car.physics.forwardSpeed > 1 ? 0.5 : 0, steer: 0 }
          : rival.ai.update(dt);
      }
      rival.car.physics.step(dt, command, collision);
    }

    let impact = this.car.physics.impact;
    if (this.online) impact = Math.max(impact, this.online.fixed(dt));
    const all = [this.car, ...this.rivals.map((r) => r.car)];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const hit = collideCars(all[i].physics, all[j].physics);
        if (i === 0) impact = Math.max(impact, hit);
      }
    }
    if (impact > 4) this.audio.crash(impact);

    this.pursuit.fixed(dt);
    this.race.step(dt);
    if (this.state.is('countdown') && !this.race.locked) this.state.set('playing');
  }

  renderFrame(alpha, dt) {
    if (this.view === 'showroom') {
      // Saat loading, layar tertutup penuh: tidak perlu menggambar.
      if (this.state.is('loading')) return;
      this.scenes.updateShowroom(dt);
      this.renderer.render(this.scenes.showroom, this.scenes.showroomCamera);
      this.countFrame(dt);
      return;
    }
    const simulating = this.state.is('playing', 'countdown', 'results');
    // Saat dijeda hanya digambar ulang bila ada perubahan (hemat baterai).
    if (!simulating && !this.dirty) return;
    this.renderWorld(simulating ? alpha : 1, simulating ? dt : 0);
    this.dirty = false;
    this.countFrame(dt);
  }

  renderWorld(alpha, dt) {
    const car = this.car;
    car.updateVisual(alpha, dt);
    for (const rival of this.rivals) rival.car.updateVisual(alpha, dt);
    this.online?.frame(dt);
    this.time += dt;
    this.cameras.update(dt, car);
    const { x, z, yaw } = car.render;
    this.scenes.environment.follow(x, z, this.scenes.camera, car.render.y);
    this.map.update(x, z, this.time);
    this.updateSurroundings(x, z, car.render.y, dt);
    this.scenes.updateHeadlight(car, this.lightsOn && this.renderer.quality.spotlight);
    if (this.marker.object.visible) this.marker.animate(this.time);
    this.updateHud(x, z, yaw, dt);
    this.pursuit.render(alpha, dt);
    this.renderer.render(this.scenes.world, this.scenes.camera);
  }

  // Suara alam dan nama area mengikuti posisi pemain.
  updateSurroundings(x, z, y, dt) {
    this.ambientTimer = (this.ambientTimer || 0) - dt;
    if (dt === 0 || this.ambientTimer > 0) return;
    this.ambientTimer = 0.2;
    this.audio.updateAmbient(this.map.ambientAt(x, z, y));
    const area = this.map.areaAt(x, z);
    if (area && area !== this.area) {
      this.area = area;
      this.hud.showArea(area);
    }
  }

  updateHud(x, z, yaw, dt) {
    const physics = this.car.physics;
    const span = physics.spec.topSpeed / 6;
    const kmh = physics.speedKmh;
    const gear = physics.reversing ? 'R' : kmh < 1 ? 'N' : `D${Math.min(6, Math.floor(kmh / span) + 1)}`;
    this.hud.setSpeed(kmh, gear, 300);
    this.touch.setReverseLabel(physics.reversing);
    this.audio.updateEngine(physics, this.input.state.throttle, this.state.is('playing', 'countdown'));

    let checkpoint = null;
    if (this.race.mode !== 'free') {
      checkpoint = this.race.phase === 'finished' ? null : this.race.nextCheckpoint();
      this.hud.setRace({
        time: RaceTimer.format(this.race.timer.ms),
        checkpoint: this.race.player?.next ?? 0,
        total: this.race.total,
        position: this.race.position(),
        racers: this.race.racers.length
      });
      if (checkpoint) {
        const dx = checkpoint.x - x;
        const dz = checkpoint.z - z;
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        this.hud.setArrow(Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos), Math.hypot(dx, dz));
      }
    }
    this.mapTimer = (this.mapTimer || 0) - dt;
    if (this.mapTimer <= 0 || dt === 0) {
      this.mapTimer = 0.07;
      this.hud.drawMap(
        this.car.render,
        this.pursuit.active ? this.pursuit.minimapDots()
          : this.online ? this.online.minimapDots() : this.rivals.map((r) => r.car.render),
        checkpoint,
        // Di pegunungan jalannya sendiri sudah menunjukkan rute.
        this.race.mode !== 'free' && this.mapId === 'city' ? this.rules.path : null,
        this.map.minimap
      );
    }
  }

  countFrame(dt) {
    this.frames++;
    this.fpsTime += dt;
    if (this.fpsTime < 0.5) return;
    this.fps = Math.round(this.frames / this.fpsTime);
    if (this.settings.showFps) this.hud.setFps(`${this.fps} FPS`);
    this.frames = 0;
    this.fpsTime = 0;
  }
}
