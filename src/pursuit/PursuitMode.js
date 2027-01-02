// Penghubung Extreme Pursuit dengan Game: sesi, tampilan 3D, HUD, suara, dan layar hasil.
import { PursuitSession } from './PursuitSession.js';
import { PursuitView } from './PursuitView.js';
import { PursuitHUD } from './PursuitHUD.js';
import { PursuitResult } from './PursuitResult.js';
import { PursuitAudio } from './PursuitAudio.js';
import { CarDamageLook } from './carDamage.js';
import { PursuitOnline } from './PursuitOnline.js';
import { CAUSES, POWERUPS } from './config.js';

export class PursuitMode {
  constructor(game) {
    this.game = game;
    this.hud = new PursuitHUD(game.hud.element);
    this.results = new PursuitResult(game.uiRoot, {
      again: () => (game.online ? game.mp.toLobby() : game.startSession('pursuit')),
      menu: () => game.toMenu()
    });
    this.audio = new PursuitAudio(game.audio);
    this.session = null;
    this.view = null;
    this.online = null; // PursuitOnline selama ronde online
  }

  get active() {
    return !!this.session;
  }

  // Dipanggil setelah peta METROPOLIS dan mobil pemain siap.
  // `controller` = MultiplayerController bila ronde dimainkan online.
  start(controller = null) {
    this.stop();
    const game = this.game;
    this.session = new PursuitSession({
      world: game.map.collision, graph: game.map.graph, player: game.car.physics,
      quality: game.settings.quality, emit: (name, data) => this.onEvent(name, data), remote: !!controller
    });
    this.online = controller ? new PursuitOnline(this, controller) : null;
    this.online?.attach(this.session);
    this.view = new PursuitView(game.scenes.world, { quality: game.settings.quality, world: game.map.collision });
    this.damageLook = new CarDamageLook(game.car);
    this.hud.reset(controller ? 0 : game.data.pursuit.score);
    this.online?.refresh();
    game.hud.element.classList.add('pursuit');
    this.wasAirborne = false;
    this.endTimer = 0;
  }

  onEvent(name, data) {
    const { hud, audio, view, game } = this;
    view?.event(name, data, game.car.render);
    if (name === 'popup') {
      hud.popup(data.label, data.points, data.multiplier);
      audio.popup(data.multiplier);
    } else if (name === 'comboLost') hud.popup('COMBO PUTUS', 0, 1, 'warn');
    else if (name === 'level') {
      hud.banner(`TINGKAT ANCAMAN ${data.level}`, data.banner, data.color);
      audio.levelUp(data.level);
    } else if (name === 'drop') {
      hud.popup(`KIRIMAN ${POWERUPS[data.type].name}`, 0, 1, 'item');
      audio.drop();
    } else if (name === 'powerup') {
      hud.popup(data.def.name, 0, 1, 'item');
      audio.pickup(data.type);
    } else if (name === 'powerEnd') audio.powerEnd();
    else if (name === 'damage') {
      hud.damageFlash();
      if (data.amount > 0) game.audio.crash(6 + data.amount * 0.6);
    } else if (name === 'shieldHit') audio.shieldHit();
    else if (name === 'pulseWarn') {
      audio.pulseWarn();
      hud.popup('LEDAKAN ENERGI!', 0, 1, 'warn');
    } else if (name === 'pulse') audio.pulse();
    else if (name === 'nearMiss' && data.key === 'NEAR MISS') audio.horn();
    else if (name === 'gameover') this.finish(data);
  }

  // Ronde selesai: simpan rekor lalu tampilkan hasil setelah jeda singkat.
  finish(result) {
    const { session, online } = this;
    // Online: rekor dan koin menunggu hasil resmi dari server.
    const saved = online ? null : this.reward(result);
    const confirmed = online?.report(result);
    this.audio.silence();
    this.audio.gameOver();
    this.hud.banner('RONDE SELESAI', `${CAUSES[result.cause] ?? 'SELESAI'}!`, '#e0201b');
    this.endTimer = setTimeout(async () => {
      this.endTimer = 0;
      await confirmed;
      if (this.session !== session) return;
      this.game.showPursuitResult();
      if (online) this.showConfirmed();
      else this.results.show(result, saved, this.game.data.pursuit);
    }, result.cause === 'surrender' ? 150 : 1700);
  }

