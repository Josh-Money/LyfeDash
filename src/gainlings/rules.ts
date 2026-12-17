/* Gainlings display helpers. The server calculates XP, levels, Gains and cosmetics (see CONTRACT.md "Gainlings");
   these only name things and drive the first-connect replay animation. */
import type { Form, GainlingId, Slot } from '@/lib/types';

export const MAX_LEVEL = 12, GOAL_MIN = 2, GOAL_MAX = 7;
export const FORMS: Form[] = ['scrawny', 'toned', 'buff', 'swole'];
export const SLOTS: Slot[] = ['head', 'face', 'neck', 'hands', 'back'];
// Same ids, names and labels as GAINLINGS in supabase/functions/_shared/engine/xp.mjs (a test checks).
export const GAINLINGS: { id: GainlingId; name: string; label: string }[] = [
  { id: 'chest', name: 'Chesty', label: 'Chest' }, { id: 'back', name: 'Wingman', label: 'Back' },
  { id: 'shoulders', name: 'Boulder', label: 'Shoulders' }, { id: 'arms', name: 'Guns', label: 'Arms' },
  { id: 'legs', name: 'Quadzilla', label: 'Legs' }, { id: 'core', name: 'Abby', label: 'Abs' },
];

// Animation only: the replay needs levels along the way; the final numbers always come from the server.
export const xpForLevel = (L: number) => 3 * (L - 1) * (L - 1);
export function levelFor(xp: number) { let L = 1; while (L < MAX_LEVEL && xp >= xpForLevel(L + 1)) L++; return L; }
export const formForLevel = (L: number): Form => FORMS[Math.min(3, Math.floor((Math.max(1, L) - 1) / 3))];
// Split events (kept in order) into n time slices, so a replay lasts the same however many events there are.
export function batches<T>(events: T[], n: number): T[][] {
  const out: T[][] = [], len = events.length;
  for (let i = 0; i < n; i++) out.push(events.slice(Math.floor(i * len / n), Math.floor((i + 1) * len / n)));
  return out;
}

// Muscle group -> Gainling, same as GROUP_OF in supabase/functions/_shared/engine/common.mjs (a test checks).
export const GROUP_OF: Record<string, GainlingId> = {
  chest: 'chest', lats: 'back', upper_back: 'back', lower_back: 'back', traps: 'back', shoulders: 'shoulders',
  biceps: 'arms', triceps: 'arms', forearms: 'arms', quadriceps: 'legs', hamstrings: 'legs', glutes: 'legs',
  calves: 'legs', adductors: 'legs', abductors: 'legs', abdominals: 'core',
};
/** Gainlings an exercise credits (primary, then secondaries), as the backend's XP rule does. */
export function gainlingsFor(t: { primary_muscle_group?: string; secondary_muscle_groups?: string[] } | undefined): GainlingId[] {
  const out = new Set<GainlingId>();
  for (const m of [t?.primary_muscle_group, ...(t?.secondary_muscle_groups || [])]) if (m && GROUP_OF[m]) out.add(GROUP_OF[m]);
  return [...out];
}
