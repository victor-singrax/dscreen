import { Mic } from 'lucide-react';
import type { MicrophoneSettings as Settings } from './microphoneSettings';
import './microphone-settings.css';

const controls = [
  ['noiseSuppression', 'Redução de ruído', 'Reduz sons de fundo.'],
  ['echoCancellation', 'Cancelamento de eco', 'Ajuda a evitar o retorno do áudio.'],
  ['autoGainControl', 'Volume automático', 'Ajusta o volume da sua voz.'],
] as const;

export function MicrophoneSettings({ settings, onChange, disabled }: {
  settings: Settings; onChange: (value: Settings) => void; disabled: boolean;
}) {
  return <details className="microphone-settings">
    <summary><Mic size={16}/> Microfone</summary>
    <fieldset disabled={disabled}><legend className="sr-only">Configurações do microfone</legend>
      {controls.map(([key, title, description]) => <label key={key}>
        <input type="checkbox" checked={settings[key]} onChange={event => onChange({ ...settings, [key]: event.target.checked })}/>
        <span>{title}<small>{description}</small></span>
      </label>)}
    </fieldset>
    <p>Aplicado ao seu microfone. O suporte varia conforme o navegador.</p>
  </details>;
}
