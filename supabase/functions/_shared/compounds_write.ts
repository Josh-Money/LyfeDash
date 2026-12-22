// Compounds (CONTRACT.md "Compounds"): shared by api/index.ts and pipeline.ts. Loads blocks, builds the week's routine changes,
// writes them through writeRoutine, hands layouts back, and builds the State view.
import { type Db, ok } from './db.ts';
import type { Hevy } from './store.ts';
import type { Group, writeRoutine } from './routine_write.ts';
import { workingSets } from './engine/common.mjs';
import { changesFromSets, changesFromTargets } from './engine/routine.mjs';
import { handBack, LIFTS, liftOf, pickHeavy, projection, warmupSets, weekSets } from './engine/compounds.mjs';

export type Focus = 'very' | 'slightly' | 'inline';
export type Day = 'heavy' | 'light';
export type Sets = { weight_kg: number | null; reps: number | null }[];
export type Block = {
  lift: string; templateId: string; focus: Focus; heavyRoutineId: string; max: number; maxStart: number; week: number; misses: number;
  goalKg: number | null; goalDate: string | null; layout: { max?: number; routines?: Record<string, Sets>; maxes?: Record<string, number>; warmups?: Record<string, Sets> }; enabled: boolean;
  lastHeavyStart?: string | null; // newest heavy session counted
};
type Write = typeof writeRoutine;

const KIND = 'compound' as const;
// routine_write.ts's Change type has no 'sets' kind (applyChanges handles it); cast until it does.
const asChanges = (c: unknown) => c as Group['changes'];

export const rowToBlock = (r: any): Block => ({
  lift: r.lift, templateId: r.template_id, focus: r.focus, heavyRoutineId: r.heavy_routine_id, max: Number(r.max_kg), maxStart: Number(r.max_start_kg),
  week: r.week, misses: r.misses, goalKg: r.goal_kg == null ? null : Number(r.goal_kg), goalDate: r.goal_date ?? null, layout: r.layout ?? {}, enabled: r.enabled,
  lastHeavyStart: r.last_heavy_start ?? null,
});

export const blockToRow = (uid: string, b: Block, now: Date) => ({
  hevy_user_id: uid, lift: b.lift, template_id: b.templateId, focus: b.focus, heavy_routine_id: b.heavyRoutineId, max_kg: b.max, max_start_kg: b.maxStart,
  week: b.week, misses: b.misses, goal_kg: b.goalKg, goal_date: b.goalDate, layout: b.layout, enabled: b.enabled, updated_at: now.toISOString(),
});

export async function loadCompounds(d: Db, uid: string, enabledOnly = true): Promise<Block[]> {
  const rows = (ok(await d.from('compounds').select('*').eq('hevy_user_id', uid)) as any[]) ?? [];
  return rows.map(rowToBlock).filter((b) => b.enabled || !enabledOnly);
}

// A template that can be this lift's exercise: barbell, lift name in the title.
export const isCandidate = (t: any, lift: string) => t?.equipment === 'barbell' && String(t.title).toLowerCase().includes(lift);

// Set indexes the block writes in a routine (inline: only the top set; others keep the normal rule).
export function blockSetIndexes(b: Block, routine: any): Set<number> {
  const ex = (routine.exercises ?? []).find((e: any) => e.exercise_template_id === b.templateId);
  const work = workingSets(ex?.sets ?? []);
  const list = weekSets({ focus: b.focus, week: b.week, max: b.max, day: 'heavy', routineWorking: work.map((s: any) => ({ weight_kg: s.weight_kg ?? null, reps: s.reps ?? null })) });
  return new Set(list.flatMap((x: unknown, i: number) => (x ? [work[i].index ?? ex.sets.indexOf(work[i])] : [])));
}

export const routinesWith = (routines: { id: string; data: any }[], templateId: string) =>
  routines.filter((r) => (r.data?.exercises ?? []).some((e: any) => e.exercise_template_id === templateId)).map((r) => r.id);

// Routines the block writes: the heavy one, plus every other routine with the lift when focus is very (light days).
export const writtenIn = (b: Block, containing: string[]) =>
  [b.heavyRoutineId, ...(b.focus === 'very' ? containing.filter((id) => id !== b.heavyRoutineId) : [])];

