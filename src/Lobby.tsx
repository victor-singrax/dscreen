import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, LockKeyhole, Monitor, Plus, RefreshCw, Users } from 'lucide-react';
import './lobby.css';

export type Session = { token: string; serverUrl: string; room: string; roomId: string; transport?: 'relay'; obsToken?: string; obsWhip?: boolean; user?: { id: string; name: string; avatar: string | null } };
interface PublicRoom { id: string; name: string; protected: boolean; participants: number | null; transport?: 'relay' | 'livekit' }
const api = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
export function Brand() { return <a className="brand" href={location.pathname} aria-label="DScreen início"><span className="brand-icon"><Monitor size={23}/></span>D<span>Screen</span></a>; }
async function request(path: string, body: object) {
  const response = await fetch(`${api}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 429 ? 'Muitas tentativas. Aguarde um pouco e tente novamente.' : data.error ?? 'Não foi possível continuar. Confira os dados e tente novamente.');
  return data;
}
export function Lobby({ onJoined, initialError = '' }: { onJoined: (session: Session) => void; initialError?: string }) {
  const [name, setName] = useState(() => { try { return localStorage.getItem('dscreen.name') ?? ''; } catch { return ''; } });
  const [rooms, setRooms] = useState<PublicRoom[]>([]);
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get('room'));
  const [mode, setMode] = useState<'join' | 'create'>('join');
  const [roomName, setRoomName] = useState(''); const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError); const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true); const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true; let controller: AbortController | undefined;
    async function load() {
      controller?.abort(); controller = new AbortController();
      try {
        const response = await fetch(`${api}/api/rooms`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
        if (!response.ok) throw new Error('Não foi possível carregar as salas.');
        const data = await response.json();
        if (active) { setRooms(data.rooms); setSelected(current => current ?? data.rooms[0]?.id ?? null); setLoadError(''); }
      } catch (err) { if (active && !controller?.signal.aborted) setLoadError(err instanceof TypeError ? 'Não consegui acessar o servidor. Tente atualizar a lista.' : 'Não foi possível atualizar as salas. Tente novamente.'); }
      finally { if (active) setLoading(false); }
    }
    void load(); const timer = window.setInterval(() => void load(), 10000);
    return () => { active = false; controller?.abort(); window.clearInterval(timer); };
  }, [refresh]);
  const room = rooms.find(r => r.id === selected);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (!name.trim()) { setError('Escolha seu nick para entrar.'); return; }
    if (mode === 'join' && !room) { setError('Escolha uma sala na lista.'); return; }
    setBusy(true);
    try {
      let target = room;
      if (mode === 'create') {
        const created = await request('/api/rooms', { name: roomName.trim(), password: locked ? password : '' });
        target = created.room; setRooms(current => [...current, created.room]); setSelected(created.room.id);
        // Se a conexão falhar depois da criação, o próximo envio entra na sala já criada.
        setMode('join'); setRoomName(''); setRefresh(n => n + 1);
      }
      const data = await request('/api/token', { name: name.trim(), room: target!.id, password: target!.protected ? password : '' });
      try { localStorage.setItem('dscreen.name', name.trim()); } catch { /* O nick funciona sem armazenamento local. */ }
      setPassword('');
      onJoined({ token: data.token, serverUrl: data.serverUrl, room: data.room.name, roomId: data.room.id, transport: data.transport, obsToken: data.obsToken, obsWhip: data.obsWhip, user: data.user });
    } catch (err) { setError(err instanceof TypeError ? 'Não consegui acessar o servidor. Tente novamente.' : err instanceof Error ? err.message : 'Falha ao entrar.'); }
    finally { setBusy(false); }
  }
  return <div className="landing"><header><Brand/><span className="header-note"><span className="dot"/> Compartilhamento de tela</span></header>
    <main className="welcome lobby-welcome"><section className="intro"><h1>Salas</h1><p>Escolha uma sala ou crie outra.</p>
      <div className="rooms-heading"><h2><Users size={18}/> Salas disponíveis <span>{rooms.length}</span></h2><button type="button" className="icon-button" aria-label="Atualizar salas" onClick={() => { setLoading(true); setRefresh(n => n + 1); }}><RefreshCw size={16}/></button></div>
      {loadError && <div className="error" role="alert">{loadError}</div>}
      <div className="rooms-list" aria-label="Salas disponíveis" aria-busy={loading}>{loading && !rooms.length ? <p className="rooms-empty">Carregando salas…</p> : rooms.map(r => <button type="button" key={r.id} className={`room-card ${selected === r.id && mode === 'join' ? 'selected' : ''}`} aria-pressed={selected === r.id && mode === 'join'} onClick={() => { setSelected(r.id); setMode('join'); setPassword(''); setError(''); }}><span className="room-card-icon">{r.protected ? <LockKeyhole size={20}/> : <Monitor size={20}/>}</span><span className="room-card-text"><strong>{r.name}</strong><small>{r.participants === null ? 'Presença indisponível' : `${r.participants} ${r.participants === 1 ? 'pessoa' : 'pessoas'} na sala`}</small></span><span className={`room-badge ${r.protected ? '' : 'open'}`}>{r.protected ? 'Com senha' : r.transport === 'relay' ? 'Discord' : 'Livre'}</span><ArrowRight size={16}/></button>)}</div>
      <button className="new-room-link" type="button" onClick={() => { setMode('create'); setPassword(''); setError(''); }}><Plus size={16}/> Criar sala</button>
      
    </section><section className="join-card"><div className="card-icon">{mode === 'create' ? <Plus size={24}/> : <Users size={24}/>}</div><h2>{mode === 'create' ? 'Criar sala' : 'Entrar'}</h2><p>{mode === 'create' ? 'Nome e senha opcional.' : 'Defina seu nick.'}</p>
      <div className="lobby-tabs" aria-label="Ação"><button type="button" aria-pressed={mode === 'join'} onClick={() => { setMode('join'); setPassword(''); setError(''); }}>Entrar</button><button type="button" aria-pressed={mode === 'create'} onClick={() => { setMode('create'); setPassword(''); setError(''); }}><Plus size={15}/> Criar sala</button></div>
      <form onSubmit={submit}><label htmlFor="name">Seu nick</label><input id="name" autoComplete="nickname" maxLength={32} pattern=".*\S.*" required placeholder="Seu nick" value={name} onChange={e => setName(e.target.value)}/>
        {mode === 'create' ? <><label htmlFor="room-name">Nome da sala</label><input id="room-name" maxLength={48} pattern=".*\S.*" required placeholder="Ex.: Filmes" value={roomName} onChange={e => setRoomName(e.target.value)}/><label className="checkbox-label"><input type="checkbox" checked={locked} onChange={e => { setLocked(e.target.checked); setPassword(''); }}/><span>Proteger esta sala com senha<small>O nome da sala continua visível para todos.</small></span></label></> : <div className="chosen-room"><small>SALA SELECIONADA</small><strong>{room?.name ?? (loading ? 'Carregando…' : 'Escolha uma sala na lista')}</strong><span>{room ? room.protected ? 'A senha é pedida apenas nesta sala.' : 'Sem senha.' : 'O convite pode ser antigo. Selecione outra sala.'}</span></div>}
        {(mode === 'create' ? locked : room?.protected) && <><label htmlFor="password">Senha da sala</label><div className="password-field"><LockKeyhole size={17}/><input id="password" type="password" autoComplete={mode === 'create' ? 'new-password' : 'off'} minLength={mode === 'create' ? 4 : undefined} maxLength={128} required placeholder={mode === 'create' ? 'Pelo menos 4 caracteres' : 'Digite a senha desta sala'} value={password} onChange={e => setPassword(e.target.value)}/></div></>}
        {error && <div className="error" role="alert">{error}</div>}<button className="primary join-button" disabled={busy || (mode === 'join' && !room)}>{busy ? 'Aguarde…' : mode === 'create' ? 'Criar e entrar' : 'Entrar na sala'}<ArrowRight size={18}/></button>
      </form><div className="privacy"><Monitor size={18}/><span>Tela e microfone entram desligados.</span></div></section></main>
    <footer className="site-footer">
      <span>DScreen</span>
      <span className="footer-credit">Feito por Victor Sales Marques <span aria-hidden="true">·</span> <a href="https://github.com/victor-singrax" target="_blank" rel="noopener noreferrer">GitHub @victor-singrax</a></span>
    </footer></div>;
}


