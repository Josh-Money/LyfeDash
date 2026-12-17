// CONTRACT "pipeline.processWorkout". Throws on failure (callers record the error); RateLimited and Busy are queued
// into pending_writes here and not rethrown.
import { db, type Db, ok } from './db.ts';
import { hevy, RateLimited } from './hevy.ts';
import { Busy, type Group, unwrap, writeRoutine } from './routine_write.ts';
import { ensureTemplates, type Hevy, insertXp, loadTemplates, loadWorkouts, openSetupForNewRoutines, upsertWorkouts } from './store.ts';
import { workingSets } from './engine/common.mjs';
import { planRoutine } from './engine/overload.mjs';
import { changesFromPlan } from './engine/routine.mjs';
import { rangesInHevy, withRanges } from './engine/ranges.mjs';

const RETRY_MS = 5 * 60_000;

export type Deps = {
  d?: Db; h?: Hevy; write?: typeof writeRoutine; now?: () => Date;
  store?: { upsertWorkouts: typeof upsertWorkouts; ensureTemplates: typeof ensureTemplates; loadWorkouts: typeof loadWorkouts; loadTemplates: typeof loadTemplates; insertXp: typeof insertXp };
};

export async function processWorkout(uid: string, workoutId: string, deps: Deps = {}): Promise<void> {
  const d = deps.d ?? db();
  const h = deps.h ?? hevy(uid);
  const write = deps.write ?? writeRoutine;
  const s = deps.store ?? { upsertWorkouts, ensureTemplates, loadWorkouts, loadTemplates, insertXp };
  let routineId: string | null = null;
  try {
    const workout = await h.get(`/v1/workouts/${workoutId}`);
    await s.upsertWorkouts(d, uid, [workout]);
    await s.ensureTemplates(d, h, uid, [...new Set<string>(workout.exercises.map((e: any) => e.exercise_template_id))]);
    await s.insertXp(d, uid, [workoutId]); // before the routine check: ad-hoc workouts earn XP too

    routineId = workout.routine_id ?? null;
    if (!routineId) return;
    const row = ok(await d.from('routines').select('enabled, ranges').eq('hevy_user_id', uid).eq('id', routineId).maybeSingle(), 'read routine');
    if (!row) { // made in Hevy after the last sync: open its setup card (routine stays off)
      await openSetupForNewRoutines(d, h, uid, [unwrap(await h.get(`/v1/routines/${routineId}`))]);
      return;
    }
    if (!row.enabled) return;

    await write(d, h, uid, routineId, async (raw) => {
      // Loaded under the routine claim, so a newer workout written meanwhile is seen. An exercise done in a newer
      // session of this routine (a queued retry, a late webhook, a back-dated log) already got its targets from it:
      // planning it from this one would write older targets over them. Exercises the newer session skipped still
      // move on from this one. XP above still counts.
      const workouts = await s.loadWorkouts(d, uid);
      const start = Date.parse(workout.start_time);
      const newer = new Set(workouts.filter((w: any) => w.id !== workoutId && w.routine_id === routineId && Date.parse(w.start_time) > start)
        .flatMap((w: any) => (w.exercises ?? []).map((e: any) => e.exercise_template_id)));

      // Hevy wins: a range on the routine in Hevy replaces the stored one (LyfeDash clears it on its own writes).
      const merged = { ...(row.ranges ?? {}), ...rangesInHevy(raw) };
      if (JSON.stringify(merged) !== JSON.stringify(row.ranges ?? {})) {
        ok(await d.from('routines').update({ ranges: merged }).eq('hevy_user_id', uid).eq('id', routineId), 'save ranges');
      }
      const routine = withRanges(raw, merged);
      const templates = await s.loadTemplates(d, uid);
      const settings = ok(await d.from('exercise_settings').select('template_id, jump_kg, stall_reset_at').eq('hevy_user_id', uid), 'read settings') ?? [];
      const open = ok(await d.from('prompts').select('template_id').eq('hevy_user_id', uid).eq('routine_id', routineId).is('resolved_at', null), 'read prompts') ?? [];
      const plan = planRoutine({
        routine, workout, workouts, templates,
        exerciseSettings: Object.fromEntries(settings.map((r: any) => [r.template_id, r])),
        openPromptTemplateIds: open.map((r: any) => r.template_id).filter(Boolean),
      });
      const groups: Group[] = [];
      for (const p of plan.plans) {
        if (newer.has(p.templateId)) continue;
        if (p.status === 'stall') {
          const rr = workingSets(routine.exercises.find((e: any) => e.index === p.exerciseIndex)?.sets ?? []).find((x: any) => x.rep_range?.start != null && x.rep_range?.end != null)?.rep_range;
          const { error } = await d.from('prompts').insert({
            hevy_user_id: uid, kind: 'stall', routine_id: routineId, template_id: p.templateId, workout_id: workoutId,
            payload: { count: p.stall.count, deload: p.stall.deload, range: rr ? { start: rr.start, end: rr.end } : null, title: templates[p.templateId]?.title },
          });
          if (error && error.code !== '23505') throw new Error(`insert prompt: ${error.message}`); // 23505: already open
        } else {
          const changes = changesFromPlan(raw, p);
          if (changes.length) groups.push({ kind: 'target', summary: p.summary!, changes, workoutId });
        }
      }
      return groups;
    });
  } catch (e) {
    if (!(e instanceof RateLimited || e instanceof Busy)) throw e;
    const now = (deps.now ?? (() => new Date()))();
    const { error } = await d.from('pending_writes').insert({
      hevy_user_id: uid, routine_id: routineId, workout_id: workoutId, next_try_at: new Date(now.getTime() + RETRY_MS).toISOString(),
    });
    if (error) throw new Error(`queue pending write: ${error.message}`);
  }
}
