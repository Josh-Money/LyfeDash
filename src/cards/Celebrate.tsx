import { useEffect, useMemo, useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { Gainling, PixelIcon } from '@/gainlings/Gainling';
import { meta } from '@/gainlings/sprites';
import type { GainlingId } from '@/lib/types';
import type { Ctx } from './ctx';
import { buildQueue, formName, latestGoalWeek, sessionsIn, snapOf, type Item, type Snap } from './celebrate.logic';

const GOAL_KEY = 'ld.seenGoal', MITES_KEY = 'ld.seenMites';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: it just shows again */ } };

/** Goal / evolution / level-up pop-ups still to show. The first load only records what is current, so existing users are not spammed. */
export function useCelebrations(ctx: Ctx | null, enabled: boolean) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [mark, setMark] = useState<(() => void) | null>(null);
  const gs = ctx?.state.gainlings?.gainlings, events = ctx?.state.xpEvents;
  useEffect(() => {
    if (!enabled || !gs || !events || items) return;
    const seenWeek = get(GOAL_KEY), prev = get(MITES_KEY);
    // Seen state is saved once the queue is cleared, so closing the app mid-queue shows the rest next time.
    const save = () => { put(GOAL_KEY, latestGoalWeek(events) ?? seenWeek ?? '-'); put(MITES_KEY, JSON.stringify(snapOf(gs))); };
    let snap = {}; try { snap = prev ? JSON.parse(prev) : {}; } catch { /* corrupt: treat as first load */ }
    const q = seenWeek === null || prev === null ? [] : buildQueue(events, gs, seenWeek, snap);
    if (q.length) setMark(() => save); else save();
    setItems(q);
  }, [enabled, gs, events, items]);
  const next = () => {
    const rest = (items ?? []).slice(1);
    if (!rest.length && mark) { mark(); setMark(null); }
    setItems(rest);
  };
  return [items ?? [], next] as const;
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const IDS: GainlingId[] = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core'];

function Goal({ ctx, week, onClose }: { ctx: Ctx; week: string; onClose: () => void }) {
  const n = sessionsIn(ctx.state.workouts, week, ctx.state.user?.tz);
  const g = ctx.state.gainlings, gains = ctx.state.xpEvents.find((e) => e.kind === 'goal' && !e.gainlingId)?.gains ?? 15;
  // Confetti squares in Mite colours; positions come from the index so renders match.
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => ({ left: (i * 37) % 100, top: 4 + ((i * 53) % 70), c: meta[IDS[i % 6]].color, s: 6 + (i % 3) * 3, d: (i % 9) * 0.12, r: (i * 47) % 180 })), []);
  return (
    <Dialog label="goal-h" onClose={onClose}>
      <div className="confetti" aria-hidden="true">{bits.map((b, i) => <i key={i} style={{ left: b.left + '%', top: b.top + '%', width: b.s, height: b.s, background: b.c, '--d': b.d + 's', '--r': b.r + 'deg' } as React.CSSProperties} />)}</div>
      <h2 id="goal-h" className="h-pixel !mb-0 text-center !text-3xl">Weekly goal hit!</h2>
      <p className="mt-1 text-center text-sm"><span className="font-num">{n}/{g.goal}</span> sessions · <span className="font-num">{g.streak}</span> week streak</p>
      <div className="my-3 flex justify-center gap-1" aria-hidden="true">{g.gainlings.map((m) => <Gainling key={m.id} type={m.id} form={m.legend ? 'legend' : m.form} mood="happy" size={44} />)}</div>
      <div className="flex items-center justify-between gap-3">
        <span className="flex flex-col gap-0.5 text-sm font-semibold"><span className="flex items-center gap-1"><PixelIcon name="gains" size={20} /><span className="font-num">+{gains}</span> Gains</span><span><span className="font-num">+3</span> XP to every Mite</span></span>
        <button type="button" className="btn btn-primary px-6" onClick={onClose}>Done</button>
      </div>
    </Dialog>
  );
}

const STEPS = 14; // silhouette swaps before the reveal
function Evo({ ctx, id, from, to, onClose }: { ctx: Ctx; id: GainlingId; from: Snap; to: Snap; onClose: () => void }) {
  const g = ctx.state.gainlings.gainlings.find((x) => x.id === id)!;
  const [n, setN] = useState(reduced() ? STEPS + 1 : 0); // 0 intro, 1..STEPS swapping, > STEPS revealed
  useEffect(() => {
    if (n > STEPS) return;
    const t = setTimeout(() => setN(n + 1), n === 0 ? 1300 : Math.max(90, 520 * 0.8 ** n));
    return () => clearTimeout(t);
  }, [n]);
  const done = n > STEPS, f = (s: Snap) => (s.legend ? 'legend' : s.form);
  const shown = done || n % 2 === 1 ? to : from; // intro (0) shows the old form; swaps alternate
  return (
    <Dialog label="evo-h" onClose={onClose} className="evo">
      <div className="evo-stage" onClick={() => !done && setN(STEPS + 1)}>
        {done && <div className="evo-burst" aria-hidden="true" />}
        <div className={n > 0 && !done ? 'evo-sil' : done ? 'evo-pop' : ''}>
          <Gainling type={id} form={f(shown)} mood="happy" equipped={g.equipped} stripes={done ? to.stripes : from.stripes} size={160} still />
        </div>
      </div>
      <h2 id="evo-h" className="font-pixel mt-2 text-center text-2xl" aria-live="polite">
        {done ? <>{g.name} {to.legend ? 'became a Legend!' : <>evolved into {formName(to)}!</>}</> : <>What? {g.name} is evolving!</>}
      </h2>
      <div className="mt-4 flex justify-center">
        {done ? <button type="button" className="btn btn-primary px-6" onClick={onClose}>Done</button> : <button type="button" className="btn px-6" onClick={() => setN(STEPS + 1)}>Skip</button>}
      </div>
    </Dialog>
  );
}


/** Shows the first queued pop-up; closing it reveals the next (keyed so each one mounts fresh). */
export function Celebrate({ ctx, item, onClose }: { ctx: Ctx; item: Item; onClose: () => void }) {
  if (item.kind === 'goal') return <Goal key={'g' + item.week} ctx={ctx} week={item.week} onClose={onClose} />;
  return <Evo key={'e' + item.id} ctx={ctx} id={item.id} from={item.from} to={item.to} onClose={onClose} />;
}
