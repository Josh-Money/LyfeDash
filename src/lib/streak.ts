/** Streak flame tiers. Thresholds match the streak milestones (4, 8, 12, 20 weeks). */
export type FlameTier = { tier: 0 | 1 | 2 | 3 | 4 | 5; colors: readonly [outer: string, mid: string, core: string]; size: number };

const TIERS = [
  { from: 0, colors: ['#8a8699', '#b5b1c4', '#dcd9e6'], size: 16 }, // no streak: grey ember
  { from: 1, colors: ['#e8461e', '#ff8a1f', '#ffd23f'], size: 16 }, // small, still
  { from: 4, colors: ['#e8461e', '#ff8a1f', '#ffd23f'], size: 19 }, // bigger, flickers
  { from: 8, colors: ['#2f9e44', '#7fdc3a', '#e6ff9e'], size: 20 }, // green
  { from: 12, colors: ['#1f5fe0', '#3fb0ff', '#c9f3ff'], size: 21 }, // blue
  { from: 20, colors: ['#d1308a', '#ff6ec7', '#ffe0f4'], size: 22 }, // pink, sparks
] as const;

/** Name of each flame stage, for the streak pop-up. */
export const FLAME_NAME = ['Out', 'Small', 'Growing', 'Green', 'Blue', 'Max'] as const;

export function flameTier(streak: number): FlameTier {
  const n = Math.max(0, Math.floor(streak || 0));
  let i = 0;
  while (i + 1 < TIERS.length && n >= TIERS[i + 1].from) i++;
  return { tier: i as FlameTier['tier'], colors: TIERS[i].colors, size: TIERS[i].size };
}
