// The Squad page: weekly goal, milestones; shop and wardrobe open as pop-ups.
import { useEffect, useRef, useState } from 'react';
import { buy, equip, setGoal } from '@/lib/data';
import { Gainling, PixelIcon } from '@/gainlings/Gainling';
import { agoText, GOAL_MAX, GOAL_MIN, SLOTS, WEAK_LINE } from '@/gainlings/rules';
import { accessories, backgrounds, palette, renderScene } from '@/gainlings/sprites';
import { LiquidGlassTabBar } from '@/components/ui/liquid-glass-tab-bar';
import { Lineup } from './Lineup';
import { Dialog } from '@/components/Dialog';
import { Icon, type IconName } from '@/components/Icons';
import { errText, type Ctx } from './ctx';
import { num, pct, stripesOf, viewForm, xpText } from './six.logic';
import type { GainlingId, Slot } from '@/lib/types';

// Mirrors the XP rules in supabase/functions/_shared/engine/xp.mjs (HIT_PRIMARY, HIT_SECONDARY, PB_XP, FIRST_XP, GOAL_XP).
const XP_RULES = [
  ['Beat last session', '+1'],
  ['Secondary muscle', '+½'],
  ['New PB', '+2'],
  ['First session', '+3'],
  ['Weekly goal (all Mites)', '+3'],
] as const;

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const SECTION_ICON: Record<'bg' | Slot, IconName> = { bg: 'scene', head: 'cap', face: 'shades', neck: 'necklace', hands: 'shaker', back: 'cape' };

/**
 * A pixel-art backdrop on a canvas; fills its parent box (or `className` size). Thumbnails use a 48x27 grid. The big stage keeps 27 rows
 * and widens the grid to its box's shape, so the short, wide desktop stage gets the whole scene drawn wider rather than a crop.
 */
