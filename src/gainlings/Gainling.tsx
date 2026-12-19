import { useEffect, useRef, useSyncExternalStore } from 'react';
import { GRID, hasForm, render, renderIcon, forms } from './sprites';
import type { Mood, Slot } from '@/lib/types';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// The user's switch (Settings > Gainling animation), kept on this device. Off also stops the welcome hop.
const KEY = 'ld.gainlingMotion';
let motionOn = (() => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })();
const applyRoot = () => { if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-still-gainlings', !motionOn); };
applyRoot();
const moving = () => motionOn && !reduced();

// One shared idle timer: every Gainling on screen bobs on the same frame. Reduced motion or switched off: frame 0.
let frame = 0, timer = 0;
const subs = new Set<() => void>();
const tick = () => { if (!document.hidden) { frame ^= 1; subs.forEach((f) => f()); } };
function syncTimer() {
  if (subs.size && moving() && !timer) timer = window.setInterval(tick, 520);
  if ((!subs.size || !moving()) && timer) { clearInterval(timer); timer = 0; }
}
function subscribe(cb: () => void) {
  subs.add(cb); syncTimer();
  return () => { subs.delete(cb); syncTimer(); };
}
const useFrame = () => useSyncExternalStore(subscribe, () => (moving() ? frame : 0));

const motionSubs = new Set<() => void>();
export function setGainlingMotion(on: boolean) {
  motionOn = on; frame = 0;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  applyRoot(); syncTimer();
  subs.forEach((f) => f()); motionSubs.forEach((f) => f());
}
export const useGainlingMotion = () => useSyncExternalStore((cb) => { motionSubs.add(cb); return () => { motionSubs.delete(cb); }; }, () => motionOn);

// The widest form the type really has (legend and the like fall back down the ladder).
function safeForm(type: string, form: string) {
  const all: string[] = forms;
  if (form === 'preload' && hasForm(type, form)) return form; // boot-screen-only art, outside the growth ladder
  for (let i = all.indexOf(form); i >= 0; i--) if (hasForm(type, all[i])) return all[i];
  return 'scrawny';
}

interface Props { type: string; form?: string; mood?: Mood | 'happy'; equipped?: Partial<Record<Slot, string>>; size?: number; still?: boolean; className?: string; stripes?: number }

/** A Gainling drawn on a canvas, `size` CSS px square. `stripes` adds the rank wristband (gold for a legend). */
export function Gainling({ type, form = 'scrawny', mood = 'happy', equipped, size = 96, still, className, stripes }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const f = useFrame();
  const eq = JSON.stringify(equipped || {});
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const scale = Math.max(1, Math.round(size * (window.devicePixelRatio || 1) / GRID));
    try { render(cv, { type, form: safeForm(type, form), frame: still ? 0 : f, mood, equipped: JSON.parse(eq), scale, stripes }); } catch { /* a broken sprite never breaks the page */ }
  }, [type, form, mood, eq, size, still, f, stripes]);
  return <canvas ref={ref} aria-hidden="true" className={className} style={{ width: size, height: size, imageRendering: 'pixelated' }} />;
}

/** A 16x16 pixel icon from the sprite sheet (gains, trophy, lock). */
export function PixelIcon({ name, size = 24 }: { name: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) try { renderIcon(ref.current, name, 3); } catch { /* ignore */ } }, [name]);
  return <canvas ref={ref} aria-hidden="true" style={{ width: size, height: size, imageRendering: 'pixelated' }} />;
}
