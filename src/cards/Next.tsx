import { useState } from 'react';
import { answerPrompt, setupRoutine } from '@/lib/data';
import { fmt } from '@/lib/fmt';
import { Glyph } from '@/components/Icons';
import { defaultChoice, nextRoutine, rangeText, setText, validRange, weightText } from './next.logic';
import { errText, type Ctx } from './ctx';
import type { Prompt, RangeRow, State } from '@/lib/types';

const RANGE_ERR = 'Use whole numbers from 1 to 50, start no more than end';
type Rng = { start: string; end: string };

export function RangeInputs({ v, set, label, compact }: { v: Rng; set: (v: Rng) => void; label: string; compact?: boolean }) {
  return (
    <div className={'flex items-center gap-2 ' + (compact ? 'my-1' : 'my-2')}>
      {(['start', 'end'] as const).map((k, i) => (
        <span key={k} className="flex items-center gap-2">
          {i > 0 && <span className="muted">–</span>}
          <input className={'field' + (compact ? ' !w-16 text-center' : '')} type="number" min={1} max={50} step={1} inputMode="numeric" value={v[k]} aria-label={`${label} range ${k}`} onChange={(e) => set({ ...v, [k]: e.target.value })} />
        </span>
      ))}
    </div>
  );
}

// Runs the prompt's write; on success the new State drops this prompt, so there is nothing to reset.
export function useRun(ctx: Ctx) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const run = async (p: Promise<State | null>) => {
    setBusy(true); setErr('');
    const r = await ctx.act(p, { quiet: true });
    if (!r.ok) { setBusy(false); setErr(errText(r)); }
    return r.ok;
  };
  return { busy, err, setErr, run };
}
export const Err = ({ msg }: { msg: string }) => (msg ? <p role="alert" className="err my-1">{msg}</p> : null);

function Stall({ p, ctx }: { p: Prompt; ctx: Ctx }) {
  const pl = p.payload, tpl = ctx.state.templates[p.template_id || ''];
  const canDeload = !!(pl.deload && pl.deload.length);
  const [choice, setChoice] = useState<'deload' | 'hold' | 'range'>(defaultChoice(pl));
  const [rng, setRng] = useState<Rng>({ start: String(pl.range?.start ?? ''), end: String(pl.range?.end ?? '') });
  const { busy, err, setErr, run } = useRun(ctx);
  const opts = [
    ['deload', 'Deload', canDeload ? 'Drop to ' + pl.deload!.map((t) => weightText(t.weight_kg, tpl, fmt) + ' × ' + t.reps).join(', ') : null],
    ['hold', 'Hold', 'Keep the targets as they are'], ['range', 'Change range', 'Try a new rep range'],
  ] as const;
  function confirm() {
    if (choice !== 'range') return run(answerPrompt(p.id, { choice }));
    if (!validRange(rng.start, rng.end)) return setErr(RANGE_ERR);
    run(answerPrompt(p.id, { choice, range: { start: +rng.start, end: +rng.end } }));
  }
  return (
    <div className="mb-4 rounded-[18px] bg-white/40 p-3 dark:bg-white/10">
      <h3>{pl.title} has stalled for {pl.count} sessions</h3>
      <p className="muted mb-2">No extra rep or weight in that time. Pick what happens next. Nothing is written until you confirm.</p>
      {opts.map(([v, name, text]) => text == null ? null : (
        <label key={v} className="flex cursor-pointer items-start gap-2 py-1">
          <input type="radio" name={'nx-' + p.id} value={v} checked={choice === v} disabled={busy} onChange={() => setChoice(v)} className="mt-1.5 size-4 accent-[#7fc42e]" />
          <span><b>{name}</b> <span className="text-muted">{text}</span></span>
        </label>
      ))}
      {choice === 'range' && <RangeInputs v={rng} set={setRng} label={pl.title} />}
      <Err msg={err} />
      <button type="button" className="btn btn-primary mt-2" disabled={busy} onClick={confirm}>Confirm</button>
    </div>
  );
}

function NewExercise({ p, ctx }: { p: Prompt; ctx: Ctx }) {
  const pl = p.payload, rt = ctx.state.routines.find((r) => r.id === p.routine_id);
  const [rng, setRng] = useState<Rng>({ start: String(pl.suggestion?.start ?? ''), end: String(pl.suggestion?.end ?? '') });
  const { busy, err, setErr, run } = useRun(ctx);
  return (
    <div className="mb-4 rounded-[18px] bg-white/40 p-3 dark:bg-white/10">
      <h3>New in {rt ? rt.title : 'your routine'}: {pl.title}. Rep range?</h3>
      <RangeInputs v={rng} set={setRng} label={pl.title} />
      <Err msg={err} />
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => {
        if (!validRange(rng.start, rng.end)) return setErr(RANGE_ERR);
        run(answerPrompt(p.id, { choice: 'range', range: { start: +rng.start, end: +rng.end } }));
      }}>Save</button>
    </div>
  );
}

