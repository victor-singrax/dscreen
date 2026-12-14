import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamVolume } from './streamAudio';
test('own capture is silent while other screens remain audible, with independent overrides', () => {
  assert.equal(streamVolume({}, 'me', true), 0);
  assert.equal(streamVolume({}, 'friend', false), 80);
  const preferences = { friend: 25, other: 65 };
  assert.equal(streamVolume(preferences, 'friend', false), 25);
  assert.equal(streamVolume(preferences, 'other', false), 65);
  assert.equal(streamVolume(preferences, 'me', true), 0);
  assert.equal(streamVolume({ me: 15 }, 'me', true), 15);
});