function Scene({ id, big, className }: { id: string; big?: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [cols, setCols] = useState(48);
  useEffect(() => {
    const box = big ? ref.current?.parentElement : null;
    if (!box) return;
    const fit = () => { const r = box.getBoundingClientRect(); if (r.height) setCols(Math.max(48, Math.round((27 * r.width) / r.height))); };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [big]);
  useEffect(() => { if (ref.current) try { renderScene(ref.current, id, { width: big ? cols : 48, height: 27, scale: big ? 12 : 3 }); } catch { /* ignore */ } }, [id, big, cols]);
  return <canvas ref={ref} aria-hidden="true" className={className} style={{ imageRendering: 'pixelated' }} />;
}

export function Squad({ ctx, dressId, setDressId }: { ctx: Ctx; dressId: GainlingId; setDressId: (id: GainlingId) => void }) {
  const G = ctx.state.gainlings;
  // #/squad/shop (the Gains pill's "Spend in the Shop") opens the shop; closing it drops that from the address.
  const [shop, setShopState] = useState(() => location.hash === '#/squad/shop'), [wardrobe, setWardrobe] = useState(false), [xpHelp, setXpHelp] = useState(false);
  const [stab, setStab] = useState<'bg' | Slot>('bg');
  const setShop = (on: boolean) => { setShopState(on); if (!on && location.hash === '#/squad/shop') history.replaceState(null, '', '#/squad'); };
  useEffect(() => {
    const on = () => { if (location.hash === '#/squad/shop') setShopState(true); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const [err, setErr] = useState(''), [live, setLive] = useState('');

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
    <div className="grid gap-3" aria-labelledby="sq-h" role="region">
      <h2 id="sq-h" className="sr-only">Mites</h2>
      {err && !shop && !wardrobe && <p role="alert" className="err px-1">{err}</p>}
      <section className="glass min-w-0 rounded-[32px] p-2" aria-labelledby="sq-name">
        {/* Desktop: a short, wide stage (the scene is drawn wider to fit) so the cards below and the page's backdrop stay in view. */}
        <div className="relative mx-auto aspect-video w-full overflow-hidden rounded-[24px] lg:aspect-auto lg:h-[clamp(12rem,24dvh,16rem)]">
          <Scene id={g.bg || 'gym'} big className="absolute inset-0 size-full object-cover object-bottom" />
          <Gainling type={g.id} form={viewForm(g)} mood={g.mood === 'ok' ? 'happy' : g.mood} equipped={g.equipped} stripes={stripesOf(g)} size={140} className="absolute bottom-1 left-1/2 -translate-x-1/2" />
        </div>
        <div className="flex items-center justify-between gap-2 px-2 pt-2.5">
          <h3 id="sq-name" className="min-w-0 truncate font-pixel text-[22px] font-normal leading-tight">{g.name}</h3>
          <button type="button" className="btn btn-primary min-h-9 shrink-0 text-sm" onClick={() => setWardrobe(true)}><Icon name="wardrobe" size={18} />Dress up</button>
        </div>
        <div className="flex items-center gap-2 px-2 pb-1 pt-1">
          <span className="inline-flex items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-1 text-[13px] font-semibold text-[#14102b]"
            style={{ background: `linear-gradient(180deg, ${palette(g.id)['1']}, ${palette(g.id)['2']})`, boxShadow: `inset 0 -2px 0 ${palette(g.id)['3']}, inset 0 1px 0 ${palette(g.id)['4']}` }}>
            <span className="grid size-5 place-items-center rounded-full font-num text-[11px] text-white" style={{ background: palette(g.id)['3'] }}>{g.level}</span>
            {cap(viewForm(g))}<span className="sr-only">, level {g.level}</span>
          </span>
          <span className={'chip ' + (g.mood === 'tired' ? 'chip-rec' : g.mood === 'weak' ? 'chip-weak' : 'chip-lime')}>{g.mood === 'tired' ? 'Recovering' : g.mood === 'weak' ? 'Weak' : 'Ready'}</span>
        </div>
        <p className="muted flex items-center gap-2 px-2"><span className="font-num truncate">{xpText(g)}</span><button type="button" className="shrink-0 text-xs font-semibold underline" onClick={() => setXpHelp(true)}>How XP works</button></p>
        {/* Reserved room so the card is the same height in every mood (two lines on phones, one on desktop where it fits). */}
        <p className={'min-h-[3.25rem] px-2 lg:min-h-[1.5rem] ' + (g.mood === 'weak' ? 'font-semibold' : 'muted')}>{g.mood === 'weak' ? WEAK_LINE[g.id] : g.mood === 'tired' ? 'Recovering: trained ' + agoText(g.lastTrainedAt) : ''}</p>
        <div className="pb-1.5">
          <Lineup list={G.gainlings} value={dressId} onPick={(id) => { setDressId(id); announce('Dressing ' + G.gainlings.find((x) => x.id === id)?.name + '.'); }} />
        </div>
      </section>

      <section className="card !rounded-[26px]" role="group" aria-label={'Background for ' + g.name}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="px-0.5 text-sm">Background</h3>
          <button type="button" className="btn min-h-9 text-sm" onClick={() => setShop(true)}><Icon name="shop" size={18} />Shop</button>
        </div>
        <ul className="flex gap-2 overflow-x-auto p-1">{backgrounds.map((b) => {
          const has = G.owned.includes(b.id), on = (g.bg || 'gym') === b.id;
          return (
            <li key={b.id} className="w-24 shrink-0">
              <button type="button" aria-pressed={on} aria-label={has ? (on ? b.name + ', selected' : 'Use ' + b.name) : `${b.name}, ${b.price} Gains. Open shop`}
                onClick={() => has ? go(equip(dressId, 'bg', b.id), b.name + ' background set.') : (setStab('bg'), setShop(true))}
                className="flex w-full flex-col items-center gap-2 p-0">
                <Scene id={b.id} className={'block aspect-video w-full rounded-[14px] ' + (on ? 'outline outline-[3px] outline-offset-2 outline-ink ' : '') + (has ? '' : 'opacity-60')} />
                <span className="flex items-center gap-1 text-[11px] font-semibold">{has ? (on ? 'On' : b.name) : <><PixelIcon name="gains" size={12} /><span className="font-num">{b.price}</span></>}</span>
              </button>
            </li>);
        })}</ul>
      </section>

      <div className="grid gap-3">
        <section className="card !rounded-[26px]" aria-labelledby="sq-week">
          <h3 id="sq-week" className="text-sm">This week</h3>
          <div className="flex items-baseline justify-between"><span><b className="font-num text-2xl font-normal">{n}</b>/<span className="font-num">{G.goal}</span> sessions</span><span className="muted">{n >= G.goal ? 'Goal hit' : <><span className="font-num">{G.goal - n}</span> to go</>}</span></div>
          <div className="my-2 flex gap-1" aria-hidden="true">{Array.from({ length: G.goal }, (_, i) => <i key={i} className={'h-3 flex-1 rounded-full ' + (i < done ? 'bg-lime shadow-[inset_0_-2px_0_#7fc42e]' : 'bg-ink/10')} />)}</div>          <div className="flex items-center gap-2" role="group" aria-labelledby="sq-goal">
            <span id="sq-goal" className="mr-auto">Weekly goal</span>
            <button type="button" className="btn size-10 !rounded-full !px-0" aria-label="Lower weekly goal" disabled={shown <= GOAL_MIN} onClick={() => go(setGoal(shown - 1), 'Weekly goal updated. It applies from Monday.')}>−</button>
            <output aria-live="polite" className="font-num w-6 text-center text-lg">{shown}</output>
            <button type="button" className="btn size-10 !rounded-full !px-0" aria-label="Raise weekly goal" disabled={shown >= GOAL_MAX} onClick={() => go(setGoal(shown + 1), 'Weekly goal updated. It applies from Monday.')}>+</button>
          </div>
          <p className="muted mt-1">Count resets every Monday. Goal changes apply from Monday too.</p>
          {G.nextGoal != null && <p className="mt-1 text-sm"><span className="font-num">{G.nextGoal}</span> a week from Monday (this week stays <span className="font-num">{G.goal}</span>). <button type="button" className="underline" onClick={() => go(setGoal(G.goal), 'Weekly goal updated. It applies from Monday.')}>Keep {G.goal}</button></p>}
        </section>
        <section className="card !rounded-[26px]" aria-labelledby="sq-miles">
          <h3 id="sq-miles" className="mb-1 text-sm">Milestones</h3>
          <ul>{G.milestones.map((m) => (
            <li key={m.id} className={'flex items-center gap-2.5 border-t border-ink/10 py-2 first:border-0'}>
              <span className={m.earned ? '' : 'opacity-60'}><PixelIcon name={m.earned ? 'trophy' : 'lock'} size={24} /></span>
              <span className="min-w-0 flex-1">{m.name}<span className="muted block text-xs">{m.earned ? 'Earned' : <><span className="font-num">{m.progress}/{m.at}</span>{m.kind === 'volume' ? ' t' : ''}</>}</span></span>
              <span className="flex items-center gap-1 rounded-full bg-[#ffd23f]/35 py-0.5 pl-1.5 pr-2.5"><PixelIcon name="gains" size={18} /><span className="font-num text-[13px]">+{m.reward}</span><span className="sr-only"> Gains</span></span>
            </li>))}
          </ul>
        </section>
      </div>
      {shop && (
        <Dialog label="sq-shop-h" onClose={() => setShop(false)}>
          <div className="sticky -top-3.5 z-10 -mx-3.5 -mt-3.5 mb-3 bg-card/85 px-3.5 pt-3.5 backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <h2 id="sq-shop-h" className="h-pixel !mb-0 !text-2xl">Shop</h2>
              <div className="flex items-center gap-3">
                <p className="glass-pill flex items-center gap-1.5 py-1 pl-1.5 pr-3" aria-label={G.gains.balance + ' Gains'}><PixelIcon name="gains" size={22} /><span className="font-num text-sm">{G.gains.balance}</span></p>
                <button type="button" className="btn min-h-9 text-sm" onClick={() => setShop(false)}>Close</button>
              </div>
            </div>
            <div className="mt-2 flex justify-center pb-2">
              <LiquidGlassTabBar ariaLabel="Shop sections" labels="always" value={stab} accent="light-dark(#14102b, #ffffff)"
                items={(['bg', ...groups.map(([slot]) => slot)] as const).map((k) => ({ id: k, label: k === 'bg' ? 'Scenes' : cap(k), icon: <Icon name={SECTION_ICON[k]} size={26} /> }))}
                onChange={(id) => setStab(id as 'bg' | Slot)} />
            </div>
          </div>
          {err && <p role="alert" className="err mb-2">{err}</p>}
          <div id="shop-panel" className="min-h-[50dvh]" role="tabpanel" aria-label={stab === 'bg' ? 'Backgrounds' : cap(stab)}>
            {stab === 'bg' && <div>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">{backgrounds.map((b) => {
                const has = G.owned.includes(b.id), short = b.price - G.gains.balance, on = (g.bg || 'gym') === b.id;
                return (
                  <li key={b.id} className={'flex flex-col items-center gap-1 rounded-[18px] p-2 text-center ' + (on ? 'bg-lime text-onlime' : 'bg-white/50 dark:bg-white/10')}>
                    <div className="relative w-full overflow-hidden rounded-[12px]">
                      <Scene id={b.id} className="block aspect-video w-full" />
                      <Gainling type={dressId} form={viewForm(g)} still equipped={g.equipped} size={56} className="absolute bottom-0 left-1/2 -translate-x-1/2" />
                    </div>
                    <span className="text-sm font-semibold">{b.name}</span>
                    {has ? <span className="sr-only">Owned</span> : <span className="flex items-center gap-1 rounded-full bg-[#ffd23f]/35 py-0.5 pl-1 pr-2"><PixelIcon name="gains" size={16} /><span className="font-num text-xs">{b.price}</span><span className="sr-only"> Gains</span></span>}
                    {has ? (
                      <button type="button" className="btn min-h-9 text-sm" aria-pressed={on} aria-label={(on ? 'Using ' : 'Use ') + b.name}
                        onClick={() => go(equip(dressId, 'bg', b.id), b.name + ' background set.')}>{on ? 'In use' : 'Use'}</button>
                    ) : (
                      <button type="button" className="btn min-h-9 text-sm" aria-disabled={short > 0} aria-label={`Buy ${b.name} for ${b.price} Gains${short > 0 ? ', need ' + short + ' more' : ''}`}
                        onClick={() => short > 0 ? announce('Need ' + short + ' more Gains.') : go(buy(b.id), 'Bought ' + b.name + '. It is in your backgrounds.')}>{short > 0 ? 'Need ' + short : 'Buy'}</button>)}
                  </li>);
              })}</ul></div>}
            {groups.filter(([slot]) => slot === stab).map(([slot, list]) => (
              <div key={slot}>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">{list.map((a) => {
                  const has = G.owned.includes(a.id), short = a.price - G.gains.balance, on = g.equipped?.[slot] === a.id;
                  return (
                    <li key={a.id} className={'flex flex-col items-center gap-1 rounded-[18px] p-2 text-center ' + (on ? 'bg-lime text-onlime' : 'bg-white/50 dark:bg-white/10')}>
                      <Gainling type={dressId} form={viewForm(g)} still equipped={{ ...g.equipped, [a.slot]: a.id }} size={72} />
                      <span className="text-sm font-semibold">{a.name}</span>
                      {has ? <span className="sr-only">Owned</span> : <span className="flex items-center gap-1 rounded-full bg-[#ffd23f]/35 py-0.5 pl-1 pr-2"><PixelIcon name="gains" size={16} /><span className="font-num text-xs">{a.price}</span><span className="sr-only"> Gains</span></span>}
                      {has ? (
                        <button type="button" className="btn min-h-9 text-sm" aria-pressed={on} aria-label={(on ? 'Take off ' : 'Equip ') + a.name}
                          onClick={() => go(equip(dressId, slot, on ? null : a.id), (on ? 'Took off ' : 'Wearing ') + a.name + '.')}>{on ? 'Equipped' : 'Equip'}</button>
                      ) : (
                        <button type="button" className="btn min-h-9 text-sm" aria-disabled={short > 0} aria-label={`Buy ${a.name} for ${a.price} Gains${short > 0 ? ', need ' + short + ' more' : ''}`}
                          onClick={() => short > 0 ? announce('Need ' + short + ' more Gains.') : go(buy(a.id), 'Bought ' + a.name + '. It is in your wardrobe.')}>{short > 0 ? 'Need ' + short : 'Buy'}</button>)}
                    </li>);
                })}</ul></div>))}
          </div>
          <div className="sr-only" role="status" aria-live="polite">{live}</div>
        </Dialog>
      )}
      {xpHelp && (
        <Dialog label="sq-xp-h" onClose={() => setXpHelp(false)}>
          <h2 id="sq-xp-h" className="h-pixel !mb-1 !text-2xl">How XP works</h2>
          <p className="muted text-sm">Per exercise, not per workout.</p>
          <ul className="mt-2 flex flex-col text-sm">{XP_RULES.map(([what, xp]) => (
            <li key={what} className="flex items-baseline justify-between gap-3 border-t border-ink/10 py-2 first:border-0"><span>{what}</span><span className="font-num shrink-0 font-semibold">{xp}</span></li>
          ))}</ul>
          <div className="mt-3 flex justify-end"><button type="button" className="btn btn-primary px-6" onClick={() => setXpHelp(false)}>OK</button></div>
        </Dialog>
      )}
      {wardrobe && (
        <Dialog label="sq-ward-h" onClose={() => setWardrobe(false)}>
          <div className="mb-3 sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-2 bg-card/85 px-5 pt-5 pb-2 backdrop-blur-md">
            <h2 id="sq-ward-h" className="h-pixel !mb-0 !text-2xl">Wardrobe</h2>
            <div className="flex items-center gap-3">
              <p className="glass-pill flex items-center gap-1.5 py-1 pl-1.5 pr-3" aria-label={G.gains.balance + ' Gains'}><PixelIcon name="gains" size={22} /><span className="font-num text-sm">{G.gains.balance}</span></p>
              <button type="button" className="btn min-h-9 text-sm" onClick={() => setWardrobe(false)}>Close</button>
            </div>
          </div>
          {err && <p role="alert" className="err mb-2">{err}</p>}
          {!own.length ? <p className="muted">Nothing here yet. What you buy in the Shop lands here for every Mite to wear.</p> : <div className="grid gap-3">
            {own.map(([slot, list]) => (
              <div key={slot}><h4 className="font-semibold">{cap(slot)}</h4>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{list.map((a) => {
                  const on = g.equipped?.[slot] === a.id;
                  return (
                    <li key={a.id} className={'flex flex-col items-center gap-1 rounded-[18px] p-2 text-center ' + (on ? 'bg-lime text-onlime' : 'bg-white/50 dark:bg-white/10')}>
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
    </div>
  );
}
