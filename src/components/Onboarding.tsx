// The guided first-run flow (SIGNUP.md): growth -> weekly goal -> how overload works -> routines. Full screen, no nav.
// The server saves three steps (grow, goal, routines); the overload screen opens the routines step and is client-only.
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { errText, type Ctx } from '@/cards/ctx';
import { Glyph, Icon } from '@/components/Icons';
import { GOAL_MAX, GOAL_MIN } from '@/gainlings/rules';
import { finishOnboarding, onboardingStep, setGoal, setupRoutine, syncNow } from '@/lib/data';
import type { Prompt, State } from '@/lib/types';
import { Growth } from './OnboardingGrowth';
import { Overload } from './OnboardingOverload';
import { rangesOf, repTop, setEnd, type Range } from './onboarding.logic';

const SLOW_MS = 90000, DAY = 86400000;
const clamp = (n: number) => Math.max(GOAL_MIN, Math.min(GOAL_MAX, Math.round(n) || 3));
const SCREENS = [['grow', 'Growth'], ['goal', 'Goal'], ['explain', 'Overload'], ['routines', 'Routines']] as const;

/** Where the user is: one block per screen across the full width. */
function Stepper({ at }: { at: number }) {
  return (
    <ol className="ob-steps" aria-label="Sign-up progress">
      {SCREENS.map(([id, label], i) => <li key={id} aria-current={i === at ? 'step' : undefined} className={i < at ? 'ob-done' : ''}><i aria-hidden="true" />{label}</li>)}
    </ol>
  );
}

/** The bottom bar, and the floor the Mites stand on: Back on the left, the way on at the right. */
function Foot({ back, busy, children }: { back?: () => void; busy?: boolean; children: ReactNode }) {
  return (
    <footer className="ob-foot">
      {back && <button type="button" className="ob-link" disabled={busy} onClick={back}><Glyph name="left" size={14} />Back</button>}
      <div className="ml-auto flex items-center gap-3">{children}</div>
    </footer>
  );
}

function Grow({ ctx }: { ctx: Ctx }) {
  const sync = ctx.state.sync, [slow, setSlow] = useState(false), [tries, setTries] = useState(0), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), SLOW_MS); return () => clearTimeout(t); }, []);
  const synced = !!sync?.firstSyncAt, failed = !synced && !sync?.running, p = sync?.progress;
  const go = () => ctx.act(onboardingStep('goal'));
  async function retry() {
    setBusy(true); setMsg('');
    const r = await ctx.act(syncNow(), { quiet: true });
    setBusy(false);
    // A failed retry answers 500, so count every try except a rate-limited one (it never ran).
    const limited = !r.ok && r.error?.status === 429;
    if (!limited) setTries((t) => t + 1);
    if (!r.ok) setMsg(limited ? 'Wait a minute and try again.' : errText(r));
  }
  const counter = !p || p.total === 0 ? 'Reading your history…' : p.total ? <>Reading your history… <span className="font-num">{p.done}</span> of <span className="font-num">{p.total}</span> workouts</> : <><span className="font-num">{p.done}</span> workouts read</>;
  return (
    <>
      <Growth />
      <Foot>
        <div role="status" className="mr-auto min-w-0 text-sm">
          {failed ? <p className="ob-err">{msg || "Couldn't read your Hevy history"}</p>
            : synced ? <p>Your history is in</p>
            : <><p data-testid="sync-counter">{counter}</p>{slow && <p>This is taking a while. Keep going and we'll finish in the background.</p>}</>}
        </div>
        {failed && tries >= 1 && <button type="button" className="ob-link" onClick={go}>Continue anyway</button>}
        {failed ? <button type="button" className="btn btn-primary ob-btn" disabled={busy} onClick={retry}>Try again</button>
          : synced || slow ? <button type="button" className="btn btn-primary ob-btn" onClick={go}>Continue</button> : null}
        {!synced && !(slow && !failed) && !(failed && tries >= 1) && <button type="button" className="ob-link" onClick={go}>Skip</button>}
      </Foot>
      {!failed && !synced && !!p?.total && <div aria-hidden="true" className="ob-read" style={{ width: Math.min(100, p.done / p.total * 100) + '%' }} />}
    </>
  );
}

function Goal({ ctx }: { ctx: Ctx }) {
  const st = ctx.state, [n, setN] = useState(() => clamp(flow.goal ?? st.onboarding?.suggestedGoal ?? 3)), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  async function next() {
    setBusy(true); setErr(''); flow.goal = n;
    let r = await ctx.act(setGoal(n, true), { quiet: true });
    // No routines to set up (and the history is read): this was the last step.
    if (r.ok) r = await ctx.act(!st.routines.length && st.sync?.firstSyncAt ? finishOnboarding() : onboardingStep('routines'), { quiet: true });
    if (!r.ok) { setBusy(false); setErr(errText(r)); }
  }
  return (
    <>
      <div className="flex flex-1 flex-col items-center pb-5 text-center">
        <h1 tabIndex={-1} className="ob-title">How many sessions a week?</h1>
        <p className="ob-lead">Hit your goal and all six Mites earn XP. Pick a number you can keep.</p>
        <div className="my-auto flex items-center justify-center gap-5 py-6 sm:gap-12" role="group" aria-label="Weekly goal">
          <button type="button" className="ob-square" aria-label="Lower weekly goal" disabled={busy || n <= GOAL_MIN} onClick={() => setN(n - 1)}>−</button>
          <b key={n} data-testid="goal-n" className="ob-slam ob-number" aria-live="polite">{n}</b>
          <button type="button" className="ob-square" aria-label="Raise weekly goal" disabled={busy || n >= GOAL_MAX} onClick={() => setN(n + 1)}>+</button>
        </div>
        <div className="ob-week" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => <span key={i} className={i < n ? 'ob-day-on' : ''}>{i < n && <Icon name="lifts" size={32} />}</span>)}
        </div>
        {err && <p role="alert" className="ob-err mt-3">{err}</p>}
      </div>
      <Foot busy={busy} back={() => { flow.goal = n; ctx.act(onboardingStep('grow')); }}>
        <button type="button" className="btn btn-primary ob-btn" disabled={busy} onClick={next}>Next</button>
      </Foot>
    </>
  );
}

