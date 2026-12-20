// The Compounds page: 4-week blocks for squat, bench and deadlift. Set up only when the user asks.
import { useState } from 'react';
import { setCompound, stopCompound } from '@/lib/data';
import { Dialog } from '@/components/Dialog';
import { fmt } from '@/lib/fmt';
import type { Compound, Lift } from '@/lib/types';
import { buildBody, compoundError, focusName, formDefaults, FOCUS, goalText, heavySets, LIFTS, setText, type LiftForm } from './compounds.logic';
import type { Ctx } from './ctx';

const liftName = (l: Lift) => LIFTS.find((x) => x.id === l)!.name;

function Form({ ctx, only, onClose }: { ctx: Ctx; only?: Lift; onClose: () => void }) {
  const { state } = ctx;
  const titles = new Map((state.routines || []).map((r) => [r.id, r.title]));
  const lifts = LIFTS.filter((l) => (only ? l.id === only : !(state.compounds || []).some((c) => c.lift === l.id)));
  const cands = (l: Lift) => state.compoundCandidates?.[l] || [];
  const [forms, setForms] = useState<Record<string, LiftForm>>(() => Object.fromEntries(lifts.map((l) => [l.id, formDefaults(cands(l.id), (state.compounds || []).find((c) => c.lift === l.id))])));
  const [errs, setErrs] = useState<Record<string, string>>({}), [done, setDone] = useState<Record<string, boolean>>({}), [busy, setBusy] = useState(false);
  const patch = (l: Lift, p: Partial<LiftForm>) => setForms((f) => ({ ...f, [l]: { ...f[l]!, ...p } }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const today = new Date().toISOString().slice(0, 10), e2: Record<string, string> = {}, d = { ...done };
    for (const l of lifts) {
      const f = forms[l.id]!;
      if (!f.on || d[l.id]) continue;
      const b = buildBody(f, today);
      if ('error' in b) { e2[l.id] = b.error; continue; }
      const r = await ctx.act(setCompound(l.id, b.body), { quiet: true });
      if (r.ok) d[l.id] = true; else e2[l.id] = compoundError(r.error.error, r.error.message);
    }
    setBusy(false); setDone(d); setErrs(e2);
    if (!Object.keys(e2).length) onClose();
  }

  const any = lifts.some((l) => forms[l.id]!.on);
  return (
    <Dialog label="cp-form-h" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-3">
        <h2 id="cp-form-h" className="h-pixel !mb-0 !text-2xl">{only ? liftName(only) : 'Set up Compounds'}</h2>
        {lifts.map((l) => {
          const f = forms[l.id]!, cs = cands(l.id), c = cs.find((x) => x.templateId === f.templateId);
          const key = (s: string) => 'cp-' + l.id + '-' + s;
          return (
            <fieldset key={l.id} className="grid gap-2 rounded-[18px] bg-white/45 p-3 dark:bg-white/10">
              <legend className="sr-only">{l.name}</legend>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{l.name}</span>
                {!cs.length ? <span className="muted text-sm">Not in your routines</span>
                  : !only && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-[#7fc42e]" checked={f.on} onChange={(e) => patch(l.id, { on: e.target.checked })} /> Include</label>}
              </div>
              {cs.length > 0 && f.on && (
                <>
                  <div className="grid gap-1">
                    <label htmlFor={key('ex')} className="text-sm font-semibold">Exercise</label>
                    <select id={key('ex')} className="field !w-full" value={f.templateId} disabled={!!only}
                      onChange={(e) => patch(l.id, { templateId: e.target.value, heavyRoutineId: cs.find((x) => x.templateId === e.target.value)?.suggestedHeavyRoutineId || '' })}>
                      {cs.map((x) => <option key={x.templateId} value={x.templateId}>{x.title}</option>)}
                    </select>
                  </div>
                  <div role="radiogroup" aria-label={l.name + ' focus'} className="grid gap-1">
                    {FOCUS.map((o) => (
                      <label key={o.id} className={'flex cursor-pointer items-start gap-2 rounded-xl px-2 py-1.5 text-sm ' + (f.focus === o.id ? 'bg-ink/10' : '')}>
                        <input type="radio" name={key('focus')} className="mt-0.5 size-4 accent-[#7fc42e]" checked={f.focus === o.id} onChange={() => patch(l.id, { focus: o.id })} />
                        <span><span className="font-semibold">{o.name}</span><span className="muted block">{o.blurb}</span></span>
                      </label>
                    ))}
                  </div>
                  {c && c.routineIds.length > 0 && (
                    <div className="grid gap-1">
                      <label htmlFor={key('day')} className="text-sm font-semibold">Heavy day</label>
                      <select id={key('day')} className="field !w-full" value={f.heavyRoutineId} onChange={(e) => patch(l.id, { heavyRoutineId: e.target.value })}>
                        {c.routineIds.map((id) => <option key={id} value={id}>{titles.get(id) || id}</option>)}
                      </select>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3">
                    <div className="grid gap-1"><label htmlFor={key('kg')} className="text-sm font-semibold">Goal (kg, optional)</label>
                      <input id={key('kg')} className="field" type="number" min="0" step="0.5" inputMode="decimal" value={f.goalKg} onChange={(e) => patch(l.id, { goalKg: e.target.value })} /></div>
                    <div className="grid gap-1"><label htmlFor={key('date')} className="text-sm font-semibold">By (optional)</label>
                      <input id={key('date')} className="field !w-44" type="date" value={f.goalDate} onChange={(e) => patch(l.id, { goalDate: e.target.value })} /></div>
                  </div>
                </>
              )}
              {done[l.id] && <p role="status" className="text-sm font-semibold">Saved</p>}
              {errs[l.id] && <p role="alert" className="err">{errs[l.id]}</p>}
            </fieldset>
          );
        })}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !any}>{only ? 'Save' : 'Set up'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function Weeks({ week }: { week: number }) {
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label={'Week ' + week + ' of 4'}>
      {[1, 2, 3, 4].map((w) => (
        <li key={w} aria-current={w === week ? 'step' : undefined}
          className={'grid h-9 place-items-center rounded-lg font-pixel text-base leading-none ' + (w < week ? 'bg-[#b8f06a] text-[#14102b]' : w === week ? 'bg-[#14102b] text-white dark:bg-white dark:text-[#14102b]' : 'bg-ink/10 text-muted')}>
          {w === 4 ? 'Deload' : 'Wk ' + w}
        </li>
      ))}
    </ol>
  );
}

function Block({ c, ctx, titles, onEdit, onOff }: { c: Compound; ctx: Ctx; titles: Map<string, string>; onEdit: () => void; onOff: () => void }) {
  const h = heavySets(c), id = 'cp-' + c.lift;
  return (
    <section className="card grid gap-3" aria-labelledby={id}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={id} className="!mb-0">{liftName(c.lift)}</h2>
        <span className="chip">{focusName(c.focus)}</span>
        <span className="muted min-w-0 flex-1 truncate text-sm">{c.title || ctx.state.templates?.[c.templateId]?.title}</span>
      </div>
      <p className="font-semibold">Week {c.week} of 4{c.week === 4 ? ' (deload)' : ''}</p>
      <Weeks week={c.week} />
      <div>
        <p className="mb-1 text-sm font-semibold">Heavy day: {titles.get(c.heavyRoutineId) || 'your routine'}</p>
        {c.thisWeek.warmup && c.thisWeek.warmup.length > 0 && <p className="muted text-sm">Warm-up: <span className="font-num">{c.thisWeek.warmup.map(setText).join(', ')}</span></p>}
        <p className="font-num">{h.sets.length ? h.sets.join(', ') : '–'}</p>
        {h.note && <p className="muted text-sm">{h.note}</p>}
      </div>
      {c.thisWeek.light && c.thisWeek.light.length > 0 && (
        <div>
          <p className="mb-1 text-sm font-semibold">Light day: {c.lightRoutineIds.map((r) => titles.get(r) || r).join(', ')}</p>
          <p className="font-num">{c.thisWeek.light.map(setText).join(', ')}</p>
        </div>
      )}
      <p className="text-sm"><span className="muted">Est. max</span> <span className="font-num font-semibold">{fmt.kg(c.max)}</span><span className="muted"> · </span>{goalText(c)}</p>
      <div className="flex gap-2"><button type="button" className="btn" onClick={onEdit}>Edit</button><button type="button" className="btn" onClick={onOff}>Turn off</button></div>
    </section>
  );
}

export function Compounds({ ctx }: { ctx: Ctx }) {
  const list = ctx.state.compounds || [];
  const titles = new Map((ctx.state.routines || []).map((r) => [r.id, r.title]));
  const [form, setForm] = useState<{ only?: Lift } | null>(null), [off, setOff] = useState<Lift | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  async function turnOff() {
    if (!off) return;
    setBusy(true); setErr('');
    const r = await ctx.act(stopCompound(off), { quiet: true });
    setBusy(false);
    if (r.ok) setOff(null); else setErr(compoundError(r.error.error, r.error.message));
  }
  const free = LIFTS.filter((l) => !list.some((c) => c.lift === l.id));
  return (
    <div className="grid gap-3" role="region" aria-label="Compounds">
      {!list.length ? (
        <section className="card grid justify-items-start gap-3">
          <p className="muted">4-week blocks for squat, bench and deadlift that take over their sets.</p>
          <button type="button" className="btn btn-primary" onClick={() => setForm({})}>Set up</button>
        </section>
      ) : (
        <>
          <div className="grid gap-3 min-[720px]:grid-cols-[repeat(auto-fit,minmax(20rem,1fr))]">
            {list.map((c) => <Block key={c.lift} c={c} ctx={ctx} titles={titles} onEdit={() => setForm({ only: c.lift })} onOff={() => { setErr(''); setOff(c.lift); }} />)}
          </div>
          {free.length > 0 && <div><button type="button" className="btn" onClick={() => setForm({})}>Add a lift</button></div>}
        </>
      )}
      {form && <Form ctx={ctx} only={form.only} onClose={() => setForm(null)} />}
      {off && (
        <Dialog label="cp-off-h" onClose={() => setOff(null)}>
          <h2 id="cp-off-h" className="h-pixel !text-2xl">Turn off {liftName(off)}?</h2>
          <p className="mb-3">Your sets go back to your old layout at your current strength.</p>
          {err && <p role="alert" className="err mb-2">{err}</p>}
          <div className="flex justify-end gap-2"><button type="button" className="btn" autoFocus onClick={() => setOff(null)}>Keep</button><button type="button" className="btn btn-primary" disabled={busy} onClick={turnOff}>Turn off</button></div>
        </Dialog>
      )}
    </div>
  );
}
