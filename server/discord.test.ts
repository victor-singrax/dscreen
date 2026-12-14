import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { once } from 'node:events';
import { ActivitySessions, registerDiscord } from './discord.ts';

test('links de captura são temporários, de uso único e limitados ao usuário e à instância', () => {
  const sessions = new ActivitySessions(); const user = { id: '123456789012345678', name: 'Pessoa', avatar: null };
  const viewer = sessions.issue({ user, room: 'instancia-a', role: 'viewer' });
  const link = sessions.captureLink(viewer)!; const publisher = sessions.consume(link)!;
  assert.equal(sessions.get(publisher, 'publisher')?.room, 'instancia-a');
  assert.deepEqual(sessions.get(publisher)?.user, user);
  assert.equal(sessions.consume(link), undefined);
  assert.equal(sessions.captureLink(publisher), undefined);
  assert.equal(sessions.get('falso'), undefined);
  const expiring = sessions.captureLink(viewer)!;
  for (const entry of sessions.links.values()) entry.expires = Date.now() - 1;
  assert.equal(sessions.consume(expiring), undefined);
});

test('Activity confirma a identidade no backend, isola instâncias e repassa mídia somente após watch', async () => {
  const app = Fastify(); const origin = 'https://dscreen.example';
  await registerDiscord(app, { clientId: '100000000000000001', clientSecret: 'segredo-de-teste', publicOrigin: origin }, async (_config, code) => ({ accessToken: 'oauth-test', user: { id: code === 'pessoa-b' ? '223456789012345678' : '123456789012345678', name: 'Nome confirmado', avatar: null } }));
  await app.ready(); const sockets: Array<Awaited<ReturnType<typeof app.injectWS>>> = [];
  try {
    const auth = async (instanceId: string, code = 'pessoa-a') => (await app.inject({ method: 'POST', url: '/api/discord/auth', payload: { code, instanceId } })).json();
    const a = await auth('instancia-a'); const other = await auth('instancia-b', 'pessoa-b');
    assert.equal(a.user.name, 'Nome confirmado');
    assert.equal((await app.inject({ method: 'POST', url: '/api/discord/auth', payload: { code: 'x', instanceId: 'a', user: { name: 'Nome falso' } } })).json().user.name, 'Nome confirmado');
    const capture = (await app.inject({ method: 'POST', url: '/api/discord/capture-link', payload: { token: a.token } })).json();
    const ticket = new URL(capture.url).hash.split('=')[1];
    assert.ok(capture.url.startsWith(`${origin}/discord-share.html#ticket=`));
    const claim = await app.inject({ method: 'POST', url: '/api/discord/capture-session', payload: { token: ticket } });
    const publishToken = claim.json().token; assert.equal(claim.statusCode, 200);
    assert.equal((await app.inject({ method: 'POST', url: '/api/discord/capture-session', payload: { token: ticket } })).statusCode, 401);
    const connect = async (token: string) => {
      const socket = await app.injectWS('/api/discord/relay', { headers: { origin } }); sockets.push(socket);
      const ready = once(socket, 'message'); socket.send(JSON.stringify({ type: 'join', token })); await ready; return socket;
    };
    const viewer = await connect(a.token); const stranger = await connect(other.token); const publisher = await connect(publishToken);
    let aStreams: Array<{ id: string }> = []; let foreignStreams = 0; let aFrames = 0; let foreignFrames = 0;
    viewer.on('message', (data, binary) => { if (binary) aFrames++; else { const value = JSON.parse(data.toString()); if (value.type === 'state') aStreams = value.streams; } });
    stranger.on('message', (data, binary) => { if (binary) foreignFrames++; else { const value = JSON.parse(data.toString()); if (value.type === 'state') foreignStreams = value.streams.length; } });
    const waitState = once(viewer, 'message'); publisher.send(JSON.stringify({ type: 'start', video: { codec: 'vp8', codedWidth: 1920, codedHeight: 1080 } })); await waitState;
    assert.equal(aStreams.length, 1); assert.equal(foreignStreams, 0);
    const packet = Buffer.alloc(20); packet[0] = 1; packet[1] = 1; packet.writeDoubleBE(1000, 2);
    publisher.send(packet); await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(aFrames, 0);
    const key = once(publisher, 'message'); viewer.send(JSON.stringify({ type: 'watch', ids: [aStreams[0].id] })); await key;
    const frame = once(viewer, 'message'); publisher.send(packet); const [data, binary] = await frame;
    assert.equal(binary, true); assert.equal(data.length, 56); assert.equal(aFrames, 1); assert.equal(foreignFrames, 0);
  } finally { sockets.forEach(socket => socket.terminate()); await app.close(); }
});

test('servidor sem credenciais mantém a Activity desligada e rejeita captura inválida', async () => {
  const app = Fastify(); await registerDiscord(app);
  try {
    assert.deepEqual((await app.inject('/api/discord/config')).json(), { enabled: false });
    assert.equal((await app.inject({ method: 'POST', url: '/api/discord/auth', payload: { code: 'x', instanceId: 'teste' } })).statusCode, 503);
    assert.equal((await app.inject({ method: 'POST', url: '/api/discord/capture-session', payload: { token: 'a'.repeat(43) } })).statusCode, 401);
  } finally { await app.close(); }
});