const exOf = (routine: any, templateId: string) => (routine?.exercises ?? []).find((e: any) => e.exercise_template_id === templateId);
export const workingOf = (routine: any, templateId: string): Sets =>
  workingSets(exOf(routine, templateId)?.sets ?? []).map((s: any) => ({ weight_kg: s.weight_kg ?? null, reps: s.reps ?? null }));
// The warm-up sets before the first working set (saved so turning the block off puts the user's own back).
export const warmupsOf = (routine: any, templateId: string): Sets => {
  const sets = exOf(routine, templateId)?.sets ?? [];
  const first = sets.findIndex((s: any) => s.type !== 'warmup');
  return (first < 0 ? sets : sets.slice(0, first)).filter((s: any) => s.type === 'warmup').map((s: any) => ({ weight_kg: s.weight_kg ?? null, reps: s.reps ?? null }));
};

// "1×4 @ 102.5 + 4×8 @ 85 kg"; nulls (inline: sets left alone) are skipped.
function describe(list: (Sets[number] | null)[]): string {
  const parts: { n: number; w: number | null; r: number | null }[] = [];
  for (const s of list) {
    if (!s) continue;
    const l = parts.at(-1);
    if (l && l.w === s.weight_kg && l.r === s.reps) l.n++; else parts.push({ n: 1, w: s.weight_kg, r: s.reps });
  }
  return parts.map((p) => `${p.n}×${p.r} @ ${p.w}`).join(' + ') + ' kg';
}

// A routine the block already holds whose own warm-ups were never saved (blocks set up before warm-ups were written):
// save them before the first write replaces them, so hand-back can put them back.
export const needsWarmupSnap = (b: Block, routineId: string) => !!b.layout.routines?.[routineId] && !b.layout.warmups?.[routineId];
export async function saveWarmupSnap(d: Db, uid: string, lift: string, routineId: string, warm: Sets) {
  const row = ok(await d.from('compounds').select('layout').eq('hevy_user_id', uid).eq('lift', lift).maybeSingle());
  if (!row || row.layout?.warmups?.[routineId]) return;
  const layout = { ...(row.layout ?? {}), warmups: { ...(row.layout?.warmups ?? {}), [routineId]: warm } };
  ok(await d.from('compounds').update({ layout }).eq('hevy_user_id', uid).eq('lift', lift));
}

// The block's current week in one routine as a Group, or null when it already matches / the exercise is absent.
// `restoreWarmups` (inline, from setup / light writes): put the user's saved warm-ups back in place of an old ramp.
export function compoundGroup(b: Block, title: string, routine: any, day: Day, workoutId: string | null = null, restoreWarmups = false): Group | null {
  const idx = (routine.exercises ?? []).findIndex((e: any) => e.exercise_template_id === b.templateId);
  if (idx < 0) return null;
  const ex = routine.exercises[idx], exerciseIndex = ex.index ?? idx;
  const work = workingSets(ex.sets ?? []);
  const list: (Sets[number] | null)[] = weekSets({
    focus: b.focus, week: b.week, max: b.max, day,
    routineWorking: work.map((s: any) => ({ weight_kg: s.weight_kg ?? null, reps: s.reps ?? null })),
  });
  const saved = b.layout.warmups?.[routine.id];
  const base = b.layout.maxes?.[routine.id] ?? b.layout.max;
  const restore = list.includes(null) && restoreWarmups && saved && base
    && JSON.stringify(warmupsOf(routine, b.templateId)) !== JSON.stringify(handBack(saved, b.max, base));
  const changes = restore
    // inline after a focus change: the routine's own warm-ups back, its working sets as they are but the top set
    ? changesFromSets(routine, exerciseIndex, b.templateId,
      work.map((s: any, i: number) => ({ weight_kg: list[i]?.weight_kg ?? s.weight_kg ?? null, reps: list[i]?.reps ?? s.reps ?? null, rep_range: s.rep_range ?? null })),
      handBack(saved, b.max, base!))
    : list.includes(null)
    ? changesFromTargets(routine, exerciseIndex, b.templateId,
      list.flatMap((s, i) => (s ? [{ setIndex: work[i].index ?? ex.sets.indexOf(work[i]), ...s }] : [])))
    : changesFromSets(routine, exerciseIndex, b.templateId, list, warmupSets({ lift: b.lift, week: b.week, max: b.max, day }));
  if (!changes.length) return null;
  return { kind: KIND, summary: `${title} block wk ${b.week}${day === 'light' ? ' light day' : ''}: ${describe(list as (Sets[number] | null)[])}`, changes: asChanges(changes), workoutId };
}

