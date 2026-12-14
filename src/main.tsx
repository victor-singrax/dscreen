import { cameraCaptureMessage, captureCamera } from './cameraCapture';
import { CameraOverlay } from './CameraOverlay';
import { ObsSettings } from './ObsSettings';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LiveKitRoom, AudioTrack, StartAudio, VideoTrack, useTracks, useParticipants, useLocalParticipant, useConnectionState, useRoomContext } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { Check, Copy, LogOut, Mic, MicOff, MonitorUp, Radio, Users, Video, VideoOff, X } from 'lucide-react';
import { Brand, Lobby, type Session } from './Lobby';
import './styles.css';
import { createScreenTracks } from './livekitScreenCapture';
import { ShareSettings } from './ShareSettings';
import { useStreamVolumes, volumePreferenceKey } from './streamAudio';
import { LiveKitStreamQuality } from './StreamQuality';
import { StreamViewer } from './StreamViewer';
import { MicrophoneSettings } from './MicrophoneMenu';
import { parseMicrophoneSettings, type MicrophoneSettings as MicSettings } from './microphoneSettings';
import { parseQuality, qualitySummary, screenShareOptions, type ShareQuality } from './shareQuality';
function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  if (!session) return <Lobby initialError={error} onJoined={data => { setError(''); setSession(data); }}/>;
  if (session.transport === 'relay') return <React.Suspense fallback={<p style={{ padding: 30 }}>Conectando…</p>}><DiscordApp browserSession={session} onLeave={() => setSession(null)}/></React.Suspense>;
  return <LiveKitRoom token={session.token} serverUrl={session.serverUrl} connect audio={false} video={false} onDisconnected={() => setSession(null)} onError={e => setError(e.message)} options={{ adaptiveStream: true, dynacast: true, singlePeerConnection: false, reconnectPolicy: { nextRetryDelayInMs: ({ retryCount }) => Math.min(10000, 500 * 2 ** Math.min(retryCount, 5)) } }}>
    <RoomView obsWhip={session.obsWhip} obsToken={session.obsToken} room={session.room} roomId={session.roomId} error={error} clearError={() => setError('')}/><StartAudio label="Clique para ativar o áudio"/>
  </LiveKitRoom>;
}

function isObsWhip(identity: string) {
  return identity.startsWith('obs-') && identity.endsWith('-whip');
}

