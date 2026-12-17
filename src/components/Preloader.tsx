// Branded boot screen: six Gainlings hop while a pixel bar fills. Shown at least ~1.2s on the first load of a session.
import { useEffect, useState } from 'react';
import { Gainling } from '@/gainlings/Gainling';
import { GAINLINGS } from '@/gainlings/rules';

const MIN_MS = 1200;

/** True once the app has booted and the minimum time has passed (no minimum after the first load this session). */
export function usePreloaded(booted: boolean) {
  const [waited, setWaited] = useState(() => !!sessionStorage.getItem('ld.pre'));
  useEffect(() => {
    if (waited) return;
    const t = setTimeout(() => { sessionStorage.setItem('ld.pre', '1'); setWaited(true); }, MIN_MS);
    return () => clearTimeout(t);
  }, [waited]);
  return waited && booted;
}

export function Preloader() {
  return (
    <main data-testid="preloader" role="status" aria-label="Loading LyfeDash" className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-4 text-center">
      <div className="glass flex gap-1 rounded-[30px] px-3 pt-3" aria-hidden="true">
        {GAINLINGS.map((g, i) => <span key={g.id} className="hop" style={{ animationDelay: i * 0.12 + 's' }}><Gainling type={g.id} form="scrawny" size={48} still /></span>)}
      </div>
      <div className="bar preload-bar glass-pill w-full max-w-xs !border !h-4 p-[3px]" aria-hidden="true"><i /></div>
      <p data-bg-text className="font-pixel text-2xl">Spotting your Gainlings…</p>
    </main>
  );
}
