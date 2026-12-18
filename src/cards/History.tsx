import { useState } from 'react';
import { fmt } from '@/lib/fmt';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS, gainlingsFor } from '@/gainlings/rules';
import { Icon } from '@/components/Icons';
import { weightText } from './next.logic';
import { listed, planFor, planOwners, type PlanSet } from './history.logic';
import type { Ctx } from './ctx';

type Tpl = { equipment?: string; title?: string } | undefined;

// A changed value stands out: lime and ▲ when it goes up, coral and ▼ when it comes down.
function Mark({ d, children }: { d: -1 | 0 | 1; children: React.ReactNode }) {
  if (!d) return <>{children}</>;
  return (
    <span className={'rounded-md px-1 font-semibold ' + (d > 0 ? 'bg-[#b8f06a] text-[#14102b]' : 'bg-[#ffb4a8] text-[#14102b]')}>
      {children}<span aria-hidden="true"> {d > 0 ? '▲' : '▼'}</span><span className="sr-only"> ({d > 0 ? 'up' : 'down'})</span>
    </span>
  );
}

function Plan({ sets, tpl }: { sets: PlanSet[]; tpl: Tpl }) {
  const same = sets.every((s) => !s.dw && !s.dr);
  return (
    <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[.9em]">
      <span className="font-semibold">Next</span>
      {sets.map((s, j) => (
        <span key={j} className="font-num">
          {s.weight_kg ? <><Mark d={s.dw}>{weightText(s.weight_kg, tpl, fmt)}</Mark> × </> : null}
          <Mark d={s.dr}>{s.reps ?? '?'}{s.weight_kg ? '' : ' reps'}</Mark>{j < sets.length - 1 ? <span className="opacity-40"> ·</span> : null}
        </span>
      ))}
      {same && <span className="muted">same as this time</span>}
    </p>
  );
}

export function History({ ctx }: { ctx: Ctx }) {
  const { model, state } = ctx;
  const perHand = Object.fromEntries(model.exercises.map((x) => [x.templateId, x.perHand]));
  const [count, setCount] = useState(4);
  const recent = model.workouts.slice(0, count);
  const raw = new Map((state.workouts || []).map((w) => [w.id, w]));
  const owners = planOwners(state.workouts, state.routines);
  // Open the newest session that has a plan (else the newest), so next time's targets are in view.
  const first = (recent.find((w) => owners.has(w.id)) || recent[0])?.id;
  return (
    <section className="card" aria-labelledby="history-h">
      <h2 id="history-h">Recent sessions</h2>
      {!recent.length && <p className="muted">No sessions yet. Your history fills in as you train.</p>}
      {owners.size > 0 && <p className="muted mb-2 text-sm">The latest session of each routine shows its plan for next time. <Mark d={1}>Up</Mark> and <Mark d={-1}>down</Mark> mark what changes.</p>}
      <div className="grid gap-2">
        {recent.map((w) => {
          const rt = owners.get(w.id), rw = raw.get(w.id);
          const plan = rt && rw ? planFor(listed(rw.exercises), rt) : null;
          const pbs = w.exercises.filter((x) => x.pb).length;
          const hit = new Set(w.exercises.flatMap((x) => gainlingsFor(state.templates?.[x.templateId])));
          const worked = GAINLINGS.filter((g) => hit.has(g.id));
          return (
            <details key={w.id} open={w.id === first || undefined} className="rounded-[18px] bg-white/45 dark:bg-white/10">
              <summary className="flex cursor-pointer items-center justify-between gap-2 p-3">
                <span className="min-w-0">
                  <span className="block font-semibold">{w.title}</span>
                  <span className="muted block"><span className="font-num">{fmt.date(w.start)} · {fmt.min(w.minutes)} · {fmt.int(w.volume)} kg</span></span>
                </span>
                {plan && <span className="chip shrink-0">Next plan</span>}
                {pbs > 0 && <span className="chip chip-lime inline-flex shrink-0 items-center gap-1"><Icon name="pbs" size={16} /><span className="font-num">{pbs}</span><span className="sr-only"> PB</span></span>}
              </summary>
              <div className="grid gap-2 border-t border-ink/10 p-3">
                {worked.length > 0 && (
                  <ul className="flex flex-wrap gap-3" aria-label="Mites worked">
                    {worked.map((g) => <li key={g.id} title={g.name}><Gainling type={g.id} form="toned" still size={40} /><span className="sr-only">{g.name}</span></li>)}
                  </ul>
                )}
                {w.exercises.map((x, i) => (
                  <div key={i}>
                    <div className="font-semibold">{x.title} {x.pb && <span className="chip chip-lime inline-flex items-center align-middle"><Icon name="pbs" size={14} /><span className="sr-only">PB</span></span>}</div>
                    <p className="muted font-num text-[.8em]">{x.sets.map((s) => (s.weight == null ? s.reps + ' reps' : (perHand[x.templateId] ? fmt.perHand(s.weight) : fmt.kg(s.weight)) + ' × ' + s.reps)).join(' · ')}</p>
                    {plan?.[i] && <Plan sets={plan[i]!} tpl={state.templates?.[x.templateId] || { title: x.title }} />}
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </div>
      {model.workouts.length > count && <div className="mt-3 text-center"><button type="button" className="btn" onClick={() => setCount(count + 10)}>See more</button></div>}
    </section>
  );
}
