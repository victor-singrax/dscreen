import type { ScreenShareCaptureOptions, TrackPublishOptions } from 'livekit-client';

export const resolutions = [720, 1080] as const;
export const frameRates = [15, 30, 60] as const;
export const maxVideoBitrate = 8;
export const bitrates = [1, 2, 2.5, 3, 4, 5, 6, 8] as const;
export interface ShareQuality {
  resolution: typeof resolutions[number];
  fps: typeof frameRates[number];
  bitrate: 'auto' | typeof bitrates[number];
}
export const defaultQuality: ShareQuality = { resolution: 1080, fps: 30, bitrate: 'auto' };
// Sugestões iniciais. A rede, o navegador e o conteúdo determinam o uso real.
// 1080p/30 segue o preset de compartilhamento do SDK LiveKit (5 Mbps).
const recommendations = {
  720: { 15: 1, 30: 3, 60: 5 },
  1080: { 15: 2.5, 30: 5, 60: 6 },
} as const;
export const recommendedBitrate = (quality: ShareQuality) => recommendations[quality.resolution][quality.fps];
export const effectiveBitrate = (quality: ShareQuality) => Math.min(maxVideoBitrate, quality.bitrate === 'auto' ? recommendedBitrate(quality) : quality.bitrate);
export const qualitySummary = (quality: ShareQuality) => `${quality.resolution}p · ${quality.fps} FPS · até ${effectiveBitrate(quality)} Mbps`;
export function parseQuality(raw: string | null): ShareQuality {
  try {
    const value = JSON.parse(raw ?? 'null');
    // Migra resoluções antigas e bitrates acima dos tetos, preservando as outras opções.
    if (value && [1440, 2160].includes(value.resolution)) value.resolution = 1080;
    if (value && typeof value.bitrate === 'number' && Number.isFinite(value.bitrate) && value.bitrate > maxVideoBitrate) value.bitrate = maxVideoBitrate;
    if (value && resolutions.includes(value.resolution) && frameRates.includes(value.fps) && (value.bitrate === 'auto' || bitrates.includes(value.bitrate))) {
      return { resolution: value.resolution, fps: value.fps, bitrate: value.bitrate };
    }
  } catch { /* Configuração antiga ou inválida: usar o padrão. */ }
  return { ...defaultQuality };
}
export function screenShareOptions(quality: ShareQuality): { capture: ScreenShareCaptureOptions; publish: TrackPublishOptions } {
  const width = { 720: 1280, 1080: 1920 }[quality.resolution];
  return {
    capture: {
      surfaceSwitching: 'include',
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000 },
      resolution: { width, height: quality.resolution, frameRate: quality.fps },
      contentHint: quality.fps === 15 ? 'detail' : 'motion',
    },
    publish: {
      // Uma camada mantém o limite de vídeo selecionado, sem uploads adicionais de simulcast.
      simulcast: false,
      audioPreset: { maxBitrate: 192000, priority: 'high' },
      forceStereo: true,
      dtx: false,
      screenShareEncoding: { maxBitrate: effectiveBitrate(quality) * 1_000_000, maxFramerate: quality.fps },
    },
  };
}



