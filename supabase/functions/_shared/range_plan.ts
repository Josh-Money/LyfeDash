// Re-planning after a rep-range change, shared by the API (Settings, prompts) and sync (a range changed in Hevy).
import { type Db, ok } from './db.ts';
import type { Group } from './routine_write.ts';
import { loadTemplates, loadWorkouts } from './store.ts';
import { rangesInHevy, withRanges } from './engine/ranges.mjs';
import { changesFromTargets } from './engine/routine.mjs';
import { rangeSummary, setupPlan } from './engine/overload.mjs';

export type Range = { start: number; end: number };

// One range group per exercise with targets; groups with no changes are dropped because writeRoutine would log them like a hold.
// `raw` is the Hevy GET (changes and conflict checks run against it); the plan reads the copy with `merged` ranges laid over.
// openStalls: a stalled exercise gets its stall card now (setup), not after the next workout. Off when answering a stall.
export async function rangeGroups(d: Db, uid: string, raw: any, merged: Record<string, Range>, templateIds?: string[], openStalls = true): Promise<Group[]> {
  // merged already holds Hevy's ranges plus the user's choice; blank Hevy's so withRanges doesn't let it win again.
  const bare = structuredClone(raw);
  for (const e of bare.exercises ?? []) for (const x of e.sets ?? []) x.rep_range = null;
  const routine = withRanges(bare, merged);
  const [workouts, templates] = await Promise.all([loadWorkouts(d, uid), loadTemplates(d, uid)]);
  const es = ok(await d.from('exercise_settings').select('template_id, jump_kg, stall_reset_at').eq('hevy_user_id', uid)) ?? [];
  const plan = setupPlan({ routine, workouts, templates, exerciseSettings: Object.fromEntries(es.map((r: any) => [r.template_id, r])), templateIds });
  const out: Group[] = [];
  for (const p of plan) {
    if (openStalls && p.stall) {
      const { error } = await d.from('prompts').insert({
        hevy_user_id: uid, kind: 'stall', routine_id: raw.id, template_id: p.templateId, workout_id: p.stall.workoutId ?? null,
        payload: { count: p.stall.count, deload: p.stall.deload, range: merged[p.templateId] ?? null, title: templates[p.templateId]?.title },
      });
      if (error && error.code !== '23505') throw new Error(`insert prompt: ${error.message}`); // 23505: already open
    }
    const changes = changesFromTargets(raw, p.exerciseIndex, p.templateId, p.targets);
    if (!changes.length) continue;
    const ex = routine.exercises.find((e: any) => (e.index ?? routine.exercises.indexOf(e)) === p.exerciseIndex);
    const tpl = templates[p.templateId] ?? { title: ex.title };
    out.push({ kind: 'range', summary: rangeSummary(tpl, merged[p.templateId], p.targets, ex), changes });
  }
  return out;
}

// Exercises whose range in Hevy differs from the stored one: the user changed it in Hevy. Our own range writes clear
// Hevy's range on the sets they touch, so a range still there that matches what is stored is not a change.
export function hevyRangeChanges(raw: any, stored: Record<string, Range> | null | undefined): string[] {
  const inHevy = rangesInHevy(raw) as Record<string, Range>;
  return Object.keys(inHevy).filter((t) => stored?.[t]?.start !== inHevy[t].start || stored?.[t]?.end !== inHevy[t].end);
}
