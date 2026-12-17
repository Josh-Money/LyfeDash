// Pure helpers for the Next session card (tests use them).
import type { Fmt } from '@/lib/fmt';
import type { HevySet, Prompt, Routine } from '@/lib/types';

const DAY = 86400000;
type Tpl = { equipment?: string; title?: string } | null | undefined;
type TargetSet = Pick<HevySet, 'weight_kg' | 'reps' | 'rep_range'>;

export const isDumbbell = (t: Tpl) => !!t && (t.equipment === 'dumbbell' || /\(Dumbbell\)/.test(t.title || ''));

// Enabled routine performed least recently among those done in the last 28 days; else the enabled one updated most recently.
export function nextRoutine<R extends Pick<Routine, 'enabled' | 'lastPerformed'> & { data?: { updated_at?: string } }>(routines: R[] | null | undefined, now: number): R | null {
  const en = (routines || []).filter((r) => r.enabled), t = (r: R) => new Date(r.lastPerformed as string).getTime();
  const recent = en.filter((r) => r.lastPerformed && t(r) >= now - 28 * DAY);
  if (recent.length) return recent.sort((a, b) => t(a) - t(b))[0];
  return en.sort((a, b) => new Date((b.data || {}).updated_at || 0).getTime() - new Date((a.data || {}).updated_at || 0).getTime())[0] || null;
}
// Deload is pre-selected; with no deload targets (zero weight jump) hold is.
export const defaultChoice = (p: Pick<Prompt['payload'], 'deload'> | null | undefined): 'deload' | 'hold' => (p && p.deload && p.deload.length ? 'deload' : 'hold');
export function validRange(s: unknown, e: unknown) { const a = Number(s), b = Number(e); return Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b <= 50 && a <= b; }
export const weightText = (kg: number, tpl: Tpl, fmt: Pick<Fmt, 'kg' | 'perHand'>) => (isDumbbell(tpl) ? fmt.perHand(kg / 2) : fmt.kg(kg));
export const rangeText = (s: Pick<HevySet, 'rep_range'>) => (s.rep_range && s.rep_range.start != null ? s.rep_range.start + '–' + s.rep_range.end : '');
// Target "weight × reps"; the range is shown after it, faint (rangeText).
export function setText(s: TargetSet, tpl: Tpl, fmt: Pick<Fmt, 'kg' | 'perHand'>) {
  const w = s.weight_kg ? weightText(s.weight_kg, tpl, fmt) + ' × ' : '';
  return w + (s.reps == null ? '?' : s.reps) + (w || rangeText(s) ? '' : ' reps');
}
