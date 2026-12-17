import type { Change, GainlingId, HevyWorkout, XpEvent } from '@/lib/types';

const t = (s: string) => Date.parse(s);
export const xpAt = (L: number) => 3 * (L - 1) * (L - 1); // mirrors xp.mjs xpForLevel

/** Workouts that started after the stored last-seen time, newest first. */
export const unseen = <T extends Pick<HevyWorkout, 'id' | 'start_time'>>(workouts: T[], seen: string) =>
  workouts.filter((w) => t(w.start_time) > t(seen)).sort((a, b) => t(b.start_time) - t(a.start_time));

/** Events a workout earned: its own, plus the goal events stamped with its start (goal-week completion). */
export const eventsOf = (w: Pick<HevyWorkout, 'id' | 'start_time'>, events: XpEvent[]) =>
  events.filter((e) => e.workoutId === w.id || (e.kind === 'goal' && !e.workoutId && e.at === w.start_time));

export const gainsOf = (evs: XpEvent[]) => evs.reduce((n, e) => n + e.gains, 0);

/** Per Gainling hit: XP before/after (before = every earlier event), levels before/after, the PB lift if any. */
export function perGainling(w: Pick<HevyWorkout, 'id' | 'start_time'>, events: XpEvent[], levelNow: (id: GainlingId) => number) {
  const mine = eventsOf(w, events), out: { id: GainlingId; delta: number; before: number; after: number; from: number; to: number; pb: string | null }[] = [];
  for (const id of new Set(mine.filter((e) => e.gainlingId && e.xp > 0).map((e) => e.gainlingId as GainlingId))) {
    const own = mine.filter((e) => e.gainlingId === id);
    const delta = own.reduce((n, e) => n + e.xp, 0);
    const before = events.filter((e) => e.gainlingId === id && !own.includes(e) && t(e.at) < t(w.start_time)).reduce((n, e) => n + e.xp, 0);
    const lvl = (xp: number) => { let L = 1; while (L < levelNow(id) && xp >= xpAt(L + 1)) L++; return L; };
    const pb = own.find((e) => e.kind === 'pb')?.key?.split(':')[2] ?? null; // key = pb:<workout>:<template>
    out.push({ id, delta, before, after: before + delta, from: lvl(before), to: lvl(before + delta), pb });
  }
  return out;
}

/** Changes the engine wrote for this workout that moved a target (holds and undos wrote nothing). */
export const changesOf = (w: Pick<HevyWorkout, 'id'>, changes: Change[]) => changes.filter((c) => c.workout_id === w.id && c.kind !== 'hold' && c.kind !== 'undo' && !c.undone_at);
