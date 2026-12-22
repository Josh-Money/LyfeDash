// Pure helpers for the Lifts page (Recent sessions).
import type { Change, HevyExercise, HevySet, HevyWorkout, Routine } from '@/lib/types';

export type Delta = -1 | 0 | 1;
export interface PlanSet { type: string; weight_kg: number | null; reps: number | null; dw: Delta; dr: Delta }

/**
 * Where "Open in Hevy" goes. Phones and tablets: the link the Hevy app opens. Computers: Hevy's website, which only finds a
 * routine by its API id on the edit page. Demo ids aren't real, so they open the routine list.
 */
export const hevyRoutineUrl = (id: string, touch: boolean) =>
  'https://hevy.com/' + (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? (touch ? 'routine/' : 'edit-routine/') + id : 'routines');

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

/**
 * The newest write (not an undo) that touched this exercise in this workout. When `plan` is given (this workout holds its routine's
 * next plan), edits made outside a session (prompt answers, Settings rep ranges) to that routine since the workout count too.
 */
export const changeFor = (changes: Change[] | undefined, workoutId: string, templateId: string, plan?: { routineId: string; since: string }) =>
  (changes || []).filter((c) => c.kind !== 'undo' && (c.diff as { templateId: string }[] | undefined)?.some((d) => d.templateId === templateId) &&
    (c.workout_id === workoutId || (!!plan && !c.workout_id && c.routine_id === plan.routineId && Date.parse(c.created_at) >= Date.parse(plan.since))))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];

/**
 * Edits made outside a session that no listed exercise row can carry: the routine has no shown session since the edit, or that session
 * lacks the exercise (ranges set before the first session, an exercise added afterwards). Undoable ones, newest first, last 14 days.
 */
export const strayEdits = (changes: Change[] | undefined, rows: { routineId: string; since: string; templateIds: Set<string> }[], now: number) =>
  (changes || []).filter((c) => !c.workout_id && actionFor(c) && now - Date.parse(c.created_at) < 14 * 86400000 &&
    !rows.some((r) => r.routineId === c.routine_id && Date.parse(c.created_at) >= Date.parse(r.since) &&
      (c.diff as { templateId: string }[]).some((d) => r.templateIds.has(d.templateId))))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

/** Which button the change gets: Undo while live, Redo once undone; none for holds and empty writes. */
export const actionFor = (c: Pick<Change, 'kind' | 'diff'> & { undone_at?: string | null } | undefined) =>
  !c || c.kind === 'hold' || c.kind === 'undo' || c.kind === 'compound' || !c.diff?.length ? null : c.undone_at ? 'redo' : 'undo';
