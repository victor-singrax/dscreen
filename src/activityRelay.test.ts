import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ActivityRelay } from './activityRelay';
class Socket {
  readyState = 0; binaryType = ''; bufferedAmount = 0; sent: any[] = [];
  onopen?: () => void; onmessage?: (event: { data: string | ArrayBuffer }) => void; onclose?: (event: { code: number }) => void; onerror?: () => void;
  constructor(private pong = true) { queueMicrotask(() => { this.readyState = 1; this.onopen?.(); }); }
  send(data: string | Uint8Array) {
    if (typeof data !== 'string') { this.sent.push(data); return; }
    const value = JSON.parse(data); this.sent.push(value);
    if (value.type === 'join') queueMicrotask(() => this.message({ type: 'ready' }));
    if (value.type === 'ping' && this.pong) queueMicrotask(() => this.message({ type: 'pong' }));
  }
  message(value: object) { this.onmessage?.({ data: JSON.stringify(value) }); }
  drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
  close(code = 1000) { if (this.readyState !== 3) this.drop(code); }
}
const until = async (predicate: () => boolean) => { const end = Date.now() + 1000; while (!predicate()) { if (Date.now() > end) throw new Error('Timed out'); await new Promise(resolve => setTimeout(resolve, 5)); } };
function setup(pong = true, heartbeatMs = 100000) {
  const sockets: Socket[] = []; const events = new EventTarget(); const errors: string[] = [];
  const relay = new ActivityRelay('same-token', () => {}, message => errors.push(message), {
    url: 'ws://test/relay', createSocket: () => { const socket = new Socket(pong); sockets.push(socket); return socket as unknown as WebSocket; },
    events: events as unknown as Window, isOnline: () => true, retryDelays: [5, 10], heartbeatMs, timeoutMs: 100000,
  });
  return { relay, sockets, events, errors };
}
test('reconnect restores authentication, watches and publication while keeping capture alive', async () => {
  const { relay, sockets } = setup(); let closed = 0; let keyframes = 0; let resets = 0;
  relay.onClosed = () => closed++; relay.onKeyframe = () => keyframes++; relay.onResume(() => resets++);
  try {
    await relay.ready; relay.subscribe('screen', () => {});
    const publication = { type: 'start', video: { codec: 'vp8', codedWidth: 1920, codedHeight: 1080 } }; relay.send(publication);
    sockets[0].drop(); assert.equal(relay.status, 'reconnecting');
    await until(() => sockets.length === 2 && relay.isConnected);
    assert.deepEqual(sockets[1].sent[0], { type: 'join', token: 'same-token' });
    assert.ok(sockets[1].sent.some(value => value.type === 'watch' && value.ids.includes('screen')));
    assert.ok(sockets[1].sent.some(value => value.type === 'start'));
    assert.equal(closed, 0); assert.equal(keyframes, 1); assert.equal(resets, 2);
    sockets[0].onclose?.({ code: 4001 }); assert.equal(relay.status, 'connected');
  } finally { relay.close(); }
});
test('stopping while offline does not restart sharing and leaving cancels retries', async () => {
  const { relay, sockets, events } = setup();
  await relay.ready; relay.send({ type: 'start', video: {} }); sockets[0].drop(); relay.send({ type: 'stop' });
  await until(() => sockets.length === 2 && relay.isConnected);
  assert.equal(sockets[1].sent.some(value => value.type === 'start'), false);
  sockets[1].drop(); relay.close(); events.dispatchEvent(new Event('online'));
  await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(sockets.length, 2);
});
test('expired or rejected sessions stop retrying with an actionable error', async () => {
  const { relay, sockets, errors } = setup(); let closed = 0; relay.onClosed = () => closed++;
  await relay.ready; sockets[0].drop(4001);
  await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(sockets.length, 1); assert.equal(closed, 1);
  assert.equal(relay.status, 'closed'); assert.match(errors.at(-1)!, /sessão inválida ou expirada.*reabra/i);
});
test('heartbeat detects a silent broken connection and retries without stopping capture', async () => {
  const { relay, sockets } = setup(false, 10); let closed = 0; relay.onClosed = () => closed++;
  try { await relay.ready; await until(() => sockets.length >= 2 && relay.isConnected); assert.equal(closed, 0); }
  finally { relay.close(); }
});
