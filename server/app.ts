import { registerObs } from './obs.ts';
import { registerDiscord, discordIdentity, type DiscordConfig } from './discord.ts';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { randomUUID } from 'node:crypto';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { RoomConflict, RoomStore } from './rooms.ts';

export interface Config { apiKey: string; apiSecret: string; livekitUrl: string; origins: string[]; roomsFile?: string; livekitInternalUrl?: string; discord?: DiscordConfig; obsEnabled?: boolean; obsRelayEnabled?: boolean; obsWhipEnabled?: boolean }
export function readConfig(env = process.env): Config {
  if (!env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET || !env.LIVEKIT_URL) throw new Error('Configure LIVEKIT_API_KEY, LIVEKIT_API_SECRET e LIVEKIT_URL.');
  const url = new URL(env.LIVEKIT_URL);
  if (!['ws:', 'wss:'].includes(url.protocol)) throw new Error('LIVEKIT_URL deve começar com ws:// ou wss://.');
  if (env.NODE_ENV === 'production' && (url.protocol !== 'wss:' || env.LIVEKIT_API_SECRET.length < 32 || env.LIVEKIT_API_KEY === 'devkey')) throw new Error('Produção exige WSS e credenciais LiveKit próprias, com secret de 32 caracteres ou mais.');
  const origins = (env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origins.length || origins.includes('*')) throw new Error('Defina ALLOWED_ORIGINS com os endereços exatos do frontend.');
  const discord = env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET && env.DISCORD_PUBLIC_ORIGIN ? { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET, publicOrigin: new URL(env.DISCORD_PUBLIC_ORIGIN).origin } : undefined;
  if (discord && (!/^\d{15,22}$/.test(discord.clientId) || (env.NODE_ENV === 'production' && !discord.publicOrigin.startsWith('https://')))) throw new Error('Configuração Discord inválida.');
  return { discord, obsEnabled: env.OBS_ENABLED === 'true', obsRelayEnabled: env.OBS_RELAY_ENABLED === 'true', obsWhipEnabled: env.OBS_WHIP_ENABLED === 'true', apiKey: env.LIVEKIT_API_KEY, apiSecret: env.LIVEKIT_API_SECRET, livekitUrl: url.toString(), origins, roomsFile: env.ROOMS_FILE ?? './data/rooms.json', livekitInternalUrl: env.LIVEKIT_INTERNAL_URL };
}
interface Presence { listRooms(): Promise<Array<{ name: string; numParticipants: number }>> }
const passwordProperty = { type: 'string', maxLength: 128 };
export async function buildApp(config: Config, logger = false, presence?: Presence, identify?: typeof discordIdentity) {
  const app = Fastify({ logger, bodyLimit: 4096, trustProxy: ['127.0.0.1', '::1'] });
  const rooms = new RoomStore(config.roomsFile); await rooms.load();
  const rtcUrl = new URL(config.livekitUrl); rtcUrl.protocol = rtcUrl.protocol === 'wss:' ? 'https:' : 'http:';
  const roomService = presence ?? new RoomServiceClient(config.livekitInternalUrl ?? rtcUrl.toString(), config.apiKey, config.apiSecret, { requestTimeout: 3 });
  let counts: Map<string, number> | null = null; let checkedAt = 0;
  let pendingPresence: Promise<void> | undefined;
  async function refreshPresence() {
    if (Date.now() - checkedAt < 5000) return;
    if (!pendingPresence) pendingPresence = (async () => {
      try { const active = await roomService.listRooms(); counts = new Map(active.map(r => [r.name, r.numParticipants])); }
      catch { counts = null; }
      finally { checkedAt = Date.now(); pendingPresence = undefined; }
    })();
    await pendingPresence;
  }
  await app.register(cors, { origin: [...config.origins, ...(config.discord ? [`https://${config.discord.clientId}.discordsays.com`] : [])], methods: ['POST', 'GET'] });
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
  app.addHook('onRequest', async (_req, reply) => { reply.header('Cache-Control', 'no-store'); });
  const relay = await registerDiscord(app, config.discord, identify, rooms, Boolean(config.discord && config.obsEnabled && config.obsRelayEnabled));
  if (config.obsEnabled) registerObs(app, config.livekitInternalUrl ?? rtcUrl.toString(), config.apiKey, config.apiSecret, config.obsRelayEnabled && config.discord ? relay : undefined, config.obsWhipEnabled);
  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/rooms', async () => {
    await refreshPresence();
    return { rooms: rooms.list().map(room => ({ ...room, participants: room.transport === 'relay' ? relay.participants(room.id) : counts ? counts.get(room.id) ?? 0 : null })) };
  });
  app.post<{ Body: { name: string; password?: string } }>('/api/rooms', {
    config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
    schema: { body: { type: 'object', required: ['name'], additionalProperties: false, properties: {
      name: { type: 'string', minLength: 1, maxLength: 48, pattern: '\\S' }, password: passwordProperty,
    } } },
  }, async (request, reply) => {
    const password = request.body.password ?? '';
    if (password && (password.length < 4 || !password.trim())) return reply.code(400).send({ error: 'A senha da sala deve ter pelo menos 4 caracteres.' });
    try { return reply.code(201).send({ room: { ...await rooms.create(request.body.name, password), participants: 0 } }); }
    catch (error) { if (error instanceof RoomConflict) return reply.code(409).send({ error: error.message }); throw error; }
  });
  app.post<{ Body: { name: string; room: string; password?: string } }>('/api/token', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { body: { type: 'object', required: ['name', 'room'], additionalProperties: false, properties: {
      name: { type: 'string', minLength: 1, maxLength: 32, pattern: '\\S' },
      room: { type: 'string', minLength: 3, maxLength: 48, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' }, password: passwordProperty,
    } } },
  }, async (request, reply) => {
    const room = rooms.get(request.body.room);
    if (!room) return reply.code(404).send({ error: 'Essa sala não existe. Escolha ou crie uma sala na lista.' });
    if (!await rooms.checkPassword(room.id, request.body.password ?? '')) return reply.code(401).send({ error: 'Senha da sala incorreta.' });
    if (room.kind === 'discord') {
      const session = relay.joinBrowser(room.id, request.body.name);
      if (!session) return reply.code(503).send({ error: 'A integração Discord está indisponível no momento.' });
      return session;
    }
    const token = new AccessToken(config.apiKey, config.apiSecret, { identity: randomUUID(), name: request.body.name.trim(), ttl: '10m' });
    token.addGrant({ roomJoin: true, room: room.id, canPublish: true, canSubscribe: true, canPublishData: false,
      canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] });
    let obsToken: string | undefined;
    if (config.obsEnabled) {
      const obs = new AccessToken(config.apiKey, config.apiSecret, {
        identity: token.identity, name: request.body.name.trim(), ttl: '12h', metadata: 'dscreen-obs',
      });
      obs.addGrant({ room: room.id, roomJoin: false, canPublish: false, canSubscribe: false, canPublishData: false });
      obsToken = await obs.toJwt();
    }
    return { token: await token.toJwt(), serverUrl: config.livekitUrl, obsToken, ...(obsToken && config.obsWhipEnabled && { obsWhip: true }), room: { id: room.id, name: room.name } };
  });
  return app;
}



