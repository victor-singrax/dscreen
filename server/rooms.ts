import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCallback);
interface SavedRoom { id: string; name: string; createdAt: string; passwordHash?: string; kind?: 'discord' }
export class RoomConflict extends Error {}
export class RoomStore {
  private rooms = new Map<string, SavedRoom>();
  private pending: Promise<unknown> = Promise.resolve();
  constructor(private file?: string) {}
  async load() {
    if (this.file) {
      try {
        const data: unknown = JSON.parse(await readFile(this.file, 'utf8'));
        if (!Array.isArray(data) || data.some(r => !r || typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.createdAt !== 'string' || (r.passwordHash !== undefined && !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(r.passwordHash)))) throw new Error('Arquivo de salas inválido.');
        this.rooms = new Map(data.map(r => [r.id, r]));
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    if (!this.rooms.size) {
      const initial = { id: 'sala-da-turma', name: 'Sala geral', createdAt: new Date().toISOString() };
      await this.save([initial]); this.rooms.set(initial.id, initial);
    }
    const defaultRoom = this.rooms.get('sala-da-turma');
    if (defaultRoom?.name === 'Sala da turma') {
      defaultRoom.name = 'Sala geral';
      await this.save([...this.rooms.values()]);
    }
  }
  private async save(rooms: SavedRoom[]) {
    if (!this.file) return;
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(rooms, null, 2), { mode: 0o600 });
    await rename(temporary, this.file);
  }
  list() { return [...this.rooms.values()].map(({ id, name, createdAt, passwordHash, kind }) => ({ id, name, createdAt, protected: Boolean(passwordHash), transport: kind === 'discord' ? 'relay' : 'livekit' })); }
  get(id: string) { return this.rooms.get(id); }
  async create(name: string, password = '') {
    const result = this.pending.then(async () => {
      const normalized = name.trim().normalize('NFKC');
      if ([...this.rooms.values()].some(r => r.name.toLocaleLowerCase('pt-BR') === normalized.toLocaleLowerCase('pt-BR'))) throw new RoomConflict('Já existe uma sala com esse nome.');
      if (this.rooms.size >= 100) throw new RoomConflict('O limite de 100 salas foi atingido.');
      const room: SavedRoom = { id: randomUUID(), name: normalized, createdAt: new Date().toISOString() };
      if (password) {
        const salt = randomBytes(16).toString('hex');
        room.passwordHash = `${salt}:${(await scrypt(password, salt, 64) as Buffer).toString('hex')}`;
      }
      await this.save([...this.rooms.values(), room]); this.rooms.set(room.id, room);
      return { id: room.id, name: room.name, createdAt: room.createdAt, protected: Boolean(room.passwordHash) };
    });
    this.pending = result.catch(() => {}); return result;
  }
  async ensureDiscord(id: string, name?: string) {
    if (!/^discord-[a-f0-9]{24}$/.test(id)) throw new Error('Identificador Discord inválido.');
    const result = this.pending.then(async () => {
      const previous = this.rooms.get(id);
      const normalized = name?.trim().normalize('NFKC').slice(0, 48) || previous?.name || 'Canal do Discord';
      if (!previous && this.rooms.size >= 100) throw new RoomConflict('O limite de 100 salas foi atingido.');
      if (previous && previous.kind !== 'discord') throw new RoomConflict('Identificador já utilizado.');
      const room: SavedRoom = { id, name: normalized, createdAt: previous?.createdAt ?? new Date().toISOString(), kind: 'discord' };
      if (!previous || previous.name !== normalized) {
        await this.save([...this.rooms.values()].filter(value => value.id !== id).concat(room));
        this.rooms.set(id, room);
      }
      return room;
    });
    this.pending = result.catch(() => {}); return result;
  }
  async checkPassword(id: string, password: string) {
    const room = this.rooms.get(id);
    if (!room) return false;
    if (!room.passwordHash) return true;
    const [salt, hash] = room.passwordHash.split(':');
    return timingSafeEqual(await scrypt(password, salt, 64) as Buffer, Buffer.from(hash, 'hex'));
  }
}


