// Pixel icons on a 16x16 grid, in the style of the Gainlings: dark outline, flat colour, one highlight
// and one shade. Each is built once from a small shape function, then drawn as one crisp SVG.
import { Gainling } from '@/gainlings/Gainling';

const N = 16;
type Px = (string | null)[][];
const grid = (): Px => Array.from({ length: N }, () => Array<string | null>(N).fill(null));
const INK = '#14102b';

// Fill from a shape test, then outline every empty pixel that touches the shape (4-neighbours).
function shape(inside: (x: number, y: number) => boolean, tone: (x: number, y: number) => string): Px {
  const g = grid();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (inside(x + 0.5, y + 0.5)) g[y][x] = tone(x, y);
  return outline(g);
}
function outline(g: Px): Px {
  const o = g.map((r) => r.slice());
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (g[y][x]) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[y + dy]?.[x + dx] && g[y + dy][x + dx] !== INK)) o[y][x] = INK;
  }
  return o;
}

// Hand-drawn grid: each char is a colour key; '.' is empty.
function art(rows: string[], col: Record<string, string>): Px {
  const g = grid();
  rows.forEach((row, y) => { if (row.length !== N) throw new Error('icon row ' + y + ' is ' + row.length + ' wide'); [...row].forEach((c, x) => { if (col[c]) g[y][x] = col[c]; }); });
  return g;
}

// Star: gold, pale upper-left edge, orange lower-right edge.
function star(): Px {
  return art([
    '................',
    '.......oo.......',
    '......ohho......',
    '......ohyo......',
    '.....ohyyOo.....',
    'ooooooyyyyoooooo',
    'ohhhhyyyyyyyyyOo',
    '.ohyyyyyyyyyyOo.',
    '..ohyyyyyyyyOo..',
    '...oyyyyyyyyo...',
    '...ohyyyyyyOo...',
    '..ohyyyooyyyOo..',
    '..ohyOo..oOyOo..',
    '.ohOo......oOOo.',
    '.ooo........ooo.',
    '................',
  ], { o: INK, h: '#fff0a0', y: '#f5c51b', O: '#e0861c' });
}

// Cog: eight square teeth, a chunky ring and a big hole; steel lit from the top left.
function cog(): Px {
  const mask = [
    '................',
    '......####......',
    '..##..####..##..',
    '..############..',
    '...##########...',
    '...###....###...',
    '.####......####.',
    '.####......####.',
    '.####......####.',
    '.####......####.',
    '...###....###...',
    '...##########...',
    '..############..',
    '..##..####..##..',
    '......####......',
    '................',
  ];
  const g = grid();
  mask.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== '#') return;
    const s = x + y; // 2..26, low is the lit top left
    g[y][x] = s < 11 ? '#f1f5f6' : s < 15 ? '#cfdade' : s < 19 ? '#aebdc3' : '#82959d';
  }));
  return outline(g);
}

// Wardrobe: a lime T-shirt.
function shirt(): Px {
  return art([
    '................',
    '................',
    '....ooo..ooo....',
    '..oohhooooBBoo..',
    '.ohhhhbbbbbbBBo.',
    '.ohhbbbbbbbbbBo.',
    '.oooobbbbbbBooo.',
    '....obbbbbbBo...',
    '....obbbbbbBo...',
    '....obbbbbbBo...',
    '....obbbbbbBo...',
    '....obbbbbbBo...',
    '....oooooooo....',
    '................',
    '................',
    '................',
  ], { o: INK, h: '#eaffb0', b: '#c9f364', B: '#88b02c' });
}

// Home: a gold tile with a dark house on it.
function home(): Px {
  const g = grid();
  for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
    const edge = x === 1 || y === 1 || x === 14 || y === 14;
    const corner = (x === 1 || x === 14) && (y === 1 || y === 14);
    if (corner) continue;
    g[y][x] = edge ? INK : x === 2 || y === 2 ? '#ffe27a' : x === 13 || y === 13 ? '#d98c12' : '#f5b81b';
  }
  const house = ['......##......', '.....####.....', '....######....', '...########...', '..##########..', '....######....', '....##..##....', '....##..##....', '....##..##....'];
  house.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') g[y + 3][x + 1] = INK; }));
  return g;
}

