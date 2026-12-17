import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS, MAX_LEVEL, batches, formForLevel, levelFor, xpForLevel } from '@/gainlings/rules';
import { accessories, meta } from '@/gainlings/sprites';
import { fmt } from '@/lib/fmt';
import { num, pct, viewForm, waiting, xpText } from './six.logic';
import type { Ctx } from './ctx';
import type { Gainling as G, GainlingId } from '@/lib/types';

const REPLAY_MS = 15000, SLICES = 60;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const accName = (id: string) => accessories.find((a) => a.id === id)?.name;
const tired = (g: G) => g.mood === 'tired';

function Detail({ g, onDress, onClose }: { g: G; onDress: () => void; onClose: () => void }) {
  const worn = Object.values(g.equipped || {}).map((id) => accName(id)).filter(Boolean);
  return (
    <Dialog label="gd-h" onClose={onClose}>
      <div className="flex flex-col items-center gap-1 text-center">
        <Gainling type={g.id} form={viewForm(g)} mood={tired(g) ? 'tired' : 'happy'} equipped={g.equipped} size={160} />
        <h2 id="gd-h" className="h-pixel !mb-0 !text-2xl">{g.name}</h2>
        <p className="muted">{g.label} · {cap(viewForm(g))}{tired(g) ? ' · Tired: not trained this week' : ''}</p>
      </div>
      <div className="my-3">
        <div className="flex justify-between"><b className="font-pixel">LV {g.level}</b><span>{num(g.xp)} XP · {g.xpForNext == null ? 'max level' : num(g.xpForNext - g.xp) + ' to next level'}</span></div>
        <span className="bar" aria-hidden="true" style={{ '--mc': meta[g.id].color } as React.CSSProperties}><i style={{ width: pct(g) + '%' }} /></span>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div><dt className="muted">Sets this week</dt><dd className="text-xl font-semibold tabular-nums">{num(g.setsThisWeek)}</dd></div>
        <div><dt className="muted">Sets last week</dt><dd className="text-xl font-semibold tabular-nums">{num(g.setsLastWeek)}</dd></div>
      </dl>
      <h3 className="mt-3">Top lifts</h3>
      <ul>{g.topLifts.length ? g.topLifts.map((l) => (
        <li key={l.templateId} className="flex justify-between gap-2 border-t-2 border-dash py-1"><span>{l.title}</span><b>{l.best.unit === 'kg' ? fmt.kg(l.best.value) : l.best.value + ' reps'}</b></li>
      )) : <li className="muted">No lifts for this muscle group yet.</li>}</ul>
      <h3 className="mt-3">Wearing</h3>
      <p>{worn.length ? worn.join(', ') : 'Nothing yet'}</p>
      <div className="mt-4 flex gap-2"><button type="button" className="btn" onClick={onDress}>Dress up</button><button type="button" className="btn btn-primary" autoFocus onClick={onClose}>Close</button></div>
    </Dialog>
  );
}

