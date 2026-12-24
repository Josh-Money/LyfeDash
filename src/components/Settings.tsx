import { useState } from 'react';
import { BackgroundPicker } from '@/components/BackgroundPicker';
import { data, deleteAccount, logout, setJump, setupRoutine, syncNow } from '@/lib/data';
import { validRange } from '@/cards/next.logic';
import { isDumbbell } from '@/lib/model';
import { RangeInputs } from '@/cards/Next';
import { errText, type Ctx } from '@/cards/ctx';
import { Dialog } from './Dialog';
import { setGainlingMotion, useGainlingMotion } from '@/gainlings/Gainling';
import type { Routine, State } from '@/lib/types';

const DISCONNECT = 'Disconnect Muscle Mites in Hevy: Profile settings > Apps and AI plugins';
const leave = () => { localStorage.removeItem('ld.session'); location.replace(location.pathname); };

// Exercises of one routine, deduped, with their template (falls back to the routine's own title).
function routineRows(state: State, r: Routine) {
  const seen = new Map<string, { title?: string; equipment?: string }>();
  for (const ex of r.data?.exercises || []) {
    const id = ex.exercise_template_id;
    if (id && !seen.has(id)) seen.set(id, state.templates?.[id] || { title: ex.title || id });
  }
  return seen;
}

