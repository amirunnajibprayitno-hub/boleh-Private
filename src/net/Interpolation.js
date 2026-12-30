// Penghalus posisi pemain lain: simpan snapshot, tampilkan sedikit di belakang waktu server,
// interpolasi di antaranya, dan ekstrapolasi terbatas bila paket terlambat.
export const MAX_EXTRAPOLATION = 250;
const SNAP_DISTANCE = 30;

const lerp = (a, b, k) => a + (b - a) * k;
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export class SnapshotBuffer {
  constructor() {
    this.list = [];
    this.age = 80; // perkiraan umur snapshot saat tiba (ms)
    this.delay = 140;
  }

  push(snapshot, serverNow = snapshot.t) {
    const last = this.list[this.list.length - 1];
    if (last && snapshot.t <= last.t) return false;
    this.list.push(snapshot);
    if (this.list.length > 40) this.list.shift();
    const age = Math.max(0, serverNow - snapshot.t);
    this.age = Math.max(age, this.age * 0.97 + age * 0.03);
    return true;
  }

  // Jeda tampil menyesuaikan kualitas jaringan secara perlahan agar gerakan tidak melompat.
  sample(serverNow) {
    const target = Math.min(400, Math.max(100, this.age + 70));
    this.delay += Math.max(-1, Math.min(2, target - this.delay));
    return this.at(serverNow - this.delay);
  }

  at(time) {
    const list = this.list;
    if (!list.length) return null;
    if (time <= list[0].t) return list[0];
    for (let i = list.length - 2; i >= 0; i--) {
      const a = list[i];
      if (a.t > time) continue;
      const b = list[i + 1];
      if (b.t < time) break;
      const k = (time - a.t) / (b.t - a.t);
      if (Math.hypot(b.x - a.x, b.z - a.z) > SNAP_DISTANCE) return k < 0.5 ? a : b; // reset / teleport
      return {
        t: time, x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k),
        yaw: lerpAngle(a.yaw, b.yaw, k), v: lerp(a.v, b.v, k), f: b.f
      };
    }
    const last = list[list.length - 1];
    const dt = Math.min(MAX_EXTRAPOLATION, time - last.t) / 1000;
    return { ...last, x: last.x + Math.sin(last.yaw) * last.v * dt, z: last.z + Math.cos(last.yaw) * last.v * dt };
  }
}
