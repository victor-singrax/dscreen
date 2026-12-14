import { cameraCaptureMessage, captureCamera } from './cameraCapture';
import { CameraOverlay, type CameraLayout } from './CameraOverlay';
import { ObsSettings } from './ObsSettings';
/// <reference types="dom-webcodecs" />
import { useEffect, useMemo, useRef, useState } from 'react';
import { DiscordSDK } from '@discord/embedded-app-sdk';
import { Copy, LogOut, MonitorUp, Square, Volume2, Users, AppWindow, X, Video, VideoOff } from 'lucide-react';
import { Brand, type Session } from './Lobby';
import { ShareSettings } from './ShareSettings';
import { useStreamVolumes, volumePreferenceKey } from './streamAudio';
import { RelayStreamQuality } from './StreamQuality';
import { StreamViewer, type StreamSelection, type ViewableStream } from './StreamViewer';
import { parseQuality, type ShareQuality } from './shareQuality';
import { ActivityRelay, activityPrefix, activityRequest, broadcastActivity, receiveStream, type ActivityUser, type RelayState, type RelayStream, type RelayStatus } from './activityMedia';
import './discord.css';

interface ActivitySession { token: string; obsToken?: string; user: ActivityUser; sdk?: DiscordSDK; room: { id: string; name: string; url: string } }
let boot: Promise<ActivitySession> | undefined;
function connectDiscord() {
  if (!boot) boot = (async () => {
    const config = await activityRequest('config');
    if (!config.enabled) throw new Error('A Activity ainda não foi configurada no servidor.');
    const sdk = new DiscordSDK(config.clientId); await sdk.ready();
    if (!sdk.instanceId) throw new Error('Abra o DScreen pelo menu de atividades do Discord.');
    const { code } = await sdk.commands.authorize({ client_id: config.clientId, response_type: 'code', state: '', prompt: 'none', scope: sdk.guildId && sdk.channelId ? ['identify', 'guilds'] : ['identify'] });
    const auth = await activityRequest('auth', { code, instanceId: sdk.instanceId, channelId: sdk.channelId || undefined });
    await sdk.commands.authenticate({ access_token: auth.accessToken });
    let channelName: string | undefined;
    if (sdk.guildId && sdk.channelId) {
      try { channelName = (await sdk.commands.getChannel({ channel_id: sdk.channelId })).name || undefined; } catch { /* A sala continua acessível mesmo sem o nome do canal. */ }
    }
    if (channelName) {
      const renamed = await activityRequest('channel-name', { token: auth.token, name: channelName });
      auth.room = renamed.room;
    }
    return { token: auth.token, obsToken: auth.obsToken, user: auth.user, sdk, room: auth.room };
  })().catch(error => { boot = undefined; throw error; });
  return boot;
}

function Avatar({ user }: { user: ActivityUser }) {
  const [failed, setFailed] = useState(false);
  return user.avatar && !failed ? <img className="discord-avatar" alt="" src={`${activityPrefix()}/api/discord/avatar/${user.id}/${user.avatar}`} onError={() => setFailed(true)}/>
    : <span className="avatar">{user.name.slice(0, 2).toUpperCase()}</span>;
}

