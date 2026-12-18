import { useState } from 'react';
import { fmt } from '@/lib/fmt';
import { Dialog } from '@/components/Dialog';
import { num, split, shown, byWeight, toggle, loadPicks, savePicks, PER_GAINLING, type Picks } from './pbs.logic';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS, GROUP_OF } from '@/gainlings/rules';
import { Icon } from '@/components/Icons';
import type { Ctx } from './ctx';
import type { ExerciseStat } from '@/lib/types';

let popped = false; // the PB star pops in once per page, not on every live redraw

const wt = (v: number, ex: ExerciseStat) => (ex.perHand ? fmt.perHand(v) : fmt.kg(v));
const ms = (d: Date | string) => new Date(d).getTime();

function Spark({ ex }: { ex: ExerciseStat }) {
  const pts = ex.series;
  if (pts.length < 2) return null;
  const W = 160, H = 40, pad = 5;
  const vals = pts.map((p) => p.value);
  let mn = Math.min(...vals), mx = Math.max(...vals);
  if (mx === mn) { mx += 1; mn -= 1; }
  const a = ms(pts[0].date), b = ms(pts[pts.length - 1].date);
  const X = (i: number) => pad + (b === a ? i / (pts.length - 1) : (ms(pts[i].date) - a) / (b - a)) * (W - 2 * pad);
  const Y = (v: number) => H - pad - (v - mn) / (mx - mn) * (H - 2 * pad);
  const last = pts.length - 1, pbI = pts.findIndex((p) => p.value === ex.best.value);
  const dot = (i: number, cls: string) => <rect x={X(i) - 3} y={Y(pts[i].value) - 3} width="6" height="6" className={cls} />;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={`Trend over ${pts.length} sessions`}>
      <path d={pts.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.value).toFixed(1)).join('')} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" className="text-muted" />
      {pbI >= 0 && pbI !== last && dot(pbI, 'fill-[#c9f364] stroke-[#14102b]')}
      {dot(last, pbI === last ? 'fill-[#c9f364] stroke-[#14102b]' : 'fill-ink')}
    </svg>
  );
}

function Item({ ex, isPb, pop }: { ex: ExerciseStat; isPb: boolean; pop: boolean }) {
  const s = split(ex.title);
  let big: string, unit = '';
  if (ex.best.unit === 'reps') { big = num(ex.best.value); unit = 'reps'; }
  else { const f = wt(ex.best.value, ex), i = f.indexOf(' '); big = i < 0 ? f : f.slice(0, i); unit = i < 0 ? '' : f.slice(i + 1); }
  const bsv = ex.kind !== 'bodyweight' ? ex.bestSetVolume : null;
  return (
    <article role="listitem" className={'relative min-w-0 rounded-[18px] p-3 ' + (isPb ? 'glass !rounded-[18px]' : 'bg-white/45 dark:bg-white/10')}>
      <h4 className="pr-8 font-semibold leading-tight">{s.name}</h4>
      {s.tag && <span className="muted">{s.tag}</span>}
      {isPb && <span role="img" aria-label="Personal best" className={'chip chip-lime absolute right-2 top-2 ' + (pop ? 'pop' : '')}><Icon name="pbs" size={16} /></span>}
      <div className="mt-1"><span className="font-num text-2xl sm:text-3xl">{big}</span> <span className="muted">{unit}</span></div>
      <div className="muted font-num text-[.8em]">{fmt.date(ex.best.date)}</div>
      <Spark ex={ex} />
      {(ex.kind !== 'bodyweight' && ex.e1rm || bsv) && (
        <dl className="mt-2 grid gap-1 text-sm">
          {ex.kind !== 'bodyweight' && ex.e1rm && <div className="flex justify-between gap-2"><dt className="text-muted">e1RM</dt><dd className="font-num">{wt(ex.e1rm.value, ex)}</dd></div>}
          {bsv && <div className="hidden justify-between gap-2 sm:flex"><dt className="text-muted">Best set</dt><dd className="font-num">{num(bsv.weight)}{ex.perHand ? ' kg/hand' : ' kg'} × {bsv.reps} = {num(bsv.value)}</dd></div>}
        </dl>
      )}
    </article>
  );
}

