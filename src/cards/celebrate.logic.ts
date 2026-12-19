import type { Form, GainlingId, XpEvent } from '@/lib/types';

export interface Snap { level: number; form: Form; legend: boolean; stripes: number }
export type Item =
  | { kind: 'goal'; week: string }
  | { kind: 'evo'; id: GainlingId; from: Snap; to: Snap };

const FORMS = ['scrawny', 'toned', 'buff', 'swole'];
export const formName = (s: Pick<Snap, 'form' | 'legend'>) => (s.legend ? 'Legend' : s.form[0].toUpperCase() + s.form.slice(1));
const rank = (s: Snap) => (s.legend ? FORMS.length : FORMS.indexOf(s.form));

export const snapOf = (gs: (Snap & { id: GainlingId })[]) =>
  Object.fromEntries(gs.map((g) => [g.id, { level: g.level, form: g.form, legend: g.legend, stripes: g.stripes }])) as Record<string, Snap>;

/** Every goal week (Monday date) from bare `goal:<week>` events, oldest first. */
export const goalWeeks = (events: XpEvent[]) =>
  [...new Set(events.flatMap((e) => (e.kind === 'goal' && !e.gainlingId && /^goal:[^:]+$/.test(e.key ?? '') ? [e.key!.slice(5)] : [])))].sort();

/** The newest goal week (Monday date) whose `goal:<week>` event is after the stored one; null when nothing is new. */
export const latestGoalWeek = (events: XpEvent[]) =>
  events.reduce<string | null>((m, e) => { const w = e.kind === 'goal' && !e.gainlingId && /^goal:[^:]+$/.test(e.key ?? '') ? e.key!.slice(5) : null; return w && (!m || w > m) ? w : m; }, null);

/** Queue order: the latest unseen goal week (one pop-up at most), then each evolution. Plain level-ups show in the Logged pop-up instead. Only upward moves count; Mites missing from `prev` are skipped. */
export function buildQueue(events: XpEvent[], gs: (Snap & { id: GainlingId })[], seenWeek: string, prev: Record<string, Snap>): Item[] {
  const out: Item[] = [];
  const week = goalWeeks(events).at(-1); // one pop-up at most: the latest unseen goal week
  if (week && week > seenWeek) out.push({ kind: 'goal', week });
  const now = snapOf(gs);
  for (const g of gs) {
    const from = prev[g.id], to = now[g.id];
    if (!from) continue;
    if (rank(to) > rank(from)) out.push({ kind: 'evo', id: g.id, from, to });
  }
  return out;
}

/** Monday ('YYYY-MM-DD') of the week containing `iso` in zone `tz`; mirrors weekKey in engine/xp.mjs. */
export function weekOf(iso: string, tz?: string) {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso))) p[x.type] = x.value;
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Sessions logged in the goal week itself, so the pop-up shows that week's real count even after Monday's reset. */
export const sessionsIn = (workouts: { start_time: string }[], week: string, tz?: string) => workouts.filter((w) => weekOf(w.start_time, tz) === week).length;
