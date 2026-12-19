import { useCallback, useEffect, useRef, useState } from 'react';
import { StreakFlame } from './StreakFlame';
import { FLAME_NAME, flameTier } from '@/lib/streak';
import { DaylightDial } from '@/components/ui/daylight-dial';
import { Icon } from './Icons';
import { Gainling, PixelIcon } from '@/gainlings/Gainling';
import { HevyLogin } from './HevyLogin';

interface Props { message: string; demo: boolean; connectUrl: string; gains?: { balance: number; earned: number; spent: number }; streak?: { weeks: number; goal: number; done: number }; theme: 'light' | 'dark'; setTheme: (t: 'light' | 'dark') => void }

// How Gains are earned: the backend's rule (supabase/functions/_shared/engine/xp.mjs: WORKOUT_GAINS, PB_GAINS, GOAL_GAINS, milestone rewards).
const EARN = [['Log a session', 5], ['Set a PB', 10], ['Hit your weekly goal', 15]] as const;

/** Small floating card under the Gains pill: balance, how to earn, a way to the Shop. Closes on Esc, a tap outside, or a link. */
/** Closes a header pop-up on Esc or a tap outside it and its button. */
function useDismiss(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [onClose]);
  return ref;
}

// Anchored to the right-hand group, so both pop-ups stay on screen on phones.
const POP = 'glass absolute top-full right-0 z-30 mt-2 w-56 rounded-[20px] p-3 text-sm shadow-[0_14px_36px_-10px_rgba(20,16,43,.35)]';
const POP_STYLE = { backdropFilter: 'blur(32px) saturate(1.8)', WebkitBackdropFilter: 'blur(32px) saturate(1.8)' };

/** Small floating card under the streak: this week's progress and the current flame. */
function StreakInfo({ s, onClose }: { s: NonNullable<Props['streak']>; onClose: () => void }) {
  const ref = useDismiss(onClose);
  return (
    <div ref={ref} id="streak-pop" role="dialog" aria-label={s.weeks + '-week streak'} className={POP} style={POP_STYLE}>
      <p className="flex items-center justify-between gap-2"><span>This week</span><span className="font-num">{s.done}/{s.goal}</span></p>
      <p className="flex items-center justify-between gap-2"><span>Current flame</span><span>{FLAME_NAME[flameTier(s.weeks).tier]}</span></p>
    </div>
  );
}

function GainsInfo({ g, onClose }: { g: NonNullable<Props['gains']>; onClose: () => void }) {
  const ref = useDismiss(onClose);
  return (
    <div ref={ref} id="gains-pop" role="dialog" aria-label="Gains" className={POP} style={POP_STYLE}>
      <ul className="grid gap-1">
        {EARN.map(([what, n]) => (
          <li key={what} className="flex items-center justify-between gap-2"><span>{what}</span><span className="flex items-center gap-1 font-num"><PixelIcon name="gains" size={12} />+{n}</span></li>
        ))}
        <li className="flex items-center justify-between gap-2"><span>Milestones</span><span className="muted">varies</span></li>
      </ul>
      <p className="muted mt-2 border-t border-ink/10 pt-2 text-xs"><span className="font-num">{g.earned}</span> earned · <span className="font-num">{g.spent}</span> spent</p>
      <a className="btn btn-primary mt-2 min-h-9 w-full text-sm" href="#/squad/shop" onClick={onClose}><Icon name="shop" size={18} />Shop</a>
    </div>
  );
}

// Row 1: logo, wordmark, theme dial, Gains pill. Settings lives in the nav.
// Row 2: demo badge (centred) and status line, only when there is something to show. In demo the Hevy button sits by the title.
export function Header({ message, demo, connectUrl, gains, streak, theme, setTheme }: Props) {
  const [pop, setPop] = useState<'gains' | 'streak' | null>(null);
  const close = useCallback(() => setPop(null), []);
  return (
    <header className="mx-auto w-full max-w-6xl px-4 py-3">
      <div className="flex items-center gap-2 min-[401px]:gap-3">
        <Gainling type="back" form="buff" size={44} className={demo ? "max-[400px]:hidden" : undefined} />
        <h1 data-bg-text className="font-pixel text-2xl leading-none max-[400px]:text-xl">Muscle Mites</h1>
        {demo && <span className="max-[400px]:hidden"><HevyLogin href={connectUrl} size="sm" testId="demo-login" /></span>}
        <div className="relative ml-auto flex items-center gap-1 min-[401px]:gap-2">
          {streak != null && (
            <div>
              <button type="button" data-testid="streak-pill" data-bg-text className="hdr-counter gap-1" aria-label={(streak.weeks === 1 ? '1-week' : streak.weeks + '-week') + ' streak. Details'} aria-expanded={pop === 'streak'} aria-controls="streak-pop" onClick={() => setPop(pop === 'streak' ? null : 'streak')}>
                <StreakFlame streak={streak.weeks} /><span className="font-num text-base">{streak.weeks}</span>
              </button>
              {pop === 'streak' && <StreakInfo s={streak} onClose={close} />}
            </div>
          )}
          {gains != null && (
            <div>
              <button type="button" data-testid="gains-pill" data-bg-text className="hdr-counter gap-1.5" aria-label={gains.balance + ' Gains. How to earn them'} aria-expanded={pop === 'gains'} aria-controls="gains-pop" onClick={() => setPop(pop === 'gains' ? null : 'gains')}><PixelIcon name="gains" size={22} /><span className="font-num text-base">{gains.balance}</span></button>
              {pop === 'gains' && <GainsInfo g={gains} onClose={close} />}
            </div>
          )}
          <DaylightDial size={52} scene={false} value={theme} onChange={setTheme} label="Light theme" style={{ overflow: 'visible' }} />
        </div>
      </div>
      {demo && <div className="mt-2 flex items-center justify-center gap-2"><span className="chip chip-lime">Demo</span><span className="min-[401px]:hidden"><HevyLogin href={connectUrl} size="sm" /></span></div>}
      <p role="status" aria-live="polite" className="muted mt-1 text-center empty:hidden">{message}</p>
    </header>
  );
}
