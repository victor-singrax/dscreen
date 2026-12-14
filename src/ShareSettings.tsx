import { Settings2 } from 'lucide-react';
import { bitrates, frameRates, recommendedBitrate, resolutions, type ShareQuality } from './shareQuality';
import './share-settings.css';

export function ShareSettings({ quality, onChange, disabled, sharing }: {
  quality: ShareQuality; onChange: (value: ShareQuality) => void; disabled: boolean; sharing: boolean;
}) {
  const recommended = recommendedBitrate(quality);
  return <section className="share-settings" aria-label="Qualidade da sua transmissão">
    <h2><Settings2 size={16}/> Sua transmissão</h2>
    <fieldset disabled={disabled}><legend className="sr-only">Configurações de vídeo</legend>
      <div className="quality-grid"><div><label htmlFor="share-resolution">Resolução</label><select id="share-resolution" value={quality.resolution} onChange={e => onChange({ ...quality, resolution: Number(e.target.value) as ShareQuality['resolution'] })}>
        {resolutions.map(value => <option key={value} value={value}>{`${value}p`}{value === 1080 ? ' (padrão)' : ''}</option>)}
      </select></div><div><label htmlFor="share-fps">FPS (máx.)</label><select id="share-fps" value={quality.fps} onChange={e => onChange({ ...quality, fps: Number(e.target.value) as ShareQuality['fps'] })}>
        {frameRates.map(value => <option key={value} value={value}>{value} FPS</option>)}
      </select></div></div>
      <label htmlFor="share-bitrate">Bitrate do vídeo (máx.)</label><select id="share-bitrate" value={quality.bitrate} onChange={e => onChange({ ...quality, bitrate: e.target.value === 'auto' ? 'auto' : Number(e.target.value) as ShareQuality['bitrate'] })}>
        <option value="auto">Recomendado · {recommended} Mbps</option>
        {bitrates.map(value => <option key={value} value={value}>{value} Mbps{value === recommended ? ' · recomendado' : ''}</option>)}
      </select>
    </fieldset>
    <p className="quality-recommended">Sugestão para {quality.resolution}p / {quality.fps} FPS: <strong>{recommended} Mbps</strong>.</p>
    <p className="quality-help">{sharing ? 'Para alterar, pare e compartilhe novamente.' : 'Aplicado ao iniciar o compartilhamento. O navegador pode usar resolução, FPS e bitrate menores.'}</p>
  </section>;
}

