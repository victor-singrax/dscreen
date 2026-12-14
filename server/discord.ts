import { RoomStore } from './rooms.ts';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import type { WebSocket } from 'ws';

export interface DiscordConfig { clientId: string; clientSecret: string; publicOrigin: string }
export interface DiscordUser { id: string; name: string; avatar: string | null }
export interface VideoConfig { codec: 'vp8'; codedWidth: number; codedHeight: number }
export interface AudioConfig { codec: 'opus'; sampleRate: 48000; numberOfChannels: 1 | 2 }
interface Grant { user: DiscordUser; room: string; role: 'viewer' | 'publisher'; canPublish?: boolean; source?: 'camera'; streamId?: string; expires: number }
interface Client { socket: WebSocket; grant: Grant; watching: Set<string>; id: string; video?: VideoConfig; audio?: AudioConfig; budget: number; measured: number; keyRequested: number }
const sustainedBytesPerMs = 1150;
const burstBudgetBytes = sustainedBytesPerMs * 6000;
const secret = () => randomBytes(32).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const HOUR = 3600000;
export class ActivitySessions {
  grants = new Map<string, Grant>();
  links = new Map<string, { grant: Grant; role: Grant['role']; expires: number }>();
  issue(grant: Omit<Grant, 'expires'>) {
    const token = secret(); const value = { ...grant, ...(grant.role === 'publisher' ? { streamId: randomUUID() } : {}), expires: Date.now() + 6 * HOUR };
    this.grants.set(hash(token), value); return token;
  }
  get(token: string, role?: Grant['role']) {
    const value = this.grants.get(hash(token));
    return value && value.expires > Date.now() && (!role || value.role === role) ? value : undefined;
  }
  captureLink(token: string) { return this.link(token, 'publisher'); }
  viewerLink(token: string) { return this.link(token, 'viewer'); }
  private link(token: string, role: Grant['role']) {
    const grant = this.get(token, 'viewer');
    if (!grant || (role === 'publisher' && grant.canPublish === false)) return undefined;
    const ticket = secret(); this.links.set(hash(ticket), { grant, role, expires: Date.now() + 120000 }); return ticket;
  }
  consume(ticket: string, role: Grant['role'] = 'publisher') {
    const key = hash(ticket); const link = this.links.get(key);
    if (!link || link.role !== role) return undefined;
    this.links.delete(key);
    if (link.expires < Date.now() || link.grant.expires < Date.now()) return undefined;
    return this.issue({ ...link.grant, role, ...(role === 'viewer' ? { canPublish: false } : {}) });
  }
  clean() {
    for (const [key, value] of this.grants) if (value.expires < Date.now()) this.grants.delete(key);
    for (const [key, value] of this.links) if (value.expires < Date.now()) this.links.delete(key);
  }
}

export async function discordIdentity(config: DiscordConfig, code: string) {
  const response = await fetch('https://discord.com/api/v10/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, grant_type: 'authorization_code', code }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Não foi possível autorizar o Discord. Feche e abra a Activity novamente.');
  const auth = await response.json() as { access_token?: string };
  if (!auth.access_token) throw new Error('O Discord não retornou a autorização.');
  const profile = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: `Bearer ${auth.access_token}` }, signal: AbortSignal.timeout(10000) });
  if (!profile.ok) throw new Error('Não foi possível confirmar a conta do Discord.');
  const user = await profile.json() as { id: string; global_name?: string; username: string; avatar: string | null };
  if (!/^\d{15,22}$/.test(user.id)) throw new Error('Conta do Discord inválida.');
  return { accessToken: auth.access_token, user: { id: user.id, name: (user.global_name || user.username).slice(0, 80), avatar: user.avatar && /^[a-zA-Z0-9_]+$/.test(user.avatar) ? user.avatar : null } };
}

