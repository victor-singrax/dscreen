import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Check, Grid2X2, Maximize2, Monitor, Scan, Shrink, AppWindow, Volume2, VolumeX, X } from 'lucide-react';
import { ScreenPlayer } from './ScreenPlayer';
import { fitStreams, resolveStreamSelection } from './streamLayout';
import './stream-viewer.css';

export interface StreamSelection { ids: string[]; multi: boolean }
export interface ViewableStream { id: string; name: string; content: ReactNode; quality?: ReactNode; audio?: { volume: number; own?: boolean; onChange: (volume: number) => void } }

export function StreamViewer({ streams, empty, immersive = false, hudControls, hudTitle, initialSelection, onDetach, detachLabel = 'Destacar tela', allowFullscreen, connectionNotice, onError }: {
  connectionNotice?: string; allowFullscreen?: boolean; detachLabel?: string; initialSelection?: StreamSelection; onDetach?: (selection: StreamSelection) => void; immersive?: boolean; hudControls?: ReactNode; hudTitle?: string; streams: ViewableStream[]; empty: ReactNode; onError: (message: string) => void;
}) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lastAudible = useRef(new Map<string, number>());
  const menuStream = streams.find(stream => stream.id === menu?.id);
  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(null); };
    const dismiss = () => setMenu(null);
    document.addEventListener('pointerdown', close);
    window.addEventListener('resize', dismiss);
    document.addEventListener('fullscreenchange', dismiss);
    menuRef.current?.focus();
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('resize', dismiss); document.removeEventListener('fullscreenchange', dismiss); };
  }, [menu]);
  function openVolume(event: MouseEvent, stream: ViewableStream) {
    if (!stream.audio) return;
    event.preventDefault(); event.stopPropagation();
    const anchor = event.currentTarget;
    const anchorBounds = anchor.getBoundingClientRect();
    const x = (event.type === 'contextmenu' || event.detail) ? event.clientX : anchorBounds.left + anchorBounds.width / 2;
    const y = (event.type === 'contextmenu' || event.detail) ? event.clientY : anchorBounds.top + anchorBounds.height / 2;
    const bounds = anchor.closest('.screen-player')!.getBoundingClientRect();
    setMenu({ id: stream.id, x: Math.max(8, Math.min(x - bounds.left, bounds.width - 254)), y: Math.max(8, Math.min(y - bounds.top, bounds.height - 165)) });
  }
  const [fill, setFill] = useState(false);
  const [multi, setMulti] = useState(initialSelection?.multi ?? false);
  const [focused, setFocused] = useState<string | null>(initialSelection?.ids[0] ?? null);
  const [chosen, setChosen] = useState<string[] | null>(initialSelection?.ids ?? null);
  const selectedIds = resolveStreamSelection(streams.map(stream => stream.id), chosen);
  const current = streams.find(stream => stream.id === focused) ?? streams[0];
  const grid = multi && streams.length > 1;
  const visible = grid ? streams.filter(stream => selectedIds.includes(stream.id)) : current ? [current] : [];
  function toggleMute(stream: ViewableStream) {
    const audio = stream.audio;
    if (!audio) return;
    if (audio.volume > 0) {
      lastAudible.current.set(stream.id, audio.volume);
      audio.onChange(0);
    } else {
      audio.onChange(lastAudible.current.get(stream.id) ?? 80);
    }
  }
  function volumeControls(stream: ViewableStream, className: string) {
    const audio = stream.audio;
    if (!audio) return null;
    const action = audio.volume ? 'Silenciar' : 'Ativar som de';
    return <div className={className}>
      <button type="button" className="icon-button player-mute" aria-label={`${action} ${stream.name}`} title={`${action} ${stream.name} (M)`} onClick={() => toggleMute(stream)}>
        {audio.volume ? <Volume2 size={17}/> : <VolumeX size={17}/>}
      </button>
      <input type="range" min="0" max="100" value={audio.volume} aria-label={`Volume de ${stream.name}`} aria-valuetext={`${audio.volume}%`} onChange={event => audio.onChange(Number(event.target.value))}/>
      {className === 'player-volume-controls' && <span aria-hidden="true">{audio.volume}%</span>}
    </div>;
  }
  function startMulti() { setMulti(true); }
  function choose(id: string) {
    setChosen(selectedIds.includes(id) ? selectedIds.length > 1 ? selectedIds.filter(value => value !== id) : selectedIds : [...selectedIds, id]);
  }
  const modeControls = streams.length > 1 ? <button type="button" className="viewer-mode-shortcut" onClick={() => grid ? setMulti(false) : startMulti()}>
    {grid ? <Monitor size={16}/> : <Grid2X2 size={16}/>}{grid ? 'Uma tela' : 'Múltiplas telas'}
  </button> : null;
  const choices = (streams.length > 1 && <div className={`stream-choices ${grid ? 'multi-choices' : ''}`} role="group" aria-label={grid ? 'Telas para assistir' : 'Escolher tela'}>
      {streams.map(stream => {
        const active = grid ? selectedIds.includes(stream.id) : stream.id === current?.id;
        return <button type="button" key={stream.id} aria-pressed={active}
          disabled={grid && active && selectedIds.length === 1}
          onClick={() => grid ? choose(stream.id) : setFocused(stream.id)}>
          {grid ? <span className="stream-check">{active && <Check size={12}/>}</span> : <Monitor size={15}/>}
          {stream.name}
        </button>;
      })}
      {grid && selectedIds.length < streams.length && <button type="button" className="choose-all" onClick={() => setChosen(streams.map(stream => stream.id))}>Selecionar todas</button>}
    </div>);
  const fitControl = visible.length > 0 && <button type="button" className="viewer-fit-shortcut" aria-pressed={fill} title={fill ? 'Mostrar a imagem inteira' : 'Preencher a área, cortando as bordas se necessário'} onClick={() => setFill(value => !value)}>{fill ? <Shrink size={16}/> : <Scan size={16}/>}{fill ? 'Ajustar' : 'Preencher'}</button>;
  const playerControls = immersive ? <div className="immersive-hud-controls">
    <div className="immersive-hud-actions">{modeControls}{fitControl}{onDetach && streams.length > 0 && <button type="button" className="viewer-fit-shortcut" onClick={() => onDetach({ ids: visible.map(stream => stream.id), multi: grid })}><AppWindow size={16}/> {detachLabel}</button>}{hudControls}</div>{choices}
  </div> : <>{modeControls}{fitControl}</>;
  return <div className={`stream-viewer${immersive ? ' immersive-viewer' : ''}${fill ? ' fill-streams' : ''}`}>
    {!immersive && streams.length > 1 && <div className="viewer-toolbar">
      <div className="viewer-modes" role="group" aria-label="Modo de visualização">
        <button type="button" aria-pressed={!grid} onClick={() => setMulti(false)}><Monitor size={15}/> Uma tela</button>
        <button type="button" aria-pressed={grid} onClick={startMulti}><Grid2X2 size={15}/> Múltiplas telas</button>
      </div>
      <span>{grid ? `${visible.length} de ${streams.length} telas selecionadas` : 'Escolha uma tela'}</span>
    </div>}
    <ScreenPlayer name={visible.length ? grid ? 'Múltiplas telas' : current.name : hudTitle}
      label={grid ? `${visible.length} telas selecionadas` : undefined} className={grid ? 'multi-player' : ''}
      quality={!grid ? current?.quality : undefined} immersive={immersive} allowFullscreen={allowFullscreen} hudPinned={Boolean(menuStream && menu) || Boolean(connectionNotice)} onMute={!grid && current?.audio ? () => toggleMute(current) : undefined} fullscreenControls={<>{!grid && current && volumeControls(current, 'player-volume-controls')}{playerControls}{connectionNotice && <span className="connection-notice" role="status">{connectionNotice}</span>}</>} onError={onError}>
      {grid ? <StreamGrid streams={visible} onContextMenu={openVolume} onFocus={id => { setFocused(id); setMulti(false); }}/>
        : current ? <div className="single-stream-surface" onContextMenu={event => openVolume(event, current)}>{current.content}</div> : empty}
      {menu && menuStream?.audio && <div ref={menuRef} className="stream-volume-menu" style={{ left: menu.x, top: menu.y }} role="dialog" aria-label={`Volume da tela de ${menuStream.name}`} tabIndex={-1}
        onContextMenu={event => event.preventDefault()} onDoubleClick={event => event.stopPropagation()}
        onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); setMenu(null); } }}>
        <div className="stream-volume-title"><strong>{menuStream.name}</strong><button type="button" className="icon-button" aria-label="Fechar volume" onClick={() => setMenu(null)}><X size={16}/></button></div>
        <div className="stream-volume-value">Volume desta tela <span>{menuStream.audio.volume}%</span></div>
        {volumeControls(menuStream, 'stream-volume-slider')}
        <small>{menuStream.audio.own ? 'Sua transmissão começa sem retorno de áudio.' : 'Altera só o volume para você.'}</small>
      </div>}
    </ScreenPlayer>
    {!immersive && choices}
  </div>;
}

function StreamGrid({ streams, onFocus, onContextMenu }: { streams: ViewableStream[]; onFocus: (id: string) => void; onContextMenu: (event: MouseEvent, stream: ViewableStream) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = () => setSpace({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const layout = fitStreams(streams.length, space.width, space.height);
  return <div ref={container} className="stream-grid" aria-label="Grade de telas">
    {streams.map(stream => <div key={stream.id} className="stream-tile" onContextMenu={event => onContextMenu(event, stream)} style={{ width: Math.max(0, layout.width - 0.1), height: layout.height }}>
      {stream.content}
      <div className="stream-tile-hud"><span>{stream.name}</span>{stream.quality}{stream.audio && <button type="button" className="icon-button tile-volume" aria-label={`Abrir volume de ${stream.name}`} title="Volume desta tela" onClick={event => onContextMenu(event, stream)}><Volume2 size={16}/></button>}<button type="button" className="icon-button"
        aria-label={`Focar na tela de ${stream.name}`} title="Ver só esta tela" onClick={() => onFocus(stream.id)}><Maximize2 size={16}/></button></div>
    </div>)}
  </div>;
}

