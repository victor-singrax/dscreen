import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from './app.ts';

const origin = 'https://dscreen.example';
const config = { apiKey: 'devkey', apiSecret: 'secret', livekitUrl: 'ws://localhost:7880', origins: [origin], discord: { clientId: '100000000000000001', clientSecret: 'teste', publicOrigin: origin } };
const identify = async () => ({ accessToken: 'oauth-test', user: { id: '123456789012345678', name: 'Pessoa Discord', avatar: null } });
const presence = { listRooms: async () => [] };

test('canal Discord cria sala pública persistente, com nome atualizado e entrada por nick', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dscreen-shared-'));
  const persistent = { ...config, roomsFile: join(directory, 'rooms.json') };
  let app = await buildApp(persistent, false, presence, identify);
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
  try {
    const auth = await post('/api/discord/auth', { code: 'teste', instanceId: 'sessao-1', channelId: '333456789012345678' });
    assert.equal(auth.statusCode, 200); const session = auth.json(); const id = session.room.id;
    assert.equal((await post('/api/discord/channel-name', { token: session.token, name: '  Geral  ' })).statusCode, 200);
    const reopened = (await post('/api/discord/auth', { code: 'teste', instanceId: 'sessao-2', channelId: '333456789012345678' })).json();
    assert.equal(reopened.room.id, id); assert.equal(reopened.room.name, 'Geral');
    const another = (await post('/api/discord/auth', { code: 'teste', instanceId: 'sessao-3', channelId: '444456789012345678', channelName: 'Geral' })).json();
    assert.notEqual(another.room.id, id);
    const room = (await app.inject('/api/rooms')).json().rooms.find((room: { id: string }) => room.id === id);
    assert.equal(room.name, 'Geral'); assert.equal(room.transport, 'relay'); assert.equal(room.protected, false); assert.equal(room.participants, 0);
    const browser = await post('/api/token', { name: 'Ana', room: id });
    assert.equal(browser.statusCode, 200); assert.equal(browser.json().transport, 'relay'); assert.equal(browser.json().user.name, 'Ana');
    assert.equal((await post('/api/discord/channel-name', { token: browser.json().token, name: 'Outro nome' })).statusCode, 403);
    await app.close(); app = await buildApp(persistent, false, presence, identify);
    assert.equal((await post('/api/token', { name: 'Ana', room: id })).json().room.name, 'Geral');
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('visitante e Activity compartilham participantes e mídia nos dois sentidos', async () => {
  const app = await buildApp(config, false, presence, identify);
  const sockets: Array<Awaited<ReturnType<typeof app.injectWS>>> = [];
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
  try {
    const activity = (await post('/api/discord/auth', { code: 'teste', instanceId: 'sessao', channelId: '333456789012345678', channelName: 'Geral' })).json();
    const browser = (await post('/api/token', { name: 'Visitante', room: activity.room.id })).json();
    const connect = async (token: string) => {
      const socket = await app.injectWS('/api/discord/relay', { headers: { origin }, socket: { remoteAddress: '127.0.0.1' } as import('node:net').Socket }); sockets.push(socket);
      const ready = once(socket, 'message'); socket.send(JSON.stringify({ type: 'join', token })); await ready; return socket;
    };
    const viewerA = await connect(activity.token); const viewerB = await connect(browser.token);
    const observed = new Promise<void>(resolve => viewerA.on('message', (raw, binary) => { if (!binary) { const state = JSON.parse(raw.toString()); if (state.type === 'state' && state.people?.some((person: { name: string }) => person.name === 'Visitante')) resolve(); } }));
    const publisher = async (token: string) => {
      const link = (await post('/api/discord/capture-link', { token })).json().url;
      const capture = (await post('/api/discord/capture-session', { token: new URLSearchParams(new URL(link).hash.slice(1)).get('ticket') })).json();
      return connect(capture.token);
    };
    const fromA = await publisher(activity.token); await observed;
    assert.equal((await app.inject('/api/rooms')).json().rooms.find((r: { id: string }) => r.id === activity.room.id).participants, 2);
    const transfer = async (source: Awaited<ReturnType<typeof connect>>, target: Awaited<ReturnType<typeof connect>>, owner: string) => {
      const announced = new Promise<string>(resolve => target.on('message', (raw, binary) => { if (!binary) { const message = JSON.parse(raw.toString()); const stream = message.streams?.find((stream: { user: { name: string } }) => stream.user.name === owner); if (stream) resolve(stream.id); } }));
      source.send(JSON.stringify({ type: 'start', video: { codec: 'vp8', codedWidth: 1280, codedHeight: 720 } }));
      const id = await announced; const key = once(source, 'message'); target.send(JSON.stringify({ type: 'watch', ids: [id] })); await key;
      const packet = Buffer.alloc(20); packet[0] = 1; packet[1] = 1; packet.writeDoubleBE(1000, 2);
      const received = once(target, 'message'); source.send(packet); const [raw, binary] = await received;
      assert.equal(binary, true); assert.equal(raw.subarray(0, 36).toString(), id);
    };
    await transfer(fromA, viewerB, 'Pessoa Discord');
    const fromB = await publisher(browser.token); await transfer(fromB, viewerA, 'Visitante');
  } finally { sockets.forEach(socket => socket.terminate()); await app.close(); }
});

