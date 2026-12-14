import { VideoQuality } from '@livekit/protocol';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { IngressAudioEncodingPreset, IngressAudioOptions, IngressClient, IngressInput, IngressVideoEncodingOptions, IngressVideoEncodingPreset, IngressVideoOptions, TokenVerifier, TrackSource, VideoCodec } from 'livekit-server-sdk';

const prefix = 'dscreen-obs-';
const lifetime = 6 * 60 * 60 * 1000;

interface ObsRelay {
  obsViewer(token: string): { room: string; identity: string; name: string } | undefined;
  obsPublisher(room: string, identity: string, name: string): string | undefined;
}

export function registerObs(app: FastifyInstance, host: string, apiKey: string, apiSecret: string, relay?: ObsRelay, whipEnabled = false) {
  const ingress = new IngressClient(host, apiKey, apiSecret, { requestTimeout: 5 });
  const verifier = new TokenVerifier(apiKey, apiSecret);
  let creating = false;

  function managed(name: string) {
    return name.startsWith(prefix) && /^\d{13}$/.test(name.slice(prefix.length));
  }

  async function cleanExpired() {
    const inputs = (await ingress.listIngress()).filter(input => managed(input.name));
    const expired = inputs.filter(input => Number(input.name.slice(prefix.length)) <= Date.now());
    await Promise.all(expired.map(input => ingress.deleteIngress(input.ingressId)));
    return inputs.length - expired.length;
  }

  const cleanup = setInterval(() => {
    if (!creating) void cleanExpired().catch(() => app.log.warn('Falha ao limpar chaves OBS expiradas.'));
  }, 60_000);
  cleanup.unref();
  app.addHook('onClose', async () => clearInterval(cleanup));

  if (relay) {
    app.post<{ Body: { id: string } }>('/internal/obs/relay-session', {
      schema: { body: { type: 'object', required: ['id'], additionalProperties: false, properties: {
        id: { type: 'string', minLength: 1, maxLength: 128 },
      } } },
    }, async (request, reply) => {
      const supplied = Buffer.from(request.headers.authorization ?? '');
      const expected = Buffer.from('Bearer ' + apiSecret);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return reply.code(401).send();
      const [input] = await ingress.listIngress({ ingressId: request.body.id });
      if (!input || !managed(input.name) || Number(input.name.slice(prefix.length)) <= Date.now()) return reply.code(404).send();
      const token = relay.obsPublisher(input.roomName, input.participantIdentity, input.participantName);
      return token ? { token } : reply.code(404).send();
    });
  }

  app.post<{ Querystring: { quality?: '720p' | '1080p'; protocol?: 'rtmp' | 'whip' } }>('/api/obs/key', {
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
    schema: { querystring: { type: 'object', properties: { quality: { type: 'string', enum: ['720p', '1080p'] }, protocol: { type: 'string', enum: ['rtmp', 'whip'] } } } },
  }, async (request, reply) => {
    const bearer = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    const claims = bearer ? await verifier.verify(bearer, 0).catch(() => null) : null;
    const shared = bearer ? relay?.obsViewer(bearer) : undefined;
    const viewer = shared ?? (claims?.sub && claims.metadata === 'dscreen-obs' && claims.video?.room
      ? { identity: claims.sub, room: claims.video.room, name: claims.name || 'Participante' } : undefined);
    if (!viewer) {
      return reply.code(401).send({ error: 'Entre novamente na sala para gerar uma chave.' });
    }

    const whip = request.query.protocol === 'whip';
    if (whip && (!whipEnabled || shared)) return reply.code(400).send({ error: 'WHIP está disponível nas salas comuns do site.' });
    if (creating) return reply.code(429).send({ error: 'Aguarde alguns segundos e tente novamente.' });
    creating = true;
    try {
      const fullHd = request.query.quality === '1080p';
      const identity = 'obs-' + viewer.identity + (whip ? '-whip' : fullHd ? '-1080p' : '');
      const existing = (await ingress.listIngress({ roomName: viewer.room })).find(
        input => input.participantIdentity === identity && managed(input.name) &&
          Number(input.name.slice(prefix.length)) > Date.now(),
      );
      if (existing) return { server: existing.url, key: existing.streamKey, id: existing.ingressId };
      if (await cleanExpired() >= 12) return reply.code(429).send({ error: 'Todas as chaves OBS disponíveis estão em uso.' });
      const input = await ingress.createIngress(whip ? IngressInput.WHIP_INPUT : IngressInput.RTMP_INPUT, {
        name: prefix + (Date.now() + lifetime),
        roomName: viewer.room,
        participantIdentity: identity,
        participantName: viewer.name + ' (OBS)',
        enableTranscoding: !whip,
        video: new IngressVideoOptions({
          source: TrackSource.SCREEN_SHARE,
          encodingOptions: whip ? undefined : fullHd || shared ? {
            case: 'options',
            value: new IngressVideoEncodingOptions({
              videoCodec: shared ? VideoCodec.VP8 : VideoCodec.H264_BASELINE,
              frameRate: fullHd ? 60 : 30,
              layers: [{ quality: VideoQuality.HIGH, width: fullHd ? 1920 : 1280, height: fullHd ? 1080 : 720, bitrate: fullHd ? 6_000_000 : 1_900_000 }],
            }),
          } : { case: 'preset', value: IngressVideoEncodingPreset.H264_720P_30FPS_1_LAYER },
        }),
        audio: new IngressAudioOptions({ source: TrackSource.SCREEN_SHARE_AUDIO, encodingOptions: whip ? undefined : { case: 'preset', value: IngressAudioEncodingPreset.OPUS_STEREO_96KBPS } }),
      });
      return { server: input.url, key: input.streamKey, id: input.ingressId };
    } catch {
      return reply.code(503).send({ error: 'O servidor OBS está indisponível no momento.' });
    } finally {
      creating = false;
    }
  });

  app.post<{ Body: { id: string; key: string } }>('/api/obs/revoke', {
    schema: { body: { type: 'object', required: ['id', 'key'], additionalProperties: false, properties: {
      id: { type: 'string', minLength: 1, maxLength: 128 },
      key: { type: 'string', minLength: 1, maxLength: 256 },
    } } },
  }, async (request, reply) => {
    const { id, key } = request.body;
    try {
      const [input] = await ingress.listIngress({ ingressId: id });
      if (!input) return reply.code(204).send();
      const expected = Buffer.from(input.streamKey);
      const supplied = Buffer.from(key);
      if (!managed(input.name) || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return reply.code(404).send({ error: 'Chave OBS inválida.' });
      }
      await ingress.deleteIngress(id);
      return reply.code(204).send();
    } catch {
      return reply.code(503).send({ error: 'Não foi possível revogar a chave. Tente novamente.' });
    }
  });
}
