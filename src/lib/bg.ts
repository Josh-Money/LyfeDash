// App-wide background choice (RESTYLE.md). Stored in localStorage `ld.bg`; every mounted user updates live.
import { useSyncExternalStore } from 'react';

export const BG_KEY = 'ld.bg', BG_EVENT = 'ld-bg', BG_DEFAULT = 'hills';
export const INK = '#1b1730';
// light / dark are the preview colours (the sky); worlds are drawn pixel art, basics are flat.
export const BG_OPTIONS = [
  { id: 'hills', name: 'Sky and hills', world: true, light: '#8fd8ff', dark: '#1b1446' },
  { id: 'city', name: 'Pixel city', world: true, light: '#ff9e7a', dark: '#1d1447' },
  { id: 'mountains', name: 'Mountains', world: true, light: '#a8e4ff', dark: '#1c2550' },
  { id: 'underwater', name: 'Under water', world: true, light: '#3fc3ea', dark: '#093a5e' },
  { id: 'desert', name: 'Desert dunes', world: true, light: '#ffd08a', dark: '#3a2466' },
  { id: 'gym', name: 'Gym', world: true, light: '#ffe9cf', dark: '#1a1445' },
  { id: 'offwhite', name: 'Off-white', world: false, light: '#f6f4fb', dark: INK },
  { id: 'lilac', name: 'Lilac', world: false, light: '#e7e1ff', dark: INK },
  { id: 'mint', name: 'Mint', world: false, light: '#d9f6e6', dark: INK },
  { id: 'sky', name: 'Sky', world: false, light: '#d6ecff', dark: INK },
] as const;
export type BgId = (typeof BG_OPTIONS)[number]['id'];

/** A stored value to a known id; anything else falls back to the default. */
export const parseBg = (v: unknown): BgId => (BG_OPTIONS.find((o) => o.id === v)?.id ?? BG_DEFAULT) as BgId;

const read = () => { try { return parseBg(localStorage.getItem(BG_KEY)); } catch { return BG_DEFAULT as BgId; } };
const sub = (cb: () => void) => {
  addEventListener(BG_EVENT, cb); addEventListener('storage', cb);
  return () => { removeEventListener(BG_EVENT, cb); removeEventListener('storage', cb); };
};

export function useBackground() {
  const bg = useSyncExternalStore(sub, read, () => BG_DEFAULT as BgId);
  const setBg = (id: BgId) => { try { localStorage.setItem(BG_KEY, id); } catch { /* private mode: lasts until reload */ } dispatchEvent(new Event(BG_EVENT)); };
  return [bg, setBg] as const;
}

/** Follows `.dark` on <html> (the theme), whoever toggles it. */
const subDark = (cb: () => void) => { const m = new MutationObserver(cb); m.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); return () => m.disconnect(); };
export const useDark = () => useSyncExternalStore(subDark, () => document.documentElement.classList.contains('dark'), () => false);
