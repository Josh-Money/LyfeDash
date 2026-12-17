import { useCallback, useState, type ReactNode } from 'react';
import { Boundary } from '@/cards/Boundary';
import { Changes } from '@/cards/Changes';
import { History } from '@/cards/History';
import { Next } from '@/cards/Next';
import { Pbs } from '@/cards/Pbs';
import { Six } from '@/cards/Six';
import { Squad } from '@/cards/Squad';
import type { Ctx } from '@/cards/ctx';
import { BottomNav } from '@/components/BottomNav';
import { Header } from '@/components/Header';
import { Settings } from '@/components/Settings';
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
  const ctx: Ctx | null = state && model ? { state, model, phase: L.phase, showSetup: L.showSetup, finishReplay: L.finishReplay, act: L.act } : null;
  const message = L.flash || (!signedOut && status.message) || (status.state === 'syncing' ? 'Syncing…' : '');
  const [dress, setDress] = useState<GainlingId>('chest');
  const dressId = (GAINLING_IDS.includes(route.arg) ? route.arg : dress) as GainlingId;

  // Each page is a list of cards; the first-connect replay lives on Home (Six), which every new user lands on.
  const card = (id: string, node: ReactNode, wide = false) => (
    <div key={id} id={'card-' + id} data-testid={'card-' + id} className={'min-w-0 ' + (wide ? 'min-[720px]:col-span-full' : '')}><Boundary>{node}</Boundary></div>
  );
  const pages: Record<Page, (c: Ctx) => ReactNode[]> = {
    home: (c) => [card('six', <Six ctx={c} />, true), card('next', <Next ctx={c} />, true), card('changes', <Changes ctx={c} />, true)],
    lifts: (c) => [card('history', <History ctx={c} />, true)],
    squad: (c) => c.state.gainlings && c.state.sync?.firstSyncAt
      ? [card('squad', <Squad ctx={c} dressId={dressId} setDressId={setDress} />, true)]
      : [card('squad', <p className="card muted">Your Gainlings appear after the first sync.</p>, true)],
    pbs: (c) => [card('pbs', <Pbs ctx={c} />, true)],
    settings: (c) => [card('settings', <Settings ctx={c} theme={theme} setTheme={setTheme} />, true)],
  };

  return (
    <div id="top">
      <Header message={message} demo={L.demo} connectUrl={L.connectUrl} theme={theme} setTheme={setTheme} />
      {signedOut ? <Welcome connectUrl={L.connectUrl} message={status.message} /> : (
        <>
          {ctx && <BottomNav page={route.page} />}
          <main data-testid="home" data-page={route.page} className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-4 pb-24 min-[720px]:grid-cols-2 min-[720px]:pb-8">
            {ctx ? pages[route.page](ctx) : <p className="muted">Loading…</p>}
          </main>
        </>
      )}
    </div>
  );
}