function Jump({ id, t, cur, run, say }: { id: string; t: { title?: string; equipment?: string }; cur: number | null | undefined; run: (p: Promise<State | null>) => Promise<boolean>; say: (m: string) => void }) {
  const db = isDumbbell(t);
  const shown = (v: number | null | undefined) => (v == null ? '' : String(db ? v / 2 : v));
  const [val, setVal] = useState(shown(cur));
  async function commit() {
    const raw = val.trim(), v = raw === '' ? null : Number(raw);
    if (shown(cur) === raw) return;
    if (v !== null && !(v >= 0)) { setVal(shown(cur)); return say('Enter a weight of 0 or more'); }
    await run(setJump(id, v === null ? null : db ? v * 2 : v));
  }
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <label htmlFor={'set-j-' + id}>{(t.title || id) + (db ? ' (kg per hand)' : ' (kg)')}</label>
      <input id={'set-j-' + id} className="field shrink-0 !w-20 text-center" type="number" min="0" step="0.25" inputMode="decimal" placeholder="default" value={val}
        onChange={(e) => setVal(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </div>
  );
}

type Rng = { start: string; end: string };
// A routine's current range per exercise: the first working set's rep_range (State overlays the stored ranges).
function currentRanges(r: Routine): Record<string, Rng> {
  const out: Record<string, Rng> = {};
  for (const ex of r.data?.exercises || []) {
    const id = ex.exercise_template_id, rr = (ex.sets || []).find((x) => x.type !== 'warmup' && x.rep_range)?.rep_range;
    if (id && !out[id]) out[id] = rr ? { start: String(rr.start), end: String(rr.end) } : { start: '', end: '' };
  }
  return out;
}

/** Rep ranges for one routine. Saving rewrites its targets in Hevy from the last session, as setting it up did. */
function Ranges({ r, rows, run, say }: { r: Routine; rows: Map<string, { title?: string }>; run: (p: Promise<State | null>) => Promise<boolean>; say: (m: string) => void }) {
  const [init] = useState(() => currentRanges(r));
  const [v, setV] = useState(init);
  const [busy, setBusy] = useState(false);
  const dirty = Object.keys(v).some((id) => v[id].start !== init[id]?.start || v[id].end !== init[id]?.end);
  async function save() {
    const byIndex: Record<number, { start: number; end: number }> = {};
    for (const [id, x] of Object.entries(v)) {
      // Saving can't remove a range (the server keeps the stored one), so a range that was set must stay set.
      if (x.start === '' && x.end === '') {
        if (init[id]?.start) return say(`${rows.get(id)?.title || 'An exercise'}: a rep range can be changed but not removed`);
        continue;
      }
      if (!validRange(x.start, x.end)) return say(`${rows.get(id)?.title || 'An exercise'}: use whole numbers from 1 to 50, start no more than end`);
      (r.data?.exercises || []).forEach((e, i) => { if (e.exercise_template_id === id) byIndex[i] = { start: +x.start, end: +x.end }; });
    }
    setBusy(true);
    if (await run(setupRoutine(r.id, { enabled: true, ranges: byIndex }))) say('Rep ranges saved. Targets updated in Hevy.');
    setBusy(false);
  }
  return (
    <div>
      <p className="muted mb-1 text-sm">Reps go up until the top of the range, then the weight goes up and reps start again at the bottom.</p>
      {[...rows].map(([id, t]) => (
        <div key={id} className="flex items-center justify-between gap-3 border-b border-ink/10 py-0.5 last:border-0">
          <span className="min-w-0">{t.title || id}</span>
          <RangeInputs compact v={v[id] || { start: '', end: '' }} set={(x) => setV({ ...v, [id]: x })} label={t.title || id} />
        </div>
      ))}
      <button type="button" className="btn btn-primary mt-2" disabled={!dirty || busy} onClick={save}>Save rep ranges</button>
    </div>
  );
}

export function Settings({ ctx }: { ctx: Ctx }) {
  const motion = useGainlingMotion();
  const { state } = ctx;
  const [open, setOpenState] = useState<string | null>(null);
  const [rtab, setRtab] = useState<'ranges' | 'jump'>('ranges');
  const setOpen = (id: string | null) => { setOpenState(id); setRtab('ranges'); say(''); };
  const [msg, say] = useState(''), [confirm, setConfirm] = useState(false), [deleted, setDeleted] = useState(false);
  // Every write is quiet: errors show here, next to the control.
  const run = async (p: Promise<State | null>) => {
    say('');
    const r = await ctx.act(p, { quiet: true });
    if (!r.ok) say(errText(r));
    return r.ok;
  };
  if (deleted) return (
    <section className="card" aria-labelledby="set-h">
      <h2 id="set-h" className="h-pixel">Data deleted</h2>
      <p className="mb-3">{DISCONNECT}</p>
      <button type="button" className="btn btn-primary" autoFocus onClick={leave}>Done</button>
    </section>
  );
  const routines = (state.routines || []).filter((r) => r.enabled);
  const sel = routines.find((r) => r.id === open);
  return (
    <section className="card" aria-labelledby="set-h">
      <h2 id="set-h" className="h-pixel">Settings</h2>
      <p className="muted mb-3">{state.user?.username}</p>
      <button type="button" className="btn" onClick={async () => { if (await run(syncNow())) say('Sync started'); }}>Sync now</button>

      <div className="mt-4 border-t border-ink/10 pt-4">
      <h3 className="mb-1">App background</h3>
      <BackgroundPicker />

      </div>
      <div className="mt-4 border-t border-ink/10 pt-4">
      <h3 className="mb-1">Mite animation</h3>
      <div role="radiogroup" aria-label="Mite animation" className="mt-1 flex gap-2">
        {([true, false] as const).map((on) => <button key={String(on)} type="button" role="radio" aria-checked={motion === on} className={'btn ' + (motion === on ? 'btn-primary' : '')} onClick={() => setGainlingMotion(on)}>{on ? 'On' : 'Off'}</button>)}
      </div>

      </div>
      <div className="mt-4 border-t border-ink/10 pt-4">
      <h3 className="mb-1">Your routines</h3>
      <p className="muted mb-1">Pick a routine to change its rep ranges and how much each weight goes up.</p>
      {routines.length ? (
        <ul className="mt-1 grid gap-2">
          {routines.map((r) => (
            <li key={r.id}><button type="button" className="btn w-full justify-between" onClick={() => setOpen(r.id)}>
              <span className="font-semibold">{r.title}</span><span className="muted"><span className="font-num">{routineRows(state, r).size}</span> exercises</span>
            </button></li>
          ))}
        </ul>
      ) : <p className="muted">Turn on a routine to set rep ranges and weight jumps.</p>}
      {sel && (
        <Dialog label="set-routine-h" onClose={() => setOpen(null)}>
          <div className="sticky -top-3.5 z-10 -mx-3.5 -mt-3.5 mb-2 bg-card/85 px-3.5 pt-3.5 backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <h2 id="set-routine-h" className="h-pixel !mb-0 !text-2xl">{sel.title}</h2>
              <button type="button" className="btn min-h-9 text-sm" onClick={() => setOpen(null)}>Done</button>
            </div>
            <div role="tablist" aria-label={sel.title + ' settings'} className="mt-2 flex gap-4 border-b border-ink/10">
              {([['ranges', 'Rep ranges'], ['jump', 'Weight jump']] as const).map(([k, name]) => (
                <button key={k} id={'rt-' + k} type="button" role="tab" aria-selected={rtab === k} aria-controls="rt-panel" autoFocus={k === 'ranges'}
                  className={'-mb-px border-b-[3px] pb-1.5 font-semibold ' + (rtab === k ? 'border-ink' : 'border-transparent text-muted')}
                  onClick={() => setRtab(k)}>{name}</button>
              ))}
            </div>
          </div>
          <div id="rt-panel" role="tabpanel" aria-labelledby={'rt-' + rtab}>
            {rtab === 'ranges'
              ? <Ranges key={JSON.stringify(currentRanges(sel))} r={sel} rows={routineRows(state, sel)} run={run} say={say} />
              : <>
                  <p className="muted mb-1 text-sm">How much the weight goes up each time. Blank uses the default.</p>
                  {[...routineRows(state, sel)].map(([id, t]) => <Jump key={id} id={id} t={t} cur={state.exerciseSettings?.[id]?.jump_kg} run={run} say={say} />)}
                </>}
          </div>
          <p role="status" className="err mt-2 min-h-5 !font-normal">{msg}</p>
        </Dialog>
      )}

      </div>
      {/* The demo has no account, so neither of these sections. */}
      {!data.demo && <>
      {/* shortcut: temporary, remove with SignupPreview.tsx */}
      <div className="mt-4 border-t border-ink/10 pt-4">
      <h3 className="mb-1">Sign-up preview</h3>
      <p className="muted mb-1">Walk through the new-user flow with your account. Nothing is saved.</p>
      <a className="btn" href="#/preview">Preview sign-up</a>

      </div>
      <div className="mt-4 border-t border-ink/10 pt-4">
      <h3 className="mb-1">Account</h3>
      <div className="mt-1 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={async () => { if (await run(logout())) leave(); }}>Log out</button>
        {!confirm && <button type="button" className="btn btn-danger" onClick={() => setConfirm(true)}>Delete my data</button>}
      </div>
      {confirm && (
        <div className="mt-3 rounded-[18px] bg-white/45 p-3 dark:bg-white/10">
          <p>This erases your Muscle Mites data (XP, Mites, changes). It cannot be undone. Your Hevy account is not touched.</p>
          <p className="muted my-2">{DISCONNECT}</p>
          <div className="flex gap-2">
            <button type="button" className="btn btn-danger" autoFocus onClick={async () => { if (await run(deleteAccount())) { localStorage.removeItem('ld.session'); setDeleted(true); } }}>Yes, delete everything</button>
            <button type="button" className="btn" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      )}
      </div>
      </>}
      <p role="status" className="err mt-3 min-h-5 !font-normal">{msg}</p>
    </section>
  );
}
