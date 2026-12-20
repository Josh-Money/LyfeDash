import { useEffect, useState } from 'react';

export const PAGES = ['home', 'lifts', 'squad', 'pbs', 'compounds', 'settings', 'privacy', 'preview'] as const;
export type Page = (typeof PAGES)[number];
export interface Route { page: Page; arg: string }

// Hash routes: #/lifts, #/squad/<gainlingId>. Anything else (including #s=<session>) is home.
export function parse(hash: string): Route {
  const [, page = '', arg = ''] = /^#\/([a-z]+)\/?([\w-]*)/.exec(hash) || [];
  return (PAGES as readonly string[]).includes(page) ? { page: page as Page, arg } : { page: 'home', arg: '' };
}

export function useRoute(): Route {
  const [r, set] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => { set(parse(location.hash)); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}