test('player destacado preserva identidade e sala sem permitir captura nem reutilizar o ticket', async () => {
  const app = Fastify(); const origin = 'https://dscreen.example';
  await registerDiscord(app, { clientId: '100000000000000001', clientSecret: 'test-only', publicOrigin: origin }, async () => ({ accessToken: 'test-only', user: { id: '123456789012345678', name: 'Pessoa Discord', avatar: null } }));
  const sockets: Array<Awaited<ReturnType<typeof app.injectWS>>> = [];
  const post = (path: string, token: string) => app.inject({ method: 'POST', url: '/api/discord/' + path, payload: { token } });
  const nextState = (socket: Awaited<ReturnType<typeof app.injectWS>>) => new Promise<any>(resolve => {
    const listener = (data: { toString(): string }, binary: boolean) => { if (!binary) { const value = JSON.parse(data.toString()); if (value.type === 'state') { socket.off('message', listener); resolve(value); } } };
    socket.on('message', listener);
  });
  const connect = async (token: string) => {
    const socket = await app.injectWS('/api/discord/relay', { headers: { origin } }); sockets.push(socket);
    const state = nextState(socket); socket.send(JSON.stringify({ type: 'join', token })); await state; return socket;
  };
  try {
    const auth = (await app.inject({ method: 'POST', url: '/api/discord/auth', payload: { code: 'test-only', instanceId: 'same-room' } })).json();
    const link = await post('viewer-link', auth.token); assert.equal(link.statusCode, 200);
    const url = new URL(link.json().url); assert.equal(url.pathname, '/watch.html');
    const ticket = new URLSearchParams(url.hash.slice(1)).get('ticket')!;
    assert.equal((await post('capture-session', ticket)).statusCode, 401);
    const claim = await post('viewer-session', ticket); assert.equal(claim.statusCode, 200);
    const watch = claim.json(); assert.deepEqual(watch.user, auth.user); assert.deepEqual(watch.room, auth.room);
    assert.equal((await post('viewer-session', ticket)).statusCode, 401);
    assert.equal((await post('capture-link', watch.token)).statusCode, 401);
    const capture = new URL((await post('capture-link', auth.token)).json().url);
    const captureTicket = new URLSearchParams(capture.hash.slice(1)).get('ticket')!;
    assert.equal((await post('viewer-session', captureTicket)).statusCode, 401);
    const publisher = (await post('capture-session', captureTicket)).json();
    assert.equal((await post('viewer-link', publisher.token)).statusCode, 401);
    const activity = await connect(auth.token); const changed = nextState(activity);
    await connect(watch.token); const state = await changed;
    assert.deepEqual(state.people, [auth.user]); assert.equal(state.room.id, auth.room.id);
  } finally { sockets.forEach(socket => socket.terminate()); await app.close(); }
});

test('ticket de player expira e não pode elevar permissão para transmitir', () => {
  const sessions = new ActivitySessions(); const user = { id: '123456789012345678', name: 'Pessoa', avatar: null };
  const original = sessions.issue({ user, room: 'room', role: 'viewer' });
  const expired = sessions.viewerLink(original)!;
  for (const value of sessions.links.values()) value.expires = Date.now() - 1;
  assert.equal(sessions.consume(expired, 'viewer'), undefined);
  const ticket = sessions.viewerLink(original)!; const viewer = sessions.consume(ticket, 'viewer')!;
  assert.equal(sessions.get(viewer, 'publisher'), undefined);
  assert.equal(sessions.captureLink(viewer), undefined);
  assert.ok(sessions.viewerLink(viewer));
});

test('publisher retoma o mesmo identificador após queda e responde ao heartbeat', async () => {
  const app = Fastify(); const origin = 'https://dscreen.example';
  await registerDiscord(app, { clientId: '100000000000000001', clientSecret: 'test-only', publicOrigin: origin }, async () => ({ accessToken: 'test-only', user: { id: '123456789012345678', name: 'Pessoa', avatar: null } }));
  const sockets: Array<Awaited<ReturnType<typeof app.injectWS>>> = [];
  const post = (path: string, token: string) => app.inject({ method: 'POST', url: '/api/discord/' + path, payload: { token } });
  const next = (socket: Awaited<ReturnType<typeof app.injectWS>>, type: string) => new Promise<any>(resolve => {
    const listener = (data: { toString(): string }, binary: boolean) => { if (!binary) { const value = JSON.parse(data.toString()); if (value.type === type) { socket.off('message', listener); resolve(value); } } }; socket.on('message', listener);
  });
  const connect = async (token: string) => { const socket = await app.injectWS('/api/discord/relay', { headers: { origin } }); sockets.push(socket); const ready = next(socket, 'ready'); socket.send(JSON.stringify({ type: 'join', token })); await ready; return socket; };
  try {
    const auth = (await app.inject({ method: 'POST', url: '/api/discord/auth', payload: { code: 'test-only', instanceId: 'recover' } })).json();
    const ticket = new URLSearchParams(new URL((await post('capture-link', auth.token)).json().url).hash.slice(1)).get('ticket')!;
    const claim = (await post('capture-session', ticket)).json(); const viewer = await connect(auth.token); let publisher = await connect(claim.token);
    const start = { type: 'start', video: { codec: 'vp8', codedWidth: 1280, codedHeight: 720 } };
    let changed = next(viewer, 'state'); publisher.send(JSON.stringify(start)); const before = await changed; const id = before.streams[0].id;
    const pong = next(publisher, 'pong'); publisher.send(JSON.stringify({ type: 'ping' })); await pong;
    changed = next(viewer, 'state'); publisher.terminate(); await changed;
    publisher = await connect(claim.token); changed = next(viewer, 'state'); publisher.send(JSON.stringify(start)); const after = await changed;
    assert.equal(after.streams[0].id, id); assert.equal(after.people.length, 1);
  } finally { sockets.forEach(socket => socket.terminate()); await app.close(); }
});
