import { StreamMeter } from './streamStats';
import type { RelayState } from './activityMedia';
export type RelayStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';
interface RelayOptions {
  url?: string; createSocket?: (url: string) => WebSocket; events?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  isOnline?: () => boolean; retryDelays?: readonly number[]; heartbeatMs?: number; timeoutMs?: number;
}
export class ActivityRelay {
  socket!: WebSocket;
  consumers = new Map<string, (packet: DataView) => void>();
  private meters = new Map<string, StreamMeter>();
  private resumeListeners = new Set<() => void>();
  private stopped = false; private authenticated = false; private attempts = 0; private lastPong = 0;
  private retryTimer?: ReturnType<typeof setTimeout>; private connectTimer?: ReturnType<typeof setTimeout>; private heartbeat?: ReturnType<typeof setInterval>;
  private publication?: unknown; private resolveReady!: () => void; private rejectReady!: (reason: Error) => void;
  private url: string; private events: RelayOptions['events'];
  status: RelayStatus = 'connecting';
  ready: Promise<void>;
  onKeyframe?: () => void; onClosed?: () => void; onStatus?: (status: RelayStatus) => void;
  onDiagnostic?: (message: string) => void;
  onBandwidthLimit?: () => boolean;
  get isConnected() { return this.authenticated && this.socket.readyState === 1; }
  constructor(private token: string, private onState: (state: RelayState) => void, private onError: (message: string) => void, private options: RelayOptions = {}) {
    if (options.url) this.url = options.url;
    else { const prefix = new URLSearchParams(location.search).has('frame_id') ? '/.proxy' : ''; const url = new URL(`${prefix}/api/discord/relay`, location.href); url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'; this.url = url.toString(); }
    this.events = options.events ?? window;
    this.ready = new Promise((resolve, reject) => { this.resolveReady = resolve; this.rejectReady = reject; });
    void this.ready.catch(() => {});
    this.events.addEventListener('online', this.online);
    this.events.addEventListener('offline', this.offline);
    this.connect();
  }
  streamMeter(id: string) { let meter = this.meters.get(id); if (!meter) { meter = new StreamMeter(); this.meters.set(id, meter); } return meter; }
  onResume(listener: () => void) { this.resumeListeners.add(listener); return () => this.resumeListeners.delete(listener); }
  private setStatus(status: RelayStatus) { this.status = status; this.onStatus?.(status); }
  private online = () => { if (!this.stopped && !this.isConnected) { clearTimeout(this.retryTimer); if (this.socket?.readyState === 0) return; this.connect(); } };
  private offline = () => { if (!this.stopped) { if (this.socket) this.breakConnection(this.socket); } };
  private clearConnectionTimers() { clearTimeout(this.connectTimer); clearInterval(this.heartbeat); }
  private connect() {
    if (this.stopped) return;
    clearTimeout(this.retryTimer); this.clearConnectionTimers(); this.authenticated = false;
    let socket: WebSocket;
    try { socket = (this.options.createSocket ?? (url => new WebSocket(url)))(this.url); }
    catch { this.scheduleRetry(); return; }
    const previous = this.socket; this.socket = socket; previous?.close(); socket.binaryType = 'arraybuffer';
    this.connectTimer = setTimeout(() => { if (!this.stopped && socket === this.socket) { this.onDiagnostic?.('Tempo limite ao conectar com o servidor.'); this.breakConnection(socket); } }, this.options.timeoutMs ?? 12000);
    socket.onopen = () => { if (!this.stopped && socket === this.socket) socket.send(JSON.stringify({ type: 'join', token: this.token })); };
    socket.onmessage = event => {
      if (this.stopped || socket !== this.socket) return;
      if (typeof event.data !== 'string') {
        if (!this.authenticated) return;
        const data = event.data as ArrayBuffer; if (data.byteLength < 46) return;
        const id = new TextDecoder().decode(new Uint8Array(data, 0, 36)); this.consumers.get(id)?.(new DataView(data, 36)); return;
      }
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'ready') {
          clearTimeout(this.connectTimer); this.authenticated = true; this.attempts = 0; this.lastPong = Date.now();
          for (const listener of this.resumeListeners) listener();
          if (this.publication) { this.raw(this.publication); this.onKeyframe?.(); }
          this.raw({ type: 'watch', ids: [...this.consumers.keys()] });
          this.setStatus('connected'); this.onError(''); this.resolveReady();
          const interval = this.options.heartbeatMs ?? 5000;
          this.heartbeat = setInterval(() => {
            if (Date.now() - this.lastPong > interval * 3) { this.onDiagnostic?.('Servidor parou de responder.'); this.breakConnection(socket); }
            else this.raw({ type: 'ping' });
          }, interval);
        } else if (message.type === 'pong') this.lastPong = Date.now();
        else if (message.type === 'state') { this.onState(message); if (this.consumers.size) this.raw({ type: 'watch', ids: [...this.consumers.keys()] }); }
        else if (message.type === 'keyframe') this.onKeyframe?.();
      } catch { this.onError('Mensagem de transmissão inválida.'); }
    };
    socket.onclose = event => {
      if (this.stopped || socket !== this.socket) return;
      this.authenticated = false; this.clearConnectionTimers();
      this.onDiagnostic?.(`Conexão encerrada (${event.code}).`);
      if (event.code === 4008 && this.publication && this.onBandwidthLimit?.()) {
        this.scheduleRetry();
        return;
      }
      if ([4000, 4001, 4003, 4008].includes(event.code)) {
        const message = event.code === 4008 ? 'Limite de tráfego atingido. Reabra a transmissão e escolha um bitrate menor.' : event.code === 4001 ? 'Sessão inválida ou expirada. Reabra a transmissão pela sala.' : event.code === 4000 ? 'Outra aba iniciou esta transmissão.' : 'Conexão recusada pelo servidor. Reabra a sala para tentar novamente.';
        this.finish(message); return;
      }
      this.scheduleRetry();
    };
    socket.onerror = () => { /* onclose handles retries without showing transient errors. */ };
  }
  private breakConnection(socket: WebSocket) {
    if (this.stopped || socket !== this.socket) return;
    this.authenticated = false; this.clearConnectionTimers();
    socket.onopen = null; socket.onmessage = null; socket.onclose = null;
    socket.close(); this.scheduleRetry();
  }
  private scheduleRetry() {
    if (this.stopped) return;
    this.setStatus('reconnecting'); clearTimeout(this.retryTimer);
    const delays = this.options.retryDelays ?? [500, 1000, 2000, 4000, 8000, 10000];
    const delay = delays[Math.min(this.attempts++, delays.length - 1)] ?? 10000;
    this.retryTimer = setTimeout(() => { if ((this.options.isOnline ?? (() => navigator.onLine))()) this.connect(); else this.scheduleRetry(); }, delay);
  }
  private raw(value: unknown) { if (this.isConnected) this.socket.send(JSON.stringify(value)); }
  send(value: unknown) {
    const message = value as { type?: string };
    if (message.type === 'start') this.publication = value;
    else if (message.type === 'stop') this.publication = undefined;
    this.raw(value);
  }
  subscribe(id: string, receiver: (packet: DataView) => void) {
    this.consumers.set(id, receiver); this.raw({ type: 'watch', ids: [...this.consumers.keys()] });
    return () => { this.consumers.delete(id); this.raw({ type: 'watch', ids: [...this.consumers.keys()] }); };
  }
  packet(kind: number, chunk: EncodedVideoChunk | EncodedAudioChunk) {
    if (!this.isConnected || this.socket.bufferedAmount > 1000000) return;
    const data = new Uint8Array(10 + chunk.byteLength); const view = new DataView(data.buffer);
    view.setUint8(0, kind); view.setUint8(1, chunk.type === 'key' ? 1 : 0); view.setFloat64(2, chunk.timestamp); chunk.copyTo(data.subarray(10)); this.socket.send(data);
  }
  private finish(message?: string) {
    if (this.stopped) return;
    this.stopped = true; this.authenticated = false; clearTimeout(this.retryTimer); this.clearConnectionTimers();
    this.events?.removeEventListener('online', this.online); this.events?.removeEventListener('offline', this.offline);
    this.setStatus('closed'); this.rejectReady(new Error(message ?? 'Conexão encerrada.'));
    if (message) { this.onError(message); this.onClosed?.(); }
    this.socket?.close(1000); this.consumers.clear(); this.meters.clear(); this.resumeListeners.clear(); this.publication = undefined;
  }
  close() { this.finish(); }
}
