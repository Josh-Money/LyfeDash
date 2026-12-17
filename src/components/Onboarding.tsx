// The guided first-run flow (SIGNUP.md): how they grow -> pick your world (client-only) -> weekly goal -> routines (opens with a one-screen overload explainer). Full screen, no nav.
import { useEffect, useState, type ReactNode } from 'react';
import { Setup } from '@/cards/Next';
import { errText, type Ctx } from '@/cards/ctx';
import { BackgroundPicker } from '@/components/BackgroundPicker';
import { Glyph } from '@/components/Icons';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS, GOAL_MAX, GOAL_MIN } from '@/gainlings/rules';
import { finishOnboarding, onboardingStep, setGoal, setupRoutine, syncNow } from '@/lib/data';
import type { Prompt, State } from '@/lib/types';

// Text-only step links: pixel font with an arrow, an underline on hover/focus. No pill or box.
const NAV = 'font-pixel inline-flex min-h-11 items-center gap-2 px-1 text-xl underline-offset-4 decoration-2 hover:underline focus-visible:underline disabled:opacity-50';
const SLOW_MS = 90000, STEP_MS = 2400, DAY = 86400000;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (n: number) => Math.max(GOAL_MIN, Math.min(GOAL_MAX, Math.round(n) || 3));

// One line of the rule per form; the last two are the Legend teaser and the finish.
const PARADE = [
  { form: 'scrawny', name: 'Scrawny', line: 'Everyone starts at level 1. Hit your rep targets to earn XP.' },
  { form: 'toned', name: 'Toned', line: 'Level 4, after a few weeks of steady training.' },
  { form: 'buff', name: 'Buff', line: 'Level 6. Beat your personal bests and hit your weekly goal.' },
  { form: 'swole', name: 'Swole', line: 'Level 9. Months of showing up.' },
  { form: 'legend', name: '?', line: 'Legend after about a year of steady training.' },
] as const;

