import { useState } from 'react';
import { redo, undo } from '@/lib/data';
import { fmt } from '@/lib/fmt';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS, gainlingsFor } from '@/gainlings/rules';
import { HevyMark } from '@/components/HevyMark';
import { Icon } from '@/components/Icons';
import { weightText } from './next.logic';
import { Summary } from './Changes';
import { actionFor, changeFor, hevyRoutineUrl, listed, planFor, strayEdits, planOwners, rangesOf, type PlanSet } from './history.logic';
import { errText, type Ctx } from './ctx';
import type { Change } from '@/lib/types';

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

// One planned set; a target that stays the same is muted so the changes stand out.
function Planned({ s, tpl }: { s: PlanSet; tpl: Tpl }) {
  return (
    <span className={s.dw || s.dr ? '' : 'text-muted'}>
      {s.weight_kg ? <><span className="whitespace-nowrap"><Mark d={s.dw}>{weightText(s.weight_kg, tpl, fmt)}</Mark> ×</span> </> : null}
      <span className="whitespace-nowrap"><Mark d={s.dr}>{s.reps ?? '?'}{s.weight_kg ? '' : ' reps'}</Mark></span>
    </span>
  );
}

type Done = { weight: number | null; reps: number | null };

// One exercise as a set-by-set table: what was done, and (for the latest session of a routine) next time's targets beside it.
function SetTable({ title, sets, label, plan, tpl }: { title: string; sets: Done[]; label: (s: Done) => string; plan: PlanSet[] | null | undefined; tpl: Tpl }) {
  const rows = Math.max(sets.length, plan?.length || 0);
  const cell = 'border-t border-dashed border-ink/10 py-1 pr-3 align-baseline';
  return (
    <table className="font-num w-full text-left text-[.9em] min-[420px]:text-base">
      <caption className="sr-only">{title}</caption>
      <thead>
        <tr className="muted text-xs">
          <th scope="col" className="pb-1 pr-3 font-semibold"><span className="sr-only">Set</span></th>
          <th scope="col" className="min-w-[7.5rem] pb-1 pr-3 font-semibold">{plan ? 'This time' : 'Done'}</th>
          {plan && <th scope="col" className="w-full pb-1 font-semibold">Next</th>}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, j) => (
          <tr key={j}>
            <th scope="row" className={cell + ' muted text-xs font-normal'}>{j + 1}</th>
            <td className={cell + ' whitespace-nowrap'}>{sets[j] ? label(sets[j]!) : <span className="muted">–</span>}</td>
            {plan && <td className={cell}>{plan[j] ? <Planned s={plan[j]!} tpl={tpl} /> : <span className="muted">–</span>}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ExUndo({ c, ctx }: { c: Change; ctx: Ctx }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const a = actionFor(c);
  if (!a) return null;
  async function go() {
    setBusy(true); setErr('');
    const r = await ctx.act((a === 'redo' ? redo : undo)(c.id), { quiet: true });
    setBusy(false);
    if (!r.ok) setErr(errText(r));
  }
  return (
    <>
      <button type="button" className="btn min-h-8 shrink-0 text-xs" disabled={busy} aria-label={(a === 'redo' ? 'Redo: ' : 'Undo: ') + c.summary} onClick={go}>{a === 'redo' ? 'Redo' : 'Undo'}</button>
      {err && <p role="alert" className="err basis-full">{err}</p>}
    </>
  );
}

export function History({ ctx }: { ctx: Ctx }) {
  const { model, state } = ctx;
  const perHand = Object.fromEntries(model.exercises.map((x) => [x.templateId, x.perHand]));
  const [count, setCount] = useState(4);
  const recent = model.workouts.slice(0, count);
  const raw = new Map((state.workouts || []).map((w) => [w.id, w]));
  const owners = planOwners(state.workouts, state.routines);
  const blocks = new Set((state.compounds || []).map((c) => c.templateId));
  const routineById = new Map((state.routines || []).map((r) => [r.id, r]));
  // Edits made outside a session sit on their exercise's row above; the few with no row to sit on are listed after the sessions.
  const rows = recent.flatMap((w) => { const rt = owners.get(w.id), rw = raw.get(w.id); return rt && rw ? [{ routineId: rt.id, since: rw.start_time, templateIds: new Set(w.exercises.map((x) => x.templateId)) }] : []; });
  const strays = strayEdits(state.changes, rows, Date.now());
  return (
    <section className="card" aria-labelledby="history-h">
      <h2 id="history-h">Recent sessions</h2>
      {!recent.length && <p className="muted">No sessions yet. Your history fills in as you train.</p>}
      {owners.size > 0 && <p className="muted mb-2 text-sm">The latest session of each routine shows its plan for next time, set by set. <Mark d={1}>Up</Mark> and <Mark d={-1}>down</Mark> mark what changes; grey means the same.</p>}
      <div className="grid gap-2">
        {recent.map((w) => {
          const rt = owners.get(w.id), rw = raw.get(w.id);
          const plan = rt && rw ? planFor(listed(rw.exercises), rt) : null;
          const routine = rw?.routine_id ? routineById.get(rw.routine_id) : undefined;
          const ranges = rangesOf(routine);
          const pbs = w.exercises.filter((x) => x.pb).length;
          const hit = new Set(w.exercises.flatMap((x) => gainlingsFor(state.templates?.[x.templateId])));
          const worked = GAINLINGS.filter((g) => hit.has(g.id));
          return (
            <div key={w.id} className="relative">
            <details className="rounded-[18px] bg-white/45 dark:bg-white/10">
              <summary className={'flex cursor-pointer flex-wrap items-center gap-2 p-3' + (routine ? ' min-[720px]:pr-32' : '')}>
                <span className={'min-w-0 basis-full min-[720px]:flex-1 min-[720px]:basis-0' + (routine ? ' pr-10 min-[720px]:pr-0' : '')}>
                  <span className="block font-semibold">{w.title}</span>
                  <span className="muted block"><span className="font-num">{fmt.date(w.start)} · {fmt.min(w.minutes)} · {fmt.int(w.volume)} kg</span></span>
                </span>
                {plan && <span className="chip shrink-0 dark:bg-white/10 dark:font-medium dark:text-ink/80">Next plan</span>}
                {pbs > 0 && <span className="chip chip-lime inline-flex shrink-0 items-center gap-1"><Icon name="pbs" size={16} /><span className="font-num">{pbs}</span><span className="sr-only"> PB</span></span>}
              </summary>
              <div className="grid gap-2 border-t border-ink/10 p-3">
                {worked.length > 0 && (
                  <ul className="flex flex-wrap gap-3" aria-label="Mites worked">
                    {worked.map((g) => <li key={g.id} title={g.name}><Gainling type={g.id} form="toned" still size={40} /><span className="sr-only">{g.name}</span></li>)}
                  </ul>
                )}
                {w.exercises.map((x, i) => (
                  <div key={i} className="rounded-[14px] bg-white/50 px-3 py-2 dark:bg-white/5">
                    <div className="mb-1 flex flex-wrap items-start justify-between gap-x-2 gap-y-1 font-semibold">
                      <span className="min-w-0 flex-1">{x.title} {ranges.has(x.templateId) && <span className="muted ml-1 font-normal"><span className="font-num">{ranges.get(x.templateId)}</span> reps</span>} {x.pb && <span className="chip chip-lime inline-flex items-center align-middle"><Icon name="pbs" size={14} /> PB</span>} {blocks.has(x.templateId) && <a href="#/compounds" className="chip inline-flex items-center align-middle no-underline" aria-label="Block: see Compounds">Block</a>}</span>
                      {(() => { const c = changeFor(state.changes, w.id, x.templateId, rt && rw ? { routineId: rt.id, since: rw.start_time } : undefined); return c && <ExUndo c={c} ctx={ctx} />; })()}
                    </div>
                    <SetTable
                      title={x.title}
                      sets={x.sets}
                      label={(s) => (s.weight == null ? s.reps + ' reps' : (perHand[x.templateId] ? fmt.perHand(s.weight) : fmt.kg(s.weight)) + ' × ' + s.reps)}
                      plan={plan?.[i]}
                      tpl={state.templates?.[x.templateId] || { title: x.title }}
                    />
                  </div>
                ))}
              </div>
            </details>
            {/* Beside the summary, not in it: a link inside a summary is hidden from some screen readers. */}
            {routine && <a href={hevyRoutineUrl(routine.id, matchMedia('(pointer: coarse)').matches)} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + routine.title + ' in Hevy'} title={'Open ' + routine.title + ' in Hevy'} data-testid="open-hevy"
              className="absolute top-1 right-1 inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-[14px] text-sm font-semibold text-ink transition-colors hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-ink min-[720px]:top-3 min-[720px]:right-2 min-[720px]:px-2 dark:hover:bg-white/10">
              <span className="hidden min-[720px]:inline">Open in</span><HevyMark className="h-5 w-auto" />
            </a>}
            </div>
          );
        })}
      </div>
      {strays.length > 0 && (
        <div className="mt-3" data-testid="stray-edits">
          <h3 className="mb-1 text-sm">Changes to exercises not shown above</h3>
          <ul className="grid gap-1.5">{strays.map((c) => <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm"><span className="min-w-0 flex-1"><Summary c={c} /></span><ExUndo c={c} ctx={ctx} /></li>)}</ul>
        </div>
      )}
      {model.workouts.length > count && <div className="mt-3 text-center"><button type="button" className="btn" onClick={() => setCount(count + 10)}>See more</button></div>}
    </section>
  );
}
