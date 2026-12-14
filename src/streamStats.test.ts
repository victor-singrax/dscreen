import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StreamMeter, measureQuality, rtcVideoCounter, qualityText, type StreamCounter } from './streamStats';

const sample = (values: Partial<StreamCounter>): StreamCounter => ({ timestamp: 1000, bytes: 0, frames: 0, width: 1920, height: 1080, generation: 1, ...values });
test('measures actual FPS and Mbps over elapsed time and reports a stalled stream as zero', () => {
  const previous = sample({}); const current = sample({ timestamp: 2200, bytes: 900000, frames: 72 });
  assert.deepEqual(measureQuality(previous, current), { width: 1920, height: 1080, fps: 60, mbps: 6 });
  assert.deepEqual(measureQuality(current, { ...current, timestamp: 3200 }), { width: 1920, height: 1080, fps: 0, mbps: 0 });
  assert.match(qualityText(measureQuality(previous, current)), /1920×1080 · 60 FPS · 6,0 Mbps/);
});
test('does not invent rates before a baseline, after decoder restart, or after counters reset', () => {
  assert.equal(measureQuality(undefined, sample({})).fps, null);
  assert.equal(measureQuality(sample({}), sample({ timestamp: 1100, bytes: 100 })).mbps, null);
  assert.equal(measureQuality(sample({ frames: 60, bytes: 1000 }), sample({ timestamp: 2000, frames: 1, bytes: 10 })).mbps, null);
  assert.equal(measureQuality(sample({}), sample({ timestamp: 2000, generation: 2 })).fps, null);
  const meter = new StreamMeter(); meter.received(1000); meter.displayed(1280, 720); const before = meter.snapshot(1000);
  meter.reset(); assert.equal(measureQuality(before, meter.snapshot(2000)).mbps, null);
});
test('WebRTC video stats ignore microphone audio and distinguish receive from send counters', () => {
  const report = new Map([
    ['audio', { id: 'audio', type: 'inbound-rtp', kind: 'audio', bytesReceived: 9000000, timestamp: 2000 }],
    ['receive', { id: 'receive', type: 'inbound-rtp', kind: 'video', bytesReceived: 750000, framesDecoded: 30, frameWidth: 1280, frameHeight: 720, timestamp: 2000 }],
    ['send', { id: 'send', type: 'outbound-rtp', kind: 'video', bytesSent: 375000, framesEncoded: 15, frameWidth: 1920, frameHeight: 900, timestamp: 2000 }],
  ]) as unknown as RTCStatsReport;
  assert.deepEqual(rtcVideoCounter(report, false), sample({ timestamp: 2000, bytes: 750000, frames: 30, width: 1280, height: 720, generation: 'receive' }));
  assert.deepEqual(rtcVideoCounter(report, true), sample({ timestamp: 2000, bytes: 375000, frames: 15, width: 1920, height: 900, generation: 'send' }));
  assert.equal(rtcVideoCounter(new Map() as unknown as RTCStatsReport, false), undefined);
});
