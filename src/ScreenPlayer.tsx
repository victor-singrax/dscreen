import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Fullscreen, Minimize } from 'lucide-react';
import './screen-player.css';

export function ScreenPlayer({ children, name, label, className = '', quality, fullscreenControls, immersive = false, allowFullscreen = !immersive, hudPinned = false, onMute, onError }: {
  immersive?: boolean; allowFullscreen?: boolean; hudPinned?: boolean; quality?: ReactNode; children: ReactNode; name?: string; label?: string; className?: string; fullscreenControls?: ReactNode; onMute?: () => void; onError: (message: string) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [fullscreen, setFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);

  function clearHideTimer() {
    if (hideTimer.current !== undefined) clearTimeout(hideTimer.current);
  }
  function showHud() {
    clearHideTimer();
    setHudVisible(true);
    if (!hudPinned && (immersive || document.fullscreenElement === stage.current)) {
      hideTimer.current = setTimeout(() => {
        const hud = stage.current?.querySelector('.player-hud');
        if (!hud?.matches(':hover, :focus-within')) setHudVisible(false);
      }, 2500);
    }
  }
  useEffect(() => {
    function changed() {
      setFullscreen(document.fullscreenElement === stage.current);
      showHud();
    }
    changed();
    document.addEventListener('fullscreenchange', changed);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      clearHideTimer();
    };
  }, [immersive, hudPinned]);

  async function toggleFullscreen() {
    if (!allowFullscreen) return;
    try {
      if (document.fullscreenElement === stage.current) await document.exitFullscreen();
      else if (stage.current?.requestFullscreen) await stage.current.requestFullscreen();
      else onError('Tela cheia indisponível neste navegador.');
    } catch {
      onError('Não foi possível mudar a tela cheia. Tente novamente pelo botão do vídeo.');
    }
  }

  return <div ref={stage} className={`stage screen-player ${className}${immersive ? ' immersive-player' : ''}${(fullscreen || immersive) && !hudVisible ? ' hud-hidden' : ''}`}
    onPointerMove={showHud} onPointerDown={showHud} onPointerEnter={showHud}
    onFocus={showHud} onDoubleClick={event => {
      if (allowFullscreen && name && !(event.target as HTMLElement).closest('button,input,select,textarea,[contenteditable]')) void toggleFullscreen();
    }} onKeyDown={event => {
      showHud();
      if (allowFullscreen && event.key === 'Escape' && document.fullscreenElement === stage.current) {
        event.preventDefault(); void toggleFullscreen(); return;
      }
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
          (event.target as HTMLElement).closest('input,select,textarea,[contenteditable]')) return;
      const key = event.key.toLowerCase();
      if (name && key === 'f' && allowFullscreen) {
        event.preventDefault(); void toggleFullscreen();
      } else if (key === 'm' && onMute) {
        event.preventDefault(); onMute();
      }
    }} tabIndex={name ? 0 : undefined} aria-label={name ? `Tela de ${name}` : undefined}>
    {children}
    {name && <div className="video-label player-hud" onPointerLeave={showHud} onBlur={showHud}>
      <span className="dot"/><span className="player-name">{label ?? `${name} está compartilhando`}</span>{quality}{fullscreenControls}
      {fullscreen && <span className="fullscreen-hint">Esc para sair</span>}
      {allowFullscreen && <button className="icon-button" aria-label={fullscreen ? 'Sair da tela cheia' : 'Ver em tela cheia'}
        title={fullscreen ? 'Sair da tela cheia (Esc)' : 'Tela cheia (F ou clique duplo)'}
        aria-pressed={fullscreen} onClick={() => void toggleFullscreen()}>
        {fullscreen ? <Minimize size={20}/> : <Fullscreen size={20}/>}
      </button>}
    </div>}
  </div>;
}


