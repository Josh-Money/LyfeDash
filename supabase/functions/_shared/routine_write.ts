// Used by pipeline.ts and api/index.ts.
import type { Db } from './db.ts';
import { saveRoutine, type Hevy } from './store.ts';
import { applyChanges } from './engine/routine.mjs';

export class Busy extends Error {}

// Hevy wraps single routines as { routine: R } (PUT may give { routine: [R] }); the contract shows the bare object. Accept all three.
export function unwrap(x: any): any {
  const r = x && typeof x === 'object' && 'routine' in x ? x.routine : x;
  return Array.isArray(r) ? r[0] : r;
}

export type Change = {
  exerciseIndex: number; templateId: string; setIndex: number;
  before: { weight_kg: number | null; reps: number | null; rep_range: { start: number; end: number } | null };
  after: { weight_kg: number | null; reps: number | null; rep_range: { start: number; end: number } | null };
};

// One `changes` row to write. `changes: []` (hold) inserts a row with diff [] and no PUT.
export type Group = {
  kind: 'target' | 'deload' | 'hold' | 'range' | 'undo' | 'compound';
  summary: string;
  changes: Change[];
  workoutId?: string | null;
  undoOf?: string | null;
};

export type WriteResult = {
  routine: any;                   // the fresh GET the groups were built from
  rows: any[];                    // inserted `changes` rows
  applied: Change[];
  conflicts: Change[];
};

// Serialized routine write (CONTRACT "Routine writes are serialized"):
// claim_routine(uid, routineId, 30), retrying every 1 s for up to 5 s, else throw Busy;
// GET /v1/routines/{id}, saveRoutine; groups = await build(get);
// applyChanges(get, all group changes, mode); if anything applied, PUT toPutBody-shaped body and saveRoutine the result;
// insert one `changes` row per group whose changes applied (diff = that group's applied, conflicts = that group's conflicts),
// plus every group with changes: [] (hold); release_routine in finally.
export async function writeRoutine(
  d: Db, h: Hevy, uid: string, routineId: string,
  build: (routine: any) => Group[] | Promise<Group[]>,
  // save is injectable for tests; defaults to store.saveRoutine
  opts: { mode?: 'forward' | 'undo'; sleep?: (ms: number) => Promise<void>; save?: typeof saveRoutine } = {},
): Promise<WriteResult> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const save = opts.save ?? saveRoutine;
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await d.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data;
  };
  let claimed = false;
  for (let i = 0; i <= 5 && !claimed; i++) {
    if (i) await sleep(1000);
    claimed = await rpc('claim_routine', { p_uid: uid, p_routine_id: routineId, p_lease_s: 30 }) === true;
  }
  if (!claimed) throw new Busy('routine busy');
  try {
    const routine = unwrap(await h.get(`/v1/routines/${routineId}`));
    await save(d, uid, routine);
    const groups = await build(routine);
    const { body, applied, conflicts } = applyChanges(routine, groups.flatMap((g) => g.changes), opts.mode ?? 'forward');
    if (applied.length) {
      const put = unwrap(await h.put(`/v1/routines/${routineId}`, body));
      if (put?.exercises) await save(d, uid, put);
    }
    const ok = new Set(applied), bad = new Set(conflicts);
    const rows = groups
      .map((g) => ({ g, a: g.changes.filter((c) => ok.has(c)), x: g.changes.filter((c) => bad.has(c)) }))
      .filter(({ g, a }) => a.length || !g.changes.length)
      .map(({ g, a, x }) => ({
        hevy_user_id: uid, routine_id: routineId, workout_id: g.workoutId ?? null, kind: g.kind,
        summary: g.summary, diff: a, conflicts: x, undo_of: g.undoOf ?? null,
      }));
    let inserted: any[] = [];
    if (rows.length) {
      const r = await d.from('changes').insert(rows).select();
      if (r.error) throw new Error(`insert changes: ${r.error.message}`);
      inserted = r.data;
    }
    return { routine, rows: inserted, applied, conflicts };
  } finally {
    await d.rpc('release_routine', { p_uid: uid, p_routine_id: routineId });
  }
}

// The Undo button's write, shared with sync (a deleted workout undoes its changes). Marks undone_at when anything applied.
export async function undoChange(
  d: Db, h: Hevy, uid: string, c: any, label = 'Undid',
  write: typeof writeRoutine = writeRoutine, now: () => Date = () => new Date(),
): Promise<{ applied: Change[]; conflicts: Change[] }> {
  const r = await write(d, h, uid, c.routine_id,
    () => [{ kind: 'undo', summary: `${label}: ${c.summary}`, changes: c.diff, undoOf: c.id }], { mode: 'undo' });
  if (r.applied.length) {
    const u = await d.from('changes').update({ undone_at: now().toISOString() }).eq('id', c.id);
    if (u.error) throw new Error(`update changes: ${u.error.message}`);
  }
  return { applied: r.applied, conflicts: r.conflicts };
}

// Re-applies an undone change forward as a fresh, undoable row; the original keeps its undone_at.
export async function redoChange(
  d: Db, h: Hevy, uid: string, c: any, write: typeof writeRoutine = writeRoutine,
): Promise<{ applied: Change[]; conflicts: Change[] }> {
  const r = await write(d, h, uid, c.routine_id,
    () => [{ kind: c.kind, summary: c.summary, changes: c.diff, workoutId: c.workout_id }]);
  return { applied: r.applied, conflicts: r.conflicts };
}
