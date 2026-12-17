// Pixel art for the app backgrounds, from the mockup's HomeBgs renderVals(), regenerated for any cols x rows: ground anchored to the bottom, sky filling the top.
// Pure: returns merged rects plus a CSS sky; Backdrop paints them.
import { BG_OPTIONS, INK, type BgId } from '@/lib/bg';

export const CELL = 8; // CSS px per art cell
export const PHONE = { cols: 44, rows: 90 }; // the mockup's grid
export const THUMB = { cols: 100, rows: 52 }; // landscape picker tiles: bottom-anchored, still shows peaks, sun and skyline
export type Rect = [x: number, y: number, w: number, h: number, c: string];
export type Art = { sky: string; rects: Rect[]; decor: Rect[]; cols: number; rows: number }; // decor = stars, clouds, bubbles, windows: kept out of the header band, drawn last, marked data-decor
export const TOP = 19; // rows (152px) of header band with no decor

function grid(W: number, H: number) {
  const cells = new Map<number, string>(); // later writes win, so layers stack back to front
  const deco = new Set<number>(); // cells whose last write was decor
  const set = (x: number, y: number, c: string, d = false) => { if (x >= 0 && x < W && y >= 0 && y < H) { cells.set(y * W + x, c); d ? deco.add(y * W + x) : deco.delete(y * W + x); } };
  // Decor never sits in the header band, nor (on very short screens) in the centre band where the preloader text is.
  const dec = (x: number, y: number, c: string) => { if (y >= TOP && !(H < 62 && Math.abs(y - H / 2) < 5)) set(x, y, c, true); };
  const rect = (x0: number, y0: number, w: number, h: number, c: string) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, c); };
  const ell = (cx: number, cy: number, rx: number, ry: number, c: string) => { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 <= 1) set(x, y, c); };
  const rects = (decor = false): Rect[] => {
    // horizontal runs of one colour, then stack identical runs on consecutive rows
    const out: Rect[] = [];
    const open = new Map<string, Rect>();
    for (let y = 0; y < H; y++) {
      const next = new Map<string, Rect>();
      for (let x = 0; x < W;) {
        const c = deco.has(y * W + x) === decor ? cells.get(y * W + x) : undefined;
        if (!c) { x++; continue; }
        let e = x + 1; while (e < W && deco.has(y * W + e) === decor && cells.get(y * W + e) === c) e++;
        const k = `${x},${e - x},${c}`, prev = open.get(k);
        if (prev) { prev[3]++; next.set(k, prev); } else { const r: Rect = [x, y, e - x, 1, c]; out.push(r); next.set(k, r); }
        x = e;
      }
      open.clear(); next.forEach((v, k) => open.set(k, v));
    }
    return out;
  };
  return { set, dec, rect, ell, rects };
}


