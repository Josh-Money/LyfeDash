// Pure helpers for the Lifts page (Recent sessions).
import type { Change, HevyExercise, HevySet, HevyWorkout, Routine } from '@/lib/types';

export type Delta = -1 | 0 | 1;
export interface PlanSet { type: string; weight_kg: number | null; reps: number | null; dw: Delta; dr: Delta }

const working = (s: HevySet) => !!s && s.type !== 'warmup';
/** Exercises with at least one working set: the ones the Lifts page lists (same rule as the model). */
export const listed = <E extends Pick<HevyExercise, 'sets'>>(ex: E[] | undefined) => (ex || []).filter((e) => (e.sets || []).some(working));
const sign = (a: number | null | undefined, b: number | null | undefined): Delta => (a == null || b == null || a === b ? 0 : a > b ? 1 : -1);

/** Workout id -> its routine, for the newest workout of each enabled routine (only that one's targets are the next plan). */
export function planOwners(workouts: Pick<HevyWorkout, 'id' | 'routine_id' | 'start_time'>[] | undefined, routines: Routine[] | undefined) {
  const on = new Map((routines || []).filter((r) => r.enabled).map((r) => [r.id, r]));
  const newest = new Map<string, Pick<HevyWorkout, 'id' | 'start_time'>>();
  for (const w of workouts || []) {
    if (!w.routine_id || !on.has(w.routine_id)) continue;
    const cur = newest.get(w.routine_id);
    if (!cur || w.start_time > cur.start_time) newest.set(w.routine_id, w);
  }
  return new Map([...newest].map(([rid, w]) => [w.id, on.get(rid)!]));
}

/**
 * The routine's working-set targets for each exercise of a done workout, each marked against the working set done at the same position
 * (warm-ups are left out on both sides, as the Lifts page shows only working sets):
 * dw/dr = +1 went up, -1 went down, 0 the same (or nothing to compare). Exercises match by template, in order of appearance.
 */
export function planFor(done: Pick<HevyExercise, 'exercise_template_id' | 'sets'>[], routine: Pick<Routine, 'data'>): (PlanSet[] | null)[] {
  const pool = new Map<string, HevyExercise[]>();
  for (const e of routine.data?.exercises || []) pool.set(e.exercise_template_id, [...(pool.get(e.exercise_template_id) || []), e]);
  return done.map((e) => {
    const t = pool.get(e.exercise_template_id)?.shift();
    if (!t) return null;
    const did = (e.sets || []).filter(working);
    return (t.sets || []).filter(working).map((s: HevySet, j: number) => {
      const d = did[j];
      return { type: s.type, weight_kg: s.weight_kg, reps: s.reps, dw: sign(s.weight_kg, d?.weight_kg), dr: sign(s.reps, d?.reps) };
    });
  });
}

/** Exercise template id -> the routine's current rep range ("8–12"), from the first working set that has one. */
export function rangesOf(routine: Pick<Routine, 'data'> | undefined) {
  const out = new Map<string, string>();
  for (const e of routine?.data?.exercises || []) {
    const rr = (e.sets || []).find((s) => working(s) && s.rep_range && s.rep_range.start != null)?.rep_range;
    if (rr && !out.has(e.exercise_template_id)) out.set(e.exercise_template_id, rr.start === rr.end ? String(rr.start) : rr.start + '–' + rr.end);
  }
  return out;
}

/** The newest write (not an undo) that touched this exercise in this workout. */
export const changeFor = (changes: Change[] | undefined, workoutId: string, templateId: string) =>
  (changes || []).filter((c) => c.workout_id === workoutId && c.kind !== 'undo' && (c.diff as { templateId: string }[] | undefined)?.some((d) => d.templateId === templateId))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];

/** Edits not tied to a workout (prompt answers, Settings rep ranges) that can still be undone or redone: newest first, last 14 days, at most 3. */
export const looseEdits = (changes: Change[] | undefined, now: number) =>
  (changes || []).filter((c) => !c.workout_id && actionFor(c) && now - Date.parse(c.created_at) < 14 * 86400000)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 3);

/** Which button the change gets: Undo while live, Redo once undone; none for holds and empty writes. */
export const actionFor = (c: Pick<Change, 'kind' | 'diff'> & { undone_at?: string | null } | undefined) =>
  !c || c.kind === 'hold' || c.kind === 'undo' || !c.diff?.length ? null : c.undone_at ? 'redo' : 'undo';
