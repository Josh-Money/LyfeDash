// The fixed app background (RESTYLE.md): a CSS sky plus one crisp pixel-art SVG, regenerated for the viewport at a fixed cell size.
import { useEffect, useState } from 'react';
import { artFor, CELL, THUMB } from '@/components/bgArt';
import { BG_OPTIONS, useBackground, useDark, type BgId } from '@/lib/bg';

// cols/rows omitted = the landscape thumbnail grid (picker)
export function BgArt({ id, dark, cols, rows }: { id: BgId; dark: boolean; cols?: number; rows?: number }) {
  const { sky, rects, decor, cols: w, rows: h } = artFor(id, dark, cols ?? THUMB.cols, rows ?? THUMB.rows);
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: sky }}>
      {rects.length > 0 && (
        <svg className="absolute inset-0 size-full" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMax slice" shapeRendering="crispEdges">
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

export function Backdrop() {
  const [bg] = useBackground(), dark = useDark(), { cols, rows } = useCells();
  // `on-bg` text halos in the sky colour.
  useEffect(() => { const o = BG_OPTIONS.find((x) => x.id === bg)!; document.documentElement.style.setProperty('--halo', dark ? o.dark : o.light); }, [bg, dark]);
  return <div aria-hidden="true" data-testid="backdrop" data-bg={bg} className="pointer-events-none fixed inset-0 -z-10"><BgArt id={bg} dark={dark} cols={cols} rows={rows} /></div>;
}