function RoomView({ room, roomId, error, clearError, obsToken, obsWhip }: { obsToken?: string; obsWhip?: boolean; room: string; roomId: string; error: string; clearError: () => void }) {
  const participants = useParticipants();
  const videoTracks = useTracks([Track.Source.ScreenShare, Track.Source.Camera]).filter(ref => !ref.publication.isMuted);
  const screens = videoTracks.filter(ref => ref.source === Track.Source.ScreenShare || isObsWhip(ref.participant.identity));
  const cameras = videoTracks.filter(ref => ref.source === Track.Source.Camera && !isObsWhip(ref.participant.identity));
  const owner = (identity: string) => identity.replace(/^obs-([0-9a-f-]{36})(?:-whip|-1080p)?$/i, '$1');
  const tracks = [...screens, ...cameras.filter(camera => !screens.some(screen => owner(screen.participant.identity) === camera.participant.identity))];
  const [cameraLayouts, setCameraLayouts] = useState<Record<string, { x: number; y: number; width: number }>>({});
  const audioTracks = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio, Track.Source.Unknown], { onlySubscribed: true }).filter(ref => !ref.participant.isLocal && ref.publication.kind === Track.Kind.Audio);
  const volumes = useStreamVolumes(100);
  const volumeKey = (participant: { identity: string; name?: string }) => volumePreferenceKey(participant.identity, participant.name || '', roomId);
  const { localParticipant, isMicrophoneEnabled, isScreenShareEnabled, isCameraEnabled } = useLocalParticipant();
  const connection = useConnectionState(); const context = useRoomContext();
  const [mediaError, setMediaError] = useState(''); const [pending, setPending] = useState(false);
  const [quality, setQuality] = useState<ShareQuality>(() => {
    try { return parseQuality(localStorage.getItem('dscreen.share-quality')); }
    catch { return parseQuality(null); }
  });
  function changeQuality(value: ShareQuality) {
    setQuality(value);
    try { localStorage.setItem('dscreen.share-quality', JSON.stringify(value)); } catch { /* Funciona sem armazenamento local. */ }
  }
  const [micSettings, setMicSettings] = useState<MicSettings>(() => {
    try { return parseMicrophoneSettings(localStorage.getItem('dscreen.microphone-settings')); }
    catch { return parseMicrophoneSettings(null); }
  });
  async function changeMicSettings(value: MicSettings) {
    setPending(true); setMediaError('');
    try {
      const track = localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (track) await track.applyConstraints(value);
      setMicSettings(value);
      try { localStorage.setItem('dscreen.microphone-settings', JSON.stringify(value)); } catch { /* Funciona sem armazenamento local. */ }
    } catch {
      setMediaError('Não foi possível aplicar as opções do microfone. Tente novamente.');
    } finally { setPending(false); }
  }
  const [copied, setCopied] = useState(false);
  async function toggle(kind: 'screen' | 'mic' | 'camera') {
    setPending(true); setMediaError('');
    try {
      if (kind === 'screen') {
        if (isScreenShareEnabled) await localParticipant.setScreenShareEnabled(false);
        else {
          const { publish } = screenShareOptions(quality);
          const tracks = await createScreenTracks(quality);
          try { for (const track of tracks) await localParticipant.publishTrack(track, publish); }
          catch (error) { for (const track of tracks) { track.stop(); try { await localParticipant.unpublishTrack(track, true); } catch { /* Already disconnected. */ } } throw error; }
        }
      }
      else if (kind === 'camera') {
        const camera = localParticipant.getTrackPublication(Track.Source.Camera)?.track;
        if (camera) await localParticipant.unpublishTrack(camera, true);
        else {
          let media: MediaStream;
          try { media = await captureCamera(); }
          catch (error) { setMediaError(cameraCaptureMessage(error)); return; }
          const video = media.getVideoTracks()[0];
          if (!video) { setMediaError('O navegador não retornou vídeo da câmera.'); return; }
          try { await localParticipant.publishTrack(video, { source: Track.Source.Camera }); }
          catch {
            video.stop();
            setMediaError('A câmera abriu, mas a sala não aceitou a transmissão. Saia e entre na sala novamente.');
          }
        }
      }
      else await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled, micSettings);
    } catch (e) { setMediaError(e instanceof Error && e.name === 'NotAllowedError' ? 'Compartilhamento cancelado ou permissão negada. Você pode tentar novamente.' : 'Não foi possível ativar o dispositivo. Confira as permissões do navegador.'); }
    finally { setPending(false); }
  }
  async function changeScreen() {
    if (pending || !isScreenShareEnabled) return;
    setPending(true); setMediaError('');
    const { publish } = screenShareOptions(quality);
    let replacements: Awaited<ReturnType<typeof createScreenTracks>> = [];
    let videoChanged = false;
    try {
      replacements = await createScreenTracks(quality);
      const nextVideo = replacements.find(track => track.kind === Track.Kind.Video);
      const nextAudio = replacements.find(track => track.kind === Track.Kind.Audio);
      const oldVideo = localParticipant.getTrackPublication(Track.Source.ScreenShare)?.videoTrack;
      const oldAudio = localParticipant.getTrackPublication(Track.Source.ScreenShareAudio)?.audioTrack;
      if (!oldVideo || !nextVideo) throw new Error('A transmissão foi encerrada. Compartilhe novamente.');
      const previousVideo = oldVideo.mediaStreamTrack;
      await oldVideo.replaceTrack(nextVideo.mediaStreamTrack, { userProvidedTrack: false });
      videoChanged = true; previousVideo.stop();
      if (oldAudio && nextAudio) {
        const previousAudio = oldAudio.mediaStreamTrack;
        await oldAudio.replaceTrack(nextAudio.mediaStreamTrack, { userProvidedTrack: false }); previousAudio.stop();
      } else if (oldAudio) await localParticipant.unpublishTrack(oldAudio, true);
      else if (nextAudio) await localParticipant.publishTrack(nextAudio, publish);
    } catch (reason) {
      if (!videoChanged) replacements.forEach(track => track.stop());
      else {
        const currentAudio = localParticipant.getTrackPublication(Track.Source.ScreenShareAudio)?.audioTrack;
        const desiredAudio = replacements.find(track => track.kind === Track.Kind.Audio)?.mediaStreamTrack;
        // A failed audio replacement must not leave the previous application's audio live.
        if (currentAudio && currentAudio.mediaStreamTrack !== desiredAudio) {
          currentAudio.stop(); try { await localParticipant.unpublishTrack(currentAudio, true); } catch { /* Stopped locally even if signaling is disconnected. */ }
        }
        for (const track of replacements) if (track.mediaStreamTrack !== localParticipant.getTrackPublication(track.kind === Track.Kind.Video ? Track.Source.ScreenShare : Track.Source.ScreenShareAudio)?.track?.mediaStreamTrack) track.stop();
      }
      if (!(reason instanceof Error && reason.name === 'NotAllowedError')) setMediaError(reason instanceof Error ? reason.message : 'Não foi possível trocar a tela.');
    } finally { setPending(false); }
  }
  async function invite() {
    try { const url = new URL(location.href); url.search = ''; url.searchParams.set('room', roomId); await navigator.clipboard.writeText(url.toString()); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch { setMediaError('Não foi possível copiar. Copie o endereço da página e informe o nome da sala.'); }
  }

  return <div className="room-app"><div hidden>{audioTracks.map(track => <AudioTrack key={track.publication.trackSid} trackRef={track} volume={(track.source === Track.Source.ScreenShareAudio || isObsWhip(track.participant.identity)) ? volumes.get(volumeKey(track.participant)) / 100 : 1}/>)}</div><header><Brand/><div className="room-title"><span className="dot"/>{room}<small>{connection === 'connected' ? 'Conectado' : connection === 'reconnecting' ? 'Reconectando…' : 'Conectando…'}</small></div><button className="secondary" onClick={invite}>{copied ? <Check size={16}/> : <Copy size={16}/>} {copied ? 'Link copiado' : 'Copiar convite'}</button></header>
    <main className="room-layout"><section className="stage-area"><div className="section-title"><span><Radio size={17}/> Compartilhamento</span><small>{tracks.length ? `${tracks.length} ao vivo` : 'Nenhuma transmissão ativa'}</small></div><StreamViewer connectionNotice={connection === 'reconnecting' ? 'Reconectando…' : undefined} streams={tracks.map(track => {
      const isScreen = track.source === Track.Source.ScreenShare || isObsWhip(track.participant.identity);
      const camera = isScreen ? cameras.find(ref => ref.participant.identity === owner(track.participant.identity)) : undefined;
      const name = track.participant.name || 'Participante';
      return {
        id: track.publication.trackSid, name: isScreen ? name : `${name} (câmera)`,
        quality: <LiveKitStreamQuality track={track.publication.track} local={track.participant.isLocal}/>,
        audio: isScreen ? { volume: volumes.get(volumeKey(track.participant), track.participant.isLocal), own: track.participant.isLocal, onChange: value => volumes.set(volumeKey(track.participant), value) } : undefined,
        content: <><VideoTrack trackRef={track}/>{camera && <div className="camera-overlay-surface">
          <CameraOverlay name={camera.participant.name || 'Participante'} layout={cameraLayouts[camera.participant.identity]}
            onChange={layout => setCameraLayouts(previous => ({ ...previous, [camera.participant.identity]: layout }))}>
            <VideoTrack trackRef={camera} muted/>
          </CameraOverlay>
        </div>}</>,
      };
    })} onError={setMediaError}
      empty={<div className="empty-stage"><div className="empty-icon"><MonitorUp size={42}/></div><h2>Nenhuma tela compartilhada</h2><p>Escolha uma aba, janela ou tela para compartilhar.</p><button className="primary" disabled={pending || connection !== 'connected'} onClick={() => toggle('screen')}><MonitorUp size={18}/> Compartilhar tela</button><small>Para enviar som, selecione uma aba e marque a opção de áudio.</small></div>}/>
      {(error || mediaError) && <div className="error media-error" role="alert">{mediaError || error}<button className="icon-button" aria-label="Fechar aviso" onClick={() => { setMediaError(''); clearError(); }}><X size={16}/></button></div>}
    </section><aside className="participants"><div className="section-title"><span><Users size={17}/> Na sala</span><b>{participants.length}</b></div><div className="people">{participants.map(p => <div className="person" key={p.identity}><span className={`avatar ${p.isSpeaking ? 'speaking' : ''}`}>{(p.name || '?').slice(0, 2).toUpperCase()}</span><div><strong>{p.name || 'Participante'}{p.isLocal && <small> (você)</small>}</strong><span>{(p.isScreenShareEnabled || (isObsWhip(p.identity) && p.isCameraEnabled)) ? 'Compartilhando tela' : p.isCameraEnabled ? 'Câmera ligada' : 'Na sala'}</span></div>{p.isMicrophoneEnabled ? <Mic size={16}/> : <MicOff size={16}/>}</div>)}</div><ShareSettings quality={quality} onChange={changeQuality} disabled={pending || isScreenShareEnabled} sharing={isScreenShareEnabled}/><MicrophoneSettings settings={micSettings} onChange={value => void changeMicSettings(value)} disabled={pending || connection !== 'connected'}/>{obsToken && <ObsSettings token={obsToken} allowWhip={obsWhip} disabled={connection !== 'connected'}/>}</aside></main>
    <nav className="controls" aria-label="Controles da sala"><div><span className="dot"/>{isScreenShareEnabled ? qualitySummary(quality) : 'Tela desligada'}</div><div className="control-buttons">{isScreenShareEnabled && <button className="secondary" disabled={pending || connection !== 'connected'} onClick={() => void changeScreen()}><MonitorUp size={18}/><span>Trocar tela</span></button>}<button className={isMicrophoneEnabled ? 'secondary enabled' : 'secondary'} disabled={pending || connection !== 'connected'} onClick={() => toggle('mic')}>{isMicrophoneEnabled ? <Mic size={19}/> : <MicOff size={19}/>}<span>{isMicrophoneEnabled ? 'Desligar microfone' : 'Ligar microfone'}</span></button><button className={isCameraEnabled ? 'secondary enabled' : 'secondary'} disabled={pending || connection !== 'connected'} aria-pressed={isCameraEnabled} onClick={() => void toggle('camera')}>{isCameraEnabled ? <Video size={19}/> : <VideoOff size={19}/>}<span>{isCameraEnabled ? 'Desligar câmera' : 'Ligar câmera'}</span></button><button className="primary" disabled={pending || connection !== 'connected'} onClick={() => toggle('screen')}><MonitorUp size={19}/><span>{isScreenShareEnabled ? 'Parar de compartilhar' : 'Compartilhar tela'}</span></button><button className="leave" onClick={() => void context.disconnect()}><LogOut size={19}/><span>Sair</span></button></div><small/></nav></div>;
}
const DiscordApp = React.lazy(() => import('./DiscordApp'));
const discordEntry = location.pathname.endsWith('/discord-share.html') || location.pathname.endsWith('/watch.html') || new URLSearchParams(location.search).has('frame_id');
createRoot(document.getElementById('root')!).render(<React.StrictMode>{discordEntry ? <React.Suspense fallback={<p style={{ padding: 30 }}>Conectando…</p>}><DiscordApp/></React.Suspense> : <App/>}</React.StrictMode>);








