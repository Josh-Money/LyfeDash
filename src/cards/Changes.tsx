import { useState } from 'react';
import { undo } from '@/lib/data';
import { fmt } from '@/lib/fmt';
import { canUndo, latest, newestFirst } from './changes.logic';
import { Dialog } from '@/components/Dialog';
import { errText, type Ctx } from './ctx';
import type { Change } from '@/lib/types';

const TAGS = ['deload', 'hold', 'range', 'undo'];

function Row({ c, ctx }: { c: Change; ctx: Ctx }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const rt = ctx.state.routines.find((r) => r.id === c.routine_id);
  async function doUndo() {
    setBusy(true); setErr('');
    const r = await ctx.act(undo(c.id), { quiet: true });
    if (!r.ok) { setBusy(false); setErr(errText(r)); }
  }
  return (
    <li className={'border-t-2 border-dash py-3 first:border-0 first:pt-0 ' + (c.undone_at ? 'opacity-60' : '')}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold">{c.summary}</span>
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
          <div className="mb-3 sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-2 border-b-2 border-dash bg-card px-5 pt-5 pb-2">
            <h2 id="ch-all-h" className="h-pixel !mb-0 !text-2xl">All changes</h2>
            <button type="button" className="btn min-h-9 text-sm" onClick={() => setAll(false)}>Close</button>
          </div>
          <ul>{newestFirst(list).map((c) => <Row key={c.id} c={c} ctx={ctx} />)}</ul>
        </Dialog>
      )}
    </section>
  );
}
