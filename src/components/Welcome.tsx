// The Connect screen, sign-up's first: full screen on off-white, with the whole squad on the lime floor.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS } from '@/gainlings/rules';
import { DaylightDial } from '@/components/ui/daylight-dial';
import { useDark } from '@/lib/bg';
import { HevyLogin } from './HevyLogin';
import { onResize, reduced } from './OnboardingGrowth';

const N = GAINLINGS.length;

// One wave, left to right: each Mite goes from scrawny to swole. On phones the row is wider than the screen, so the squad then walks past
// in a loop (drawn twice, so there is never a gap). A tap stops it. Reduced motion: all six stand still, small enough to fit.
function Squad() {
  const [still] = useState(reduced), [up, setUp] = useState(still ? N : 0), [paused, setPaused] = useState(false);
  useSyncExternalStore(onResize, () => innerWidth + 'x' + innerHeight); // re-render on resize
  useEffect(() => {
    if (up >= N) return;
    const t = setTimeout(() => setUp(up + 1), up ? 260 : 1100);
    return () => clearTimeout(t);
  }, [up]);
  const wide = innerWidth >= 900, walk = !wide && !still;
  const size = Math.round(wide ? Math.min(innerWidth / 6.4, innerHeight * 0.36) : still ? innerWidth / 6.2 : Math.min(innerWidth / 2.2, innerHeight * 0.25));
  return (
    <div className="ob-squad" aria-hidden="true" onClick={() => setPaused(!paused)}>
      <div className={walk ? 'ob-walk' : ''} style={{ marginBottom: -size * 2 / 64, animationPlayState: up < N || paused ? 'paused' : 'running' }}>{/* the sprites' two empty rows under the feet */}
        {(walk ? [...GAINLINGS, ...GAINLINGS] : GAINLINGS).map((g, n) => {
          const grown = n % N < up;
          return <span key={n + (grown ? 'g' : 's')} className={grown && !still ? 'evo-pop' : ''}><Gainling type={g.id} form={grown ? 'swole' : 'scrawny'} size={size} stripes={0} /></span>;
        })}
      </div>
    </div>
  );
}

export function Welcome({ connectUrl, message, setTheme }: { connectUrl: string; message?: string; setTheme: (t: 'light' | 'dark') => void }) {
  const dark = useDark(); // what is showing: Connect opens light even when the saved theme is dark
  return (
    <main data-testid="connect" className="ob">
      <div className="font-pixel flex items-center gap-2 text-xl leading-none"><Gainling type="back" form="buff" size={44} still />Muscle Mites
        <span className="ml-auto"><DaylightDial size={52} scene={false} value={dark ? 'dark' : 'light'} onChange={setTheme} label="Light theme" style={{ overflow: 'visible' }} /></span>
      </div>
      <div className="flex flex-1 flex-col justify-center py-5">
        <h1 className="ob-hero">Lift heavier.<br />Raise a squad.</h1>
        <p className="ob-lead">Your next target, written into Hevy after every workout. Hit it and your Mites grow with you.</p>
        <div className="mt-6 flex flex-wrap items-center gap-x-7 gap-y-2"><HevyLogin href={connectUrl} size="xl" testId="connect-link" /><a href="?demo" className="ob-link">Look around first</a></div>
        {message && <p role="alert" className="ob-err mt-3 self-start">{message}</p>}
      </div>
      <Squad />
      <footer className="ob-foot text-[.8125rem] leading-snug"><p className="max-w-3xl">We read your workouts and update your routines. Nothing else. By connecting you agree to our <a href="#/privacy" className="underline">Privacy policy</a>.</p></footer>
    </main>
  );
}