// Routines to offer: those with a setup prompt, done in the last 60 days (all of them with no history), newest first.
function pick(st: State) {
  const setups = new Map<string, Prompt>((st.prompts || []).filter((p) => p.kind === 'range_setup').map((p) => [p.routine_id, p]));
  const at = (r: State['routines'][number]) => (r.lastPerformed ? Date.parse(r.lastPerformed) : 0);
  const mine = st.routines.filter((r) => setups.has(r.id)).sort((a, b) => at(b) - at(a));
  const cut = Date.now() - 60 * DAY, fresh = !st.workouts?.length ? mine : mine.filter((r) => at(r) >= cut);
  const out = (l: typeof mine) => l.map((r) => ({ title: r.title, p: setups.get(r.id)! }));
  return { recent: out(fresh), older: out(mine.filter((r) => !fresh.includes(r))) };
}

// Where the user is in the flow, and the rep ranges they changed (by routine, then exercise index). Module scope, so going Back and on again keeps it.
type Flow = { goal: number | null; lists: ReturnType<typeof pick> | null; i: number; more: boolean; on: Record<string, boolean>; edits: Record<string, Record<number, Range>>; seen: boolean };
const empty = (): Flow => ({ goal: null, lists: null, i: 0, more: false, on: {}, edits: {}, seen: false });
const flow = empty();
export const resetFlow = (at: Partial<Flow> = {}) => Object.assign(flow, empty(), at);

/** A rep range as a bar with a handle at each end: drag one, tap the bar, or use the arrow keys. */
function RepRange({ r, label, busy, set }: { r: Range; label: string; busy: boolean; set: (r: Range) => void }) {
  const [top] = useState(() => repTop(r)), at = (n: number) => (n - 1) / (top - 1);
  const end = (k: keyof Range, word: string) => (
    <input type="range" className={'ob-end ob-' + k} min={1} max={top} value={r[k]} disabled={busy} aria-label={`${word} reps for ${label}`} onChange={(e) => set(setEnd(r, k, +e.target.value))} />
  );
  // A tap on the bar itself (not a handle) brings the nearer end there.
  const tap = (e: MouseEvent<HTMLDivElement>) => {
    if (busy || e.target !== e.currentTarget) return;
    const b = e.currentTarget.getBoundingClientRect(), n = Math.round(1 + Math.max(0, Math.min(1, (e.clientX - b.left - 24) / (b.width - 48))) * (top - 1));
    set(setEnd(r, Math.abs(n - r.start) < Math.abs(n - r.end) ? 'start' : 'end', n));
  };
  return (
    <div className="ob-range" style={{ '--a': at(r.start), '--b': at(r.end), '--n': top - 1 } as CSSProperties} onClick={tap}>
      <i aria-hidden="true" />{end('start', 'Lowest')}{end('end', 'Highest')}
    </div>
  );
}

