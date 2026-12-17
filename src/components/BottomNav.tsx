import type { Page } from '@/lib/route';
import { Icon, type IconName } from './Icons';

const LINKS: { page: Page; icon: IconName; label: string }[] = [
  { page: 'home', icon: 'home', label: 'Home' }, { page: 'lifts', icon: 'lifts', label: 'Lifts' },
  { page: 'squad', icon: 'squad', label: 'Squad' }, { page: 'pbs', icon: 'pbs', label: 'PBs' },
  { page: 'settings', icon: 'settings', label: 'Settings' },
];

/**
 * Adapted from the 21st.dev "Bottom Nav Bar" (@arunachalam): icons only, and the active tab grows to show its
 * label. The spring is swapped for a CSS transition (no framer-motion) and the pill for a square pixel block.
 * Phone: fixed to the bottom. Wide screens: sits under the header.
 */
export function BottomNav({ page }: { page: Page }) {
  return (
    <nav aria-label="Pages" className="fixed inset-x-0 bottom-0 z-10 flex items-center justify-around gap-1 border-t-2 border-line bg-card px-2 py-2 min-[720px]:static min-[720px]:mx-auto min-[720px]:mb-4 min-[720px]:max-w-6xl min-[720px]:justify-center min-[720px]:gap-4 min-[720px]:border-2 min-[720px]:shadow-pixel">
      {LINKS.map((l) => {
        const on = page === l.page;
        return (
          <a key={l.page} href={'#/' + l.page} data-testid={'nav-' + l.page} aria-current={on ? 'page' : undefined} aria-label={l.label} title={l.label}
            className={'flex h-12 min-w-12 items-center justify-center border-2 px-2 transition-[background-color,border-color,box-shadow] duration-200 motion-reduce:transition-none active:translate-x-px active:translate-y-px '
              + (on ? 'border-line bg-lime text-onlime shadow-[3px_3px_0_var(--color-line)]' : 'border-transparent hover:border-dash')}>
            <Icon name={l.icon} size={30} />
            <span aria-hidden="true" className={'grid transition-[grid-template-columns,opacity,margin] duration-200 motion-reduce:transition-none ' + (on ? 'ml-2 grid-cols-[1fr] opacity-100' : 'grid-cols-[0fr] opacity-0')}>
              <span className="overflow-hidden whitespace-nowrap text-sm font-semibold">{l.label}</span>
            </span>
          </a>
        );
      })}
    </nav>
  );
}
