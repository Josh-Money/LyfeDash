// Pure data and helpers for the sign-up screens (tests use them).
import type { RangeRow } from '@/lib/types';

/** The growth scene: when each form arrives (SIGNUP.md "Layer 1") and its line. */
export const GROWTH = [
  { form: 'scrawny', name: 'Scrawny', level: 1, when: 'Day one', line: 'Everyone starts here.' },
  { form: 'toned', name: 'Toned', level: 4, when: 'About week 3', line: 'Noobie gains are starting to take effect.' },
  { form: 'buff', name: 'Buff', level: 6, when: 'About week 9', line: 'Certified gym goer.' },
  { form: 'swole', name: 'Swole', level: 9, when: 'About week 24', line: 'Hitting PBs you never thought you would.' },
  { form: 'legend', name: 'Legend', level: 12, when: 'About a year', line: 'Dedication truly paid off.' },
] as const;

/** The explainer's bench press, 8 to 10 reps: what was lifted, and what the engine sets next (a test runs the real engine on it). */
export const DEMO_RANGE = { start: 8, end: 10 };
export const DEMO = [
  { kg: 60, did: [9, 9, 8], nextKg: 60, next: [9, 9, 9], step: '+1 rep', why: 'Your weakest set gets one more rep.' },
  { kg: 60, did: [10, 10, 9], nextKg: 60, next: [10, 10, 10], step: '+1 rep', why: 'One rep from 10 on every set.' },
  { kg: 60, did: [10, 10, 10], nextKg: 62.5, next: [8, 8, 8], step: '+2.5 kg', why: 'All sets hit 10. Weight goes up.' },
];

export type Range = { start: number; end: number };
/** The slider's top: 20 reps covers normal training; a lift that already goes higher gets the full 50 the server allows. */
export const repTop = (r: Range) => (r.end > 20 ? 50 : 20);
/** Moves one end of a range to n. The other end is pushed along rather than letting the two cross. */
export const setEnd = (r: Range, k: keyof Range, n: number): Range =>
  k === 'start' ? { start: n, end: Math.max(n, r.end) } : { start: Math.min(n, r.start), end: n };
/** The setup write's ranges: every row, edited or not. */
export const rangesOf = (rows: RangeRow[], edits: Record<number, Range>): Record<number, Range> =>
  Object.fromEntries(rows.map((r) => [r.exerciseIndex, edits[r.exerciseIndex] ?? { start: r.start, end: r.end }]));