function Routines({ ctx, onBack }: { ctx: Ctx; onBack: () => void }) {
  const synced = !!ctx.state.sync?.firstSyncAt;
  // The list is fixed once the history is read, so "2 of 4" stays stable while State updates (turned-on routines stay in it).
  const [lists, setLists] = useState(() => flow.lists ?? (synced ? pick(ctx.state) : null));
  useEffect(() => { if (synced && !lists) setLists(pick(ctx.state)); }, [synced]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { flow.lists = lists; }, [lists]);
  const { recent, older } = lists ?? { recent: [], older: [] };
  const [more, setMore] = useState(flow.more), [i, setI] = useState(flow.i), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [edits, setEdits] = useState(flow.edits);
  useEffect(() => { flow.edits = edits; }, [edits]);
  useEffect(() => { flow.i = i; flow.more = more; scrollTo(0, 0); }, [i, more]);
  const list = more ? [...recent, ...older] : recent, cur = list[i], rows = cur?.p.payload.rows ?? [], id = cur?.p.routine_id;
  const ranges = rangesOf(rows, edits[id] ?? {});
  const finish = () => ctx.act(finishOnboarding());
  const next = () => (i + 1 >= list.length ? finish() : setI(i + 1));
  async function save(on: boolean) {
    // "Not this one" only writes when the routine was turned on earlier in the flow; otherwise it just moves on.
    if (on || flow.on[id]) {
      setBusy(true); setErr('');
      const r = await ctx.act(setupRoutine(id, { enabled: on, ranges: on ? ranges : {} }), { quiet: true });
      setBusy(false);
      if (!r.ok) return setErr(errText(r));
      flow.on[id] = on;
    }
    next();
  }
  useEffect(() => { if (lists && !lists.recent.length && !lists.older.length) finish(); }, [lists]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div key={i} className="flex flex-1 flex-col pb-5">
        {!synced ? <h1 tabIndex={-1} className="ob-title my-auto text-center">Still reading your history. Your routines will be on Home when it is done.</h1> : cur ? (
          <>
            <p data-testid="routine-progress">Routine <span className="font-num">{i + 1}</span> of <span className="font-num">{list.length}</span></p>
            <h1 tabIndex={-1} className="ob-title">{cur.title}</h1>
            <p className="ob-lead">{rows.length ? 'Drag the handles to set your reps. Hit the top number on every set and we add weight.' : 'Ranges already set. Turn it on and we take it from there.'}</p>
            {flow.on[id] && <p data-testid="routine-on" className="mt-2 font-semibold">This one is on. Turn on again to save new ranges.</p>}
            {rows.length > 0 && (
              <ul className="ob-rows">
                {rows.map((r) => {
                  const v = ranges[r.exerciseIndex], set = (x: Range) => setEdits({ ...edits, [id]: { ...edits[id], [r.exerciseIndex]: x } });
                  return (
                    <li key={r.exerciseIndex} className="ob-row">
                      <p className="flex items-baseline justify-between gap-3"><span className="font-semibold">{r.title}</span><span className="shrink-0 text-sm"><b data-testid="reps" className="font-num text-2xl font-medium">{v.start}–{v.end}</b> reps</span></p>
                      <RepRange r={v} label={r.title} busy={busy} set={set} />
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : <h1 tabIndex={-1} className="ob-title my-auto text-center">No routines done in the last 60 days</h1>}
        {synced && !more && older.length > 0 && <button type="button" className="ob-link mt-3 self-start" onClick={() => setMore(true)}>Show <span className="font-num">{older.length}</span> older routine{older.length === 1 ? '' : 's'}</button>}
        {synced && cur && i + 1 < list.length && <button type="button" className="ob-link mt-1 self-start" disabled={busy} onClick={finish}>Skip the rest</button>}
      </div>
      <Foot busy={busy} back={() => (i > 0 ? setI(i - 1) : onBack())}>
        {err && <p role="alert" className="ob-err">{err}</p>}
        {synced && cur ? (
          <>
            <button type="button" className="ob-link" disabled={busy} onClick={() => save(false)}>Not this one</button>
            <button type="button" className="btn btn-primary ob-btn" disabled={busy} onClick={() => save(true)}>Turn on</button>
          </>
        ) : <button type="button" className="btn btn-primary ob-btn" onClick={finish}>Go to Home</button>}
      </Foot>
    </>
  );
}

export function Onboarding({ ctx, preview }: { ctx: Ctx; preview?: boolean }) {
  const step = ctx.state.onboarding?.step || 'grow', [seen, setSeen] = useState(flow.seen);
  const show = (s: boolean) => { flow.seen = s; setSeen(s); };
  const screen = step === 'routines' ? (seen ? 'routines' : 'explain') : step === 'goal' ? 'goal' : 'grow';
  const ref = useRef<HTMLElement>(null), first = useRef(true);
  // A new screen starts at the top with its heading focused, so a screen reader hears where it is.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    scrollTo(0, 0);
    ref.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }, [screen]);
  return (
    <main ref={ref} data-testid="onboarding" data-step={step} data-screen={screen} className="ob">
      <Stepper at={SCREENS.findIndex(([id]) => id === screen)} />
      {preview && <p className="text-sm">Preview: nothing is saved. <a className="underline" href="#/settings">Leave preview</a></p>}
      <section key={screen} className="ob-screen">
        {screen === 'grow' ? <Grow ctx={ctx} /> : screen === 'goal' ? <Goal ctx={ctx} /> : screen === 'routines' ? <Routines ctx={ctx} onBack={() => show(false)} /> : (
          <>
            <Overload />
            <Foot back={() => ctx.act(onboardingStep('goal'))}><button type="button" className="btn btn-primary ob-btn" onClick={() => show(true)}>Choose routines</button></Foot>
          </>
        )}
      </section>
    </main>
  );
}
