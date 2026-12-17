import { useState } from 'react';
import { undo } from '@/lib/data';
import { fmt } from '@/lib/fmt';
import { canUndo, latest, newestFirst } from './changes.logic';
import { Dialog } from '@/components/Dialog';
import { errText, type Ctx } from './ctx';
import type { Change } from '@/lib/types';

const TAGS = ['deload', 'hold', 'range', 'undo'];
// "Bench 60 → 62.5 kg, you hit 3×8": old value struck through and dimmed, new value a lime pill with ▲. Other summaries stay plain text.
const OVL = /^(.+?) ([\d.,]+) → ([\d.,]+)( kg| lb| reps)?(.*)$/;
export function Summary({ c }: { c: Pick<Change, 'summary' | 'kind'> }) {
  const m = OVL.exec(c.summary);
  if (!m) return <>{c.summary}</>;
  return (
    <>
      <span>{m[1]}</span>{' '}
      <s className="font-num text-[.8em] opacity-55">{m[2]}</s>{' '}
      <span className="font-num rounded-lg bg-[#b8f06a] px-2 py-px text-xs text-[#14102b]">{m[3]}{m[4]}{c.kind !== 'deload' && <span aria-label="up"> ▲</span>}</span>
      <span className="opacity-70">{m[5]}</span>
    </>
  );
}

function Row({ c, ctx }: { c: Change; ctx: Ctx }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const rt = ctx.state.routines.find((r) => r.id === c.routine_id);
  async function doUndo() {
    setBusy(true); setErr('');
    const r = await ctx.act(undo(c.id), { quiet: true });
    if (!r.ok) { setBusy(false); setErr(errText(r)); }
  }
  return (
    <li className={'mt-2 rounded-[18px] bg-white/40 p-3 first:mt-0 dark:bg-white/10 ' + (c.undone_at ? 'opacity-60' : '')}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold"><Summary c={c} /></span>
        {TAGS.includes(c.kind) && <span className="chip">{c.kind}</span>}
      </div>
      <div className="muted">{(rt ? rt.title + ' · ' : '') + fmt.rel(new Date(c.created_at)) + (c.undone_at ? ' · Undone' : '')}</div>
      {c.conflicts?.length > 0 && <div className="muted">Some sets were skipped: edited in Hevy</div>}
      {canUndo(c) && <button type="button" className="btn mt-2 min-h-9 text-sm" disabled={busy} aria-label={'Undo: ' + c.summary} onClick={doUndo}>Undo</button>}
      {err && <p role="alert" className="err mt-1">{err}</p>}
    </li>
  );
}

export function Changes({ ctx }: { ctx: Ctx }) {
  const [all, setAll] = useState(false);
  const list = ctx.state.changes || [];
  const last = latest(list);
  const w = last[0]?.workout_id ? ctx.state.workouts.find((x) => x.id === last[0].workout_id) : undefined;
  return (
    <section className="card" aria-labelledby="ch-h">
      <h2 id="ch-h">Recent changes</h2>
      {!list.length ? <p className="muted">No changes yet. After your next workout, new targets show up here.</p> : (
        <>
          {w && <p className="muted mb-3">From {w.title} · {fmt.rel(new Date(w.start_time))}</p>}
          <ul>{last.map((c) => <Row key={c.id} c={c} ctx={ctx} />)}</ul>
          {list.length > last.length && <button type="button" className="btn mt-3 text-sm" onClick={() => setAll(true)}>Show all ({list.length})</button>}
        </>
      )}
      {all && (
        <Dialog label="ch-all-h" onClose={() => setAll(false)}>
          <div className="mb-3 sticky -top-3.5 z-10 -mx-3.5 -mt-3.5 flex items-center justify-between gap-2 rounded-t-[28px] bg-white/60 px-3.5 pt-3.5 pb-2 backdrop-blur dark:bg-[#241c50]/70">
            <h2 id="ch-all-h" className="h-pixel !mb-0 !text-2xl">All changes</h2>
            <button type="button" className="btn min-h-9 text-sm" onClick={() => setAll(false)}>Close</button>
          </div>
          <ul>{newestFirst(list).map((c) => <Row key={c.id} c={c} ctx={ctx} />)}</ul>
        </Dialog>
      )}
    </section>
  );
}
