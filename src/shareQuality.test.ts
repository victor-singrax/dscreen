import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultQuality, parseQuality, recommendedBitrate, screenShareOptions } from './shareQuality.ts';

test('configurações lembradas não aceitam valores inválidos ou fora das opções', () => {
  for (const raw of [null, 'inválido', '{}', '{"resolution":9999,"fps":30,"bitrate":"auto"}', '{"resolution":1080,"fps":999,"bitrate":5}', '{"resolution":1080,"fps":30,"bitrate":-5}']) assert.deepEqual(parseQuality(raw), defaultQuality);
  assert.deepEqual(parseQuality('{"resolution":720,"fps":60,"bitrate":2.5}'), { resolution: 720, fps: 60, bitrate: 2.5 });
});
test('qualidade escolhida controla a captura e os limites do encoder em bits por segundo', () => {
  const quality = parseQuality('{"resolution":1080,"fps":60,"bitrate":8}');
  const { capture, publish } = screenShareOptions(quality);
  assert.deepEqual(capture.resolution, { width: 1920, height: 1080, frameRate: 60 });
  assert.equal(publish.screenShareEncoding?.maxBitrate, 8_000_000);
  assert.equal(publish.screenShareEncoding?.maxFramerate, 60);
  assert.equal(publish.simulcast, false);
  assert.deepEqual(capture.audio, { channelCount: 2, sampleRate: 48000, echoCancellation: false, noiseSuppression: false, autoGainControl: false });
});
test('recomendação acompanha resolução e FPS, preservando o bitrate manual', () => {
  assert.equal(recommendedBitrate(defaultQuality), 5);
  assert.equal(recommendedBitrate({ resolution: 1080, fps: 60, bitrate: 'auto' }), 6);
  const high = screenShareOptions({ resolution: 1080, fps: 60, bitrate: 'auto' });
  assert.equal(high.publish.screenShareEncoding?.maxBitrate, 6_000_000);
  const manual = screenShareOptions({ resolution: 1080, fps: 60, bitrate: 2 });
  assert.equal(manual.publish.screenShareEncoding?.maxBitrate, 2_000_000);
});

test('preferências antigas acima de 8 Mbps preservam resolução e FPS com o novo teto', () => {
  for (const bitrate of [10, 12, 16, 20, 30, 40]) {
    const quality = parseQuality(JSON.stringify({ resolution: 1080, fps: 60, bitrate }));
    assert.deepEqual(quality, { resolution: 1080, fps: 60, bitrate: 8 });
    assert.equal(screenShareOptions(quality).publish.screenShareEncoding?.maxBitrate, 8_000_000);
  }
});

test('1440p e 4K salvos anteriormente migram para 1080p, preservando FPS e bitrate', () => {
  for (const resolution of [1440, 2160]) {
    const quality = parseQuality(JSON.stringify({ resolution, fps: 60, bitrate: 6 }));
    assert.deepEqual(quality, { resolution: 1080, fps: 60, bitrate: 6 });
    assert.deepEqual(screenShareOptions(quality).capture.resolution, { width: 1920, height: 1080, frameRate: 60 });
  }
});
