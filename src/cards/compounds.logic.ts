// Pure helpers for the Compounds page: wording, form defaults, request bodies.
import type { Compound, CompoundCand, CompoundFocus, CompoundSet, Lift } from '@/lib/types';

export const LIFTS: { id: Lift; name: string }[] = [{ id: 'squat', name: 'Squat' }, { id: 'bench', name: 'Bench' }, { id: 'deadlift', name: 'Deadlift' }];
export const FOCUS: { id: CompoundFocus; name: string; blurb: string }[] = [
  { id: 'very', name: 'Very', blurb: 'Block writes the heavy day; a second day becomes a light day' },
  { id: 'slightly', name: 'Slightly', blurb: 'Block writes the heavy day, keeping your set count' },
  { id: 'inline', name: 'In line', blurb: 'Only your top set follows the block' },
];
export const focusName = (f: CompoundFocus) => FOCUS.find((x) => x.id === f)?.name || f;

const kg = (n: number) => String(Math.round(n * 10) / 10) + ' kg';
export const setText = (s: CompoundSet) => kg(s.weight_kg) + ' × ' + s.reps;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayText = (d: string) => { const [, m, day] = d.split('-').map(Number); return day + ' ' + MONTHS[m! - 1]; };

/** "Goal 120 kg by 1 Mar: on track" and friends. */
export function goalText(c: Pick<Compound, 'goalKg' | 'goalDate' | 'projection'>) {
  if (c.goalKg == null) return 'No goal set';
  const p = c.projection, base = 'Goal ' + kg(c.goalKg) + (c.goalDate ? ' by ' + dayText(c.goalDate) : '');
  if (p.reached) return base + ': reached';
  if (p.onTrack === true) return base + ': on track';
  if (p.onTrack === false) {
    const wk = (n: number) => n + ' week' + (n === 1 ? '' : 's');
    return base + ': behind' + (p.weeksNeeded != null && p.weeksLeft != null ? ', ~' + wk(Math.ceil(p.weeksNeeded)) + ' at this pace, ' + wk(Math.max(0, p.weeksLeft)) + ' left' : '');
  }
  return base + (p.weeksNeeded != null ? ': ~' + Math.ceil(p.weeksNeeded) + ' weeks away' : '');
}

/** Heavy-day sets as text. Inline keeps only the top set (the non-null one) and says the rest is the routine's. */
export function heavySets(c: Pick<Compound, 'focus' | 'thisWeek'>) {
  const sets = c.thisWeek.heavy.filter((s): s is CompoundSet => !!s).map(setText);
  return { sets, note: c.focus === 'inline' ? 'Other sets: your routine' : '' };
}

export interface LiftForm { on: boolean; templateId: string; focus: CompoundFocus; heavyRoutineId: string; goalKg: string; goalDate: string }

export function formDefaults(cands: CompoundCand[] = [], cur?: Compound): LiftForm {
  if (cur) return { on: true, templateId: cur.templateId, focus: cur.focus, heavyRoutineId: cur.heavyRoutineId, goalKg: cur.goalKg == null ? '' : String(cur.goalKg), goalDate: cur.goalDate || '' };
  const c = cands.find((x) => x.prefill);
  return { on: !!c, templateId: c?.templateId || cands[0]?.templateId || '', focus: 'slightly', heavyRoutineId: c?.suggestedHeavyRoutineId || cands[0]?.suggestedHeavyRoutineId || '', goalKg: '', goalDate: '' };
}

/** Request body for one lift, or an error line. `today` is YYYY-MM-DD. */
export function buildBody(f: LiftForm, today: string): { body: Record<string, unknown> } | { error: string } {
  if (!f.templateId) return { error: 'Pick an exercise' };
  const body: Record<string, unknown> = { templateId: f.templateId, focus: f.focus };
  if (f.heavyRoutineId) body.heavyRoutineId = f.heavyRoutineId;
  if (f.goalKg.trim()) {
    const n = Number(f.goalKg);
    if (!(n > 0)) return { error: 'Goal must be a positive weight' };
    body.goalKg = n;
  }
  if (f.goalDate) {
    if (f.goalDate <= today) return { error: 'Pick a date in the future' };
    body.goalDate = f.goalDate;
  }
  return { body };
}

const ERR: Record<string, string> = {
  bad_goal: 'Goal must be a positive weight', bad_date: 'Pick a date in the future', bad_template: 'That exercise is not in your routines',
  bad_heavy: 'Pick one of the routines with that exercise', routine_off: 'That routine is switched off in Settings. Turn it on or pick another heavy day', no_history: 'No sets of 10 reps or fewer on that routine in the last 6 weeks. Log one first',
  turn_off_first: 'Turn this lift off before changing its exercise', not_found: 'That lift is not set up',
};
export const compoundError = (code: string, fallback: string) => ERR[code] || fallback;