function make(id: BgId, dark: boolean, W: number, H: number): Art {
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const g = grid(W, H), d = dark;
  const out = (sky: string): Art => ({ sky, rects: g.rects(), decor: g.rects(true), cols: W, rows: H });
  const oy = H - PHONE.rows, b = (y: number) => y + oy; // phone-grid y -> this grid, bottom-anchored
  const area = (W * H) / (PHONE.cols * PHONE.rows), n22 = Math.max(2, Math.round(W / 22));
  const cloud = (x: number, y: number, c: string) => ['..ww....', '.wwww.w.', 'wwwwwwww'].forEach((r, j) => [...r].forEach((ch, i) => ch === 'w' && g.dec(x + i, y + j, c)));
  const clouds = (c: string) => { for (let i = 0, n = Math.max(2, Math.round(2 * area)); i < n; i++) cloud(Math.floor(rnd() * (W - 8)), TOP + Math.floor(rnd() * Math.max(1, b(50) - TOP)), c); };
  const stars = (n: number, c: string, maxY = 60) => { for (let i = 0, m = Math.round(n * area); i < m; i++) g.dec(Math.floor(rnd() * W), TOP + Math.floor(rnd() * Math.max(1, b(maxY) - TOP)), c); };
  const peak = (cx: number, top: number, base: number, c: string, snow: string) => { for (let y = top; y < base; y += 2) { const half = y - top; for (let x = cx - half; x <= cx + half; x += 2) g.rect(x, y, 2, 2, snow && y < top + 4 ? snow : c); } };
  const cactus = (x: number) => (c: string) => { g.rect(x, b(64), 2, 16, c); g.rect(x - 3, b(68), 3, 2, c); g.rect(x - 3, b(63), 1, 5, c); g.rect(x + 2, b(70), 3, 2, c); g.rect(x + 4, b(66), 1, 4, c); };
  const stage = (dayBands: string, nightBands: string) => d ? nightBands : dayBands;
  const mounds = (back: string, front: string, cy: number, ry: [number, number]) => { // overlapping domes tiled across the width, back row first
    for (const par of [0, 1]) for (let i = par; i < n22 + 1; i += 2) g.ell((i - .5 * par) * W / n22 + W / n22 / 2, cy, W / n22 * 1.1, ry[par], par ? front : back);
  };

  switch (id) {
    case 'hills': {
      if (d) stars(40, 'rgba(255,255,255,.75)');
      g.ell(W * .72, b(52), 3.5, 3.5, d ? '#f4f1d0' : '#ffd23f');
      clouds(d ? 'rgba(255,255,255,.16)' : '#fff');
      g.rect(0, b(58), W, H - b(58), d ? '#245e33' : '#b8f06a');
      mounds(d ? '#2e7a40' : '#7fdc5a', d ? '#276b38' : '#66cf4c', b(100), [25, 26.7]);
      return out(d ? '#1b1446' : '#8fd8ff');
    }
    case 'city': {
      if (d) stars(30, 'rgba(255,255,255,.7)');
      g.ell(Math.round(W * (d ? .14 : .19)), b(d ? 61 : 62), d ? 3.3 : 4.5, d ? 3.3 : 4.5, d ? '#f4f1d0' : '#fff1b0'); // low, behind the skyline, away from the text
      const wins: [number, number][] = [];
      for (let x = 0; x < W;) { const w = 3 + Math.floor(rnd() * 4), h = 14 + Math.floor(rnd() * 26); g.rect(x, H - h, w, h, d ? '#0d0a24' : '#3b2a6b'); for (let y = H - h + 2; y < H - 2; y += 3) for (let i = x + 1; i < x + w - 1; i += 2) if (rnd() > .45) wins.push([i, y]); x += w + 1; }
      wins.forEach(([x, y]) => g.dec(x, y, d ? '#ffd23f' : '#ffe27a'));
      return out(stage('linear-gradient(#ffcf8a 0 26%, #ff9e7a 26% 46%, #c77dff 46% 66%, #6a4bd8 66%)', 'linear-gradient(#120c33 0 30%, #1d1447 30% 52%, #2a1c5e 52% 70%, #3a2470 70%)'));
    }
    case 'mountains': {
      if (d) stars(36, 'rgba(255,255,255,.75)', 30);
      const far = d ? '#3a4a85' : '#9bb7e8', near = d ? '#26346a' : '#5d7fc9', snow = d ? '#cfd8ff' : '#fff';
      for (let i = 0; 8 + 22 * i < W + 20; i++) peak(8 + 22 * i, b(i % 2 ? 40 : 46), H, far, snow);
      for (let i = 0; 22 * i - 2 < W + 20; i++) { const t = [58, 54, 60][i % 3]; peak(22 * i - 2, b(t), H, near, t === 54 ? (d ? '#aab8f0' : '#fff') : ''); }
      g.rect(0, H - 10, W, 10, d ? '#1f5a36' : '#7fdc5a');
      return out(d ? '#1c2550' : '#a8e4ff');
    }
    case 'underwater': {
      for (let i = 0, m = Math.round(22 * area); i < m; i++) g.dec(Math.floor(rnd() * W), TOP + Math.floor(rnd() * (H - 10 - TOP)), d ? 'rgba(255,255,255,.3)' : 'rgba(255,255,255,.65)');
      if (d) stars(26, '#6fe8ff', 60);
      for (let k = 0, n = Math.max(4, Math.round(W / 11)); k < n; k++) { const x = Math.floor((k + .5) * W / n + (rnd() - .5) * 3); for (let y = H - (12 + (k % 4) * 3); y < H - 4; y++) g.set(x + ((y >> 2) % 2), y, d ? '#1b7a3a' : '#2fb34a'); }
      g.rect(0, H - 5, W, 5, d ? '#7a6a42' : '#ffe08a');
      return out(stage('linear-gradient(#7ee6ff 0 28%, #3fc3ea 28% 60%, #2297d6 60%)', 'linear-gradient(#0d4f7a 0 28%, #093a5e 28% 60%, #062742 60%)'));
    }
    case 'desert': {
      if (d) stars(40, 'rgba(255,255,255,.75)', 40);
      g.ell(W * .28, b(54), d ? 4 : 5.5, d ? 4 : 5.5, d ? '#f4f1d0' : '#fff27a');
      mounds(d ? '#4a2f5f' : '#f0b45c', d ? '#3d2752' : '#e8a14a', H, [20, 18]);
      for (let x0 = 0; x0 + 44 <= Math.max(W, 44); x0 += 44) { cactus(x0 + 8)(d ? '#1f5a36' : '#2f9e4a'); g.rect(x0 + 34, b(72), 2, 10, d ? '#1f5a36' : '#2f9e4a'); }
      return out(stage('linear-gradient(#ffb36b 0 30%, #ffd08a 30% 70%, #f6c27a 70%)', 'linear-gradient(#1e1440 0 30%, #3a2466 30% 70%, #5a3577 70%)'));
    }
    case 'gym': {
      const gy = H - 12, wall = d ? '#1a1445' : '#ffe9cf', metal = d ? '#8a90b0' : '#4b4f63', plate = d ? '#ff6b7a' : '#e5484d';
      for (let x = 4, k = 0; x < W; x += 22, k++) { // big windows: sky by day, stars at night
        g.rect(x - 1, gy - 52, 14, 24, d ? '#3a2f7a' : '#fff'); g.rect(x, gy - 51, 12, 22, d ? '#0b0a2a' : '#8fd8ff'); g.rect(x + 5, gy - 51, 2, 22, d ? '#3a2f7a' : '#fff');
        if (d) for (let i = 0; i < 4; i++) g.dec(x + 1 + Math.floor(rnd() * 10), gy - 51 + Math.floor(rnd() * 20), 'rgba(255,255,255,.8)');
      }
      g.rect(0, gy - 3, W, 3, d ? '#2b2066' : '#ffc79b');
      g.rect(0, gy, W, H - gy, d ? '#2a1c3a' : '#d99a5b'); g.rect(0, gy, W, 1, d ? '#4a3560' : '#a8693a'); g.rect(0, gy + 6, W, 1, d ? '#241733' : '#c0864a');
      for (let x0 = 0; x0 < W; x0 += 56) {
        g.rect(x0 + 2, gy - 14, 12, 1, metal); g.rect(x0 + 2, gy - 7, 12, 1, metal); g.rect(x0 + 2, gy - 14, 1, 14, metal); g.rect(x0 + 13, gy - 14, 1, 14, metal); // dumbbell rack
        for (const y of [gy - 16, gy - 9]) for (let i = 0; i < 3; i++) { g.rect(x0 + 3 + i * 4, y, 3, 2, plate); g.rect(x0 + 4 + i * 4, y + 1, 1, 1, metal); }
        g.rect(x0 + 18, gy - 26, 2, 26, metal); g.rect(x0 + 32, gy - 26, 2, 26, metal); g.rect(x0 + 14, gy - 20, 24, 1, metal); // squat rack and loaded barbell
        g.rect(x0 + 14, gy - 24, 2, 8, plate); g.rect(x0 + 36, gy - 24, 2, 8, plate); g.rect(x0 + 16, gy - 22, 2, 4, metal); g.rect(x0 + 34, gy - 22, 2, 4, metal);
        for (const x of [x0 + 38, x0 + 43]) { g.ell(x + 1.5, gy - 3, 2.5, 2.5, d ? '#5a5f80' : '#2d2d3a'); g.rect(x, gy - 8, 3, 1, d ? '#5a5f80' : '#2d2d3a'); g.rect(x, gy - 7, 1, 2, d ? '#5a5f80' : '#2d2d3a'); g.rect(x + 2, gy - 7, 1, 2, d ? '#5a5f80' : '#2d2d3a'); } // kettlebells
        g.rect(x0 + 47, gy - 5, 8, 2, d ? '#b4785a' : '#8b5a2b'); g.rect(x0 + 48, gy - 3, 1, 3, metal); g.rect(x0 + 53, gy - 3, 1, 3, metal); // bench
      }
      if (d) { for (let x = 6; x < W; x += 22) { g.rect(x, gy - 58, 10, 1, x % 44 ? '#ff4dd2' : '#4dd2ff'); g.ell(x + 5, gy + 3, 9, 2.5, 'rgba(255,200,110,.16)'); } }
      return out(d ? 'linear-gradient(#1a1445 0 55%, #221a58 55% 80%, #2b2066 80%)' : 'linear-gradient(#ffe9cf 0 55%, #ffd8b5 55% 80%, #ffc79b 80%)');
    }
    default: { const o = BG_OPTIONS.find((b) => b.id === id)!; return { sky: d ? INK : o.light, rects: [], decor: [], cols: W, rows: H }; }
  }
}

const memo = new Map<string, Art>();
export const artFor = (id: BgId, dark: boolean, cols = PHONE.cols, rows = PHONE.rows): Art => { const k = `${id}${dark}${cols}x${rows}`; let a = memo.get(k); if (!a) memo.set(k, (a = make(id, dark, cols, rows))); return a; };
