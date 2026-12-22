import { useCallback, useState, type ReactNode } from 'react';
import { Boundary } from '@/cards/Boundary';
import { Celebrate, useCelebrations } from '@/cards/Celebrate';
import { Logged, useUnseen } from '@/cards/Logged';
import { History } from '@/cards/History';
import { Home } from '@/cards/Home';
import { PromptBell, PromptStack, useInbox } from '@/cards/Prompts';
import { Compounds } from '@/cards/Compounds';
import { PageTitle } from '@/components/PageTitle';
import { Pbs } from '@/cards/Pbs';
import { Squad } from '@/cards/Squad';
import type { Ctx } from '@/cards/ctx';
import { Backdrop, SignupBackdrop } from '@/components/Backdrop';
import { Header } from '@/components/Header';
import { HomeButton, MenuButton, SideNav, useDocked } from '@/components/SideNav';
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
  // No session yet, even on the way back from Hevy (data.start stores it after this first render): boot in sign-up's look.
  const [newcomer] = useState(() => !localStorage.getItem('ld.session') && !/[?&]demo/.test(location.search));
  const [menu, setMenu] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  // Wide screens: the sidebar is docked until collapsed; the choice is kept on this device.
  const wide = useDocked();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('ld.nav.collapsed') === '1');
  const collapse = useCallback((c: boolean) => { localStorage.setItem('ld.nav.collapsed', c ? '1' : '0'); setCollapsed(c); }, []);
  const closeNav = useCallback(() => { setMenu(false); if (wide && !collapsed) { collapse(true); setTimeout(() => document.querySelector<HTMLElement>('[data-testid=menu]')?.focus(), 0); } }, [wide, collapsed, collapse]);
  const ready = usePreloaded(status.state !== 'loading' || !!state);
  const dressId = (GAINLING_IDS.includes(route.arg) ? route.arg : dress) as GainlingId;

  // Each page is a list of cards.
  const card = (id: string, node: ReactNode, wide = false) => (
    <div key={id} id={'card-' + id} data-testid={'card-' + id} className={'min-w-0 ' + (wide ? 'min-[720px]:col-span-full' : '')}><Boundary>{node}</Boundary></div>
  );
  const pages: Record<Exclude<Page, 'privacy' | 'preview'>, (c: Ctx) => ReactNode[]> = {
    home: (c) => [card('home', <Home ctx={c} />, true)],
    lifts: (c) => [card('title', <PageTitle icon="lifts">Lifts</PageTitle>, true), card('history', <History ctx={c} />, true)],
    squad: (c) => c.state.gainlings && c.state.sync?.firstSyncAt
      ? [card('squad', <Squad ctx={c} dressId={dressId} setDressId={setDress} />, true)]
      : [card('squad', <p className="card muted">Your Mites appear after the first sync.</p>, true)],
    pbs: (c) => [card('title', <PageTitle icon="pbs" label="PBs">PB<span className="text-[.62em]">S</span></PageTitle>, true), card('pbs', <Pbs ctx={c} />, true)],
    compounds: (c) => [card('title', <PageTitle icon="compounds">Compounds</PageTitle>, true), card('compounds', <Compounds ctx={c} />, true)],
    settings: (c) => [card('settings', <Settings ctx={c} />, true)],
  };

  const live = ready && !L.demo && !signedOut && state?.onboarding?.done !== false && !!state?.sync?.firstSyncAt;
  const [logged, closeLogged] = useUnseen(ctx, live);
  const [queue, nextCelebration] = useCelebrations(ctx, live);
  // Open prompts pop up on Home once nothing else is popped up; the bell reopens them anywhere.
  // Unlike the pop-ups above, prompts also show in the demo (answering one says to connect Hevy).
  const prompting = ready && !signedOut && state?.onboarding?.done !== false && !!state?.sync?.firstSyncAt;
  const inbox = useInbox(ctx, prompting && route.page === 'home' && logged.length === 0 && queue.length === 0);

  if (!ready) return <>{newcomer ? <SignupBackdrop /> : <Backdrop />}<Preloader /></>;

  // The guided flow takes over the screen until the server says it is done (never in demo).
  if (ctx && !L.demo && !signedOut && state?.onboarding?.done === false && route.page !== 'privacy') return <div id="top"><SignupBackdrop /><Onboarding ctx={ctx} /></div>;
  if (ctx && !L.demo && !signedOut && route.page === 'preview') return <div id="top"><SignupBackdrop /><SignupPreview ctx={ctx} /></div>;

  const connecting = signedOut && route.page !== 'privacy'; // the Connect screen: sign-up's look, with its own header
  const nav = !!ctx && route.page !== 'privacy' && !signedOut;
  const offHome = route.page !== 'home' && route.page !== 'preview';
  return (
    <div id="top" className={nav && !collapsed ? 'min-[1100px]:pl-64' : undefined}>
      {connecting ? <SignupBackdrop /> : <Backdrop />}
      {nav && <SideNav page={route.page} open={menu} collapsed={collapsed} onClose={closeMenu} onCollapse={closeNav} />}
      {ctx && live && logged.length > 0 && route.page !== 'privacy' && <Logged ctx={ctx} workouts={logged} onClose={closeLogged} />}
      {ctx && live && logged.length === 0 && queue.length > 0 && route.page !== 'privacy' && <Celebrate ctx={ctx} item={queue[0]} onClose={nextCelebration} />}
      {ctx && prompting && route.page !== 'privacy' && <PromptStack ctx={ctx} inbox={inbox} />}
      {!connecting && <Header settings={nav} menu={nav ? <><MenuButton open={menu} docked={!collapsed} onClick={() => (wide && collapsed ? collapse(false) : setMenu(true))} />{offHome && <HomeButton docked={!collapsed} />}</> : undefined} homeButton={nav && offHome} bell={ctx && prompting ? <PromptBell ctx={ctx} inbox={inbox} /> : undefined} message={message} demo={L.demo} demoBadge={L.demo && route.page === 'home'} connectUrl={L.connectUrl} gains={state?.gainlings?.gains} streak={state?.gainlings ? { weeks: state.gainlings.streak } : undefined} theme={theme} setTheme={setTheme} />}
      {route.page === 'privacy' ? <Privacy /> : signedOut ? <Welcome connectUrl={L.connectUrl} message={status.message} setTheme={setTheme} /> : (
        <>
          <main data-testid="home" data-page={route.page} className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] min-[720px]:grid-cols-2">
            {ctx ? pages[route.page === 'preview' ? 'home' : route.page](ctx) : <p className="muted">Loading…</p>}
          </main>
        </>
      )}
    </div>
  );
}
