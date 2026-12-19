// Pixel art for the app backgrounds, from the mockup's HomeBgs renderVals(), regenerated for any cols x rows: ground anchored to the bottom, sky filling the top.
// Pure: returns merged rects plus a CSS sky; Backdrop paints them.
import { BG_OPTIONS, INK, type BgId } from '@/lib/bg';

export const CELL = 8; // CSS px per art cell
export const PHONE = { cols: 44, rows: 90 }; // the mockup's grid
export const THUMB = { cols: 100, rows: 52 }; // landscape picker tiles: bottom-anchored, still shows peaks, sun and skyline
export type Rect = [x: number, y: number, w: number, h: number, c: string];
export type Art = { sky: string; rects: Rect[]; decor: Rect[]; cols: number; rows: number }; // decor = stars, clouds, bubbles, windows: kept out of the header band, drawn last, marked data-decor
export const TOP = 19; // rows (152px) of header band with no decor
// A dithered row: base colour, with colour c in the columns whose bit is set in a 4-column mask, as an SVG pattern fill (Backdrop defines it).
// One rect per row instead of one per cell keeps the rect count low. The id spells out the content, so equal ids mean equal patterns.
export const dither = (c: string, base: string, mask: number) => `url(#dz-${c.slice(1)}-${base.slice(1)}-${mask.toString(16)})`;
export const DITHER = /^url\(#dz-([0-9a-f]{6})-([0-9a-f]{6})-([0-9a-f])\)$/i;
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]; // 4x4 ordered dither thresholds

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
  const get = (x: number, y: number) => cells.get(y * W + x);
  return { set, dec, rect, ell, rects, get };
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
  // A banded sky drawn in cells: each band is [colour, bottom edge as a fraction of the height]. Each edge fades over up to 12 rows
  // with a 4x4 ordered (Bayer) dither, so bands blend while staying pixel-made. Returns the top colour as the CSS fallback.
  const stage = (day: [string, number][], night: [string, number][]) => {
    // Put a half-way colour across each edge, so every dithered step is a small one.
    const mix = (p: string, q: string) => '#' + [1, 3, 5].map((i) => Math.round((parseInt(p.slice(i, i + 2), 16) + parseInt(q.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('');
    const src = d ? night : day, list: [string, number][] = [];
    src.forEach(([c, e], k) => {
      if (k + 1 === src.length) return list.push([c, e]);
      const w = Math.min(.06, (e - (k ? src[k - 1][1] : 0)) / 3, (src[k + 1][1] - e) / 3);
      list.push([c, e - w], [mix(c, src[k + 1][0]), e + w]);
    });
    const edge = list.map(([, e]) => Math.round(H * e));
    list.forEach(([c], k) => g.rect(0, k ? edge[k - 1] : 0, W, edge[k] - (k ? edge[k - 1] : 0), c));
    for (let k = 0; k + 1 < list.length; k++) {
      const yb = edge[k], half = Math.max(1, Math.min(6, Math.floor((yb - (k ? edge[k - 1] : 0)) / 2), Math.floor((edge[k + 1] - yb) / 2)));
      for (let y = yb - half; y < yb + half; y++) {
        const t = (y - (yb - half) + .5) / (2 * half) * 16; // share of the lower colour on this row, out of 16
        let mask = 0;
        for (let x = 0; x < 4; x++) if (BAYER[((y % 4) + 4) % 4][x] < t) mask |= 1 << x;
        g.rect(0, y, W, 1, mask === 15 ? list[k + 1][0] : mask === 0 ? list[k][0] : dither(list[k + 1][0], list[k][0], mask));
      }
    }
    return list[0][0];
  };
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
      // Sunset: purple up high, warming to the horizon behind the skyline.
      const sky = stage([['#9b7cf0', .24], ['#c98aff', .44], ['#ff9e8a', .62], ['#ffcf8a', 1]], [['#120c33', .3], ['#1d1447', .52], ['#2a1c5e', .7], ['#3a2470', 1]]);
      if (d) stars(30, 'rgba(255,255,255,.7)');
      // Three rows of towers, far to near. Far ones take a colour close to the sky so the skyline melts into it;
      // each tower's top is checkerboard-dithered against the sky, so the blend stays pixel-made.
      const wins: [number, number, string, string][] = [];
      const layer = (c: string, haze: string, hMin: number, hRange: number, wMin: number, gap: number, lit: number, win: string) => {
        for (let x = -Math.floor(rnd() * 4); x < W;) {
          const w = wMin + Math.floor(rnd() * 4), h = hMin + Math.floor(rnd() * hRange), top = H - h;
          g.rect(x, top, w, h, c);
          if (w >= 5 && rnd() > .5) { g.rect(x + 1, top - 3, w - 2, 3, c); if (rnd() > .5) g.rect(x + Math.floor(w / 2), top - 6, 1, 3, c); } // setback, sometimes an antenna
          for (let i = 0; i < w; i++) { g.set(x + i, top, (x + i) % 2 ? haze : c); if (!((x + i) % 2)) g.set(x + i, top - 1, haze); } // dithered roofline
          for (let y = top + 2; y < H - 2; y += 3) for (let i = x + 1; i < x + w - 1; i += 2) if (rnd() < lit) wins.push([i, y, win, c]);
          x += w + gap;
        }
      };
      layer(d ? '#241a52' : '#9a72e6', d ? '#1d1447' : '#b48af0', 30, 22, 4, 0, .12, d ? 'rgba(255,210,63,.45)' : 'rgba(255,240,190,.55)');
      g.ell(Math.round(W * (d ? .14 : .19)), b(d ? 49 : 50), d ? 3.3 : 4.5, d ? 3.3 : 4.5, d ? '#f4f1d0' : '#fff1b0'); // low sun, in front of the far towers and behind the rest, away from the text
      layer(d ? '#170f3c' : '#6b48c4', d ? '#241a52' : '#8460d8', 20, 16, 3, 1, .3, d ? 'rgba(255,210,63,.75)' : 'rgba(255,230,140,.75)');
      layer(d ? '#0d0a24' : '#3b2a6b', d ? '#170f3c' : '#553a98', 9, 12, 4, 1, .5, d ? '#ffd23f' : '#ffe27a');
      wins.forEach(([x, y, c, wall]) => { if (g.get(x, y) === wall) g.dec(x, y, c); }); // only where its own tower still shows
      return out(sky);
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
      const sky = stage([['#7ee6ff', .28], ['#3fc3ea', .6], ['#2297d6', 1]], [['#0d4f7a', .28], ['#093a5e', .6], ['#062742', 1]]);
      for (let i = 0, m = Math.round(22 * area); i < m; i++) g.dec(Math.floor(rnd() * W), TOP + Math.floor(rnd() * (H - 10 - TOP)), d ? 'rgba(255,255,255,.3)' : 'rgba(255,255,255,.65)');
      if (d) stars(26, '#6fe8ff', 60);
      for (let k = 0, n = Math.max(4, Math.round(W / 11)); k < n; k++) { const x = Math.floor((k + .5) * W / n + (rnd() - .5) * 3); for (let y = H - (12 + (k % 4) * 3); y < H - 4; y++) g.set(x + ((y >> 2) % 2), y, d ? '#1b7a3a' : '#2fb34a'); }
      g.rect(0, H - 5, W, 5, d ? '#7a6a42' : '#ffe08a');
      return out(sky);
    }
    case 'desert': {
      const sky = stage([['#ffb36b', .3], ['#ffd08a', .7], ['#f6c27a', 1]], [['#1e1440', .3], ['#3a2466', .7], ['#5a3577', 1]]);
      if (d) stars(40, 'rgba(255,255,255,.75)', 40);
      g.ell(W * .28, b(54), d ? 4 : 5.5, d ? 4 : 5.5, d ? '#f4f1d0' : '#fff27a');
      mounds(d ? '#4a2f5f' : '#f0b45c', d ? '#3d2752' : '#e8a14a', H, [20, 18]);
      for (let x0 = 0; x0 + 44 <= Math.max(W, 44); x0 += 44) { cactus(x0 + 8)(d ? '#1f5a36' : '#2f9e4a'); g.rect(x0 + 34, b(72), 2, 10, d ? '#1f5a36' : '#2f9e4a'); }
      return out(sky);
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
