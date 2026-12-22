// Sign-up workbench (`npm run dev:signup`): the real sign-up screens on the made-up demo data, with a bar to jump between them.
// Never built or deployed, and never signed in, so nothing here can reach a real account.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@/index.css';
import type { Ctx } from '@/cards/ctx';
import { Backdrop, SignupBackdrop } from '@/components/Backdrop';
import { Header } from '@/components/Header';
import { Privacy } from '@/components/Privacy';
import { SignupPreview, type PreviewStart } from '@/components/SignupPreview';
import { Welcome } from '@/components/Welcome';
import { useDark } from '@/lib/bg';
import { build, modelTemplates } from '@/lib/model';
import type { State } from '@/lib/types';

const SCREENS: { id: string; label: string; start?: PreviewStart }[] = [
  { id: 'connect', label: 'Connect' },
  { id: 'privacy', label: 'Privacy policy' },
  { id: 'grow', label: '1 Growth', start: { step: 'grow', sync: 'reading' } },
  { id: 'failed', label: '1 Read failed', start: { step: 'grow', sync: 'failed' } },
  { id: 'goal', label: '2 Goal', start: { step: 'goal', sync: 'done' } },
  { id: 'explain', label: '3 Overload', start: { step: 'routines', sync: 'done' } },
  { id: 'routines', label: '4 Routines', start: { step: 'routines', sync: 'done', flow: { seen: true } } },
  { id: 'done', label: 'End' },
];
// Links on the screens use the app's own addresses, such as #/privacy.
const fromHash = () => SCREENS.find((s) => s.id === location.hash.replace(/^#\/?/, ''))?.id ?? 'connect';

// Which screen the flow itself is on, so the bar follows its own Next and Back buttons.
function onScreen(at: string) {
  const screen = document.querySelector<HTMLElement>('[data-testid=onboarding]')?.dataset.screen;
  return !screen || (screen === 'grow' && at === 'failed') ? at : screen;
}

function Bench({ state }: { state: State }) {
  const [at, setAt] = useState(fromHash), [run, setRun] = useState({ id: at, n: 0 });
  const go = useCallback((id: string) => { setAt(id); setRun((r) => ({ id, n: r.n + 1 })); scrollTo(0, 0); }, []);
  const ctx = useMemo<Ctx>(() => ({
    state, model: build(state.workouts, modelTemplates(state.templates), { now: new Date() }),
    act: async () => ({ ok: false, error: { status: 0, error: 'preview', message: 'Not part of the preview' } }),
  }), [state]);

  useEffect(() => { history.replaceState(null, '', '#' + at); }, [at]);
  useEffect(() => {
    const mo = new MutationObserver(() => setAt(onScreen));
    mo.observe(document.getElementById('root')!, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-screen'] });
    const hash = () => go(fromHash()); // the Connect button links to #grow
    addEventListener('hashchange', hash);
    return () => { mo.disconnect(); removeEventListener('hashchange', hash); };
  }, [go]);
  // A code edit reloads the flow's modules, which forget the step: reopen the screen that was showing.
  useEffect(() => {
    const updated = (p: { updates: { type: string }[] }) => { if (p.updates.some((u) => u.type === 'js-update')) go(fromHash()); };
    import.meta.hot?.on('vite:afterUpdate', updated);
    return () => import.meta.hot?.off('vite:afterUpdate', updated);
  }, [go]);

  const dark = useDark();
  const theme = (t: 'light' | 'dark') => { localStorage.setItem('ld.theme', t); document.documentElement.classList.toggle('dark', t === 'dark'); };
  const start = SCREENS.find((s) => s.id === run.id)?.start;
  return (
    <div id="top">
      {run.id === 'privacy' ? <Backdrop /> : <SignupBackdrop key={String(run.id === 'connect')} />}{/* leaving Connect drops its dial's dark, as in the app */}
      {start ? <SignupPreview key={run.n} ctx={ctx} start={start} onFinish={() => go('done')} />
        : run.id === 'privacy' ? <><Header message="" demo={false} connectUrl="#grow" theme={dark ? 'dark' : 'light'} setTheme={theme} /><Privacy /></>
        : run.id === 'done' ? <main className="card" style={{ maxWidth: '24rem', margin: '30vh auto' }}>End of sign-up. The app opens on Home here.</main>
        : <Welcome connectUrl="#grow" setTheme={theme} />}
      <nav id="bench" aria-label="Sign-up screens">
        <details open={innerWidth >= 900}>
          <summary>Screens</summary>
          <div>
            {SCREENS.map((s) => <button key={s.id} type="button" aria-current={at === s.id ? 'step' : undefined} onClick={() => go(s.id)}>{s.label}</button>)}
          </div>
        </details>
      </nav>
    </div>
  );
}

const saved = localStorage.getItem('ld.theme');
document.documentElement.classList.toggle('dark', saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
const seed: State = await (await fetch('/seed.json')).json();
createRoot(document.getElementById('root')!).render(<Bench state={seed} />);
