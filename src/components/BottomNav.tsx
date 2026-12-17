import type { Page } from '@/lib/route';
import { Icon, type IconName } from './Icons';

const LINKS: { page: Page; icon: IconName; label: string }[] = [
  { page: 'home', icon: 'home', label: 'Home' }, { page: 'lifts', icon: 'lifts', label: 'Lifts' },
  { page: 'squad', icon: 'squad', label: 'Squad' }, { page: 'pbs', icon: 'pbs', label: 'PBs' },
  { page: 'settings', icon: 'settings', label: 'Settings' },
];

/**
 * Adapted from the 21st.dev "Bottom Nav Bar" (@arunachalam): icons only, and the active tab's icon grows.
 * CSS transition (no framer-motion); the label stays in aria-label/title only.
 * Phone: a floating glass pill fixed to the bottom. Wide screens: centred under the header.
 */
export function BottomNav({ page }: { page: Page }) {
  return (
    <nav aria-label="Pages" className="glass-pill fixed inset-x-3 bottom-[calc(.75rem+env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-sm items-center justify-around gap-1 p-1.5 min-[720px]:static min-[720px]:mb-4 min-[720px]:max-w-md">
      {LINKS.map((l) => {
        const on = page === l.page;
        return (
          <a key={l.page} href={'#/' + l.page} data-testid={'nav-' + l.page} aria-current={on ? 'page' : undefined} aria-label={l.label} title={l.label}
            className={'grid size-12 place-items-center rounded-full transition-[background-color,box-shadow] duration-200 motion-reduce:transition-none active:translate-y-px '
              + (on ? 'bg-[#b8f06a] shadow-[inset_0_-3px_0_#7fc42e]' : 'hover:bg-white/40 dark:hover:bg-white/20')}>
            <span className={'grid place-items-center transition-transform duration-200 motion-reduce:transition-none ' + (on ? 'scale-[1.2]' : '')}><Icon name={l.icon} size={28} /></span>
          </a>
        );
      })}
    </nav>
  );
}
