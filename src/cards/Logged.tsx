import { useEffect, useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { Gainling, PixelIcon } from '@/gainlings/Gainling';
import { fmt } from '@/lib/fmt';
import type { HevyWorkout } from '@/lib/types';
import type { Ctx } from './ctx';
import { Summary } from './Changes';
import { meta } from '@/gainlings/sprites';
import { changesOf, xpAt, eventsOf, gainsOf, perGainling, unseen } from './logged.logic';

export const SEEN_KEY = 'ld.seenWorkout';
const read = () => { try { return localStorage.getItem(SEEN_KEY); } catch { return null; } };
const write = (v: string) => { try { localStorage.setItem(SEEN_KEY, v); } catch { /* private mode: it just shows again */ } };

/** The workouts logged since the user last saw the app (empty on the first load, which only records the latest). */
export function useUnseen(ctx: Ctx | null, enabled: boolean) {
  const [list, setList] = useState<HevyWorkout[] | null>(null);
  const ws = ctx?.state.workouts;
  useEffect(() => {
    if (!enabled || !ws || list) return;
    const latest = ws.reduce<string>((m, w) => (w.start_time > m ? w.start_time : m), '');
    const seen = read();
    if (seen === null) { if (latest) write(latest); setList([]); return; }
    setList(unseen(ws, seen));
  }, [enabled, ws, list]);
  return [list ?? [], () => { const l = list; if (l?.length) write(l[0].start_time); setList([]); }] as const;
}

function Row({ r, ctx, i }: { r: ReturnType<typeof perGainling>[number]; ctx: Ctx; i: number }) {
  const g = ctx.state.gainlings.gainlings.find((x) => x.id === r.id)!;
  const pct = (xp: number, lvl: number) => (g.xpForNext === null && lvl >= g.level ? 100 : Math.max(0, Math.min(100, (xp - xpAt(lvl)) / (xpAt(lvl + 1) - xpAt(lvl)) * 100)));
  const to = pct(r.after, r.to), from = r.to > r.from ? 0 : pct(r.before, r.from);
  const lift = r.pb && ctx.state.templates[r.pb]?.title;
  const d = (0.4 + i * 0.3) + 's'; // staggered start
  return (
    <li className="flex items-center gap-3 rounded-[14px] bg-white/60 px-3 py-2.5 dark:bg-white/10" style={{ '--d': d } as React.CSSProperties}>
      <Gainling type={g.id} form={g.form} mood={g.mood} equipped={g.equipped} size={48} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2"><span className="font-semibold">{g.name}</span><span className="font-num lg-xp text-[13px]">+{fmt.int(r.delta)} XP</span></div>
        <div className="my-1 h-2.5 overflow-hidden rounded-[3px] bg-[#14102b]/10 dark:bg-white/15" role="progressbar" aria-valuenow={Math.round(to)} aria-valuemin={0} aria-valuemax={100} aria-label={g.name + ' XP to next level'}>
          <div className="lg-fill h-full shadow-[inset_0_-3px_0_rgba(0,0,0,.15)]" style={{ width: to + '%', '--from': from + '%', background: meta[g.id].color } as React.CSSProperties} />
        </div>
        <span className="lg-note text-xs font-medium opacity-80">{r.to > r.from ? <>Level up! LV <span className="font-num">{r.from} → {r.to}</span></> : lift ? <>LV <span className="font-num">{r.to}</span> · new PB on {lift}</> : <>LV <span className="font-num">{r.to}</span></>}</span>
      </div>
    </li>
  );
}

export function Logged({ ctx, workouts, onClose }: { ctx: Ctx; workouts: HevyWorkout[]; onClose: () => void }) {
  const w = workouts[0], { state } = ctx;
  const evs = eventsOf(w, state.xpEvents);
  const rows = perGainling(w, state.xpEvents, (id) => state.gainlings.gainlings.find((g) => g.id === id)?.level ?? 1);
  const changes = changesOf(w, state.changes);
  const mw = ctx.model.workouts.find((x) => x.id === w.id);
  const gains = gainsOf(evs), more = workouts.length - 1;
  return (
    <Dialog label="logged-h" onClose={onClose}>
      <p className="text-[13px] font-semibold opacity-70">Since you were last here</p>
      <h2 id="logged-h" className="h-pixel !mb-0 !text-3xl">{w.title} logged</h2>
      <p className="mt-1 text-sm">
        {fmt.date(w.start_time)}{mw ? <> · <span className="font-num">{fmt.min(mw.minutes)}</span> · <span className="font-num">{mw.sets}</span> sets</> : ''}{more > 0 ? <> · +<span className="font-num">{more}</span> more since last time</> : ''}
      </p>
      {rows.length > 0 && <ul className="mt-3 flex flex-col gap-2">{rows.map((r, i) => <Row key={r.id} r={r} ctx={ctx} i={i} />)}</ul>}
      <section className="logged-routine mt-3 rounded-[14px] bg-[#14102b] px-3.5 py-3 text-white" aria-labelledby="logged-r-h">
        <h3 id="logged-r-h" className="font-pixel text-[17px] font-normal">Routine updated in Hevy</h3>
        {changes.length > 0 ? (
          <>
            <ul className="mt-1.5 flex flex-col gap-1 text-sm">{changes.map((c) => <li key={c.id}><Summary c={c} /></li>)}</ul>
            <p className="mt-2 text-xs opacity-70">Progressive overload: you hit your reps, so next session asks a little more.</p>
          </>
        ) : <p className="mt-1 text-sm opacity-80">Reps missed, so weights stay the same next time.</p>}
      </section>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="flex items-center gap-1 text-sm font-semibold" aria-label={gains + ' Gains earned'}><PixelIcon name="gains" size={20} /><span className="font-num">+{gains}</span> Gains</span>
        <button type="button" className="btn btn-primary px-6" onClick={onClose}>Done</button>
      </div>
    </Dialog>
  );
}
