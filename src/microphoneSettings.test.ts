import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultMicrophoneSettings, parseMicrophoneSettings } from './microphoneSettings.ts';

test('preferências do microfone preservam filtros desligados após recarregar', () => {
  const settings = { noiseSuppression: false, echoCancellation: true, autoGainControl: false };
  assert.deepEqual(parseMicrophoneSettings(JSON.stringify(settings)), settings);
});

test('preferências inválidas usam padrões e permitem evolução de campos', () => {
  for (const raw of [null, 'inválido', 'null', '42', '{}']) {
    assert.deepEqual(parseMicrophoneSettings(raw), defaultMicrophoneSettings);
  }
  assert.deepEqual(parseMicrophoneSettings('{"noiseSuppression":false,"echoCancellation":"false"}'), {
    noiseSuppression: false, echoCancellation: true, autoGainControl: true,
  });
});