function RelayVideo({ stream, relay, audio, volume, onError }: { stream: RelayStream; relay: ActivityRelay; audio: AudioContext | null; volume: number; onError: (message: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const gain = useRef<GainNode | null>(null); const level = useRef(volume); level.current = volume;
  useEffect(() => { if (gain.current) gain.current.gain.value = volume / 100; }, [volume]);
  useEffect(() => {
    if (!canvas.current) return;
    if (typeof VideoDecoder === 'undefined') { onError('Este navegador não suporta o player da Activity. Use o Discord para desktop ou Chrome/Edge.'); return; }
    const node = audio?.createGain() ?? null;
    if (node && audio) { node.gain.value = level.current / 100; node.connect(audio.destination); }
    gain.current = node;
    const stop = receiveStream(relay, stream, canvas.current, audio, node, onError);
    return () => { stop(); node?.disconnect(); gain.current = null; };
  }, [stream.id, stream.video.codec, stream.video.codedWidth, stream.video.codedHeight, stream.audio?.codec, stream.audio?.sampleRate, stream.audio?.numberOfChannels, relay, audio]);
  return <canvas className="relay-canvas" ref={canvas} width={stream.video.codedWidth ?? 1920} height={stream.video.codedHeight ?? 1080} aria-label={`Tela de ${stream.user.name}`}/>;
}

export default function DiscordApp({ browserSession, onLeave }: { browserSession?: Session; onLeave?: () => void }) {
  const sharePage = location.pathname.endsWith('/discord-share.html');
  if (location.pathname.endsWith('/watch.html')) return <WatchPage/>;
  return sharePage ? <CapturePage/> : <ActivityPage browserSession={browserSession} onLeave={onLeave}/>;
}

function ActivityPage({ browserSession, onLeave, detached = false, initialSelection, onPopout }: { browserSession?: Session; onLeave?: () => void; detached?: boolean; initialSelection?: StreamSelection; onPopout?: (selection: StreamSelection) => void }) {
  const [session, setSession] = useState<ActivitySession>(); const [relay, setRelay] = useState<ActivityRelay>();
  const [state, setState] = useState<RelayState>({ people: [], streams: [] }); const [error, setError] = useState('');
  const [opening, setOpening] = useState(false); const [connected, setConnected] = useState(false); const [copied, setCopied] = useState(false);
  const [relayStatus, setRelayStatus] = useState<RelayStatus>('connecting');
  const [poppedOut, setPoppedOut] = useState(false);
  const [obsOpen, setObsOpen] = useState(false);
  const [cameraLayouts, setCameraLayouts] = useState<Record<string, CameraLayout>>({});
  const [audio, setAudio] = useState<AudioContext | null>(null); const volumes = useStreamVolumes();
  const volumeKey = (user: ActivityUser) => volumePreferenceKey(user.id, user.name, session?.room.id || browserSession?.roomId || '');
  useEffect(() => {
    let active = true; let connection: ActivityRelay | undefined;
    const authenticate = browserSession ? Promise.resolve<ActivitySession>({ token: browserSession.token, obsToken: browserSession.obsToken, user: browserSession.user!, room: { id: browserSession.roomId, name: browserSession.room, url: `${location.origin}/?room=${browserSession.roomId}` } }) : connectDiscord();
    void authenticate.then(async value => {
      if (!active) return; setSession(value);
      connection = new ActivityRelay(value.token, data => { if (active) { setState(data); if (data.room) setSession(previous => previous ? { ...previous, room: data.room! } : previous); } }, message => { if (active) { setError(message); } });
      connection.onStatus = status => { if (active) { setRelayStatus(status); setConnected(status === 'connected'); } };
      connection.onClosed = () => { if (active) setConnected(false); };
      await connection.ready; if (active) { setRelay(connection); setConnected(true); }
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Falha ao conectar com a sala.'); });
    return () => { active = false; connection?.close(); };
  }, [browserSession]);
  useEffect(() => () => { void audio?.close(); }, [audio]);
  async function enableAudio() {
    try {
      const context = audio ?? new AudioContext(); await context.resume();
      if (!audio) setAudio(context);
    } catch { setError('Não foi possível ativar o áudio. Tente novamente.'); }
  }
  async function transmit() {
    if (!session) return;
    const captureTab = session.sdk ? null : window.open('about:blank', '_blank');
    if (!session.sdk && !captureTab) { setError('Permita abrir a aba de transmissão neste site e tente novamente.'); return; }
    if (captureTab) captureTab.opener = null;
    setOpening(true); setError('');
    try {
      const { url } = await activityRequest('capture-link', { token: session.token });
      if (session.sdk) {
        const result = await session.sdk.commands.openExternalLink({ url });
        if (!result.opened) setError('A abertura foi cancelada. Clique em Transmitir para tentar novamente.');
      } else captureTab!.location.replace(url);
    } catch (reason) { captureTab?.close(); setError(reason instanceof Error ? reason.message : 'Não foi possível abrir a aba de transmissão.'); }
    finally { setOpening(false); }
  }
  async function detach(selection: StreamSelection) {
    if (!session?.sdk) return;
    try {
      const link = await activityRequest('viewer-link', { token: session.token });
      const url = new URL(link.url); const fragment = new URLSearchParams(url.hash.slice(1));
      fragment.set('streams', selection.ids.join(',')); fragment.set('multi', selection.multi ? '1' : '0'); url.hash = fragment.toString();
      const result = await session.sdk.commands.openExternalLink({ url: url.toString() });
      if (result.opened) setPoppedOut(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível destacar a tela.'); }
  }
  async function invite() {
    if (!session) return;
    try {
      if (session.sdk) await session.sdk.commands.openExternalLink({ url: session.room.url });
      else { await navigator.clipboard.writeText(session.room.url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    } catch { setError('Não foi possível abrir ou copiar o convite. Tente novamente.'); }
  }
  const cameraOwner = (id: string) => id.replace(/^obs-((?:guest-[\da-f-]{36})|(?:\d{15,22}))(?:-1080p)?$/i, '$1');
  const screens = state.streams.filter(stream => stream.source !== 'camera');
  const cameras = state.streams.filter(stream => stream.source === 'camera');
  const viewable: ViewableStream[] = relay ? [
    ...screens,
    ...cameras.filter(camera => !screens.some(screen => cameraOwner(screen.user.id) === camera.user.id)),
  ].map(stream => {
    const owner = cameraOwner(stream.user.id);
    const primary = screens.find(item => item.user.id === owner) ?? screens.find(item => cameraOwner(item.user.id) === owner);
    const camera = stream === primary ? cameras.find(item => item.user.id === owner) : undefined;
    const own = stream.user.id === session?.user.id;
    const key = volumeKey(stream.user);
    const volume = volumes.get(key, own);
    return {
      id: stream.id,
      name: stream.source === 'camera' ? `${stream.user.name} (câmera)` : stream.user.name,
      quality: <RelayStreamQuality relay={relay} id={stream.id}/>,
      audio: stream.audio ? { volume, own, onChange: value => volumes.set(key, value) } : undefined,
      content: <><RelayVideo stream={stream} relay={relay} audio={audio} volume={volume} onError={setError}/>
        {camera && <div className="camera-overlay-surface">
          <CameraOverlay name={camera.user.name} layout={cameraLayouts[camera.user.id]}
            onChange={layout => setCameraLayouts(previous => ({ ...previous, [camera.user.id]: layout }))}>
            <RelayVideo stream={camera} relay={relay} audio={null} volume={0} onError={setError}/>
          </CameraOverlay>
        </div>}
      </>,
    };
  }) : [];
  if (!browserSession || detached) return <div className="activity-player">
    <StreamViewer connectionNotice={!connected ? relayStatus === 'reconnecting' ? 'Reconectando…' : relayStatus === 'closed' ? 'Sem conexão' : 'Conectando…' : undefined} immersive initialSelection={initialSelection} allowFullscreen={detached} detachLabel={detached ? 'Abrir janela' : 'Destacar tela'} onDetach={session?.sdk && !poppedOut ? selection => void detach(selection) : detached ? onPopout : undefined} hudTitle={session?.room.name || 'Discord'} streams={poppedOut ? [] : viewable} onError={setError}
      hudControls={<>
        {!audio && <button className="secondary" onClick={() => void enableAudio()}><Volume2 size={16}/> Ativar áudio</button>}
        {!detached && <button className="primary" disabled={!connected || opening} onClick={() => void transmit()}><MonitorUp size={16}/>{opening ? 'Abrindo…' : 'Transmitir'}</button>}
        {!detached && session?.obsToken && <button className="secondary" aria-expanded={obsOpen} aria-controls="activity-obs" onClick={() => setObsOpen(!obsOpen)}>OBS</button>}
        {!detached && <button className="secondary" disabled={!session} aria-label="Abrir sala no navegador" onClick={() => void invite()}><Copy size={16}/><span>Abrir no navegador</span></button>}
        <span className="activity-hud-status">{session?.room.name || 'Discord'} · {connected ? state.people.length + ' na sala' : relayStatus === 'reconnecting' ? 'Reconectando…' : 'Conectando…'}</span>
      </>}
      empty={poppedOut ? <div className="empty-stage"><AppWindow size={42}/><h2>Tela destacada no navegador</h2><button className="secondary" onClick={() => setPoppedOut(false)}>Voltar a assistir aqui</button></div> : <div className="empty-stage"><MonitorUp size={42}/><h2>Nenhuma tela compartilhada</h2><p>{detached ? 'Aguardando uma transmissão nesta sala.' : 'Abra a captura no navegador para transmitir.'}</p>{!detached && <button className="primary" disabled={!connected || opening} onClick={() => void transmit()}>Transmitir</button>}</div>}/>
    {!detached && session?.obsToken && <div id="activity-obs" className="activity-obs" hidden={!obsOpen}>
      <button className="secondary activity-obs-close" aria-label="Fechar configurações do OBS" onClick={() => setObsOpen(false)}><X size={16}/></button>
      <ObsSettings token={session.obsToken} endpoint={activityPrefix()} disabled={!connected} initiallyOpen/>
    </div>}
    {error && <div className="activity-player-error error" role="alert">{error}<button className="icon-button" aria-label="Fechar aviso" onClick={() => setError('')}>×</button></div>}
  </div>;
  return <div className="room-app discord-activity"><header><Brand/><div className="room-title"><span className="dot"/><span className="shared-room-name">{session?.room.name || browserSession?.room || 'Discord'}</span><small>{connected ? 'Conectado' : 'Conectando…'}</small></div><div className="activity-actions"><button className="secondary" disabled={!session} aria-label={browserSession ? 'Copiar convite' : 'Abrir sala no navegador'} onClick={() => void invite()}><Copy size={16}/><span>{browserSession ? copied ? 'Link copiado' : 'Copiar convite' : 'Abrir no navegador'}</span></button><button className="primary" disabled={!connected || opening} onClick={() => void transmit()}><MonitorUp size={17}/>{opening ? 'Abrindo…' : 'Transmitir'}</button>{onLeave && <button className="leave" aria-label="Sair da sala" onClick={onLeave}><LogOut size={17}/></button>}</div></header>
    <main className="room-layout"><section className="stage-area"><div className="section-title"><span>Compartilhamento</span><small>{viewable.length} ao vivo</small></div>
      <StreamViewer connectionNotice={!connected ? relayStatus === 'reconnecting' ? 'Reconectando…' : relayStatus === 'closed' ? 'Sem conexão' : 'Conectando…' : undefined} streams={viewable}
        empty={<div className="empty-stage"><div className="empty-icon"><MonitorUp size={42}/></div><h2>Nenhuma tela compartilhada</h2><p>Clique em Transmitir para abrir a captura no navegador.</p><small>Quem entrar pelo site ou pelo Discord assiste na mesma sala.</small></div>} onError={setError}/>
      {error && <div className="error" role="alert">{error}</div>}
    </section><aside className="participants"><div className="section-title"><span><Users size={17}/> Na sala</span><b>{state.people.length}</b></div><div className="people">{state.people.map(user => <div className="person" key={user.id}><Avatar user={user}/><div><strong>{user.name}{user.id === session?.user.id && <small> (você)</small>}</strong><span>{screens.some(stream => stream.user.id === user.id) ? 'Compartilhando tela' : cameras.some(stream => stream.user.id === user.id) ? 'Câmera ligada' : 'Na sala'}</span></div></div>)}</div>{session?.obsToken && <ObsSettings token={session.obsToken} endpoint={activityPrefix()} disabled={!connected}/>}</aside></main>
    <nav className="controls" aria-label="Áudio da transmissão"><div>{browserSession ? 'Sala compartilhada com o Discord.' : 'A conversa usa a call do Discord.'}</div><div className="activity-audio">{!audio ? <button className="secondary" onClick={() => void enableAudio()}><Volume2 size={17}/> Ativar áudio das telas</button> : <span>Botão direito na tela para ajustar o volume.</span>}</div></nav>
  </div>;
}


type CaptureSession = { token: string; cameraToken?: string; user: ActivityUser; room?: { name: string } };
let captureBoot: Promise<CaptureSession> | undefined;
function redeemCapture() {
  if (!captureBoot) {
    const token = new URLSearchParams(location.hash.slice(1)).get('ticket');
    history.replaceState(null, '', location.pathname);
    captureBoot = token ? activityRequest('capture-session', { token }) : Promise.reject(new Error('Abra esta página pelo botão Transmitir da Activity.'));
  }
  return captureBoot;
}
function CapturePage() {
  const [session, setSession] = useState<CaptureSession>(); const [error, setError] = useState('');
  const [diagnostics, setDiagnostics] = useState<string[]>([]);
  function diagnose(message: string) {
    const entry = `${new Date().toLocaleTimeString()} — ${message}`;
    setDiagnostics(events => [...events.slice(-19), entry]);
  }
  const [captureInfo, setCaptureInfo] = useState<{ image: string; surface: string; audio: string; browser: string }>();
  const [relayStatus, setRelayStatus] = useState<RelayStatus>('connecting');
  const [connected, setConnected] = useState(false); const [busy, setBusy] = useState(false); const [sharing, setSharing] = useState(false);
  const [quality, setQuality] = useState<ShareQuality>(() => { try { return parseQuality(localStorage.getItem('dscreen.share-quality')); } catch { return parseQuality(null); } });
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const cameraRelay = useRef<ActivityRelay | undefined>(undefined);
  const cameraBroadcast = useRef<Awaited<ReturnType<typeof broadcastActivity>> | undefined>(undefined);
  const cameraPreview = useRef<HTMLVideoElement>(null);
  const relay = useRef<ActivityRelay | undefined>(undefined); const broadcast = useRef<{ stop: (notify?: boolean) => void; restore: () => void } | undefined>(undefined); const preview = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let active = true; let connection: ActivityRelay | undefined;
    void redeemCapture().then(async value => {
      if (!active) return; setSession(value);
      connection = new ActivityRelay(value.token, () => {}, message => { if (active) setError(message); }); relay.current = connection;
      connection.onDiagnostic = message => { if (active) diagnose(message); };
      connection.onStatus = status => {
        if (!active) return;
        if (status === 'connected' && broadcast.current) diagnose('Conexão restabelecida. Retomando o envio.');
        setRelayStatus(status);
        setConnected(status === 'connected');
      };
      connection.onClosed = () => { broadcast.current?.stop(); if (active) setConnected(false); };
      await connection.ready; if (active) setConnected(true);
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível conectar.'); });
    return () => { active = false; broadcast.current?.stop(); cameraBroadcast.current?.stop(); cameraRelay.current?.close(); cameraRelay.current = undefined; connection?.close(); };
  }, []);
  async function start() {
    if (busy || !relay.current || !connected) return; setBusy(true); setError('');
    try {
      let transmission: Awaited<ReturnType<typeof broadcastActivity>> | undefined;
      transmission = await broadcastActivity(relay.current, quality, () => {
        if (!transmission || broadcast.current !== transmission) return;
        broadcast.current = undefined;
        setSharing(false);
        if (preview.current) preview.current.srcObject = null;
      }, setError, undefined, diagnose);
      if (relay.current.status === 'closed') { transmission.stop(); throw new Error('A sessão foi encerrada. Abra uma nova transmissão.'); }
      const video = transmission.media.getVideoTracks()[0];
      setCaptureInfo({ image: video?.label || 'Não informado', surface: video?.getSettings().displaySurface || 'Não informado', audio: transmission.media.getAudioTracks().map(track => track.label || 'Nome não informado').join(' / ') || 'Sem áudio', browser: navigator.userAgent });
      broadcast.current?.stop(false); broadcast.current = transmission; setSharing(true); if (preview.current) { preview.current.srcObject = transmission.media; void preview.current.play(); }
    } catch (reason) { broadcast.current?.restore(); setError(reason instanceof Error && reason.name === 'NotAllowedError' ? 'Captura cancelada ou permissão negada. Você pode tentar novamente.' : reason instanceof Error ? reason.message : 'Falha ao iniciar a transmissão.'); }
    finally { setBusy(false); }
  }
  async function toggleCamera() {
    if (cameraBroadcast.current) { cameraBroadcast.current.stop(); return; }
    if (!session?.cameraToken || cameraBusy) return;
    setCameraBusy(true);
    setError('');
    const connection = new ActivityRelay(session.cameraToken, () => {}, setError);
    cameraRelay.current = connection;
    const clear = () => {
      if (cameraRelay.current !== connection) return;
      cameraRelay.current = undefined;
      cameraBroadcast.current = undefined;
      connection.close();
      setCameraOn(false);
      if (cameraPreview.current) cameraPreview.current.srcObject = null;
    };
    connection.onClosed = () => { cameraBroadcast.current?.stop(); clear(); };
    let captureFailure: string | undefined;
    try {
      const transmission = await broadcastActivity(connection, { resolution: 720, fps: 30, bitrate: 2 }, clear, setError, async () => {
        let media: MediaStream;
        try { media = await captureCamera(); }
        catch (error) { captureFailure = cameraCaptureMessage(error); throw error; }
        try { await connection.ready; return media; }
        catch (error) { media.getTracks().forEach(track => track.stop()); throw error; }
      });
      if (cameraRelay.current !== connection || connection.status === 'closed') { transmission.stop(); return; }
      cameraBroadcast.current = transmission;
      setCameraOn(true);
      if (cameraPreview.current) { cameraPreview.current.srcObject = transmission.media; void cameraPreview.current.play().catch(() => {}); }
    } catch (reason) {
      if (cameraRelay.current === connection) setError(captureFailure ?? (reason instanceof Error ? reason.message : 'Não foi possível iniciar a transmissão da câmera.'));
      clear();
    } finally { setCameraBusy(false); }
  }
  return <div className="capture-page"><header><Brand/><span className="header-note">{session?.room?.name || 'Transmissão para a sala'}</span></header><main className="capture-layout"><section><h1>Transmitir para a sala</h1>{session && <div className="capture-identity"><Avatar user={session.user}/><span>{session.user.name}</span></div>}<p>Escolha uma aba, janela ou tela. Quem estiver na sala, pelo site ou pelo Discord, pode assistir.</p>
      <div className="capture-preview"><video ref={preview} autoPlay muted playsInline hidden={!sharing}/>{!sharing && <span>{connected ? 'Pronto para transmitir' : 'Conectando…'}</span>}</div>
      {error && <div className="error" role="alert">{error}</div>}
      {diagnostics.length > 0 && <details className="capture-source-info"><summary>Histórico de interrupções ({diagnostics.length})</summary>{diagnostics.map((entry, index) => <p key={index}>{entry}</p>)}</details>}
      {sharing && captureInfo && <details className="capture-source-info"><summary>Dados da captura</summary><p><strong>Imagem:</strong> {captureInfo.image}</p><p><strong>Tipo:</strong> {captureInfo.surface}</p><p><strong>Fonte de áudio:</strong> {captureInfo.audio}</p><p><strong>Navegador:</strong> {captureInfo.browser}</p><small>Dados informados pelo navegador. O nome da fonte, sozinho, não comprova que o áudio esteja isolado.</small></details>}
      <div className="capture-actions">{sharing ? <><button className="secondary" disabled={!connected || busy} onClick={() => void start()}><MonitorUp size={17}/>{busy ? 'Escolhendo…' : 'Trocar tela'}</button><button className="leave" disabled={busy} onClick={() => broadcast.current?.stop()}><Square size={17}/> Parar transmissão</button></> : <button className="primary" disabled={!connected || busy} onClick={() => void start()}><MonitorUp size={18}/>{busy ? 'Iniciando…' : 'Escolher tela e transmitir'}</button>}<span>{relayStatus === 'reconnecting' ? 'Reconectando… Mantenha esta aba aberta.' : sharing ? 'Transmitindo para a sala' : 'Sua tela só é capturada ao clicar no botão.'}</span></div><p className="capture-note">Mantenha esta aba aberta. Você pode voltar para o Discord depois de iniciar. Ao escolher uma janela, prefira áudio do aplicativo. Se o seletor disser “áudio do sistema”, a call também pode ser transmitida. Para vídeos do navegador, prefira compartilhar a aba.</p>
    </section><aside>{session?.cameraToken && <section className="share-settings">
      <h2><Video size={16}/> Câmera</h2>
      <video ref={cameraPreview} className="activity-camera-preview" autoPlay muted playsInline hidden={!cameraOn}/>
      <button type="button" className="secondary" disabled={!connected || cameraBusy} aria-pressed={cameraOn} onClick={() => void toggleCamera()}>
        {cameraOn ? <Video size={16}/> : <VideoOff size={16}/>} {cameraBusy ? 'Ligando…' : cameraOn ? 'Desligar câmera' : 'Ligar câmera'}
      </button>
    </section>}<ShareSettings quality={quality} onChange={value => { setQuality(value); try { localStorage.setItem('dscreen.share-quality', JSON.stringify(value)); } catch {} }} disabled={busy || sharing} sharing={sharing}/></aside></main></div>;
}



interface WatchContext { session: ActivitySession; selection: StreamSelection }
let watchBoot: Promise<WatchContext> | undefined;
function redeemWatch() {
  if (!watchBoot) watchBoot = (async () => {
    const fragment = new URLSearchParams(location.hash.slice(1));
    const ticket = fragment.get('ticket'); history.replaceState(null, '', location.pathname + location.search);
    if (!ticket) {
      try { const stored = JSON.parse(sessionStorage.getItem('dscreen.watch-session') || 'null'); if (stored?.session?.token) return stored as WatchContext; } catch { /* A sessão continua funcionando sem armazenamento. */ }
      throw new Error('Abra este player pelo botão Destacar tela da Activity.');
    }
    const session = await activityRequest('viewer-session', { token: ticket }) as ActivitySession;
    const selection = { ids: (fragment.get('streams') || '').split(',').filter(id => /^[a-f0-9-]{36}$/i.test(id)).slice(0, 12), multi: fragment.get('multi') === '1' };
    const context = { session, selection };
    try { sessionStorage.setItem('dscreen.watch-session', JSON.stringify(context)); } catch { /* O ticket já foi validado. */ }
    return context;
  })();
  return watchBoot;
}
function WatchPage() {
  const [context, setContext] = useState<WatchContext>(); const [mode, setMode] = useState<'loading' | 'inline' | 'opened'>('loading');
  const [error, setError] = useState('');
  const openedWindow = useRef<Window | null>(null);
  const isWindow = new URLSearchParams(location.search).get('player') === '1';
  async function moveInto(target: Window, value: WatchContext) {
    target.opener = null;
    try {
      const { url } = await activityRequest('viewer-link', { token: value.session.token });
      if (target.closed) { setMode('inline'); return; }
      const destination = new URL(url); destination.searchParams.set('player', '1');
      const fragment = new URLSearchParams(destination.hash.slice(1)); fragment.set('streams', value.selection.ids.join(',')); fragment.set('multi', value.selection.multi ? '1' : '0'); destination.hash = fragment.toString();
      target.location.replace(destination.toString()); setMode('opened');
    } catch (reason) { target.close(); setMode('inline'); setError(reason instanceof Error ? reason.message : 'Não foi possível abrir a janela.'); }
  }
  function openWindow(value: WatchContext) {
    // The click path opens synchronously before the request so popup blocking can be avoided.
    const target = window.open('about:blank', '_blank', 'popup=yes,width=1100,height=700,resizable=yes,scrollbars=no');
    if (!target) { setMode('inline'); return; }
    openedWindow.current = target;
    void moveInto(target, value);
  }
  useEffect(() => {
    let active = true;
    void redeemWatch().then(value => {
      if (!active) return; setContext(value);
      if (isWindow) setMode('inline'); else openWindow(value);
    }).catch(reason => { if (active) { setError(reason instanceof Error ? reason.message : 'Não foi possível abrir o player.'); setMode('inline'); } });
    return () => { active = false; };
  }, []);
  const browserSession = useMemo<Session | undefined>(() => context ? { token: context.session.token, user: context.session.user, roomId: context.session.room.id, room: context.session.room.name, serverUrl: '', transport: 'relay' } : undefined, [context]);
  if (mode === 'inline' && browserSession && context) return <>
    <ActivityPage browserSession={browserSession} detached initialSelection={context.selection} onPopout={isWindow ? undefined : selection => openWindow({ ...context, selection })}/>
    {error && <div className="activity-player-error error" role="alert">{error}<button className="icon-button" aria-label="Fechar aviso" onClick={() => setError('')}>×</button></div>}
  </>;
  return <div className="watch-launcher"><AppWindow size={42}/><h1>{mode === 'opened' ? 'Player aberto em outra janela' : error ? 'Não foi possível abrir' : 'Abrindo player…'}</h1>
    {mode === 'opened' && <><p>Você pode fechar esta aba. A transmissão continua na janela do player.</p><div><button className="primary" onClick={() => context && openWindow(context)}>Abrir novamente</button><button className="secondary" onClick={() => { openedWindow.current?.close(); openedWindow.current = null; setMode('inline'); }}>Assistir nesta aba</button></div></>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
