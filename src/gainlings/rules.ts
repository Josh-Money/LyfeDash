/* Gainlings display helpers. The server calculates XP, levels, Gains and cosmetics (see CONTRACT.md "Gainlings");
   these only name things and show forms and stripes. */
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

export const xpForLevel = (L: number) => 3 * (L - 1) * (L - 1);
// Form starts at levels 1, 4, 6, 9 (legend is a flag from the server, after level 12). Same as formForLevel in xp.mjs.
const FORM_START = [1, 4, 6, 9];
const formIndex = (L: number) => FORM_START.filter((s) => s <= Math.max(1, L)).length - 1;
export const formForLevel = (L: number): Form => FORMS[formIndex(L)];
/** Rank stripes on the wristband: levels gained since the current form began (scrawny 0-2, toned 0-1, buff 0-2, swole 0-3). */
export const stripesFor = (L: number) => Math.max(1, L) - FORM_START[formIndex(L)];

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
