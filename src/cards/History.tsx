import { fmt } from '@/lib/fmt';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS, gainlingsFor } from '@/gainlings/rules';
import { Icon } from '@/components/Icons';
import type { Ctx } from './ctx';

export function History({ ctx }: { ctx: Ctx }) {
  const { model, state } = ctx;
  const perHand = Object.fromEntries(model.exercises.map((x) => [x.templateId, x.perHand]));
  const recent = model.workouts.slice(0, 8);
  return (
    <section className="card" aria-labelledby="history-h">
      <h2 id="history-h">Recent sessions</h2>
      {!recent.length && <p className="muted">No sessions yet. Your history fills in as you train.</p>}
      <div className="grid gap-2">
        {recent.map((w) => {
          const pbs = w.exercises.filter((x) => x.pb).length;
          const hit = new Set(w.exercises.flatMap((x) => gainlingsFor(state.templates?.[x.templateId])));
          const worked = GAINLINGS.filter((g) => hit.has(g.id));
          return (
            <details key={w.id} className="rounded-[18px] bg-white/45 dark:bg-white/10">
              <summary className="flex cursor-pointer items-center justify-between gap-2 p-3">
                <span className="min-w-0">
                  <span className="block font-semibold">{w.title}</span>
                  <span className="muted block"><span className="font-num text-[.85em]">{fmt.date(w.start)} · {fmt.min(w.minutes)} · {fmt.int(w.volume)} kg</span></span>
                </span>
                {pbs > 0 && <span className="chip chip-lime inline-flex shrink-0 items-center gap-1"><Icon name="pbs" size={16} /><span className="font-num text-[.85em]">{pbs}</span><span className="sr-only"> PB</span></span>}
              </summary>
              <div className="grid gap-2 border-t border-ink/10 p-3">
                {worked.length > 0 && (
                  <ul className="flex flex-wrap gap-3" aria-label="Gainlings worked">
                    {worked.map((g) => <li key={g.id} className="flex items-center gap-1"><Gainling type={g.id} form="toned" still size={40} /><span className="font-pixel text-sm">{g.name}</span></li>)}
                  </ul>
                )}
                {w.exercises.map((x, i) => (
                  <div key={i}>
                    <div className="font-semibold">{x.title} {x.pb && <span className="chip chip-lime inline-flex items-center align-middle"><Icon name="pbs" size={14} /><span className="sr-only">PB</span></span>}</div>
                    <p className="muted font-num text-[.8em]">{x.sets.map((s) => (s.weight == null ? s.reps + ' reps' : (perHand[x.templateId] ? fmt.perHand(s.weight) : fmt.kg(s.weight)) + ' × ' + s.reps)).join(' · ')}</p>
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
