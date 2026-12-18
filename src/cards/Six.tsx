import { useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { Gainling } from '@/gainlings/Gainling';
import { accessories, meta } from '@/gainlings/sprites';
import { agoText, WEAK_LINE } from '@/gainlings/rules';
import { fmt } from '@/lib/fmt';
import { num, pct, routinesFor, stripesOf, viewForm, waiting } from './six.logic';
import type { Ctx } from './ctx';
import type { Gainling as G, GainlingId } from '@/lib/types';

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const accName = (id: string) => accessories.find((a) => a.id === id)?.name;
const face = (g: G) => (g.mood === 'ok' ? 'happy' : g.mood);
const moodText = (g: G) => (g.mood === 'tired' ? 'Recovering' : g.mood === 'weak' ? 'Weak' : 'OK');

function Detail({ g, onDress, onClose }: { g: G; onDress: () => void; onClose: () => void }) {
  const worn = Object.values(g.equipped || {}).map((id) => accName(id)).filter(Boolean);
  return (
    <Dialog label="gd-h" onClose={onClose}>
      <div className="flex flex-col items-center gap-1 text-center">
        <Gainling type={g.id} form={viewForm(g)} mood={face(g)} equipped={g.equipped} stripes={stripesOf(g)} size={160} />
        <h2 id="gd-h" className="h-pixel !mb-0 !text-2xl">{g.name}</h2>
        <p className="muted">{g.label} · {cap(viewForm(g))}{g.mood === 'tired' ? ' · Recovering: trained ' + agoText(g.lastTrainedAt) : ''}</p>
        {g.mood === 'weak' && <p className="font-semibold">{WEAK_LINE[g.id]}</p>}
      </div>
      <div className="my-3">
        <div className="flex justify-between"><b className="font-num">LV {g.level}</b><span><span className="font-num">{num(g.xp)}</span> XP · {g.xpForNext == null ? 'max level' : <><span className="font-num">{num(g.xpForNext - g.xp)}</span> to next level</>}</span></div>
        <span className="bar" aria-hidden="true" style={{ '--mc': meta[g.id].color } as React.CSSProperties}><i style={{ width: pct(g) + '%' }} /></span>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div><dt className="muted">Sets this week</dt><dd className="font-num text-xl">{num(g.setsThisWeek)}</dd></div>
        <div><dt className="muted">Sets last week</dt><dd className="font-num text-xl">{num(g.setsLastWeek)}</dd></div>
      </dl>
      <h3 className="mt-3">Top lifts</h3>
      <ul>{g.topLifts.length ? g.topLifts.map((l) => (
        <li key={l.templateId} className="mt-1 flex justify-between gap-2 rounded-[14px] bg-white/50 px-3 py-2 dark:bg-white/10"><span>{l.title}</span><b className="font-num">{l.best.unit === 'kg' ? fmt.kg(l.best.value) : l.best.value + ' reps'}</b></li>
      )) : <li className="muted">No lifts for this muscle group yet.</li>}</ul>
      <h3 className="mt-3">Wearing</h3>
      <p>{worn.length ? worn.join(', ') : 'Nothing yet'}</p>
      <div className="mt-4 flex gap-2"><button type="button" className="btn" onClick={onDress}>Dress up</button><button type="button" className="btn btn-primary" autoFocus onClick={onClose}>Close</button></div>
    </Dialog>
  );
}

const HEVY = 'https://hevy.com';

/** "Train <muscle>": points at the user's routine for it in Hevy, or tells them to make one. */
function Train({ g, ctx, onClose }: { g: G; ctx: Ctx; onClose: () => void }) {
  const { state } = ctx;
  const [best, ...rest] = routinesFor(g.id, state.routines, state.templates);
  const label = g.label.toLowerCase();
  return (
    <Dialog label="tr-h" onClose={onClose} className="!w-[min(26rem,calc(100vw-1.5rem))]">
      <div className="flex flex-col items-center gap-1 text-center">
        <Gainling type={g.id} form={viewForm(g)} mood={face(g)} equipped={g.equipped} stripes={stripesOf(g)} size={112} />
        <h2 id="tr-h" className="h-pixel !mb-0 !text-2xl">Train {label}</h2>
      </div>
      {best ? (
        <div className="mt-3">
          <p>Start <b>{best.title}</b> in Hevy. {g.name} gets the XP when it syncs back here.</p>
          <ul className="mt-2 space-y-1">
            {best.data.exercises.map((e, i) => <li key={i} className="rounded-[14px] bg-white/50 px-3 py-1.5 text-sm dark:bg-white/10">{e.title}</li>)}
          </ul>
          <p className="muted mt-2 text-sm">{best.lastPerformed ? <>Last done <span className="font-num">{fmt.date(best.lastPerformed)}</span></> : 'Not done yet'}{rest.length ? ' · Also works: ' + rest.map((r) => r.title).join(', ') : ''}</p>
        </div>
      ) : (
        <div className="mt-3">
          <p>You don't have a routine for your {label} yet. In Hevy, go to <b>Workout</b>, tap <b>New Routine</b>, and add a few {label} exercises.</p>
          {g.topLifts.length > 0 && <p className="muted mt-2 text-sm">Lifts you've done before: {g.topLifts.map((l) => l.title).join(', ')}</p>}
          <p className="muted mt-2 text-sm">Once it's saved, LyfeDash picks it up on the next sync.</p>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <a className="btn btn-primary flex-1" href={HEVY} target="_blank" rel="noopener noreferrer" onClick={onClose}>{best ? 'Open Hevy' : 'Create it in Hevy'}</a>
        <button type="button" className="btn" autoFocus onClick={onClose}>Close</button>
      </div>
    </Dialog>
  );
}

export function Six({ ctx }: { ctx: Ctx }) {
  const { state } = ctx;
  const ready = !!(state.gainlings && state.sync?.firstSyncAt);
  const [detail, setDetail] = useState<GainlingId | null>(null);
  const [train, setTrain] = useState(false);

  const list: G[] = ready ? state.gainlings.gainlings : waiting();
  const S = ready ? state.gainlings : null;
  const open = list.find((g) => g.id === detail);
  // The most neglected weak Gainling (never trained first, then the oldest session).
  const nag = ready ? list.filter((g) => g.mood === 'weak').sort((a, b) => (a.lastTrainedAt ? Date.parse(a.lastTrainedAt) : 0) - (b.lastTrainedAt ? Date.parse(b.lastTrainedAt) : 0))[0] : undefined;

  return (
    <>
      {S && (
        <div className="mb-3 px-1">
          <p data-bg-text className="font-pixel text-4xl leading-tight uppercase">{S.sessionsThisWeek} of {S.goal} sessions</p>
          <div className="mt-2 flex gap-1" aria-hidden="true">
            {Array.from({ length: S.goal }, (_, i) => <i key={i} className={'h-2.5 flex-1 rounded-[3px] ' + (i < S.sessionsThisWeek ? 'bg-[#b8f06a] shadow-[inset_0_-3px_0_#7fc42e]' : 'bg-[#14102b]/10 dark:bg-white/15')} />)}
          </div>
        </div>
      )}
      <section className="card" aria-labelledby="six-h">
        <h2 id="six-h" className="sr-only">Your squad</h2>
        {!ready && <p className="muted mb-2">Reading your Hevy history…</p>}
        <ul className="grid grid-cols-3 gap-1.5 lg:grid-cols-6">
          {list.map((g) => (
            <li key={g.id}>
              <button type="button" data-testid="six-tile" disabled={!ready} style={{ '--mc': meta[g.id].color } as React.CSSProperties}
                aria-label={`${g.name}, ${g.label}, level ${g.level}, ${moodText(g).toLowerCase()}. Open details`}
                onClick={() => setDetail(g.id)}
                className={'flex w-full flex-col items-center gap-1 rounded-[18px] px-0.5 py-2 text-center enabled:active:translate-y-px ' + (g.mood === 'weak' ? 'bg-[rgba(255,107,107,.18)]' : 'bg-white/40 dark:bg-white/10')}>
                <Gainling type={g.id} form={viewForm(g)} mood={face(g)} equipped={g.equipped} stripes={stripesOf(g)} size={64} />
                <span className="text-[13px] font-semibold">{g.name}</span>
                <span className="font-num text-[11px]">LV {g.level}</span>
                {g.mood !== 'ok' && <span className={'chip ' + (g.mood === 'weak' ? 'chip-weak' : 'chip-rec')}>{moodText(g)}</span>}
              </button>
            </li>
          ))}
        </ul>
        {nag && (
          <div className="mt-1.5 flex items-center gap-2.5 rounded-[18px] border border-[rgba(255,107,107,.4)] bg-[rgba(255,107,107,.2)] py-2 pr-2 pl-3">
            <p className="flex-1 text-[13px] leading-snug">{WEAK_LINE[nag.id]}</p>
            <button type="button" className="btn btn-primary shrink-0 text-[13px]" data-testid="train-btn" onClick={() => setTrain(true)}>Train {nag.label.toLowerCase()}</button>
          </div>
        )}
        {ready && !state.workouts?.length && <a className="btn mt-3" href="?demo">See it with sample data</a>}
        {S && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="muted"><span className="font-num">{S.streak}</span>-week streak · <span className="font-num">{fmt.int(S.volumeThisWeek)}</span> kg lifted this week</p>
            <a className="btn text-sm" href="#/squad">Shop, wardrobe and weekly goal</a>
          </div>
        )}
        {train && nag && <Train g={nag} ctx={ctx} onClose={() => setTrain(false)} />}
        {open && <Detail g={open} onClose={() => setDetail(null)} onDress={() => { setDetail(null); location.hash = '#/squad/' + open.id; }} />}
      </section>
    </>
  );
}
