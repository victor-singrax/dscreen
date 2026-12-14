import { LocalVideoTrack, LocalAudioTrack, Track, type LocalTrack } from 'livekit-client';
import { captureScreen } from './displayCapture';
import type { ShareQuality } from './shareQuality';

// Wrap our capture instead of LiveKit's picker, which drops the windowAudio preference.
export async function createScreenTracks(quality: ShareQuality): Promise<LocalTrack[]> {
  const media = await captureScreen(quality);
  try {
    const video = new LocalVideoTrack(media.getVideoTracks()[0], undefined, false);
    video.source = Track.Source.ScreenShare;
    const tracks: LocalTrack[] = [video];
    const audio = media.getAudioTracks()[0];
    if (audio) { const track = new LocalAudioTrack(audio, undefined, false); track.source = Track.Source.ScreenShareAudio; tracks.push(track); }
    return tracks;
  } catch (error) { media.getTracks().forEach(track => track.stop()); throw error; }
}
