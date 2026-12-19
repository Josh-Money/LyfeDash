// Open prompts as notifications: titles, the bell's list, and which ones still pop up (tests use these).
import type { Prompt } from '@/lib/types';

type Rt = { id: string; title: string };

export function promptTitle(p: Pick<Prompt, 'kind' | 'payload' | 'routine_id'>, routines: Rt[]) {
  const pl = p.payload, rt = routines.find((r) => r.id === p.routine_id);
  if (p.kind === 'stall') return `${pl.title} has stalled for ${pl.count} sessions`;
  if (p.kind === 'new_exercise') return `New in ${rt ? rt.title : 'your routine'}: ${pl.title}. Rep range?`;
  return pl.rows?.length ? 'Set up ' + pl.title : pl.title + ': Ranges already set';
}

export function promptLine(p: Pick<Prompt, 'kind'>) {
  if (p.kind === 'stall') return 'Deload, hold, or change the rep range.';
  if (p.kind === 'new_exercise') return 'Pick a rep range to start getting targets.';
  return 'Check the rep ranges, then turn the routine on.';
}


/** Ids that pop up on their own: open, and never dismissed on this device. */
export const unseen = (open: { id: string }[], seen: string[]) => open.filter((p) => !seen.includes(p.id)).map((p) => p.id);

/** The bell's list: open prompts the user has not hidden. */
export const inBell = <T extends { id: string }>(open: T[], hidden: string[]) => open.filter((p) => !hidden.includes(p.id));

/** Drop remembered ids whose prompt was answered, so storage doesn't grow. */
export const prune = (ids: string[], open: { id: string }[]) => ids.filter((id) => open.some((p) => p.id === id));
