import { flameTier } from '@/lib/streak';

// 10x13 pixel flame: o outer, m mid, c core.
const ROWS = [
  '....o.....',
  '....oo....',
  '...ooo....',
  '...oooo.o.',
  '..oommo.oo',
  '..ommmoooo',
  '.oommmmmoo',
  '.ommmcmmmo',
  'oommcccmmo',
  'ommcccccmo',
  'ommcccccmo',
  '.ommcccmo.',
  '..oommoo..',
];
const PIX = ROWS.flatMap((r, y) => [...r].flatMap((ch, x) => (ch === '.' ? [] : [{ x, y, k: 'omc'.indexOf(ch) }])));

/** Pixel flame that grows, flickers and changes colour as the weekly streak builds. */
export function StreakFlame({ streak }: { streak: number }) {
  const t = flameTier(streak);
  const h = t.size, w = Math.round((h * 10) / 13);
  return (
    <svg viewBox="0 0 10 13" width={w} height={h} aria-hidden="true" shapeRendering="crispEdges" className={'flame flame-' + t.tier}
      style={{ '--glow': t.colors[1] } as React.CSSProperties}>
      <g className="flame-body">{PIX.map((p) => <rect key={p.x + '-' + p.y} x={p.x} y={p.y} width="1" height="1" fill={t.colors[p.k]} className={p.k === 2 ? 'flame-core' : undefined} />)}</g>
      {t.tier === 5 && <g className="flame-sparks" fill={t.colors[2]}><rect x="1" y="2" width="1" height="1" /><rect x="8" y="0" width="1" height="1" /><rect x="0" y="6" width="1" height="1" /></g>}
    </svg>
  );
}
