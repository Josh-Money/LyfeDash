import { Gainling } from '@/gainlings/Gainling';
import { HevyLogin } from './HevyLogin';
import { GAINLINGS } from '@/gainlings/rules';
import { useMin } from '@/lib/useMin';

export function Welcome({ connectUrl, message }: { connectUrl: string; message?: string }) {
  const wide = useMin(720);
  return (
    <main data-testid="connect" className="mx-auto flex max-w-2xl flex-col items-center gap-5 px-4 py-10 text-center">
      <h2 data-bg-text className="font-pixel text-4xl font-normal leading-tight sm:text-5xl">Lift heavier. Raise a squad.</h2>
      <p data-bg-text className="font-pixel text-xl sm:text-2xl">Gamified progressive overloader</p>
      <div className="glass flex w-full justify-center gap-1 rounded-[30px] px-2 pt-3 sm:gap-3" aria-hidden="true">
        {GAINLINGS.map((g, i) => <span key={g.id} className="hop" style={{ animationDelay: i * 0.15 + 's' }}><Gainling type={g.id} form="buff" size={wide ? 80 : 48} /></span>)}
      </div>
      <HevyLogin href={connectUrl} size="xl" testId="connect-link" />
      <div className="glass grid max-w-md justify-items-center gap-3 rounded-[24px] px-5 py-4">
        <p className="text-sm">By connecting you agree to our <a href="#/privacy" className="underline">Privacy policy</a>.</p>
        <a href="?demo" className="font-semibold underline">Look around first</a>
        <p className="text-sm">We read your workouts and update your routines. Nothing else. Disconnect any time in Settings.</p>
      </div>
      {message && <p data-bg-text role="alert" className="err">{message}</p>}
    </main>
  );
}
