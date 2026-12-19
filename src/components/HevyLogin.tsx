import { useState } from 'react';

// Hevy's official "Works with Hevy" badge as the connect button, light or dark to match the theme.
// Badge files come from Hevy's developer site; use them as supplied (no recolouring or cropping).
// If the badge can't load (offline, site down), a plain "Connect Hevy" button stands in.
const BADGE = 'https://developers.hevy.com/badges/works-with-hevy-';

export function HevyLogin({ href, size = 'md', testId }: { href: string; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; testId?: string }) {
  const [failed, setFailed] = useState(false);
  const h = { xs: 30, sm: 36, md: 44, lg: 56, xl: 72 }[size], w = Math.round(h * 132 / 52);
  if (failed) {
    return <a href={href} data-testid={testId} aria-label="Connect Hevy" className="btn !bg-ink !text-bg" style={{ minHeight: h }}>Connect Hevy</a>;
  }
  const img = (v: 'light' | 'dark', cls: string) => <img src={BADGE + v + '.svg'} width={w} height={h} alt="" className={cls} draggable={false} onError={() => setFailed(true)} />;
  return (
    <a href={href} data-testid={testId} aria-label="Connect Hevy" title="Connect Hevy"
      className="inline-block shrink-0 transition-transform hover:-translate-y-px active:translate-y-px motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
      {img('light', 'block dark:hidden')}
      {img('dark', 'hidden dark:block')}
    </a>
  );
}
