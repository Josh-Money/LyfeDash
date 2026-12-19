import { useState } from 'react';

// Hevy's official "Works with Hevy" badge as the connect button, light or dark to match the theme.
// Badge files come from Hevy's developer site; use them as supplied (no recolouring or cropping).
// If the badge can't load (offline, site down), a plain "Connect Hevy" button stands in.
const BADGE = 'https://developers.hevy.com/badges/works-with-hevy-';

// fit: may shrink below its size to fit a tight row (the phone header), down to about 56px wide.
export function HevyLogin({ href, size = 'md', testId, fit }: { href: string; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; testId?: string; fit?: boolean }) {
  const [failed, setFailed] = useState(false);
  const h = { xs: 30, sm: 36, md: 44, lg: 56, xl: 72 }[size], w = Math.round(h * 132 / 52);
  if (failed) {
    return <a href={href} data-testid={testId} aria-label="Connect Hevy" className={'btn !bg-ink !text-bg' + (fit ? ' min-w-14 shrink truncate !px-2.5 text-xs' : '')} style={{ minHeight: h }}>{fit ? 'Hevy' : 'Connect Hevy'}</a>;
  }
  const img = (v: 'light' | 'dark', cls: string) => <img src={BADGE + v + '.svg'} width={w} height={h} alt="" className={cls + (fit ? ' h-auto w-full' : '')} draggable={false} onError={() => setFailed(true)} />;
  return (
    <a href={href} data-testid={testId} aria-label="Connect Hevy" title="Connect Hevy"
      className={(fit ? 'inline-block min-w-14 shrink' : 'inline-block shrink-0') + ' transition-transform hover:-translate-y-px active:translate-y-px motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'}>
      {img('light', 'block dark:hidden')}
      {img('dark', 'hidden dark:block')}
    </a>
  );
}
