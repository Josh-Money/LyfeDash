// The fixed app background (RESTYLE.md): a CSS sky plus one crisp pixel-art SVG, regenerated for the viewport at a fixed cell size.
import { useEffect, useLayoutEffect, useState } from 'react';
import { artFor, CELL, DITHER, THUMB } from '@/components/bgArt';
import { useBackground, useDark, type BgId } from '@/lib/bg';

// cols/rows omitted = the landscape thumbnail grid (picker)
// keep: viewport-px zones (x0, y0, x1, y1) where no decor cell may be drawn (text sits there).
type Zone = [number, number, number, number];
export function BgArt({ id, dark, cols, rows, keep }: { id: BgId; dark: boolean; cols?: number; rows?: number; keep?: Zone[] }) {
  const art = artFor(id, dark, cols ?? THUMB.cols, rows ?? THUMB.rows);
  const { sky, rects, cols: w, rows: h } = art;
  let { decor } = art;
  if (keep?.length) { // same mapping as the svg: viewBox cols x rows, slice, xMidYMax
    const k = Math.max(innerWidth / w, innerHeight / h), ox = (innerWidth - w * k) / 2, oy = innerHeight - h * k;
    decor = decor.filter(([x, y, rw, rh]) => { const l = ox + x * k, t = oy + y * k, r = l + rw * k, b = t + rh * k; return !keep.some((z) => l < z[2] && r > z[0] && t < z[3] && b > z[1]); });
  }
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: sky }}>
      {rects.length > 0 && (
        <svg className="absolute inset-0 size-full" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMax slice" shapeRendering="crispEdges">
          <defs>{[...new Set(rects.map((r) => r[4]).filter((c) => DITHER.test(c)))].map((c) => { const [, dot, base, m] = DITHER.exec(c)!, mask = parseInt(m, 16); return <pattern key={c} id={c.slice(5, -1)} patternUnits="userSpaceOnUse" width={4} height={1}><rect width={4} height={1} fill={'#' + base} />{[0, 1, 2, 3].filter((x) => mask & (1 << x)).map((x) => <rect key={x} x={x} width={1} height={1} fill={'#' + dot} />)}</pattern>; })}</defs>
          {rects.map(([x, y, rw, rh, c], i) => <rect key={i} x={x} y={y} width={rw} height={rh} fill={c} />)}
          <g data-decor>{decor.map(([x, y, rw, rh, c], i) => <rect key={i} x={x} y={y} width={rw} height={rh} fill={c} />)}</g>
        </svg>
      )}
    </div>
  );
}

const measure = () => ({ cols: Math.ceil(window.innerWidth / CELL), rows: Math.ceil(window.innerHeight / CELL) });

function useCells() {
  const [cells, setCells] = useState(measure);
  useEffect(() => {
    let t: number;
    const on = () => { clearTimeout(t); t = window.setTimeout(() => setCells((c) => { const m = measure(); return m.cols === c.cols && m.rows === c.rows ? c : m; }), 150); };
    window.addEventListener('resize', on);
    return () => { clearTimeout(t); window.removeEventListener('resize', on); };
  }, []);
  return cells;
}

const PAD = 8;
// Zones that must stay decor-free: each `[data-bg-text]` element's columns, from the viewport top to its bottom, because the backdrop is
// fixed and the text only moves up as the page scrolls. A page that cannot scroll needs only the element's own rect.
function zones(): Zone[] {
  const scrolls = document.scrollingElement!.scrollHeight - innerHeight > 4;
  return [...document.querySelectorAll('[data-bg-text]')].flatMap((el) => {
    const r = el.getBoundingClientRect();
    return r.width && r.height ? [[r.left - PAD, scrolls ? 0 : r.top - PAD, r.right + PAD, r.bottom + PAD + (scrolls ? scrollY : 0)] as Zone] : [];
  });
}

function useKeepOut() {
  const [keep, setKeep] = useState<Zone[]>([]);
  useEffect(() => {
    let t = 0, last = '';
    const on = () => { cancelAnimationFrame(t); t = requestAnimationFrame(() => { const z = zones(), k = JSON.stringify(z); if (k !== last) { last = k; setKeep(z); } }); };
    const mo = new MutationObserver(on), root = document.getElementById('root');
    if (root) mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] });
    addEventListener('hashchange', on); addEventListener('resize', on); document.fonts?.ready.then(on); on();
    return () => { cancelAnimationFrame(t); mo.disconnect(); removeEventListener('hashchange', on); removeEventListener('resize', on); };
  }, []);
  return keep;
}

/** Sign-up's backdrop: always opens plain off-white in light colours, whatever background and theme the app is set to (both come back
 *  after). Only Connect's dial can darken it, to the off-white background's own night colour. */
export function SignupBackdrop() {
  useLayoutEffect(() => {
    const c = document.documentElement.classList, was = c.contains('dark');
    c.remove('dark');
    return () => { const saved = localStorage.getItem('ld.theme'); c.toggle('dark', saved ? saved === 'dark' : was); }; // the dial may have changed it
  }, []);
  const dark = useDark();
  return <div aria-hidden="true" data-testid="backdrop" data-bg="offwhite" className="pointer-events-none fixed inset-0 -z-10"><BgArt id="offwhite" dark={dark} cols={1} rows={1} /></div>;
}

export function Backdrop() {
  const [bg] = useBackground(), dark = useDark(), { cols, rows } = useCells(), keep = useKeepOut();
  return <div aria-hidden="true" data-testid="backdrop" data-bg={bg} className="pointer-events-none fixed inset-0 -z-10"><BgArt id={bg} dark={dark} cols={cols} rows={rows} keep={keep} /></div>;
}
