// Pure helpers for the Six card and the Gainlings view.
import { GAINLINGS, GROUP_OF, stripesFor, xpForLevel } from '@/gainlings/rules';
import type { Gainling, GainlingId, HevyTemplate, Routine } from '@/lib/types';

export const num = (x: number) => String(+x.toFixed(1));
export const pct = (g: Pick<Gainling, 'xp' | 'xpForLevel' | 'xpForNext'>) => (g.xpForNext == null ? 100 : Math.max(0, Math.min(100, (g.xp - g.xpForLevel) / (g.xpForNext - g.xpForLevel) * 100)));
export const xpText = (g: Pick<Gainling, 'xp' | 'xpForLevel' | 'xpForNext'>) => (g.xpForNext == null ? 'Max level' : num(g.xp - g.xpForLevel) + ' / ' + num(g.xpForNext - g.xpForLevel) + ' XP');
/** Wristband stripes to draw: none for a legend (it gets the gold band). */
export const stripesOf = (g: Pick<Gainling, 'legend' | 'level' | 'stripes'>) => (g.legend ? 0 : g.stripes ?? stripesFor(g.level));
export const viewForm = (g: Pick<Gainling, 'legend' | 'form'>) => (g.legend ? 'legend' : g.form);

// Before the first sync: all six at level 1.
export const waiting = (): Gainling[] => GAINLINGS.map((g) => ({
  id: g.id, name: g.name, label: g.label, xp: 0, level: 1, stripes: 0, form: 'scrawny', legend: false, mood: 'ok', lastTrainedAt: null, bg: 'gym', xpForLevel: 0, xpForNext: xpForLevel(2),
  setsThisWeek: 0, setsLastWeek: 0, topLifts: [], equipped: {},
}));

/**
 * Routines that train one Gainling: at least half their exercises have a primary muscle that maps to it.
 * Best match first (largest share), then the most recently performed.
 */
export function routinesFor(
  id: GainlingId,
  routines: Pick<Routine, 'id' | 'title' | 'lastPerformed' | 'data'>[] | undefined,
  templates: Record<string, Pick<HevyTemplate, 'primary_muscle_group'>> | undefined,
) {
  return (routines || []).flatMap((r) => {
    const ex = r.data?.exercises || [];
    const hits = ex.filter((e) => GROUP_OF[templates?.[e.exercise_template_id]?.primary_muscle_group ?? ''] === id).length;
    return ex.length && hits / ex.length >= 0.5 ? [{ routine: r, share: hits / ex.length }] : [];
  }).sort((a, b) => b.share - a.share || Date.parse(b.routine.lastPerformed || '0') - Date.parse(a.routine.lastPerformed || '0'))
    .map((x) => x.routine);
}