  reward(result) {
    const saved = this.game.storage.submitPursuit(result);
    this.game.data.coins += Math.floor(result.score / 250);
    this.game.storage.save();
    return saved;
  }

  // Layar hasil online: angka resmi dari server (atau angka sementara bila belum terkonfirmasi).
  showConfirmed() {
    const { online } = this;
    const result = online.result ?? this.session.result;
    let saved = { flags: {}, place: null, board: this.game.data.pursuit.board };
    if (online.result && !online.restored && !online.rewarded) {
      online.rewarded = true;
      saved = this.reward(online.result);
    }
    this.results.show(result, saved, this.game.data.pursuit, {
      confirmed: !!online.result,
      match: online.view(),
      loadBoard: () => online.leaderboard()
    });
  }

  fixed(dt) {
    const session = this.session;
    if (!session) return;
    this.view.savePrevious(session);
    const physics = this.game.car.physics;
    if (!session.over) {
      session.update(dt);
      // Efek pendaratan setelah lompatan.
      if (this.wasAirborne && !physics.airborne) this.view.event('jump', null, this.game.car.render);
      this.wasAirborne = physics.airborne;
    }
    this.online?.update(dt);
  }

  render(alpha, dt) {
    const session = this.session;
    if (!session) return;
    const car = this.game.car.render;
    this.view.update(dt, alpha, session, car, this.game.car.physics, this.game.renderer.webgl.domElement.height);
    this.damageLook.update(session.damage.body);
    this.hud.update(session, car);
    if (dt <= 0) return;
    let nearest = null;
    for (const unit of session.director.units) if (!unit.retire && (!nearest || unit.distance < nearest.distance)) nearest = unit;
    for (const saucer of session.director.saucers) if (!saucer.retire && (!nearest || saucer.distance < nearest.distance)) nearest = saucer;
    let traffic = 999;
    for (const vehicle of session.traffic.vehicles) traffic = Math.min(traffic, vehicle.distance ?? 999);
    this.audio.update(dt, {
      active: !session.over && this.game.state.is('playing'),
      family: nearest?.family, distance: nearest?.distance ?? 999, traffic,
      speed: nearest?.physics?.forwardSpeed ?? 30, frozen: nearest?.frozen > 0,
      nitro: session.powerups.has('nitro') && this.game.input.state.throttle > 0
    });
  }

  // Titik untuk peta mini: pengejar merah/hijau, lalu lintas abu-abu, item kuning.
  minimapDots() {
    const session = this.session;
    const dots = [];
    if (!session) return dots;
    for (const v of session.traffic.vehicles) dots.push({ x: v.x, z: v.z, color: '#9aa1ab', radius: 3 });
    for (const drop of session.powerups.drops) {
      dots.push({ x: drop.x, z: drop.z, color: '#ffd21f', radius: 7, edge: true });
    }
    const colors = { police: '#3a7bff', fbi: '#ff4a3d', military: '#8fbf3f', alien: '#37f7c8' };
    for (const unit of session.director.units) {
      dots.push({ x: unit.physics.x, z: unit.physics.z, color: colors[unit.family], radius: 6, edge: !unit.retire });
    }
    for (const s of session.director.saucers) dots.push({ x: s.x, z: s.z, color: colors.alien, radius: 8, edge: true });
    // Pemain lain selalu terlihat arahnya.
    if (this.online) for (const dot of this.online.controller.minimapDots()) dots.push({ ...dot, radius: 7, edge: true });
    return dots;
  }

  pause() {
    this.audio.silence();
  }

  surrender() {
    this.session?.surrender();
  }

  // Keluar dari mode: bersihkan semua yang menempel di scene dan mobil.
  stop() {
    clearTimeout(this.endTimer);
    this.endTimer = 0;
    this.results.hide();
    if (!this.session) return;
    this.session.player.mods = { accel: 1, top: 1, grip: 1, thrust: 0 };
    this.session = null;
    this.online = null;
    this.view.dispose();
    this.view = null;
    this.damageLook.dispose();
    this.damageLook = null;
    this.audio.dispose();
    this.hud.hide();
    this.game.hud.element.classList.remove('pursuit');
  }
}