// onNo (the guided flow): "Not this one" just moves on and the prompt stays open for Home; onDone runs after Turn on was saved.
export function Setup({ p, ctx, onNo, onDone }: { p: Prompt; ctx: Ctx; onNo?: () => void; onDone?: () => void }) {
  const pl = p.payload, rows: RangeRow[] = pl.rows || [];
  const [ranges, setRanges] = useState<Record<number, Rng>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const { busy, err, setErr, run } = useRun(ctx);
  const val = (r: RangeRow): Rng => ranges[r.exerciseIndex] || { start: String(r.start), end: String(r.end) };
  function send(on: boolean) {
    const out: Record<number, { start: number; end: number }> = {};
    if (on) for (const r of rows) {
      const v = val(r);
      if (!validRange(v.start, v.end)) { setEditing(r.exerciseIndex); return setErr(RANGE_ERR); }
      out[r.exerciseIndex] = { start: +v.start, end: +v.end };
    }
    run(setupRoutine(p.routine_id || pl.routineId || '', { enabled: on, ranges: out })).then((ok) => { if (ok && onDone) onDone(); });
  }
  return (
    <div className="mb-4 rounded-[18px] bg-white/40 p-3 dark:bg-white/10">
      <h3>{rows.length ? 'Set up ' + pl.title : pl.title + ': Ranges already set'}</h3>
      {rows.length > 0 && (
        <>
          <p className="muted mb-2">Tap an exercise to change its rep range.</p>
          <ul>
            {rows.map((r) => (
              <li key={r.exerciseIndex}>
                <button type="button" className="flex min-h-10 w-full items-center justify-between gap-2 rounded-[14px] px-2 text-left hover:bg-white/40" disabled={busy} aria-expanded={editing === r.exerciseIndex}
                  onClick={() => setEditing(editing === r.exerciseIndex ? null : r.exerciseIndex)}>
                  <span>{r.title}</span>
                  <span className="flex items-center gap-2"><b className="font-num underline decoration-dashed decoration-2 underline-offset-4">{val(r).start}–{val(r).end}</b><Glyph name="pencil" size={14} /></span>
                </button>
                {editing === r.exerciseIndex && <RangeInputs v={val(r)} set={(v) => setRanges({ ...ranges, [r.exerciseIndex]: v })} label={r.title} />}
              </li>
            ))}
          </ul>
        </>
      )}
      <Err msg={err} />
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => send(true)}>{onNo || !rows.length ? 'Turn on' : 'Looks right'}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => (onNo ? onNo() : send(false))}>{onNo ? 'Not this one' : 'Not now'}</button>
      </div>
    </div>
  );
}

export function Next({ ctx }: { ctx: Ctx }) {
  const st = ctx.state;
  const body = () => {
    if (!st.sync?.firstSyncAt) return <p className="muted">Reading your Hevy history…</p>;
    const open = st.prompts || [];
    const setups = open.filter((p) => p.kind === 'range_setup');
    const rt = nextRoutine(st.routines, Date.now());
    return (
      <>
        {open.map((p) => p.kind === 'stall' ? <Stall key={p.id} p={p} ctx={ctx} /> : p.kind === 'new_exercise' ? <NewExercise key={p.id} p={p} ctx={ctx} /> : null)}
        {setups.map((p) => <Setup key={p.id} p={p} ctx={ctx} />)}
        {rt ? (
          <>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <b className="text-lg">{rt.title}</b>
              <span className="muted">{rt.lastPerformed ? 'Last done ' + fmt.rel(new Date(rt.lastPerformed)) : 'Not done yet'}</span>
            </div>
            {(rt.data?.exercises || []).map((e, i) => {
              const tpl = st.templates[e.exercise_template_id];
              return (
                <div key={i} className="mt-2 rounded-[18px] bg-white/40 px-3 py-2 dark:bg-white/10">
                  <h3 className="text-base">{tpl?.title || e.title || 'Exercise'}</h3>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {(e.sets || []).map((s, j) => (
                      <span key={j} className={'font-num text-sm ' + (s.type === 'warmup' ? 'text-muted' : '')}>
                        {setText(s, tpl, fmt)}{rangeText(s) && <span className="text-muted"> · {rangeText(s)}</span>}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </>
        ) : !setups.length && <p className="muted">{st.routines.length ? 'No routine is on yet. Set up a routine to get targets.' : 'Make a routine in Hevy to get targets.'}</p>}
      </>
    );
  };
  return <section className="card" aria-labelledby="nx-h"><h2 id="nx-h">Next session</h2>{body()}</section>;
}
