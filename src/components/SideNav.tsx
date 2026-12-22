import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Page } from '@/lib/route';
import { Gainling } from '@/gainlings/Gainling';
import { Icon, type IconName } from './Icons';

const LINKS: { page: Page; icon: IconName; label: string }[] = [
  { page: 'home', icon: 'home', label: 'Home' }, { page: 'lifts', icon: 'lifts', label: 'Lifts' },
  { page: 'squad', icon: 'squad', label: 'Squad' }, { page: 'pbs', icon: 'pbs', label: 'PBs' },
  { page: 'compounds', icon: 'lifts', label: 'Compounds' },
];

// From 1100px wide the sidebar docks on the left and the menu button hides (the min-[1100px] classes below), unless the user collapses it.
const WIDE = '(min-width: 1100px)';
export const useDocked = () => useSyncExternalStore((cb) => { const m = matchMedia(WIDE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => matchMedia(WIDE).matches);

/** The header's menu button: three pixel lines, no backing. */
export function MenuButton({ open, docked, onClick }: { open: boolean; docked: boolean; onClick: () => void }) {
  return (
    <button type="button" data-testid="menu" aria-label="Menu" aria-expanded={open} aria-controls="side-nav" onClick={onClick}
      className={'-ml-1.5 grid size-11 shrink-0 place-items-center rounded-xl text-ink focus-visible:outline-2 focus-visible:outline-[#7fc42e] ' + (docked ? 'min-[1100px]:hidden' : '')}>
      <svg aria-hidden="true" width="24" height="20" viewBox="0 0 12 10" shapeRendering="crispEdges" fill="currentColor"><rect width="12" height="2" /><rect y="4" width="12" height="2" /><rect y="8" width="12" height="2" /></svg>
    </button>
  );
}

/** The header's shortcut Home, for when the sidebar (which has its own Home link) is hidden. */
export function HomeButton({ docked }: { docked: boolean }) {
  return (
    <a href="#/home" data-testid="header-home" aria-label="Home" className={'hdr-counter !h-11 w-11 min-[401px]:-ml-3 shrink-0 justify-center !px-0 text-ink ' + (docked ? 'min-[1100px]:!hidden' : '')}>
      <Icon name="home" size={24} />
    </a>
  );
}

const ITEM = 'flex items-center gap-3 rounded-2xl px-3 py-2.5 font-pixel text-[1.4rem] leading-none transition-colors focus-visible:outline-2 focus-visible:outline-[#7fc42e]';
const ON = 'bg-[#14102b] text-white dark:bg-white dark:text-[#14102b]';
const OFF = 'hover:bg-ink/5';

/** Main nav. Phones: slides in from the left over a dim backdrop. Wide screens: docked until collapsed with the << button. */
export function SideNav({ page, open, collapsed, onClose, onCollapse }: { page: Page; open: boolean; collapsed: boolean; onClose: () => void; onCollapse: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const docked = useDocked() && !collapsed;
  useEffect(() => { onClose(); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps -- picking a page closes the menu
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    ref.current?.querySelector<HTMLElement>('a[aria-current]')?.focus();
    return () => { document.removeEventListener('keydown', key); document.querySelector<HTMLElement>('[data-testid=menu]')?.focus(); };
  }, [open, onClose]);
  const link = (l: { page: Page; icon: IconName; label: string }, extra = '') => (
    <a key={l.page} href={'#/' + l.page} data-testid={'nav-' + l.page} aria-current={page === l.page ? 'page' : undefined}
      className={ITEM + ' ' + (page === l.page ? ON : OFF) + ' ' + extra} onClick={onClose}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/70 dark:bg-white/15"><Icon name={l.icon} size={24} /></span>{l.label}
    </a>
  );
  return (
    <>
      <div aria-hidden="true" onClick={onClose}
        className={'fixed inset-0 z-30 bg-[#14102b]/30 backdrop-blur-[3px] transition-opacity duration-200 ' + (collapsed ? '' : 'min-[1100px]:hidden ') + (open ? 'opacity-100' : 'pointer-events-none opacity-0')} />
      <nav ref={ref} id="side-nav" aria-label="Pages" inert={!open && !docked ? true : undefined}
        className={'glass fixed inset-y-0 left-0 z-40 flex w-[min(19rem,82vw)] flex-col gap-1 rounded-r-[32px] px-3 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-[18px_0_40px_-20px_rgba(20,16,43,.5)] transition-transform duration-200 ease-out motion-reduce:transition-none '
          + (open ? 'translate-x-0' : '-translate-x-full')
          + (collapsed ? '' : ' min-[1100px]:inset-y-4 min-[1100px]:left-4 min-[1100px]:w-60 min-[1100px]:translate-x-0 min-[1100px]:rounded-[30px]')}
        style={{ backdropFilter: 'blur(28px) saturate(1.6)', WebkitBackdropFilter: 'blur(28px) saturate(1.6)' }}>
        <div className="mb-5 flex items-center gap-2 px-1">
          <Gainling type="back" form="buff" size={40} still />
          <span className="font-pixel text-xl leading-none whitespace-nowrap">Muscle Mites</span>
          <button type="button" data-testid="collapse" aria-label="Close menu" onClick={onCollapse}
            className="-mr-1 ml-auto grid size-10 shrink-0 place-items-center rounded-xl text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-[#7fc42e]">
            <svg aria-hidden="true" width="20" height="16" viewBox="0 0 10 8" shapeRendering="crispEdges" fill="currentColor"><path d="M3 0h2v2H3v1H2v2h1v1h2v2H3V7H2V6H1V5H0V3h1V2h1V1h1zM8 0h2v2H8v1H7v2h1v1h2v2H8V7H7V6H6V5H5V3h1V2h1V1h1z" /></svg>
          </button>
        </div>
        {LINKS.map((l) => link(l))}
        <div className="mt-auto border-t border-ink/10 pt-2">{link({ page: 'settings', icon: 'settings', label: 'Settings' }, 'text-[1.2rem]')}</div>
      </nav>
    </>
  );
}
