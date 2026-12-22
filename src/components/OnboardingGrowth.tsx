// Sign-up, screen 1: one Mite evolves up to a Legend in silhouette, standing on the bottom bar, then all six drop in.
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS } from '@/gainlings/rules';
import { GROWTH } from './onboarding.logic';

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const HOLD_MS = 2300, LEGEND_MS = 3800, SWAPS = 8, SWAP_MS = 110;
const SCALE = [0.72, 0.8, 0.9, 0.96, 1];

export const onResize = (cb: () => void) => { addEventListener('resize', cb); return () => removeEventListener('resize', cb); };
/** The tallest a Mite can be here: most of a phone's width, under half of any screen's height. */
export const useStage = () => useSyncExternalStore(onResize, () => Math.round(Math.min(innerWidth * 0.86, innerHeight * 0.46, 460)));

export function Growth() {
  const [at, setAt] = useState(() => (reduced() ? GROWTH.length : 0)), [swap, setSwap] = useState(0); // swap > 0: flickering into the next form
  const stage = useStage(), end = at >= GROWTH.length;
  useEffect(() => {
    if (end) return;
    const t = setTimeout(() => {
      if (swap === 0) { if (at === GROWTH.length - 1) setAt(at + 1); else setSwap(1); }
      else if (swap < SWAPS) setSwap(swap + 1);
      else { setAt(at + 1); setSwap(0); }
    }, swap ? SWAP_MS : at === GROWTH.length - 1 ? LEGEND_MS : HOLD_MS);
    return () => clearTimeout(t);
  }, [at, swap, end]);
  const bits = useMemo(() => Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * Math.PI * 2, d = 0.42 + (i % 3) * 0.12;
    return { '--x': Math.cos(a) * d * stage + 'px', '--y': Math.sin(a) * d * stage + 'px', width: 8 + (i % 3) * 4, height: 8 + (i % 3) * 4 } as CSSProperties;
  }), [stage]);

  if (end) return (
    <div data-testid="parade-end" className="flex flex-1 flex-col items-center text-center">
      <h1 tabIndex={-1} className="ob-title">Your turn</h1>
      <p className="ob-lead">Six Mites, one for each muscle group. Beat your targets and they grow.</p>
      {reduced() && <ul className="mt-4 grid gap-1 text-left">{GROWTH.map((g) => <li key={g.form}><b>{g.name}.</b> {g.line}</li>)}</ul>}
      <ul className="mt-auto grid grid-cols-3 justify-items-center gap-x-2 gap-y-3 pt-6 pb-4 sm:grid-cols-6 sm:gap-x-4">
        {GAINLINGS.map((g, i) => (
          <li key={g.id} className="text-center">
            <div className="ob-drop" style={{ '--d': i * 0.11 + 's' } as CSSProperties}><Gainling type={g.id} form="scrawny" size={Math.round(stage * (innerWidth < 640 ? 0.36 : 0.44))} stripes={0} /></div>
            <span className="font-pixel block text-lg leading-none">{g.name}</span><span className="text-sm">{g.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );

  const g = GROWTH[at], legend = g.form === 'legend', shown = swap % 2 ? at + 1 : at;
  return (
    // Tapping the scene moves it on; Skip in the footer is the keyboard's way past it.
    <div data-testid="parade" className="flex flex-1 cursor-pointer flex-col items-center text-center"
      onClick={() => { if (swap || legend) { setAt(at + 1); setSwap(0); } else setSwap(1); }}>
      <div key={at} className="ob-slam" aria-live="polite">
        <h1 tabIndex={-1} className="ob-title">{g.name}</h1>
        <p className="ob-lead">{g.line}</p>
        <p className="font-pixel mt-3 text-xl">Level <span className="font-num">{g.level}</span><span className="mx-3 inline-block h-3 w-3 bg-current" aria-hidden="true" />{g.when}</p>
      </div>
      <div key={'m' + at} aria-hidden="true" className={'relative mt-auto grid place-items-end justify-items-center ' + (at ? 'ob-quake' : '')} style={{ height: stage, width: stage }}>
        {legend && <div className="ob-rays" />}
        <div className="relative grid place-items-center" style={{ marginBottom: -stage * SCALE[shown] * 2 / 64 }}>{/* the sprites' two empty rows under the feet */}
          {at > 0 && !swap && <><div className="evo-burst !size-full" />{bits.map((b, i) => <i key={i} className="ob-bit" style={b} />)}</>}
          <div className={'relative ' + (swap ? 'ob-flicker' : legend ? 'ob-legend' : at ? 'evo-pop' : '')}><Gainling type="chest" form={GROWTH[shown].form} size={Math.round(stage * SCALE[shown])} stripes={0} /></div>
        </div>
      </div>
    </div>
  );
}
