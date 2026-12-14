import { useEffect, useState } from 'react';

const storageKey = 'dscreen.stream-volumes.v1';
export function volumePreferenceKey(identity: string, name: string, room: string) {
  return /^\d{15,22}$/.test(identity) ? 'discord:' + identity : 'nick:' + room + ':' + (name.trim().normalize('NFKC').toLocaleLowerCase('pt-BR') || identity);
}
export function streamVolume(saved: Record<string, number>, participant: string, own: boolean, fallback = 80) {
  const value = saved[participant];
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : own ? 0 : fallback;
}
function loadVolumes(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const valid: Record<string, number> = {};
    for (const [key, value] of Object.entries(raw)) if (key.length <= 200 && typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100) valid[key] = value;
    return valid;
  } catch { return {}; }
}
export function useStreamVolumes(fallback = 80) {
  const [saved, setSaved] = useState<Record<string, number>>(loadVolumes);
  useEffect(() => {
    const update = (event: StorageEvent) => { if (event.key === storageKey) setSaved(loadVolumes()); };
    window.addEventListener('storage', update); return () => window.removeEventListener('storage', update);
  }, []);
  return {
    get: (participant: string, own = false) => streamVolume(saved, participant, own, fallback),
    set: (participant: string, value: number) => setSaved(previous => {
      const next = { ...previous, ...loadVolumes(), [participant]: Math.max(0, Math.min(100, value)) };
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep the current session usable without storage. */ }
      return next;
    }),
  };
}
