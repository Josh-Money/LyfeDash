import type { Change } from '@/lib/types';

// Undoable: not already undone, not an undo, not a hold (it wrote nothing).
export const canUndo = (c: Pick<Change, 'kind'> & { undone_at?: string | null }) => !c.undone_at && c.kind !== 'undo' && c.kind !== 'hold' && c.kind !== 'compound';

type C = Pick<Change, 'workout_id' | 'created_at'>;
const newestFirst = <T extends C>(list: T[]) => [...list].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

/**
 * The changes from the most recent workout. Changes with no workout (an undo, a manual edit) go with
 * whatever was written within 10 minutes of the newest one.
 */
export function latest<T extends C>(list: T[]): T[] {
  const all = newestFirst(list), top = all[0];
  if (!top) return [];
  if (top.workout_id) return all.filter((c) => c.workout_id === top.workout_id);
  const t = Date.parse(top.created_at);
  return all.filter((c) => !c.workout_id && t - Date.parse(c.created_at) <= 10 * 60e3);
}
export { newestFirst };
