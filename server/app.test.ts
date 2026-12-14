import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, readConfig } from './app.ts';
const config = { apiKey: 'devkey', apiSecret: 'secret', livekitUrl: 'ws://localhost:7880', origins: ['http://localhost:5173'] };
const presence = { listRooms: async () => [{ name: 'sala-da-turma', numParticipants: 2 }] };
test('salas públicas, nick, senha opcional, isolamento e escopo dos tokens', async () => {
  const app = await buildApp(config, false, presence);
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
  try {
    const list = (await app.inject('/api/rooms')).json().rooms;
    assert.equal(list[0].participants, 2);
    const open = await post('/api/token', { name: 'Amigo', room: list[0].id }); assert.equal(open.statusCode, 200);
    const claims = JSON.parse(Buffer.from(open.json().token.split('.')[1], 'base64url').toString());
    assert.equal(claims.video.room, list[0].id); assert.equal(claims.video.roomAdmin, undefined);
    assert.deepEqual(claims.video.canPublishSources, ['microphone', 'camera', 'screen_share', 'screen_share_audio']);
    assert.equal((await post('/api/token', { name: '  ', room: list[0].id })).statusCode, 400);
    assert.equal((await post('/api/token', { name: 'Amigo', room: 'sala-inexistente' })).statusCode, 404);
    const locked = await post('/api/rooms', { name: 'Filmes da turma', password: 'pipoca-123' });
    assert.equal(locked.statusCode, 201); assert.equal(locked.json().room.protected, true);
    const room = locked.json().room.id;
    assert.equal((await post('/api/token', { name: 'Amigo', room })).statusCode, 401);
    assert.equal((await post('/api/token', { name: 'Amigo', room, password: 'errada' })).statusCode, 401);
    const entered = await post('/api/token', { name: 'Amigo', room, password: 'pipoca-123' }); assert.equal(entered.statusCode, 200);
    assert.equal(JSON.parse(Buffer.from(entered.json().token.split('.')[1], 'base64url').toString()).video.room, room);
    assert.equal((await post('/api/rooms', { name: 'filmes da turma' })).statusCode, 409);
    assert.equal((await post('/api/rooms', { name: 'Jogos', password: '' })).json().room.protected, false);
    assert.equal((await post('/api/rooms', { name: '  ' })).statusCode, 400);
    assert.equal((await post('/api/rooms', { name: 'Curta', password: '123' })).statusCode, 400);
    const publicList = await app.inject('/api/rooms');
    assert.ok(!publicList.body.includes('pipoca-123')); assert.ok(!publicList.body.includes('passwordHash'));
    for (let i = 0; i < 20; i++) await post('/api/token', { name: 'Amigo', room, password: 'errada' });
    assert.equal((await post('/api/token', { name: 'Amigo', room, password: 'pipoca-123' })).statusCode, 429);
  } finally { await app.close(); }
});
test('persiste salas e hashes após reinício e impede criação duplicada concorrente', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dscreen-')); const persistent = { ...config, roomsFile: join(dir, 'rooms.json') };
  let app = await buildApp(persistent, false, presence);
  try {
    const results = await Promise.all([1, 2].map(() => app.inject({ method: 'POST', url: '/api/rooms', payload: { name: 'Sala persistente', password: 'uma-senha-de-teste' } })));
    assert.deepEqual(results.map(r => r.statusCode).sort(), [201, 409]);
    const id = results.find(r => r.statusCode === 201)!.json().room.id;
    const saved = JSON.parse(await readFile(persistent.roomsFile, 'utf8'));
    assert.ok(!JSON.stringify(saved).includes('uma-senha-de-teste'));
    saved.find((room: { id: string }) => room.id === 'sala-da-turma').name = 'Sala da turma';
    await writeFile(persistent.roomsFile, JSON.stringify(saved));
    await app.close(); app = await buildApp(persistent, false, presence);
    const enter = await app.inject({ method: 'POST', url: '/api/token', payload: { name: 'Amigo', room: id, password: 'uma-senha-de-teste' } });
    assert.equal(enter.statusCode, 200);
    const restored = (await app.inject('/api/rooms')).json().rooms;
    assert.equal(restored.length, 2);
    assert.equal(restored.find((room: { id: string }) => room.id === 'sala-da-turma').name, 'Sala geral');
  } finally { await app.close(); await rm(dir, { recursive: true, force: true }); }
});
test('valida configuração sem senha geral e recusa credenciais de desenvolvimento em produção', () => {
  assert.equal(readConfig({ LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret', LIVEKIT_URL: config.livekitUrl, ALLOWED_ORIGINS: config.origins[0] }).apiKey, 'devkey');
  assert.throws(() => readConfig({ NODE_ENV: 'production', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret', LIVEKIT_URL: config.livekitUrl, ALLOWED_ORIGINS: config.origins[0] }));
});