export async function registerDiscord(app: FastifyInstance, config?: DiscordConfig, identify = discordIdentity, sharedRooms?: RoomStore, obsEnabled = false) {
  const rooms = sharedRooms ?? new RoomStore(); if (!sharedRooms) await rooms.load();
  const roomInfo = (id: string) => { const room = rooms.get(id); return room && { id: room.id, name: room.name, url: `${config?.publicOrigin ?? ''}/?room=${room.id}` }; };
  const sessions = new ActivitySessions(); const clients = new Set<Client>();
  await app.register(websocket, { options: { maxPayload: 2 * 1024 * 1024, perMessageDeflate: false } });
  const json = (socket: WebSocket, value: unknown) => { if (socket.readyState === 1 && socket.bufferedAmount < 2 * 1024 * 1024) socket.send(JSON.stringify(value)); };
  const publishers = (room: string) => [...clients].filter(client => client.grant.room === room && client.grant.role === 'publisher' && client.video);
  function state(room: string) {
    const people = new Map([...clients].filter(c => c.grant.room === room).map(c => [c.grant.user.id, c.grant.user]));
    const value = { type: 'state', room: roomInfo(room), people: [...people.values()], streams: publishers(room).map(c => ({ id: c.id, user: c.grant.user, video: c.video, audio: c.audio, ...(c.grant.source && { source: c.grant.source }) })) };
    for (const client of clients) if (client.grant.room === room && client.grant.role === 'viewer') json(client.socket, value);
  }
  function requestKey(publisher: Client) {
    if (Date.now() - publisher.keyRequested > 500) { publisher.keyRequested = Date.now(); json(publisher.socket, { type: 'keyframe' }); }
  }
  const timer = setInterval(() => {
    sessions.clean();
    for (const client of clients) if (client.grant.expires < Date.now()) client.socket.close(4001, 'Sessão expirada');
  }, 60000); timer.unref();
  app.addHook('onClose', async () => { clearInterval(timer); for (const c of clients) c.socket.close(); });

  app.get('/api/discord/config', async () => ({ enabled: Boolean(config), clientId: config?.clientId }));
  const tokenBody = { type: 'object', required: ['token'], additionalProperties: false, properties: { token: { type: 'string', minLength: 40, maxLength: 100 } } };
  app.post<{ Body: { code: string; instanceId: string; channelId?: string; channelName?: string } }>('/api/discord/auth', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { body: { type: 'object', additionalProperties: false, required: ['code', 'instanceId'], properties: { channelId: { type: 'string', pattern: '^\\d{15,22}$' }, channelName: { type: 'string', minLength: 1, maxLength: 100 }, code: { type: 'string', minLength: 1, maxLength: 512 }, instanceId: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[a-zA-Z0-9_-]+$' } } } },
  }, async (request, reply) => {
    if (!config) return reply.code(503).send({ error: 'A integração com Discord ainda não foi configurada.' });
    if (sessions.grants.size > 2000) return reply.code(503).send({ error: 'Servidor ocupado. Tente novamente em alguns minutos.' });
    try {
      const identity = await identify(config, request.body.code);
      const key = `${config.clientId}:${request.body.channelId ? `channel:${request.body.channelId}` : `instance:${request.body.instanceId}`}`;
      const id = `discord-${createHash('sha256').update(key).digest('hex').slice(0, 24)}`;
      const room = await rooms.ensureDiscord(id, request.body.channelName);
      const token = sessions.issue({ user: identity.user, room: room.id, role: 'viewer' });
      return { token, user: identity.user, accessToken: identity.accessToken, room: roomInfo(room.id), ...(obsEnabled && { obsToken: token }) };
    } catch { return reply.code(401).send({ error: 'Não foi possível confirmar sua conta no Discord. Feche e abra a Activity novamente.' }); }
  });
  app.post<{ Body: { token: string; name: string } }>('/api/discord/channel-name', {
    schema: { body: { type: 'object', required: ['token', 'name'], additionalProperties: false, properties: { token: { type: 'string', minLength: 40, maxLength: 100 }, name: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' } } } },
  }, async (request, reply) => {
    const grant = sessions.get(request.body.token, 'viewer');
    if (!grant || !/^\d{15,22}$/.test(grant.user.id) || rooms.get(grant.room)?.kind !== 'discord') return reply.code(403).send({ error: 'Somente uma sessão Discord pode atualizar o nome do canal.' });
    await rooms.ensureDiscord(grant.room, request.body.name); state(grant.room);
    return { room: roomInfo(grant.room) };
  });
  app.post<{ Body: { token: string } }>('/api/discord/capture-link', { schema: { body: tokenBody }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const ticket = sessions.captureLink(request.body.token);
    if (!ticket || !config) return reply.code(401).send({ error: 'Sua sessão expirou. Abra a Activity novamente.' });
    return { url: `${config.publicOrigin}/discord-share.html#ticket=${ticket}` };
  });
  app.post<{ Body: { token: string } }>('/api/discord/capture-session', { schema: { body: tokenBody } }, async (request, reply) => {
    const token = sessions.consume(request.body.token);
    if (!token) return reply.code(401).send({ error: 'Este link expirou ou já foi usado. Clique em Transmitir na Activity novamente.' });
    const grant = sessions.get(token)!;
    const cameraToken = sessions.issue({ room: grant.room, user: grant.user, role: 'publisher', source: 'camera' });
    return { token, cameraToken, user: grant.user, room: roomInfo(grant.room) };
  });
  app.post<{ Body: { token: string } }>('/api/discord/viewer-link', { schema: { body: tokenBody }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const ticket = sessions.viewerLink(request.body.token);
    if (!ticket || !config) return reply.code(401).send({ error: 'Sua sessão expirou. Abra a Activity novamente.' });
    return { url: `${config.publicOrigin}/watch.html#ticket=${ticket}` };
  });
  app.post<{ Body: { token: string } }>('/api/discord/viewer-session', { schema: { body: tokenBody } }, async (request, reply) => {
    const token = sessions.consume(request.body.token, 'viewer');
    if (!token) return reply.code(401).send({ error: 'Este link expirou ou já foi usado. Clique em Destacar tela novamente.' });
    const grant = sessions.get(token)!; return { token, user: grant.user, room: roomInfo(grant.room) };
  });
  app.get<{ Params: { id: string; avatar: string } }>('/api/discord/avatar/:id/:avatar', async (request, reply) => {
    const { id, avatar } = request.params;
    if (!/^\d{15,22}$/.test(id) || !/^(?:a_)?[a-f0-9]{32}$/.test(avatar)) return reply.code(404).send();
    const response = await fetch(`https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=128`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return reply.code(404).send();
    return reply.header('Cache-Control', 'public, max-age=3600').type('image/png').send(Buffer.from(await response.arrayBuffer()));
  });
  app.get('/api/discord/relay', { websocket: true }, (socket, request) => {
    let client: Client | undefined;
    const allowedOrigins = config ? [config.publicOrigin, `https://${config.clientId}.discordsays.com`] : [];
    if (!config || !allowedOrigins.includes(request.headers.origin ?? '')) { socket.close(4003, 'Origem não autorizada'); return; }
    const timeout = setTimeout(() => socket.close(4001, 'Autenticação necessária'), 5000);
    socket.on('error', () => {});
    socket.on('close', code => {
      clearTimeout(timeout);
      if (!client) return;
      if (client.grant.role === 'publisher') request.log.info({ code, wasPublishing: Boolean(client.video) }, 'Conexão do transmissor encerrada');
      clients.delete(client);
      state(client.grant.room);
    });
    socket.on('message', (raw, binary) => {
      try {
        if (!client) {
          if (binary) return socket.close(4001, 'Autenticação necessária');
          const hello = JSON.parse(raw.toString()); const grant = typeof hello.token === 'string' ? sessions.get(hello.token) : undefined;
          if (hello.type !== 'join' || !grant || [...clients].filter(c => c.grant.room === grant.room).length >= 36) return socket.close(4001, 'Sessão inválida ou sala cheia');
          clearTimeout(timeout); client = { socket, grant, watching: new Set(), id: grant.streamId ?? randomUUID(), budget: burstBudgetBytes, measured: Date.now(), keyRequested: 0 };
          clients.add(client); json(socket, { type: 'ready' }); state(grant.room); return;
        }
        if (client.grant.expires < Date.now()) return socket.close(4001, 'Sessão expirada');
        if (binary) {
          if (client.grant.role !== 'publisher' || !client.video) return socket.close(4003, 'Transmissão não autorizada');
          const data = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer);
          if (data.length < 10 || ![1, 2].includes(data[0]) || (data[0] === 2 && client.grant.source === 'camera') || !Number.isFinite(data.readDoubleBE(2))) return socket.close(4003, 'Pacote inválido');
          const now = Date.now();
          client.budget = Math.min(burstBudgetBytes, client.budget + (now - client.measured) * sustainedBytesPerMs);
          client.measured = now;
          if (data.length > client.budget) {
            request.log.warn({ packetBytes: data.length, remainingBytes: Math.floor(client.budget) }, 'Limite de transmissão excedido');
            return socket.close(4008, 'Limite de transmissão excedido');
          }
          client.budget -= data.length;
          const packet = Buffer.concat([Buffer.from(client.id), data]);
          for (const viewer of clients) if (viewer.grant.room === client.grant.room && viewer.watching.has(client.id) && viewer.socket.readyState === 1) {
            if (viewer.socket.bufferedAmount < 2 * 1024 * 1024) viewer.socket.send(packet);
            else requestKey(client);
          }
          return;
        }
        const message = JSON.parse(raw.toString());
        if (message.type === 'ping') { json(socket, { type: 'pong' }); return; }
        if (message.type === 'watch' && client.grant.role === 'viewer' && Array.isArray(message.ids) && message.ids.length <= 12) {
          const active = publishers(client.grant.room); client.watching = new Set(message.ids.filter((id: unknown) => active.some(p => p.id === id)));
          for (const publisher of active) if (client.watching.has(publisher.id)) requestKey(publisher);
        } else if (message.type === 'keyframe' && client.grant.role === 'viewer') {
          const publisher = publishers(client.grant.room).find(p => p.id === message.id); if (publisher && client.watching.has(publisher.id)) requestKey(publisher);
        } else if (message.type === 'start' && client.grant.role === 'publisher') {
          const v = message.video; const a = message.audio;
          if (client.grant.source === 'camera' && a) return socket.close(4003, 'A câmera não transmite microfone');
          if (!v || v.codec !== 'vp8' || !Number.isInteger(v.codedWidth) || !Number.isInteger(v.codedHeight) || v.codedWidth < 2 || v.codedWidth > 1920 || v.codedHeight < 2 || v.codedHeight > 1080 || (a && (a.codec !== 'opus' || a.sampleRate !== 48000 || ![1, 2].includes(a.numberOfChannels)))) return socket.close(4003, 'Qualidade inválida');
          for (const existing of clients) if (existing !== client && existing.grant.role === 'publisher' && existing.grant.room === client.grant.room && existing.grant.user.id === client.grant.user.id && existing.grant.source === client.grant.source) { existing.video = undefined; existing.socket.close(4000, 'Outra aba iniciou a transmissão'); }
          client.video = { codec: 'vp8', codedWidth: v.codedWidth, codedHeight: v.codedHeight }; client.audio = a ? { codec: 'opus', sampleRate: 48000, numberOfChannels: a.numberOfChannels } : undefined; state(client.grant.room);
        } else if (message.type === 'stop' && client.grant.role === 'publisher') { client.video = undefined; client.audio = undefined; state(client.grant.room); }
      } catch { socket.close(4003, 'Mensagem inválida'); }
    });
  });
  return {
    obsViewer: (token: string) => {
      if (!obsEnabled) return undefined;
      const grant = sessions.get(token, 'viewer');
      if (grant?.canPublish === false || !grant || rooms.get(grant.room)?.kind !== 'discord') return undefined;
      return { room: grant.room, identity: grant.user.id, name: grant.user.name };
    },
    obsPublisher: (room: string, identity: string, name: string) => {
      if (!obsEnabled || rooms.get(room)?.kind !== 'discord') return undefined;
      return sessions.issue({ room, role: 'publisher', user: { id: identity, name, avatar: null } });
    },
    participants: (room: string) => new Set([...clients].filter(client => client.grant.room === room).map(client => client.grant.user.id)).size,
    joinBrowser: (roomId: string, name: string) => {
      if (!config || rooms.get(roomId)?.kind !== 'discord') return undefined;
      const user: DiscordUser = { id: `guest-${randomUUID()}`, name: name.trim(), avatar: null };
      const token = sessions.issue({ user, room: roomId, role: 'viewer' });
      return { token, ...(obsEnabled && { obsToken: token }), serverUrl: '', transport: 'relay' as const, user, room: roomInfo(roomId)! };
    },
  };
}



