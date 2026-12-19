import { useCallback, useState, type ReactNode } from 'react';
import { Boundary } from '@/cards/Boundary';
import { Celebrate, useCelebrations } from '@/cards/Celebrate';
import { Logged, useUnseen } from '@/cards/Logged';
import { Changes } from '@/cards/Changes';
import { History } from '@/cards/History';
import { Next } from '@/cards/Next';
import { Pbs } from '@/cards/Pbs';
import { Six } from '@/cards/Six';
import { Squad } from '@/cards/Squad';
import type { Ctx } from '@/cards/ctx';
import { Backdrop } from '@/components/Backdrop';
import { BottomNav } from '@/components/BottomNav';
import { Header } from '@/components/Header';
import { Onboarding } from '@/components/Onboarding';
import { Preloader, usePreloaded } from '@/components/Preloader';
import { Privacy } from '@/components/Privacy';
import { Settings } from '@/components/Settings';
import { SignupPreview } from '@/components/SignupPreview';
import { Welcome } from '@/components/Welcome';
import { useLyfe } from '@/lib/useLyfe';
import { useRoute, type Page } from '@/lib/route';
import type { GainlingId } from '@/lib/types';

type Theme = 'light' | 'dark';

function useTheme() {
  const [theme, set] = useState<Theme>(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
  const setTheme = useCallback((t: Theme) => {
    localStorage.setItem('ld.theme', t);
    document.documentElement.classList.toggle('dark', t === 'dark');
    set(t);
  }, []);
  return [theme, setTheme] as const;
}

const GAINLING_IDS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core'];

export default function App() {
  const L = useLyfe();
  const [theme, setTheme] = useTheme();
  const route = useRoute();
  const { state, model, status, signedOut } = L;
  const ctx: Ctx | null = state && model ? { state, model, act: L.act } : null;
  const message = L.flash || (!signedOut && status.message) || (status.state === 'syncing' ? 'Syncing…' : '');
  const [dress, setDress] = useState<GainlingId>('chest');
  const ready = usePreloaded(status.state !== 'loading' || !!state);
  const dressId = (GAINLING_IDS.includes(route.arg) ? route.arg : dress) as GainlingId;

  // Each page is a list of cards.
  const card = (id: string, node: ReactNode, wide = false) => (
    <div key={id} id={'card-' + id} data-testid={'card-' + id} className={'min-w-0 ' + (wide ? 'min-[720px]:col-span-full' : '')}><Boundary>{node}</Boundary></div>
  );
  const pages: Record<Exclude<Page, 'privacy' | 'preview'>, (c: Ctx) => ReactNode[]> = {
    home: (c) => [card('six', <Six ctx={c} />, true), card('next', <Next ctx={c} />, true), card('changes', <Changes ctx={c} />, true)],
    lifts: (c) => [card('history', <History ctx={c} />, true)],
    squad: (c) => c.state.gainlings && c.state.sync?.firstSyncAt
      ? [card('squad', <Squad ctx={c} dressId={dressId} setDressId={setDress} />, true)]
      : [card('squad', <p className="card muted">Your Mites appear after the first sync.</p>, true)],
    pbs: (c) => [card('pbs', <Pbs ctx={c} />, true)],
    settings: (c) => [card('settings', <Settings ctx={c} />, true)],
  };

  const live = ready && !L.demo && !signedOut && state?.onboarding?.done !== false && !!state?.sync?.firstSyncAt;
  const [logged, closeLogged] = useUnseen(ctx, live);
  const [queue, nextCelebration] = useCelebrations(ctx, live);

  if (!ready) return <><Backdrop /><Preloader /></>;

  // The guided flow takes over the screen until the server says it is done (never in demo).
  if (ctx && !L.demo && !signedOut && state?.onboarding?.done === false && route.page !== 'privacy') return <div id="top"><Backdrop /><Onboarding ctx={ctx} /></div>;
  if (ctx && !L.demo && !signedOut && route.page === 'preview') return <div id="top"><Backdrop /><SignupPreview ctx={ctx} /></div>;

  return (
    <div id="top">
      <Backdrop />
      {ctx && live && logged.length > 0 && route.page !== 'privacy' && <Logged ctx={ctx} workouts={logged} onClose={closeLogged} />}
      {ctx && live && logged.length === 0 && queue.length > 0 && route.page !== 'privacy' && <Celebrate ctx={ctx} item={queue[0]} onClose={nextCelebration} />}
      <Header message={message} demo={L.demo} connectUrl={L.connectUrl} gains={state?.gainlings?.gains} streak={state?.gainlings ? { weeks: state.gainlings.streak, goal: state.gainlings.goal, done: state.gainlings.sessionsThisWeek } : undefined} theme={theme} setTheme={setTheme} />
      {route.page === 'privacy' ? <Privacy /> : signedOut ? <Welcome connectUrl={L.connectUrl} message={status.message} /> : (
        <>
          {ctx && <BottomNav page={route.page} />}
          <main data-testid="home" data-page={route.page} className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] min-[720px]:grid-cols-2 min-[720px]:pb-8">
            {ctx ? pages[route.page === 'preview' ? 'home' : route.page](ctx) : <p className="muted">Loading…</p>}
          </main>
        </>
      )}
    </div>
  );
}
