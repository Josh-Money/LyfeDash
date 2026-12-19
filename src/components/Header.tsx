import { useEffect, useRef, useState } from 'react';
import { StreakFlame } from './StreakFlame';
import { DaylightDial } from '@/components/ui/daylight-dial';
import { Icon } from './Icons';
import { Gainling, PixelIcon } from '@/gainlings/Gainling';
import { HevyLogin } from './HevyLogin';

interface Props { message: string; demo: boolean; connectUrl: string; gains?: { balance: number; earned: number; spent: number }; streak?: number; theme: 'light' | 'dark'; setTheme: (t: 'light' | 'dark') => void }

// How Gains are earned: the backend's rule (supabase/functions/_shared/engine/xp.mjs: WORKOUT_GAINS, PB_GAINS, GOAL_GAINS, milestone rewards).
const EARN = [['Log a session', 5], ['Set a PB', 10], ['Hit your weekly goal', 15]] as const;

/** Small floating card under the Gains pill: balance, how to earn, a way to the Shop. Closes on Esc, a tap outside, or a link. */
function GainsInfo({ g, onClose }: { g: NonNullable<Props['gains']>; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [onClose]);
  return (
    <div ref={ref} id="gains-pop" role="dialog" aria-label="Gains" className="glass absolute top-full right-0 z-30 mt-2 w-56 rounded-[20px] p-3 text-sm shadow-[0_14px_36px_-10px_rgba(20,16,43,.35)]" style={{ backdropFilter: 'blur(32px) saturate(1.8)', WebkitBackdropFilter: 'blur(32px) saturate(1.8)' }}>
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
  const [info, setInfo] = useState(false);
  return (
    <header className="mx-auto w-full max-w-6xl px-4 py-3">
      <div className="flex items-center gap-2 min-[401px]:gap-3">
        <Gainling type="back" form="buff" size={44} className={demo ? "max-[400px]:hidden" : undefined} />
        <h1 data-bg-text className="font-pixel text-2xl leading-none max-[400px]:text-xl">Muscle Mites</h1>
        {demo && <span className="max-[400px]:hidden"><HevyLogin href={connectUrl} size="sm" testId="demo-login" /></span>}
        <div className="ml-auto flex items-center gap-1.5 min-[401px]:gap-2">
          {streak != null && (
            <span data-testid="streak-pill" role="img" className="glass-pill !border-0 flex h-[38px] items-center gap-1 py-1.5 pr-2.5 pl-2" aria-label={streak === 1 ? 'Streak: 1 week' : 'Streak: ' + streak + ' weeks in a row'} title="Weekly goal streak">
              <StreakFlame streak={streak} /><span className="font-num text-base">{streak}</span>
            </span>
          )}
          {gains != null && (
            <div className="relative">
              <button type="button" data-testid="gains-pill" className="glass-pill !border-0 flex items-center gap-1.5 py-1.5 pr-3 pl-2 active:translate-y-px" aria-label={gains.balance + ' Gains. How to earn them'} aria-expanded={info} aria-controls="gains-pop" onClick={() => setInfo(!info)}><PixelIcon name="gains" size={22} /><span className="font-num text-base">{gains.balance}</span></button>
              {info && <GainsInfo g={gains} onClose={() => setInfo(false)} />}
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