function Parade({ done }: { done: boolean }) {
  const [at, setAt] = useState(() => (reduced() ? PARADE.length : 0));
  useEffect(() => {
    if (reduced() || at >= PARADE.length) return;
    const t = setTimeout(() => setAt(at + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [at]);
  const mini = (f: string, silhouette?: boolean) => <span className={silhouette ? 'brightness-0 dark:invert' : ''}><Gainling type="chest" form={f} size={96} still /></span>;
  if (at >= PARADE.length) return (
    <div data-testid="parade-end" className="text-center">
      <div className="flex flex-wrap justify-center gap-1" aria-hidden="true">{GAINLINGS.map((g) => <Gainling key={g.id} type={g.id} form="scrawny" size={56} still stripes={0} />)}</div>
      <p className="font-pixel mt-2 text-2xl">Your turn.</p>
      {reduced() && <ul className="mt-3 grid gap-2 text-left">{PARADE.map((s) => <li key={s.form}><b>{s.name}.</b> {s.line}</li>)}</ul>}
    </div>
  );
  const s = PARADE[at];
  return (
    <div className="flex flex-col items-center text-center" aria-live="polite">
      <div className="relative">{mini(s.form, s.form === 'legend')}{s.form === 'legend' && <b className="font-pixel absolute inset-0 grid place-items-center text-4xl font-normal text-ink">?</b>}</div>
      <p className="font-pixel text-2xl">{s.name}</p>
      <p className="max-w-xs">{s.line}</p>
    </div>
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
  const counter = synced || !p || p.total === 0 ? 'Reading your history…' : p.total ? <>Reading your history… <span className="font-num text-[.85em]">{p.done}</span> of <span className="font-num text-[.85em]">{p.total}</span> workouts</> : <><span className="font-num text-[.85em]">{p.done}</span> workouts read</>;
  return (
    <>
      <Parade done={synced} />
      <div className="mt-4 text-center" role="status">
        {failed ? (
          <>
            <p className="err">Couldn't read your Hevy history</p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={retry}>Try again</button>
              {tries >= 1 && <button type="button" className="btn" onClick={go}>Continue anyway</button>}
            </div>
            {msg && <p role="alert" className="err mt-1">{msg}</p>}
          </>
        ) : synced ? <p className="muted">Workout history uploaded</p> : (
          <>
            <p className="muted" data-testid="sync-counter">{counter}</p>
            {slow && <p className="mt-1">This is taking a while. Keep going and we'll finish in the background.</p>}
          </>
        )}
      </div>
      <div className="mt-4 flex flex-col items-center gap-2">
        {synced || (slow && !failed) ? <button type="button" className="btn btn-primary" onClick={go}>Continue</button> : <button type="button" className="underline" onClick={go}>Skip</button>}
      </div>
    </>
  );
}

// "Pick your world": client-only like the explainer, shown once between How they grow and the weekly goal (no saved step).
function World({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  return (
    <div data-testid="world-step">
      <p className="mb-3 text-center text-lg">Pick a backdrop for the app. You can change it any time in Settings.</p>
      <BackgroundPicker />
      <div className="mt-6 text-center"><button type="button" className="btn btn-primary" onClick={onDone}>Next</button></div>
      <nav className="mt-3 flex items-center" aria-label="World step">
        <button type="button" className={NAV + ' text-ink'} onClick={() => ctx.act(onboardingStep('grow'))}><Glyph name="left" size={14} />Back</button>
      </nav>
    </div>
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
      <p className="mb-3 text-center text-lg">How many sessions a week?</p>
      <div className="flex items-center justify-center gap-4" role="group" aria-label="Weekly goal">
        <button type="button" className="btn size-12 !rounded-full !px-0 text-2xl" aria-label="Lower weekly goal" disabled={busy || n <= GOAL_MIN} onClick={() => setN(n - 1)}>−</button>
        <b data-testid="goal-n" className="font-num w-16 text-center text-5xl font-normal">{n}</b>
        <button type="button" className="btn size-12 !rounded-full !px-0 text-2xl" aria-label="Raise weekly goal" disabled={busy || n >= GOAL_MAX} onClick={() => setN(n + 1)}>+</button>
      </div>
      {err && <p role="alert" className="err mt-2 text-center">{err}</p>}
      <div className="mt-6 text-center"><button type="button" className="btn btn-primary" disabled={busy} onClick={next}>Next</button></div>
      <nav className="mt-3 flex items-center" aria-label="Weekly goal step">
        <button type="button" className={NAV + ' text-ink'} disabled={busy} onClick={() => { flow.goal = n; ctx.act(onboardingStep('grow')); }}><Glyph name="left" size={14} />Back</button>
      </nav>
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

// Where the user is in the routines step. Module scope, so going Back to the goal step and on again keeps it.
const flow: { goal: number | null; world: boolean; lists: ReturnType<typeof pick> | null; i: number; more: boolean; on: Record<string, boolean>; seen: boolean } =
  { goal: null, world: false, lists: null, i: 0, more: false, on: {}, seen: false };
export const resetFlow = () => Object.assign(flow, { goal: null, world: false, lists: null, i: 0, more: false, on: {}, seen: false });

// What LyfeDash does for them, shown once before the routines are offered.
function Explain({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const row = (w: string, hi?: boolean) => <b className={'font-num rounded-full px-3 py-1.5 text-base font-normal ' + (hi ? 'bg-lime text-onlime shadow-[inset_0_-3px_0_#7fc42e]' : 'glass')}>{w}</b>;
  return (
    <>
      <p className="text-center text-lg">We coach your Hevy routines. After every workout we nudge weights and reps up (progressive overload) and write them back to your routines in Hevy, so next session is already set.</p>
      <div className="my-4 flex flex-col items-center gap-1" role="img" aria-label="Bench Press goes from 60 kilos for 8 reps to 62.5 kilos for 8 reps">
        <p className="font-pixel text-lg">Bench Press</p>
        <div className="flex flex-wrap items-center justify-center gap-2" aria-hidden="true">
          {row('60 kg x 8')}<span className="font-pixel text-2xl text-ink">&rarr;</span>{row('62.5 kg x 8', true)}<span className="font-pixel text-2xl">&uarr;</span>
        </div>
      </div>
      <div className="text-center"><button type="button" className="btn btn-primary" onClick={onDone}>Got it</button></div>
      <nav className="mt-3 flex items-center" aria-label="Explainer step">
        <button type="button" className={NAV + ' text-ink'} onClick={() => ctx.act(onboardingStep('goal'))}><Glyph name="left" size={14} />Back</button>
      </nav>
    </>
  );
}

function Routines({ ctx }: { ctx: Ctx }) {
  const [seen, setSeen] = useState(flow.seen);
  const synced = !!ctx.state.sync?.firstSyncAt;
  // The list is fixed once the history is read, so "2 of 4" stays stable while State updates (turned-on routines stay in it).
  const [lists, setLists] = useState(() => flow.lists ?? (synced ? pick(ctx.state) : null));
  useEffect(() => { if (synced && !lists) setLists(pick(ctx.state)); }, [synced]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { flow.lists = lists; }, [lists]);
  const { recent, older } = lists ?? { recent: [], older: [] };
  const [more, setMore] = useState(flow.more), [i, setI] = useState(flow.i), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => { flow.i = i; flow.more = more; }, [i, more]);
  const list = more ? [...recent, ...older] : recent, cur = list[i];
  const finish = () => ctx.act(finishOnboarding());
  const next = () => (i + 1 >= list.length ? finish() : setI(i + 1));
  const back = () => (i > 0 ? setI(i - 1) : ctx.act(onboardingStep('goal')));
  // "Not this one" on a routine turned on earlier in the flow turns it back off; otherwise it just moves on.
  async function no() {
    const id = cur.p.routine_id;
    if (flow.on[id]) {
      setBusy(true); setErr('');
      const r = await ctx.act(setupRoutine(id, { enabled: false, ranges: {} }), { quiet: true });
      setBusy(false);
      if (!r.ok) return setErr(errText(r));
      flow.on[id] = false;
    }
    next();
  }
  const yes = () => { flow.on[cur.p.routine_id] = true; next(); };
  useEffect(() => { if (lists && !lists.recent.length && !lists.older.length) finish(); }, [lists]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!seen) return <Explain ctx={ctx} onDone={() => { flow.seen = true; setSeen(true); }} />;
  return (
    <>
      {!synced ? <p className="muted text-center">Still reading your history. Your routines will be on Home when it is done.</p> : cur ? (
        <>
          <p className="muted mb-2 text-center" data-testid="routine-progress"><span className="font-num text-[.85em]">{i + 1}</span> of <span className="font-num text-[.85em]">{list.length}</span></p>
          {flow.on[cur.p.routine_id] && <p className="mb-2 text-center" data-testid="routine-on">You turned this on. Turn on again to save new ranges, or Not this one to turn it off.</p>}
          <Setup key={cur.p.id} p={cur.p} ctx={ctx} onNo={busy ? () => {} : no} onDone={yes} />
          {err && <p role="alert" className="err text-center">{err}</p>}
        </>
      ) : <p className="muted text-center">No routines done in the last 60 days.</p>}
      {synced && !more && older.length > 0 && <div className="mt-2 text-center"><button type="button" className="btn" onClick={() => setMore(true)}>Show <span className="font-num text-[.85em]">{older.length}</span> older routine{older.length === 1 ? '' : 's'}</button></div>}
      <nav className="mt-3 flex items-center justify-between" aria-label="Routines step">
        <button type="button" className={NAV + ' text-ink'} disabled={busy} onClick={back}><Glyph name="left" size={14} />Back</button>
        <button type="button" className={NAV + ' text-muted'} disabled={busy} onClick={finish}>Skip the rest<Glyph name="right" size={14} /></button>
      </nav>
    </>
  );
}

const STEPS: Record<string, { n: number; title: string; body: (ctx: Ctx) => ReactNode }> = {
  grow: { n: 1, title: 'How they grow', body: (ctx) => <Grow ctx={ctx} /> },
  goal: { n: 2, title: 'Weekly goal', body: (ctx) => <Goal ctx={ctx} /> },
  routines: { n: 3, title: 'Your routines', body: (ctx) => <Routines ctx={ctx} /> },
};

export function Onboarding({ ctx, preview }: { ctx: Ctx; preview?: boolean }) {
  const s = STEPS[ctx.state.onboarding?.step || 'grow'] || STEPS.grow;
  const [world, setWorld] = useState(flow.world);
  const pick = s === STEPS.goal && !world;
  return (
    <main data-testid="onboarding" data-step={ctx.state.onboarding?.step} className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-3 px-4 py-8">
      {preview && <p className="glass-pill self-center px-3 py-1 text-center text-sm">Preview: nothing is saved. <a className="underline" href="#/settings">Leave preview</a></p>}
      <p className="chip chip-lime self-center">Step <span className="font-num text-[.85em]">{s.n}</span> of <span className="font-num text-[.85em]">3</span></p>
      <h1 data-bg-text className="font-pixel text-center text-3xl font-normal leading-tight">{pick ? 'Pick your world' : s.title}</h1>
      <section className="card" aria-label={pick ? 'Pick your world' : s.title}>{pick ? <World ctx={ctx} onDone={() => { flow.world = true; setWorld(true); }} /> : s.body(ctx)}</section>
    </main>
  );
}
