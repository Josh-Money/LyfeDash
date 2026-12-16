// STUB (interface fixed by the Wave 3 plan; owner 3a fills it in). Used by pipeline.ts and api/index.ts.
import type { Db } from './db.ts';
import type { Hevy } from './store.ts';

export class Busy extends Error {}

export type Change = {
  exerciseIndex: number; templateId: string; setIndex: number;
  before: { weight_kg: number | null; reps: number | null; rep_range: { start: number; end: number } | null };
  after: { weight_kg: number | null; reps: number | null; rep_range: { start: number; end: number } | null };
};

// One `changes` row to write. `changes: []` (hold) inserts a row with diff [] and no PUT.
export type Group = {
  kind: 'target' | 'deload' | 'hold' | 'range' | 'undo';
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
  opts: { mode?: 'forward' | 'undo'; sleep?: (ms: number) => Promise<void> } = {},
): Promise<WriteResult> { throw new Error('TODO 3a'); }
