export interface StreamCounter {
  timestamp: number; bytes: number; frames: number | null; width: number; height: number; generation: string | number;
}
export interface StreamQuality {
  width: number; height: number; fps: number | null; mbps: number | null;
}
export class StreamMeter {
  private bytes = 0; private frames = 0; private width = 0; private height = 0; private generation = 0;
  reset() { this.bytes = 0; this.frames = 0; this.width = 0; this.height = 0; this.generation++; }
  received(bytes: number) { this.bytes += bytes; }
  displayed(width: number, height: number) { this.width = width; this.height = height; this.frames++; }
  snapshot(timestamp = performance.now()): StreamCounter { return { timestamp, bytes: this.bytes, frames: this.frames, width: this.width, height: this.height, generation: this.generation }; }
}
export function measureQuality(previous: StreamCounter | undefined, current: StreamCounter): StreamQuality {
  const elapsed = previous ? current.timestamp - previous.timestamp : 0;
  const valid = previous && previous.generation === current.generation && elapsed >= 250 && current.bytes >= previous.bytes && (current.frames === null || previous.frames === null || current.frames >= previous.frames);
  return { width: current.width, height: current.height,
    fps: valid && current.frames !== null && previous.frames !== null ? (current.frames - previous.frames) * 1000 / elapsed : null,
    mbps: valid ? (current.bytes - previous.bytes) * 8 / (elapsed * 1000) : null };
}
export function rtcVideoCounter(report: RTCStatsReport, local: boolean): StreamCounter | undefined {
  const rows: Array<Record<string, any>> = [];
  report.forEach(row => { if (row.type === (local ? 'outbound-rtp' : 'inbound-rtp') && (row.kind ?? row.mediaType) === 'video' && !row.isRemote) rows.push(row); });
  // This app publishes one video layer. Ignore non-video reports and prefer the active, largest video row.
  rows.sort((a, b) => (b.frameWidth || 0) * (b.frameHeight || 0) - (a.frameWidth || 0) * (a.frameHeight || 0));
  const row = rows[0]; if (!row) return undefined;
  const frames = local ? row.framesEncoded ?? row.framesSent : row.framesDecoded ?? row.framesReceived;
  const bytes = local ? row.bytesSent : row.bytesReceived;
  if (!Number.isFinite(bytes) || !Number.isFinite(row.timestamp)) return undefined;
  return { timestamp: row.timestamp, bytes, frames: Number.isFinite(frames) ? frames : null, width: row.frameWidth || 0, height: row.frameHeight || 0, generation: row.id };
}
export function qualityText(value: StreamQuality | undefined) {
  if (!value) return 'Medindo…';
  const resolution = value.width && value.height ? `${value.width}×${value.height}` : '—';
  const fps = value.fps === null ? '— FPS' : `${Math.round(value.fps)} FPS`;
  const bitrate = value.mbps === null ? '— Mbps' : `${value.mbps.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: value.mbps < 1 ? 2 : 1 })} Mbps`;
  return `${resolution} · ${fps} · ${bitrate}`;
}