// Dumbbell: on a diagonal (bottom left to top right), two plates on a thin handle, lit from the top left.
function dumbbell(): Px {
  const c = 7.5, k = Math.SQRT1_2;
  const axis = (x: number, y: number) => ({ t: (x - c - (y - c)) * k, s: (x - c + (y - c)) * k });
  const plate = (x: number, y: number) => { const { t, s } = axis(x, y); return Math.abs(t) >= 3.3 && Math.abs(t) <= 6.2 && Math.abs(s) <= 3.1; };
  const inside = (x: number, y: number) => { const { t, s } = axis(x, y); return plate(x, y) || (Math.abs(t) <= 4 && Math.abs(s) <= 0.75); };
  return shape(inside, (x, y) => {
    const { s } = axis(x + 0.5, y + 0.5);
    if (!plate(x + 0.5, y + 0.5)) return s < 0 ? '#d4d9e2' : '#8b93a3';
    return s < -1.5 ? '#c3c9d4' : s > 1 ? '#555d6e' : '#8b93a3';
  });
}

// Shop: a little stall with a striped awning and a door.
function shop(): Px {
  const g = grid();
  const rows = [
    '................',
    '..oooooooooooo..',
    '.orrwwrrwwrrwwo.',
    '.orrwwrrwwrrwwo.',
    '.oRRWWRRWWRRWWo.',
    '..oooooooooooo..',
    '..okkkkkkkkkko..',
    '..okbbbkkooooo..',
    '..okbbbkkoddo...',
    '..okkkkkkoddo...',
    '..okkkkkkoddo...',
    '..oooooooooooo..',
  ];
  const col: Record<string, string> = { o: INK, r: '#ff6f91', R: '#c23f68', w: '#fff5f8', W: '#d9cfd6', k: '#ffd08a', b: '#7fd4ff', d: '#8a5530' };
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (col[c]) g[y + 2][x] = col[c]; }));
  return g;
}

const ICONS = { home: home(), lifts: dumbbell(), pbs: star(), settings: cog(), shop: shop(), wardrobe: shirt() };
export type IconName = keyof typeof ICONS | 'squad';

function svgRects(g: Px) {
  const out: React.ReactNode[] = [];
  g.forEach((row, y) => {
    // merge runs of one colour into one rect per row
    for (let x = 0; x < N;) {
      const c = row[x];
      let e = x + 1;
      while (e < N && row[e] === c) e++;
      if (c) out.push(<rect key={y + '-' + x} x={x} y={y} width={e - x} height={1} fill={c} />);
      x = e;
    }
  });
  return out;
}
const RECTS = Object.fromEntries(Object.entries(ICONS).map(([k, g]) => [k, svgRects(g)]));

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  // Squad is the team itself: Wingman, the logo Gainling. His pixels sit in rows 12-61 of 64, so lift him 8% to centre him.
  if (name === 'squad') return <span aria-hidden="true" className="inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}><span style={{ transform: 'translateY(-8%)' }}><Gainling type="back" form="buff" size={size + 2} still /></span></span>;
  return <svg viewBox="0 0 16 16" width={size} height={size} shapeRendering="crispEdges" aria-hidden="true">{RECTS[name]}</svg>;
}

// Small one-colour pixel glyphs for inline text (they take the text colour). '#' is a pixel.
const GLYPHS = {
  left: ['...#', '..##', '.###', '####', '.###', '..##', '...#'],
  right: ['#...', '##..', '###.', '####', '###.', '##..', '#...'],
  pencil: ['.....##', '....#.#', '...#.#.', '..#.#..', '.#.#...', '##.....', '###....'],
} as const;
export function Glyph({ name, size = 12 }: { name: keyof typeof GLYPHS; size?: number }) {
  const rows = GLYPHS[name], w = rows[0].length, h = rows.length;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={size * w / h} height={size} shapeRendering="crispEdges" aria-hidden="true" className="inline-block shrink-0" fill="currentColor">
      {rows.flatMap((r, y) => [...r].map((c, x) => (c === '#' ? <rect key={x + '-' + y} x={x} y={y} width={1} height={1} /> : null)))}
    </svg>
  );
}
