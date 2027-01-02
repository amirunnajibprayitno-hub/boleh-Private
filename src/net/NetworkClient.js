// Koneksi Socket.IO: status, permintaan dengan balasan, sinkronisasi jam server, dan ping.
import { io } from 'socket.io-client';
import { C, S } from '../../shared/protocol.js';

export function defaultServerUrl() {
  const configured = import.meta.env?.VITE_SERVER_URL;
  if (configured) return configured;
  const { protocol, hostname, port, origin } = window.location;
  if (protocol !== 'http:' && protocol !== 'https:') return 'http://localhost:3001';
  // Saat memakai Vite (dev/preview), server berjalan terpisah di port 3001.
  if (port === '5173' || port === '4173') return `${protocol}//${hostname}:3001`;
  return origin;
}

export function normalizeServerUrl(raw) {
  let text = String(raw || '').trim().replace(/\/+$/, '');
  if (!text) return '';
  if (!/^[a-z]+:\/\//i.test(text)) text = `${window.location.protocol === 'https:' ? 'https' : 'http'}://${text}`;
  return /^(https?|wss?):\/\/[^\s/?#]+$/i.test(text) ? text : null;
}

export class NetworkClient {
  constructor() {
    this.handlers = new Map();
    this.status = 'DISCONNECTED';
    this.socket = null;
    this.url = '';
    this.ping = null;
    this.offset = 0;
    this.samples = [];
    this.blocked = false;
    // Halaman dengan kebijakan keamanan ketat (mis. artifact claude.ai) memblokir server luar.
    document.addEventListener('securitypolicyviolation', (event) => {
      if (event.effectiveDirective === 'connect-src' && this.url) {
        this.blocked = true;
        this.socket?.disconnect(); // diblokir kebijakan halaman: percobaan ulang percuma
        this.setStatus('DISCONNECTED');
      }
    });
  }

  on(event, handler) {
    this.handlers.set(event, handler);
  }

  dispatch(event, data) {
    this.handlers.get(event)?.(data);
  }

  setStatus(status) {
    if (this.status === status) return;
    this.status = status;
    if (status !== 'ONLINE') this.ping = null;
    this.dispatch('status', status);
  }

  get online() {
    return this.status === 'ONLINE';
  }

  connect(url) {
    if (this.socket && this.url === url) {
      if (!this.socket.connected) this.socket.connect();
      return;
    }
    this.disconnect();
    this.url = url;
    this.blocked = false;
    const socket = io(url, {
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
      timeout: 8000
    });
    this.socket = socket;
    this.wasOnline = false;
    this.setStatus('CONNECTING');
    socket.on('connect', () => {
      this.wasOnline = true;
      this.samples = [];
      this.sync().then(() => {
        if (this.socket !== socket || !socket.connected) return;
        this.setStatus('ONLINE');
        this.dispatch('connected');
      });
    });
    const lost = () => this.setStatus(this.wasOnline && socket.active ? 'RECONNECTING' : 'DISCONNECTED');
    socket.on('disconnect', lost);
    socket.on('connect_error', lost);
    socket.io.on('reconnect_attempt', () => this.setStatus(this.wasOnline ? 'RECONNECTING' : 'CONNECTING'));
    for (const event of Object.values(S)) socket.on(event, (data) => this.dispatch(event, data));
    this.timer = setInterval(() => this.sync(), 2000);
  }

  disconnect() {
    clearInterval(this.timer);
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.url = '';
    this.setStatus('DISCONNECTED');
  }

  // Selisih jam diambil dari sampel dengan waktu bolak-balik terkecil.
  async sync() {
    if (!this.socket?.connected) return;
    const sent = Date.now();
    const reply = await this.request(C.timeSync, {}, 4000);
    if (!reply.ok) return;
    const rtt = Date.now() - sent;
    this.ping = rtt;
    this.samples.push({ rtt, offset: reply.serverTime + rtt / 2 - Date.now() });
    if (this.samples.length > 8) this.samples.shift();
    this.offset = this.samples.reduce((best, s) => (s.rtt < best.rtt ? s : best)).offset;
    this.dispatch('ping', rtt);
  }

  serverNow() {
    return Date.now() + this.offset;
  }

  request(event, data = {}, timeout = 8000) {
    return new Promise((resolve) => {
      if (!this.socket?.connected) {
        resolve({ ok: false, error: 'OFFLINE', message: 'CONNECTION LOST — belum tersambung ke server.' });
        return;
      }
      this.socket.timeout(timeout).emit(event, data, (error, reply) => {
        resolve(error ? { ok: false, error: 'TIMEOUT', message: 'Server tidak menjawab. Coba lagi.' } : reply);
      });
    });
  }

  // Posisi yang basi tidak perlu diantre saat jaringan tersendat.
  send(event, data) {
    this.socket?.volatile.emit(event, data);
  }

  // Tanpa balasan tetapi tidak volatile: untuk pesan yang menyusul paket posisi di frame yang sama,
  // karena paket volatile kedua akan selalu terbuang. Tidak diantre saat terputus.
  post(event, data) {
    if (this.socket?.connected) this.socket.emit(event, data);
  }
}
