// Pure helpers for showing a Gainling's level, XP and form.
import { stripesFor } from '@/gainlings/rules';
import type { Gainling } from '@/lib/types';

export const num = (x: number) => String(+x.toFixed(1));
export const pct = (g: Pick<Gainling, 'xp' | 'xpForLevel' | 'xpForNext'>) => (g.xpForNext == null ? 100 : Math.max(0, Math.min(100, (g.xp - g.xpForLevel) / (g.xpForNext - g.xpForLevel) * 100)));
export const xpText = (g: Pick<Gainling, 'xp' | 'xpForLevel' | 'xpForNext'>) => (g.xpForNext == null ? 'Max level' : num(g.xp - g.xpForLevel) + ' / ' + num(g.xpForNext - g.xpForLevel) + ' XP');
/** Wristband stripes to draw: none for a legend (it gets the gold band). */
export const stripesOf = (g: Pick<Gainling, 'legend' | 'level' | 'stripes'>) => (g.legend ? 0 : g.stripes ?? stripesFor(g.level));
export const viewForm = (g: Pick<Gainling, 'legend' | 'form'>) => (g.legend ? 'legend' : g.form);
