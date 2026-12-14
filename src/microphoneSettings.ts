export const defaultMicrophoneSettings = {
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
};

export type MicrophoneSettings = typeof defaultMicrophoneSettings;

export function parseMicrophoneSettings(raw: string | null): MicrophoneSettings {
  try {
    const value = JSON.parse(raw ?? 'null');
    return {
      noiseSuppression: typeof value?.noiseSuppression === 'boolean' ? value.noiseSuppression : true,
      echoCancellation: typeof value?.echoCancellation === 'boolean' ? value.echoCancellation : true,
      autoGainControl: typeof value?.autoGainControl === 'boolean' ? value.autoGainControl : true,
    };
  } catch {
    return { ...defaultMicrophoneSettings };
  }
}
