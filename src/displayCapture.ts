import { screenShareOptions, type ShareQuality } from './shareQuality';

type DisplayOptions = DisplayMediaStreamOptions & { windowAudio: 'window'; surfaceSwitching: 'include' };
/** Ask for application audio for a window; the browser still decides what it can offer. */
export async function captureScreen(quality: ShareQuality): Promise<MediaStream> {
  const { capture } = screenShareOptions(quality);
  const options: DisplayOptions = {
    video: {
      width: { ideal: quality.resolution === 1080 ? 1920 : 1280, max: quality.resolution === 1080 ? 1920 : 1280 },
      height: { ideal: quality.resolution, max: quality.resolution },
      frameRate: { ideal: quality.fps, max: quality.fps },
    },
    audio: capture.audio,
    surfaceSwitching: 'include',
    windowAudio: 'window',
  };
  const media = await navigator.mediaDevices.getDisplayMedia(options);
  if (!media.getVideoTracks().length) { media.getTracks().forEach(track => track.stop()); throw new Error('Nenhuma tela foi selecionada.'); }
  for (const track of media.getAudioTracks()) track.contentHint = 'music';
  return media;
}
