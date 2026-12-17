import { useState } from 'react';
import { BackgroundPicker } from '@/components/BackgroundPicker';
import { deleteAccount, logout, setJump, syncNow } from '@/lib/data';
import { isDumbbell } from '@/cards/next.logic';
import { errText, type Ctx } from '@/cards/ctx';
import { Dialog } from './Dialog';
import { setGainlingMotion, useGainlingMotion } from '@/gainlings/Gainling';
import type { Routine, State } from '@/lib/types';

const DISCONNECT = 'Disconnect LyfeDash in Hevy: Profile settings > Apps and AI plugins';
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
      <input id={'set-j-' + id} className="field" type="number" min="0" step="0.25" inputMode="decimal" placeholder="default" value={val}
        onChange={(e) => setVal(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </div>
  );
}

export function Settings({ ctx, theme, setTheme }: { ctx: Ctx; theme: 'light' | 'dark'; setTheme: (t: 'light' | 'dark') => void }) {
  const motion = useGainlingMotion();
  const { state } = ctx;
  const [open, setOpen] = useState<string | null>(null);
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
    <div className="grid gap-3">
    <section className="card" aria-labelledby="set-h">
      <h2 id="set-h" className="h-pixel">Settings</h2>
      <p className="muted mb-3">{state.user?.username}</p>
      <button type="button" className="btn" onClick={async () => { if (await run(syncNow())) say('Sync started'); }}>Sync now</button>

      </section>
      <section className="card">
      <h3 className="mb-1">App background</h3>
      <BackgroundPicker />

      </section>
      <section className="card">
      <h3 className="mb-1">Theme</h3>
      <div role="radiogroup" aria-label="Theme" className="mt-1 flex gap-2">
        {(['light', 'dark'] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={theme === t} className={'btn ' + (theme === t ? 'btn-primary' : '')} onClick={() => setTheme(t)}>{t === 'light' ? 'Light' : 'Dark'}</button>)}
      </div>

      </section>
      <section className="card">
      <h3 className="mb-1">Gainling animation</h3>
      <div role="radiogroup" aria-label="Gainling animation" className="mt-1 flex gap-2">
        {([true, false] as const).map((on) => <button key={String(on)} type="button" role="radio" aria-checked={motion === on} className={'btn ' + (motion === on ? 'btn-primary' : '')} onClick={() => setGainlingMotion(on)}>{on ? 'On' : 'Off'}</button>)}
      </div>
      <p className="muted mt-1 text-sm">Off keeps every Gainling still. Saved on this device.</p>

      </section>
      <section className="card">
      <h3 className="mb-1">Weight jump per exercise</h3>
      <p className="muted mb-1">Pick a routine to set how much each target goes up.</p>
      {routines.length ? (
        <ul className="mt-1 grid gap-2">
          {routines.map((r) => (
            <li key={r.id}><button type="button" className="btn w-full justify-between" onClick={() => setOpen(r.id)}>
              <span className="font-semibold">{r.title}</span><span className="muted"><span className="font-num text-[.85em]">{routineRows(state, r).size}</span> exercises</span>
            </button></li>
          ))}
        </ul>
      ) : <p className="muted">Turn on a routine to set weight jumps.</p>}
      {sel && (
        <Dialog label="set-routine-h" onClose={() => setOpen(null)}>
          <h3 id="set-routine-h" className="mb-1">{sel.title}</h3>
          <p className="muted mb-1">Weight jump per exercise. Blank uses the default.</p>
          {[...routineRows(state, sel)].map(([id, t]) => <Jump key={id} id={id} t={t} cur={state.exerciseSettings?.[id]?.jump_kg} run={run} say={say} />)}
          <p role="status" className="err mt-2 min-h-5 !font-normal">{msg}</p>
          <button type="button" className="btn btn-primary mt-2" autoFocus onClick={() => setOpen(null)}>Done</button>
        </Dialog>
      )}

      {/* shortcut: temporary, remove with SignupPreview.tsx */}
      </section>
      <section className="card">
      <h3 className="mb-1">Sign-up preview</h3>
      <p className="muted mb-1">Walk through the new-user flow with your account. Nothing is saved.</p>
      <a className="btn" href="#/preview">Preview sign-up</a>

      </section>
      <section className="card">
      <h3 className="mb-1">Account</h3>
      <div className="mt-1 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={async () => { if (await run(logout())) leave(); }}>Log out</button>
        {!confirm && <button type="button" className="btn btn-danger" onClick={() => setConfirm(true)}>Delete my data</button>}
      </div>
      {confirm && (
        <div className="mt-3 rounded-[18px] bg-white/45 p-3 dark:bg-white/10">
          <p>This erases your LyfeDash data (XP, Gainlings, changes). It cannot be undone. Your Hevy account is not touched.</p>
          <p className="muted my-2">{DISCONNECT}</p>
          <div className="flex gap-2">
            <button type="button" className="btn btn-danger" autoFocus onClick={async () => { if (await run(deleteAccount())) { localStorage.removeItem('ld.session'); setDeleted(true); } }}>Yes, delete everything</button>
            <button type="button" className="btn" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      )}
      <p role="status" className="err mt-3 min-h-5 !font-normal">{msg}</p>
    </section>
    </div>
  );
}