export function Six({ ctx }: { ctx: Ctx }) {
  const { state, phase, finishReplay } = ctx;
  const ready = !!(state.gainlings && state.sync?.firstSyncAt);
  const [detail, setDetail] = useState<GainlingId | null>(null);
    const [rep, setRep] = useState<Record<GainlingId, number> | null>(null);   // xp shown during the first-connect replay
  const [pops, setPops] = useState<Partial<Record<GainlingId, string>>>({});
  const stop = useRef<() => void>(() => {});
  const live = useRef({ state, finishReplay });
  live.current = { state, finishReplay };

  // First-connect replay: all six start at LV 1 / 0 XP and level as events land, one slice per tick (~15 s total).
  useEffect(() => {
    if (phase !== 'running') return;
    const events = live.current.state.xpEvents || [];
    if (!events.length) { live.current.finishReplay(); return; }
    const xp = Object.fromEntries(GAINLINGS.map((g) => [g.id, 0])) as Record<GainlingId, number>;
    const lv = Object.fromEntries(GAINLINGS.map((g) => [g.id, 1])) as Record<GainlingId, number>;
    const slices = batches(events, SLICES);
    let i = 0;
    const finish = () => { clearInterval(tick); setRep(null); live.current.finishReplay(); };
    const tick = setInterval(() => {
      if (i >= SLICES) return finish();
      slices[i++].forEach((e) => { if (e.gainlingId && e.gainlingId in xp) xp[e.gainlingId] += e.xp; });
      setRep({ ...xp });
      for (const g of GAINLINGS) {
        const L = levelFor(xp[g.id]);
        if (L > lv[g.id]) { setPops((p) => ({ ...p, [g.id]: 'LV ' + L })); setTimeout(() => setPops((p) => ({ ...p, [g.id]: undefined })), 1500); }
        lv[g.id] = L;
      }
    }, REPLAY_MS / SLICES);
    setRep({ ...xp });
    stop.current = finish;
    return () => clearInterval(tick);
  }, [phase]);

  const final = ready ? state.gainlings.gainlings : waiting();
  const list: G[] = rep ? final.map((f) => {
    const L = levelFor(rep[f.id]);
    return { ...f, level: L, xp: rep[f.id], xpForLevel: xpForLevel(L), xpForNext: L < MAX_LEVEL ? xpForLevel(L + 1) : null, form: formForLevel(L), legend: false };
  }) : final;
  const S = ready ? state.gainlings : null;
  const open = list.find((g) => g.id === detail);

  return (
    <section className="card" aria-labelledby="six-h" aria-busy={!!rep}>
      <h2 id="six-h">The Swole Six</h2>
      {!ready && <p className="muted mb-2">Reading your Hevy history…</p>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {list.map((g) => (
          <li key={g.id}>
            <button type="button" data-testid="six-tile" disabled={!ready || !!rep} style={{ '--mc': meta[g.id].color } as React.CSSProperties}
              aria-label={`${g.name}, ${g.label}, level ${g.level}, ${tired(g) ? 'tired' : 'ok'}. Open details`}
              onClick={() => setDetail(g.id)}
              className={'relative flex w-full flex-col items-center gap-1 border-2 border-line bg-card p-2 text-center shadow-[3px_3px_0_var(--color-line)] enabled:active:translate-x-[3px] enabled:active:translate-y-[3px] enabled:active:shadow-none ' + (tired(g) ? 'opacity-75' : '')}>
              <Gainling type={g.id} form={viewForm(g)} mood={tired(g) ? 'tired' : 'happy'} equipped={g.equipped} size={80} />
              <span className="font-pixel text-lg font-bold leading-none">{g.name}</span>
              <span className="muted">{g.label}</span>
              <span className="flex w-full justify-between text-sm"><b className="font-pixel">LV {g.level}</b><span>{tired(g) ? 'Tired' : 'OK'}</span></span>
              <span className="bar w-full" aria-hidden="true"><i style={{ width: pct(g) + '%' }} /></span>
              <span className="text-xs text-muted">{xpText(g)}</span>
              {pops[g.id] && <span aria-hidden="true" className="rise chip chip-lime absolute right-1 top-1">{pops[g.id]}</span>}
            </button>
          </li>
        ))}
      </ul>
      {S && (
        <>
          <p className="muted mt-3">{S.streak}-week streak · {S.sessionsThisWeek} of {S.goal} sessions this week · {fmt.int(S.volumeThisWeek)} kg lifted this week</p>
          <a className="btn mt-3" href="#/squad">Shop, wardrobe and weekly goal</a>
        </>
      )}
      {rep && <button type="button" className="btn mt-3 ml-2" onClick={() => stop.current()}>Skip</button>}
      {open && !rep && <Detail g={open} onClose={() => setDetail(null)} onDress={() => { setDetail(null); location.hash = '#/squad/' + open.id; }} />}
    </section>
  );
}
