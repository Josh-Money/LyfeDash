// Pure helpers for Home's big doors (tests use them).
import type { Compound, ExerciseStat, Gainling } from '@/lib/types';

const DAY = 86400000;
const daysSince = (d: string | Date | null | undefined, now: number) => (d ? Math.floor((now - new Date(d).getTime()) / DAY) : null);
const ago = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago');

/** Lifts door: the next routine, and when it was last done. */
export function liftsLines(routine: { title: string; lastPerformed?: string | null } | null | undefined, now: number) {
  if (!routine) return { line: 'No routine is on yet', sub: 'Turn one on in Hevy' };
  const n = daysSince(routine.lastPerformed, now);
  return { line: routine.title + ' is next', sub: n == null ? 'Not done yet' : 'Last done ' + ago(n) };
}

/** Squad door: how many Mites are recovering, ready, or missing you, and who has waited longest. */
export function squadLines(list: Pick<Gainling, 'name' | 'mood' | 'lastTrainedAt'>[], now: number) {
  const c = { tired: 0, ok: 0, weak: 0 };
  list.forEach((g) => { c[g.mood] = (c[g.mood] || 0) + 1; });
  const parts = [c.tired && c.tired + ' recovering', c.ok && c.ok + ' ready', c.weak && c.weak + ' missing you'].filter(Boolean);
  const weak = list.filter((g) => g.mood === 'weak')
    .sort((a, b) => (a.lastTrainedAt ? new Date(a.lastTrainedAt).getTime() : 0) - (b.lastTrainedAt ? new Date(b.lastTrainedAt).getTime() : 0))[0];
  const n = weak ? daysSince(weak.lastTrainedAt, now) : null;
  return {
    line: parts.join(', ') || 'Your Mites are waiting',
    sub: !weak ? 'Everyone is in shape' : n == null ? weak.name + ' has not trained yet' : weak.name + ' last trained ' + ago(n),
  };
}

/** PBs door: the newest best. */
export function newestPb<T extends Pick<ExerciseStat, 'best' | 'title'>>(exs: T[] | null | undefined): T | null {
  return (exs || []).filter((e) => e.best).reduce<T | null>((a, e) => (!a || new Date(e.best.date) > new Date(a.best.date) ? e : a), null);
}

const LIFT_NAME = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' } as const;

/** Compounds door: the running blocks and their weeks, or an invite to set one up. */
export function compoundsLines(list: Pick<Compound, 'lift' | 'week'>[] | null | undefined) {
  if (!list?.length) return { line: 'Set up a training block', sub: '4-week blocks for squat, bench and deadlift' };
  const [c] = list;
  return {
    line: list.map((b) => LIFT_NAME[b.lift] + ' week ' + b.week).join(', '),
    sub: c.week === 4 ? 'Deload week' : list.length === 1 ? 'Week ' + c.week + ' of 4' : list.length + ' blocks running',
  };
}
