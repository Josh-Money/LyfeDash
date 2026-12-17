import { DaylightDial } from '@/components/ui/daylight-dial';
import { Gainling, PixelIcon } from '@/gainlings/Gainling';
import { HevyLogin } from './HevyLogin';

interface Props { message: string; demo: boolean; connectUrl: string; gains?: number; theme: 'light' | 'dark'; setTheme: (t: 'light' | 'dark') => void }

// Row 1: logo, wordmark, theme dial, Gains pill. Settings lives in the nav.
// Row 2: demo badge and status line, only when there is something to show.
export function Header({ message, demo, connectUrl, gains, theme, setTheme }: Props) {
  return (
    <header className="mx-auto w-full max-w-6xl px-4 py-3">
      <div className="flex items-center gap-3">
        <Gainling type="back" form="buff" size={44} />
        <h1 data-bg-text className="font-pixel text-2xl leading-none">LyfeDash</h1>
        <div className="ml-auto flex items-center gap-2">
          {gains != null && <span className="glass-pill flex items-center gap-1.5 py-1.5 pr-3 pl-2" aria-label={gains + ' Gains'}><PixelIcon name="gains" size={22} /><span className="font-num text-base">{gains}</span></span>}
          <DaylightDial size={52} scene={false} value={theme} onChange={setTheme} label="Light theme" style={{ overflow: 'visible' }} />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden">
        {demo && <><span className="chip chip-lime">Demo</span><HevyLogin href={connectUrl} size="sm" testId="demo-login" /></>}
        <p role="status" aria-live="polite" className="muted min-h-5 flex-1">{message}</p>
      </div>
    </header>
  );
}
