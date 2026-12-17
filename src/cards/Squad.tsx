// The Squad page: weekly goal, milestones; shop and wardrobe open as pop-ups.
import { useEffect, useRef, useState } from 'react';
import { buy, equip, setGoal } from '@/lib/data';
import { Gainling, PixelIcon } from '@/gainlings/Gainling';
import { GOAL_MAX, GOAL_MIN, SLOTS } from '@/gainlings/rules';
import { accessories, meta, renderGym } from '@/gainlings/sprites';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icons';
import { errText, type Ctx } from './ctx';
import { num, pct, stripesOf, viewForm, xpText } from './six.logic';
import type { GainlingId } from '@/lib/types';

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function Squad({ ctx, dressId, setDressId }: { ctx: Ctx; dressId: GainlingId; setDressId: (id: GainlingId) => void }) {
  const G = ctx.state.gainlings;
  const [shop, setShop] = useState(false), [wardrobe, setWardrobe] = useState(false);
  const [err, setErr] = useState(''), [live, setLive] = useState('');
  const gym = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (gym.current) try { renderGym(gym.current, { width: 160, height: 90, scale: 4 }); } catch { /* ignore */ } }, []);

  const g = G.gainlings.find((x) => x.id === dressId) || G.gainlings[0];
  const announce = (m: string) => { setLive(''); setTimeout(() => setLive(m), 30); };
  async function go(p: Parameters<Ctx['act']>[0], ok: string) {
    setErr('');
    const r = await ctx.act(p, { quiet: true });
    if (r.ok) announce(ok); else setErr(errText(r));
  }
  const shown = G.nextGoal != null ? G.nextGoal : G.goal, n = G.sessionsThisWeek, done = Math.min(n, G.goal);
  const groups = SLOTS.map((slot) => [slot, accessories.filter((a) => a.slot === slot)] as const).filter((x) => x[1].length);
  const own = groups.map(([s, l]) => [s, l.filter((a) => G.owned.includes(a.id))] as const).filter((x) => x[1].length);
  
  return (
    <section className="card" aria-labelledby="sq-h">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="sq-h" className="h-pixel !mb-0 !text-2xl">Gainlings</h2>
        <p className="flex items-center gap-1 font-semibold tabular-nums" aria-label={G.gains.balance + ' Gains'}><PixelIcon name="gains" size={28} />{G.gains.balance} <span className="text-sm font-medium text-muted">Gains</span></p>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:justify-end">
        <button type="button" className="btn" onClick={() => setWardrobe(true)}><Icon name="wardrobe" size={20} />Wardrobe</button>
        <button type="button" className="btn" onClick={() => setShop(true)}><Icon name="shop" size={20} />Shop</button>
      </div>
      {err && !shop && !wardrobe && <p role="alert" className="err mb-2">{err}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="border-2 border-line p-3" aria-labelledby="sq-name">
          <div className="relative mx-auto aspect-video w-full overflow-hidden border-2 border-line">
            <canvas ref={gym} aria-hidden="true" className="absolute inset-0 size-full" style={{ imageRendering: 'pixelated' }} />
            <Gainling type={g.id} form={viewForm(g)} mood={g.mood === 'tired' ? 'tired' : 'happy'} equipped={g.equipped} stripes={stripesOf(g)} size={140} className="absolute bottom-1 left-1/2 -translate-x-1/2" />
          </div>
          <h3 id="sq-name" className="mt-2">{g.name} <span className="chip" style={{ background: meta[g.id].color, color: '#14102b' }}>{viewForm(g)}</span>{g.mood === 'tired' && <span className="chip ml-1">tired</span>}</h3>
          <p className="muted">{g.label} · LV {g.level} · {xpText(g)}</p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Who to dress">
            {G.gainlings.map((x) => (
              <button key={x.id} type="button" className="btn min-h-9 text-sm" aria-pressed={x.id === dressId} style={x.id === dressId ? { background: meta[x.id].color, color: '#14102b' } : undefined}
                onClick={() => { setDressId(x.id); announce('Dressing ' + x.name + '.'); }}>{x.name}</button>
            ))}
          </div>
        </section>
        <div className="grid content-start gap-4">
          <section className="border-2 border-line p-3" aria-labelledby="sq-week">
            <h3 id="sq-week">This week</h3>
            <div className="flex justify-between"><span><b className="text-2xl font-semibold tabular-nums">{n}</b>/{G.goal} sessions</span><span className="muted">{n >= G.goal ? 'Goal hit' : (G.goal - n) + ' to go'}</span></div>
            <div className="my-2 flex gap-1" aria-hidden="true">{Array.from({ length: G.goal }, (_, i) => <i key={i} className={'h-3 flex-1 border-2 border-line ' + (i < done ? 'bg-lime' : 'bg-track')} />)}</div>
            <div className="flex items-center gap-2" role="group" aria-labelledby="sq-goal">
              <span id="sq-goal" className="mr-auto">Weekly goal</span>
              <button type="button" className="btn size-10 !px-0" aria-label="Lower weekly goal" disabled={shown <= GOAL_MIN} onClick={() => go(setGoal(shown - 1), 'Weekly goal updated. It applies from Monday.')}>−</button>
              <output aria-live="polite" className="w-6 text-center text-lg font-semibold tabular-nums">{shown}</output>
              <button type="button" className="btn size-10 !px-0" aria-label="Raise weekly goal" disabled={shown >= GOAL_MAX} onClick={() => go(setGoal(shown + 1), 'Weekly goal updated. It applies from Monday.')}>+</button>
            </div>
            <p className="muted mt-1">Changes apply from Monday.</p>
            {G.nextGoal != null && <p className="mt-1 text-sm">{G.nextGoal} a week from Monday (this week stays {G.goal}). <button type="button" className="underline" onClick={() => go(setGoal(G.goal), 'Weekly goal updated. It applies from Monday.')}>Keep {G.goal}</button></p>}
          </section>
          <section className="border-2 border-line p-3" aria-labelledby="sq-miles">
            <h3 id="sq-miles" className="mb-1">Milestones</h3>
            <ul>{G.milestones.map((m) => (
              <li key={m.id} className={'flex items-center gap-2 border-t-2 border-dash py-1 first:border-0 ' + (m.earned ? '' : 'opacity-70')}>
                <PixelIcon name={m.earned ? 'trophy' : 'lock'} size={24} />
                <span className="min-w-0 flex-1">{m.name}<span className="muted block">{m.earned ? 'Earned' : m.progress + '/' + m.at + (m.kind === 'volume' ? ' t' : '')}</span></span>
                <span className="font-semibold tabular-nums">+{m.reward}<span className="sr-only"> Gains</span></span>
              </li>))}
            </ul>
          </section>
        </div>
      </div>
      {shop && (
        <Dialog label="sq-shop-h" onClose={() => setShop(false)}>
          <div className="mb-3 sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-2 border-b-2 border-dash bg-card px-5 pt-5 pb-2">
            <h2 id="sq-shop-h" className="h-pixel !mb-0 !text-2xl">Shop</h2>
            <div className="flex items-center gap-3">
              <p className="flex items-center gap-1 font-semibold tabular-nums" aria-label={G.gains.balance + ' Gains'}><PixelIcon name="gains" size={24} />{G.gains.balance}</p>
              <button type="button" className="btn min-h-9 text-sm" onClick={() => setShop(false)}>Close</button>
            </div>
          </div>
          <p className="muted mb-2">Previewing on {g.name}. Pick who to dress on the Squad page.</p>
          {err && <p role="alert" className="err mb-2">{err}</p>}
          <div className="grid gap-4">
            {groups.map(([slot, list]) => (
              <div key={slot}><h3 className="mb-1">{cap(slot)}</h3>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">{list.map((a) => {
                  const has = G.owned.includes(a.id), short = a.price - G.gains.balance, on = g.equipped?.[slot] === a.id;
                  return (
                    <li key={a.id} className={'flex flex-col items-center gap-1 border-2 p-2 text-center ' + (on ? 'border-line bg-lime text-onlime' : has ? 'border-dash' : 'border-line')}>
                      <Gainling type={dressId} form={viewForm(g)} still equipped={{ ...g.equipped, [a.slot]: a.id }} size={72} />
                      <span className="text-sm font-semibold">{a.name}</span>
                      <span className="muted">{cap(a.slot)}</span>
                      {has ? <span className="sr-only">Owned</span> : <span className="flex items-center gap-1 text-sm font-semibold tabular-nums"><PixelIcon name="gains" size={16} />{a.price}<span className="sr-only"> Gains</span></span>}
                      {has ? (
                        <button type="button" className="btn min-h-9 text-sm" aria-pressed={on} aria-label={(on ? 'Take off ' : 'Equip ') + a.name}
                          onClick={() => go(equip(dressId, slot, on ? null : a.id), (on ? 'Took off ' : 'Wearing ') + a.name + '.')}>{on ? 'Equipped' : 'Equip'}</button>
                      ) : (
                        <button type="button" className="btn btn-primary min-h-9 text-sm" aria-disabled={short > 0} aria-label={`Buy ${a.name} for ${a.price} Gains${short > 0 ? ', need ' + short + ' more' : ''}`}
                          onClick={() => short > 0 ? announce('Need ' + short + ' more Gains.') : go(buy(a.id), 'Bought ' + a.name + '. It is in your wardrobe.')}>{short > 0 ? 'Need ' + short : 'Buy'}</button>)}
                    </li>);
                })}</ul></div>))}
          </div>
          <div className="sr-only" role="status" aria-live="polite">{live}</div>
        </Dialog>
      )}
      {wardrobe && (
        <Dialog label="sq-ward-h" onClose={() => setWardrobe(false)}>
          <div className="mb-3 sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-2 border-b-2 border-dash bg-card px-5 pt-5 pb-2">
            <h2 id="sq-ward-h" className="h-pixel !mb-0 !text-2xl">Wardrobe</h2>
            <div className="flex items-center gap-3">
              <p className="flex items-center gap-1 font-semibold tabular-nums" aria-label={G.gains.balance + ' Gains'}><PixelIcon name="gains" size={24} />{G.gains.balance}</p>
              <button type="button" className="btn min-h-9 text-sm" onClick={() => setWardrobe(false)}>Close</button>
            </div>
          </div>
          {err && <p role="alert" className="err mb-2">{err}</p>}
          {!own.length ? <p className="muted">Nothing here yet. What you buy in the Shop lands here for every Gainling to wear.</p> : <div className="grid gap-3">
            <p className="muted">Dressing {g.name}. One item per slot; owned items can be worn by every Gainling.</p>
            {own.map(([slot, list]) => (
              <div key={slot}><h4 className="font-semibold">{cap(slot)}</h4>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{list.map((a) => {
                  const on = g.equipped?.[slot] === a.id;
                  return (
                    <li key={a.id} className={'flex flex-col items-center gap-1 border-2 p-2 text-center ' + (on ? 'border-line bg-lime text-onlime' : 'border-dash')}>
                      <Gainling type={dressId} form={viewForm(g)} still equipped={{ [a.slot]: a.id }} size={56} />
                      <span className="text-sm font-semibold">{a.name}</span>
                      <button type="button" className="btn min-h-9 text-sm" aria-pressed={on} aria-label={(on ? 'Take off ' : 'Wear ') + a.name}
                        onClick={() => go(equip(dressId, slot, on ? null : a.id), (on ? 'Took off ' : 'Wearing ') + a.name + '.')}>{on ? 'Wearing' : 'Wear'}</button>
                    </li>);
                })}</ul></div>))}
          </div>}
          <div className="sr-only" role="status" aria-live="polite">{live}</div>
        </Dialog>
      )}
      <div className="sr-only" role="status" aria-live="polite">{live}</div>
    </section>
  );
}
