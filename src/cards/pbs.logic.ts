// Pure helpers for the PB card (tests use pick).
import type { Model } from '@/lib/types';

const WEEKS = 12, MAX = 6, MIN_SESSIONS = 3;
const ms = (d: Date | string | number) => new Date(d).getTime();

export function split(title: string) {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(title || '');
  return m && !/^(Assisted|Weighted)$/i.test(m[2]) ? { name: m[1], tag: m[2] } : { name: title || '', tag: '' };
}
export const num = (n: number) => (Math.abs(n % 1) < 1e-9 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));

// Pure selector: up to 6 exercises with >=3 sessions in the 12 weeks before model.now, ranked by window
// sessions (ties to most recent). Under 3 qualifiers, the most recent exercises instead.
export function pick(model: Partial<Model> | null | undefined) {
  const exs = (model && model.exercises) || [], end = ms((model && model.now) || Date.now()), from = end - WEEKS * 7 * 86400000;
  const cnt: Record<string, number> = {};
  ((model && model.workouts) || []).forEach((w) => {
    const t = ms(w.start);
    if (!(t >= from && t <= end)) return;
    const once: Record<string, number> = {};
    (w.exercises || []).forEach((e) => { if (!once[e.templateId]) { once[e.templateId] = 1; cnt[e.templateId] = (cnt[e.templateId] || 0) + 1; } });
  });
  const recent = (a: (typeof exs)[number], b: (typeof exs)[number]) => ms(b.lastDate || b.best.date) - ms(a.lastDate || a.best.date);
  const q = exs.filter((e) => (cnt[e.templateId] || 0) >= MIN_SESSIONS);
  if (q.length >= 3) return q.sort((a, b) => (cnt[b.templateId] - cnt[a.templateId]) || recent(a, b)).slice(0, MAX);
  return exs.filter((e) => (e.sessions || 0) >= 1).sort(recent).slice(0, MAX);
}

// The PB page shows up to 4 lifts per Gainling. The user's picks live on this device under ld.pbPicks
// ({ [gainlingId]: templateId[] }); a Gainling with no picks shows its 4 most recent lifts.
export const PER_GAINLING = 4;
export type Picks = Record<string, string[]>;

export function shown<T extends { templateId: string }>(list: T[], picks: string[] | undefined): T[] {
  if (!picks) return list.slice(0, PER_GAINLING);
  const mine = list.filter((e) => picks.includes(e.templateId)); // in recency order
  return mine.length ? mine.slice(0, PER_GAINLING) : list.slice(0, PER_GAINLING); // picked lifts all gone: fall back
}

/** Toggle one lift for one Gainling; a fourth pick is refused (returns the same object). */
export function toggle(all: Picks, gid: string, id: string, current: string[]): Picks {
  const has = current.includes(id);
  if (!has && current.length >= PER_GAINLING) return all;
  return { ...all, [gid]: has ? current.filter((x) => x !== id) : [...current, id] };
}

export function loadPicks(): Picks {
  try { const v = JSON.parse(localStorage.getItem('ld.pbPicks') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
export function savePicks(p: Picks) { try { localStorage.setItem('ld.pbPicks', JSON.stringify(p)); } catch { /* private mode: keep in memory */ } }

/** Heaviest best first; rep-only lifts (bodyweight) after the weighted ones, most reps first. */
export function byWeight<T extends { best: { value: number; unit: 'kg' | 'reps' } }>(list: T[]): T[] {
  return [...list].sort((a, b) => (a.best.unit === 'reps' ? 1 : 0) - (b.best.unit === 'reps' ? 1 : 0) || b.best.value - a.best.value);
}
