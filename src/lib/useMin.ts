import { useSyncExternalStore } from 'react';

/** True while the viewport is at least `px` wide. */
export function useMin(px: number) {
  const q = `(min-width: ${px}px)`;
  return useSyncExternalStore((cb) => { const m = matchMedia(q); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => matchMedia(q).matches);
}
