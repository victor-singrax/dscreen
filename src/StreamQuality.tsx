import { useCallback, useEffect, useState } from 'react';
import type { Track } from 'livekit-client';
import type { ActivityRelay } from './activityMedia';
import { measureQuality, qualityText, rtcVideoCounter, type StreamCounter, type StreamQuality } from './streamStats';

function QualityIndicator({ read, local = false }: { read: () => StreamCounter | undefined | Promise<StreamCounter | undefined>; local?: boolean }) {
  const [quality, setQuality] = useState<StreamQuality>();
  useEffect(() => {
    let active = true; let previous: StreamCounter | undefined; let timer: ReturnType<typeof setTimeout> | undefined;
    setQuality(undefined);
    async function update() {
      try {
        const current = await read(); if (!active) return;
        setQuality(current ? measureQuality(previous, current) : undefined); previous = current;
      } catch { if (active) { setQuality(undefined); previous = undefined; } }
      if (active) timer = setTimeout(() => void update(), 1000);
    }
    void update();
    return () => { active = false; clearTimeout(timer); };
  }, [read]);
  return <span className="stream-quality" aria-label={`Qualidade do vídeo ${local ? 'enviado' : 'recebido'}`} title={`${local ? 'Vídeo enviado' : 'Vídeo recebido'}: resolução real, FPS e bitrate medidos no último intervalo. O bitrate inclui só o vídeo, sem áudio ou overhead de rede.`}>{qualityText(quality)}</span>;
}
export function RelayStreamQuality({ relay, id }: { relay: ActivityRelay; id: string }) {
  const read = useCallback(() => relay.streamMeter(id).snapshot(), [relay, id]);
  return <QualityIndicator read={read}/>;
}
export function LiveKitStreamQuality({ track, local }: { track: Track | undefined; local: boolean }) {
  const read = useCallback(async () => { const report = await track?.getRTCStatsReport(); return report ? rtcVideoCounter(report, local) : undefined; }, [track, local]);
  return <QualityIndicator read={read} local={local}/>;
}
