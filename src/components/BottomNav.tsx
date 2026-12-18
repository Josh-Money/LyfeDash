import type { Page } from '@/lib/route';
import { LiquidGlassTabBar, type LiquidGlassTabItem } from '@/components/ui/liquid-glass-tab-bar';
import { Icon, type IconName } from './Icons';

const LINKS: { page: Page; icon: IconName; label: string }[] = [
  { page: 'home', icon: 'home', label: 'Home' }, { page: 'lifts', icon: 'lifts', label: 'Lifts' },
  { page: 'squad', icon: 'squad', label: 'Squad' }, { page: 'pbs', icon: 'pbs', label: 'PBs' },
  { page: 'settings', icon: 'settings', label: 'Settings' },
];

const ITEMS: LiquidGlassTabItem[] = LINKS.map((l) => ({
  id: l.page, label: l.label, testId: 'nav-' + l.page, icon: <Icon name={l.icon} size={24} />,
}));

/**
 * The 21st.dev "Liquid Glass Tab Bar": tap a tab, or hold and drag the lens across tabs.
 * Routing stays hash-based: picking a tab sets #/<page>.
 * Phone: floats over the bottom edge. Wide screens: centred under the header.
 */
export function BottomNav({ page }: { page: Page }) {
  return (
    <nav aria-label="Pages" className="fixed inset-x-3 bottom-[calc(.75rem+env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-sm justify-center min-[720px]:static min-[720px]:mb-4 min-[720px]:max-w-md">
      <LiquidGlassTabBar items={ITEMS} value={page} accent="light-dark(#3f7d0c, #c9f364)" ariaLabel="Pages" labels="active"
        onChange={(id) => { if (id !== page) location.hash = '#/' + id; }} />
    </nav>
  );
}