export async function writeWeek(d: Db, h: Hevy, uid: string, write: Write, b: Block, title: string, routineId: string, day: Day, workoutId: string | null = null) {
  let snap: Sets | null = null;
  const r = await write(d, h, uid, routineId, (routine) => {
    if (needsWarmupSnap(b, routineId)) snap = warmupsOf(routine, b.templateId);
    const g = compoundGroup(b, title, routine, day, workoutId, true);
    return g ? [g] : []; // an empty group would log a "hold" row
  });
  if (snap) await saveWarmupSnap(d, uid, b.lift, routineId, snap);
  return r;
}

// Puts a routine's saved layout back, scaled to the current max, as one undoable change.
export async function handBackRoutine(d: Db, h: Hevy, uid: string, write: Write, b: Block, title: string, routineId: string) {
  const saved = b.layout.routines?.[routineId];
  // The max this routine's layout was saved at: its own when added later (`maxes`), else the block's start.
  const base = b.layout.maxes?.[routineId] ?? b.layout.max;
  if (!saved || !base) return;
  await write(d, h, uid, routineId, (routine) => {
    const idx = (routine.exercises ?? []).findIndex((e: any) => e.exercise_template_id === b.templateId);
    if (idx < 0) return [];
    const sets = handBack(saved, b.max, base);
    const warm = b.layout.warmups?.[routineId]; // older rows have none: leave the warm-ups as they are
    const changes = changesFromSets(routine, routine.exercises[idx].index ?? idx, b.templateId, sets, warm ? handBack(warm, b.max, base) : undefined);
    return changes.length ? [{ kind: KIND, summary: `${title} handed back: ${describe(sets)}`, changes: asChanges(changes) }] : [];
  });
}

// State.compounds and State.compoundCandidates.
export function compoundsView(rows: any[], routines: { id: string; data: any }[], templates: Record<string, any>, workouts: any[], now: Date) {
  const dataOf = (id: string) => routines.find((r) => r.id === id)?.data;
  const compounds = rows.map(rowToBlock).filter((b) => b.enabled).map((b) => {
    const containing = routinesWith(routines, b.templateId);
    const light = b.focus === 'very' ? containing.filter((id) => id !== b.heavyRoutineId) : [];
    const heavy = dataOf(b.heavyRoutineId);
    return {
      lift: b.lift, templateId: b.templateId, title: templates[b.templateId]?.title ?? null, focus: b.focus, heavyRoutineId: b.heavyRoutineId,
      lightRoutineIds: light, week: b.week, max: b.max, goalKg: b.goalKg, goalDate: b.goalDate,
      projection: projection({ max: b.max, goalKg: b.goalKg, goalDate: b.goalDate, lift: b.lift, now }),
      thisWeek: {
        heavy: weekSets({ focus: b.focus, week: b.week, max: b.max, day: 'heavy', routineWorking: workingOf(heavy, b.templateId) }),
        warmup: b.focus === 'inline' ? null : warmupSets({ lift: b.lift, week: b.week, max: b.max, day: 'heavy' }),
        light: light.length ? weekSets({ focus: b.focus, week: b.week, max: b.max, day: 'light', routineWorking: [] }) : null,
      },
    };
  });
  const compoundCandidates = Object.fromEntries(LIFTS.map((lift: string) => [lift,
    Object.entries(templates)
      .filter(([, t]) => isCandidate(t, lift))
      .flatMap(([id, t]) => {
        const routineIds = routinesWith(routines, id);
        const pick = pickHeavy(workouts, id, now);
        return routineIds.length ? [{ templateId: id, title: t.title, routineIds, prefill: liftOf(t) === lift, suggestedHeavyRoutineId: routineIds.includes(pick) ? pick : routineIds[0] }] : [];
      }),
  ]));
  return { compounds, compoundCandidates };
}