function Picker({ name, gid, list, picks, setPicks, onClose }: { name: string; gid: string; list: ExerciseStat[]; picks: Picks; setPicks: (p: Picks) => void; onClose: () => void }) {
  // Starts from what the page shows now (the user's picks, or the latest four when they have none), so nothing is lost on opening.
  const [current, setCurrent] = useState(() => shown(list, picks[gid]).map((e) => e.templateId));
  const full = current.length >= PER_GAINLING;
  const best = (ex: ExerciseStat) => (ex.best.unit === 'reps' ? num(ex.best.value) + ' reps' : wt(ex.best.value, ex));
  return (
    <Dialog label={'pbp-' + gid} onClose={onClose}>
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 mb-3 flex items-center justify-between gap-2 bg-card/85 px-5 pt-5 pb-2 backdrop-blur-md">
        <h2 id={'pbp-' + gid} className="h-pixel !mb-0 flex items-center gap-2 !text-2xl">{gid !== 'other' && <Gainling type={gid} form="toned" still size={36} />}{name}</h2>
        <button type="button" className="btn min-h-9 text-sm" onClick={onClose}>Close</button>
      </div>
      <p className="muted mb-3" aria-live="polite">Pick up to {PER_GAINLING} to show. {current.length}/{PER_GAINLING} chosen{!current.length ? ', so the latest ' + PER_GAINLING + ' show' : ''}.</p>
      <ul className="grid gap-2">
        {byWeight(list).map((ex) => {
          const on = current.includes(ex.templateId), s = split(ex.title);
          return (
            <li key={ex.templateId}>
              <label className={'flex min-h-12 cursor-pointer items-center gap-3 rounded-[18px] px-3 py-2 ' + (on ? 'bg-lime text-onlime' : 'bg-white/50 dark:bg-white/10') + (!on && full ? ' cursor-not-allowed opacity-50' : '')}>
                <input type="checkbox" className="size-5 accent-[#14102b]" checked={on} disabled={!on && full}
                  onChange={() => { const p = toggle(picks, gid, ex.templateId, current); setPicks(p); setCurrent(p[gid] ?? current); }} />
                <span className="flex-1"><span className="font-semibold">{s.name}</span>{s.tag && <span className={on ? '' : 'muted'}> · {s.tag}</span>}</span>
                <span className="font-num text-sm">{best(ex)}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

export function Pbs({ ctx }: { ctx: Ctx }) {
  const [picks, setPicksState] = useState<Picks>(loadPicks);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  const setPicks = (p: Picks) => { setPicksState(p); savePicks(p); };
  const { model } = ctx, exs = model.exercises;
  const pbIds = new Set<string>(), seen = new Set<string>();
  model.workouts.forEach((w) => w.exercises.forEach((e) => { if (!seen.has(e.templateId)) { seen.add(e.templateId); if (e.pb) pbIds.add(e.templateId); } }));
  const now = new Date(model.now || Date.now());
  const month = exs.filter((e) => { const d = new Date(e.best.date); return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth(); });
  const latest = [...exs].sort((a, b) => ms(b.best.date) - ms(a.best.date))[0];
  let title = 'No PBs yet';
  if (exs.length) title = month.length >= 2 ? `${month.length} PBs this month` : `Latest PB: ${split(latest.title).name}, ${latest.best.unit === 'reps' ? num(latest.best.value) + ' reps' : wt(latest.best.value, latest)}`;
  const pop = !popped; popped = true;
  const byRecent = [...exs].sort((a, b) => ms(b.lastDate || b.best.date) - ms(a.lastDate || a.best.date));
  const sections = [...GAINLINGS.map((g) => ({ id: g.id as string, name: g.name, list: byRecent.filter((e) => e.primary && GROUP_OF[e.primary] === g.id) })),
    { id: 'other', name: 'Other', list: byRecent.filter((e) => !(e.primary && GROUP_OF[e.primary])) }].filter((x) => x.id !== 'other' || x.list.length);
  // One Gainling at a time (phones scroll far less). Default: the first with any lifts.
  const cur = sections.find((x) => x.id === tab) || sections.find((x) => x.list.length) || sections[0];
  const keys = (e: React.KeyboardEvent) => {
    const i = sections.indexOf(cur), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = sections[(i + d + sections.length) % sections.length];
    setTab(next.id); document.getElementById('pbt-' + next.id)?.focus();
  };
  return (
    <section className="card" aria-labelledby="pbs-h">
      <h2 id="pbs-h">{title}</h2>
      {!exs.length ? <p className="muted">Log a few sessions and your best lifts land here.</p> : (
        <>
          <div role="tablist" aria-label="Gainlings" className="mb-4 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${sections.length}, minmax(0, 1fr))` }} onKeyDown={keys}>
            {sections.map((x) => {
              const on = x.id === cur.id;
              return (
                <button key={x.id} id={'pbt-' + x.id} type="button" role="tab" aria-selected={on} aria-controls="pbs-panel" tabIndex={on ? 0 : -1} aria-label={x.name + ' (' + x.list.length + ')'} title={x.name}
                  className={'flex aspect-square min-h-11 items-center justify-center rounded-[18px] ' + (on ? 'bg-lime shadow-[inset_0_-3px_0_#7fc42e]' : 'bg-white/45 dark:bg-white/10') + (x.list.length ? '' : ' opacity-40')}
                  onClick={() => setTab(x.id)}>
                  {x.id === 'other' ? <span className="text-xs font-semibold">Other</span> : <Gainling type={x.id} form="toned" still size={34} />}
                </button>
              );
            })}
          </div>
          <section id="pbs-panel" role="tabpanel" aria-labelledby={'pbs-' + cur.id}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 id={'pbs-' + cur.id} className="font-pixel text-xl font-normal">{cur.name}</h3>
              {cur.list.length > 0 && <button type="button" className="btn min-h-9 text-sm" aria-label={'Choose ' + cur.name + ' PBs'} onClick={() => setOpen(cur.id)}>Choose <span className="muted font-num font-medium">{shown(cur.list, picks[cur.id]).length}/{cur.list.length}</span></button>}
            </div>
            {!cur.list.length ? <p className="muted">No {cur.name} lifts logged yet.</p> : (
              <div role="list" className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] sm:gap-3">
                {byWeight(shown(cur.list, picks[cur.id])).map((e) => <Item key={e.templateId} ex={e} isPb={pbIds.has(e.templateId)} pop={pop} />)}
              </div>
            )}
          </section>
        </>
      )}
      {open && (() => { const s = sections.find((x) => x.id === open); return s && <Picker name={s.name} gid={s.id} list={s.list} picks={picks} setPicks={setPicks} onClose={() => setOpen(null)} />; })()}
    </section>
  );
}
