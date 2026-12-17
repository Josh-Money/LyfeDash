// Pure helpers for the Six card and the Gainlings view.
import { GAINLINGS, xpForLevel } from '@/gainlings/rules';
import type { Gainling } from '@/lib/types';

export const num = (x: number) => String(+x.toFixed(1));
export const pct = (g: Pick<Gainling, 'xp' | 'xpForLevel' | 'xpForNext'>) => (g.xpForNext == null ? 100 : Math.max(0, Math.min(100, (g.xp - g.xpForLevel) / (g.xpForNext - g.xpForLevel) * 100)));
export const xpText = (g: Pick<Gainling, 'xp' | 'xpForLevel' | 'xpForNext'>) => (g.xpForNext == null ? 'Max level' : num(g.xp - g.xpForLevel) + ' / ' + num(g.xpForNext - g.xpForLevel) + ' XP');
export const viewForm = (g: Pick<Gainling, 'legend' | 'form'>) => (g.legend ? 'legend' : g.form);

// Before the first sync: all six at level 1.
export const waiting = (): Gainling[] => GAINLINGS.map((g) => ({
  id: g.id, name: g.name, label: g.label, xp: 0, level: 1, form: 'scrawny', legend: false, mood: 'ok', xpForLevel: 0, xpForNext: xpForLevel(2),
  setsThisWeek: 0, setsLastWeek: 0, topLifts: [], equipped: {},
}));
