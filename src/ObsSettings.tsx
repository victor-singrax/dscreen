import { useState } from 'react';
import { Radio } from 'lucide-react';
import './share-settings.css';

const api = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
type ObsKey = { server: string; key: string; id: string };

export function ObsSettings({ token, disabled, endpoint = api, initiallyOpen = false, allowWhip = false }: { allowWhip?: boolean; token: string; disabled: boolean; endpoint?: string; initiallyOpen?: boolean }) {
  const [protocol, setProtocol] = useState<'rtmp' | 'whip'>(allowWhip ? 'whip' : 'rtmp');
  const [quality, setQuality] = useState<'720p' | '1080p'>('720p');
  const [open, setOpen] = useState(initiallyOpen);
  const [credentials, setCredentials] = useState<ObsKey | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [revealed, setRevealed] = useState(false);

  async function changeKey(revoke: boolean) {
    setPending(true);
    setNotice('');
    try {
      const response = await fetch(endpoint + (revoke ? '/api/obs/revoke' : '/api/obs/key?' + new URLSearchParams({ quality, protocol })), revoke ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: credentials?.id, key: credentials?.key }),
      } : {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || 'Não foi possível acessar a transmissão OBS.');
      }
      setCredentials(revoke ? null : await response.json());
      setRevealed(false);
      if (revoke) setNotice('Chave revogada.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível acessar a transmissão OBS.');
    } finally {
      setPending(false);
    }
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(label + ' copiado.');
    } catch {
      setNotice('Selecione e copie o campo manualmente.');
    }
  }

  return <div className="obs-settings">
    {!initiallyOpen && <button className="secondary" aria-expanded={open} aria-controls="obs-panel" onClick={() => setOpen(!open)}><Radio size={16}/> Transmitir pelo OBS</button>}
    <section id="obs-panel" className="share-settings obs-panel" aria-label="Configurações do OBS" hidden={!open}>
      {allowWhip && <div className="obs-field">
        <label htmlFor="obs-protocol">Modo de transmissão</label>
        <select id="obs-protocol" value={protocol} disabled={pending || Boolean(credentials)} onChange={event => setProtocol(event.target.value === 'whip' ? 'whip' : 'rtmp')}>
          <option value="rtmp">RTMP</option>
          <option value="whip">WHIP · baixa latência</option>
        </select>
      </div>}
      <div className="obs-field">
        <label htmlFor="obs-quality">{protocol === 'whip' ? 'Qualidade sugerida no OBS' : 'Qualidade da transmissão'}</label>
        <select id="obs-quality" value={quality} disabled={pending || Boolean(credentials)} onChange={event => setQuality(event.target.value === '1080p' ? '1080p' : '720p')}>
          <option value="720p">720p · 30 FPS</option>
          <option value="1080p">1080p · 60 FPS</option>
        </select>
      </div>
      <p className="quality-recommended">No OBS, use <strong>{quality === '1080p' ? '1920 × 1080 · 60 FPS · 6.500 kbps' : '1280 × 720 · 30 FPS · 2.500 kbps'}</strong>.</p>
      <p className="quality-help">Em <strong>Configurações → Transmissão</strong>, escolha {protocol === 'whip'
        ? <><strong>WHIP</strong> e cole a chave no campo <strong>Token Bearer</strong>. A qualidade é definida no OBS.</>
        : <><strong>Personalizado</strong>. Use vídeo H.264 (CBR) e áudio AAC estéreo a 128 kbps.</>}</p>
      {credentials ? <>
        <div className="obs-field">
          <label htmlFor="obs-server">Servidor</label>
          <input id="obs-server" readOnly value={credentials.server} onFocus={event => event.target.select()}/>
          <button className="secondary" onClick={() => void copy(credentials.server, 'Endereço do servidor')}>Copiar servidor</button>
        </div>
        <div className="obs-field">
          <label htmlFor="obs-key">{protocol === 'whip' ? 'Token Bearer' : 'Chave de transmissão'}</label>
          <input id="obs-key" readOnly type={revealed ? 'text' : 'password'} value={credentials.key} onFocus={event => event.target.select()}/>
          <div className="obs-actions">
            <button className="secondary" onClick={() => void copy(credentials.key, 'Código de transmissão')}>Copiar chave</button>
            <button className="secondary" onClick={() => setRevealed(!revealed)}>{revealed ? 'Ocultar' : 'Mostrar'}</button>
          </div>
        </div>
        <p className="quality-help">A chave vale por até 6 horas. Para trocar de modo ou gerar outra chave, pare a transmissão no OBS e revogue esta chave.</p>
        <button className="secondary obs-submit" disabled={pending} onClick={() => void changeKey(true)}>Revogar chave</button>
      </> : <button className="primary obs-submit" disabled={disabled || pending} onClick={() => void changeKey(false)}>{pending ? 'Gerando…' : 'Gerar chave'}</button>}
      {notice && <p className="quality-help" role="status">{notice}</p>}
    </section>
  </div>;
}
