import type { Change } from '@/lib/types';

// "Bench 60 → 62.5 kg, you hit 3×8": old value struck through and dimmed, new value a lime pill with ▲. Other summaries stay plain text.
const OVL = /^(.+?) ([\d.,]+) → ([\d.,]+)( kg| lb| reps)?(.*)$/;
export function Summary({ c }: { c: Pick<Change, 'summary' | 'kind'> }) {
  const m = OVL.exec(c.summary);
  if (!m) return <>{c.summary}</>;
  return (
    <>
      <span>{m[1]}</span>{' '}
      <s className="font-num text-muted text-[.8em]">{m[2]}</s>{' '}
      <span className="font-num rounded-lg bg-[#b8f06a] px-2 py-px text-xs text-[#14102b]">{m[3]}{m[4]}{c.kind !== 'deload' && <span aria-label="up"> ▲</span>}</span>
      <span className="text-muted">{m[5]}</span>
    </>
  );
}
