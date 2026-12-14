/** Preserve the captured aspect ratio without baking black bars into the stream. */
export function captureSize(width: number, height: number, resolution: 720 | 1080) {
  const maxWidth = resolution === 1080 ? 1920 : 1280;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 2 || height < 2) return { width: maxWidth, height: resolution };
  const scale = Math.min(1, maxWidth / width, resolution / height);
  return { width: Math.max(2, Math.floor(width * scale / 2) * 2), height: Math.max(2, Math.floor(height * scale / 2) * 2) };
}
