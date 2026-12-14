import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureSize } from './captureGeometry';
test('capture preserves wide, portrait and window shapes without fixed 16:9 padding', () => {
  assert.deepEqual(captureSize(2560, 1080, 1080), { width: 1920, height: 810 });
  assert.deepEqual(captureSize(1920, 900, 1080), { width: 1920, height: 900 });
  assert.deepEqual(captureSize(1080, 1920, 1080), { width: 606, height: 1080 });
  assert.deepEqual(captureSize(800, 600, 1080), { width: 800, height: 600 });
});
test('capture stays within quality bounds and uses even encoder dimensions', () => {
  for (const resolution of [720, 1080] as const) for (const [w,h] of [[3840,2160],[3440,1440],[801,601],[4096,4096]]) {
    const size=captureSize(w,h,resolution);
    assert.ok(size.width <= (resolution===1080?1920:1280)); assert.ok(size.height<=resolution);
    assert.equal(size.width%2,0); assert.equal(size.height%2,0);
    assert.ok(Math.abs(size.width/size.height-w/h)<0.01);
  }
});
