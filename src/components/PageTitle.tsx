import type { ReactNode } from 'react';

type Icon = 'lifts' | 'pbs' | 'compounds';

/** Pixel icons that sit beside a page title. They scale with the title (height in em). */
const ICONS: Record<Icon, ReactNode> = {
  lifts: (
    <svg viewBox="0 0 30 17" className="h-[.62em] w-auto" shapeRendering="crispEdges">
      <rect x="0" y="7" width="30" height="3" fill="#9aa3b5" /><rect x="0" y="7" width="30" height="1" fill="#c9d0dc" />
      <rect x="4" y="1" width="4" height="15" fill="currentColor" /><rect x="5" y="2" width="2" height="13" fill="#ff4d6d" />
      <rect x="8" y="3" width="3" height="11" fill="currentColor" /><rect x="8.6" y="4" width="1.8" height="9" fill="#ffd23f" />
      <rect x="22" y="1" width="4" height="15" fill="currentColor" /><rect x="23" y="2" width="2" height="13" fill="#ff4d6d" />
      <rect x="19" y="3" width="3" height="11" fill="currentColor" /><rect x="19.6" y="4" width="1.8" height="9" fill="#ffd23f" />
    </svg>
  ),
  pbs: (
    <svg viewBox="0 0 14 14" className="h-[.72em] w-auto" shapeRendering="crispEdges">
      <rect x="2" y="1" width="10" height="2" fill="currentColor" /><rect x="2" y="3" width="10" height="4" fill="#ffd23f" />
      <rect x="3" y="7" width="8" height="1" fill="#ffd23f" /><rect x="0" y="3" width="2" height="3" fill="currentColor" />
      <rect x="12" y="3" width="2" height="3" fill="currentColor" /><rect x="5" y="8" width="4" height="2" fill="#ffb13f" />
      <rect x="6" y="10" width="2" height="1" fill="currentColor" /><rect x="3" y="11" width="8" height="2" fill="currentColor" />
      <rect x="4" y="3" width="1" height="3" fill="#fff" />
    </svg>
  ),
  compounds: (
    <svg viewBox="0 0 16 14" className="h-[.72em] w-auto" shapeRendering="crispEdges">
      <rect x="0" y="10" width="16" height="4" fill="currentColor" /><rect x="1" y="11" width="14" height="2" fill="#ff4d6d" />
      <rect x="2" y="6" width="12" height="4" fill="currentColor" /><rect x="3" y="7" width="10" height="2" fill="#b8f06a" />
      <rect x="4" y="2" width="8" height="4" fill="currentColor" /><rect x="5" y="3" width="6" height="2" fill="#ffd23f" />
      <rect x="7" y="0" width="2" height="2" fill="currentColor" />
    </svg>
  ),
};

/** The big pixel word at the top of a page, with its pixel icon beside it. Stays clear of backdrop decor. */
export function PageTitle({ children, icon, label }: { children: ReactNode; icon: Icon; label?: string }) {
  return (
    <h1 data-bg-text aria-label={label}
      className="flex items-center justify-center gap-[.25em] py-4 text-center font-pixel text-[clamp(2.2rem,11vw,3.4rem)] font-normal uppercase leading-[.9] tracking-[-.02em] [text-shadow:0_4px_0_rgb(20_16_43/.18)] dark:[text-shadow:0_4px_0_rgb(0_0_0/.45)] min-[720px]:py-8 min-[720px]:text-[5.2rem]">
      <span aria-hidden="true" className="flex shrink-0 [filter:drop-shadow(0_4px_0_rgb(20_16_43/.18))]">{ICONS[icon]}</span>
      <span>{children}</span>
    </h1>
  );
}
