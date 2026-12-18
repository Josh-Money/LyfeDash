// Draws the favicon set from Wingman (the logo Gainling: back, buff, happy, frame 0) into public/.
// Needs the dev server running (npm run dev). Rerun after changing Wingman's sprite.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const base = process.argv[2] || 'http://localhost:5173';
const out = (f) => new URL('../public/' + f, import.meta.url);
const LIME = '#b8f06a';

const browser = await chromium.launch({ ...(process.env.LD_BROWSER_CHANNEL ? { channel: process.env.LD_BROWSER_CHANNEL } : {}) });
const page = await browser.newPage();
await page.goto(base + '/index.html');
const res = await page.evaluate(async (bg) => {
  const m = await import('/src/gainlings/sprites.ts');
  const cv = document.createElement('canvas');
  m.render(cv, { type: 'back', form: 'buff', frame: 0, mood: 'happy', equipped: {}, scale: 1 });
  const d = cv.getContext('2d').getImageData(0, 0, 32, 32).data;
  // Bounding box of the drawn pixels.
  let x0 = 32, y0 = 32, x1 = -1, y1 = -1;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (d[(y * 32 + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, side = Math.max(w, h);
  const hex = (k) => '#' + [d[k], d[k + 1], d[k + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  let rects = '';
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1;) {
    const k = (y * 32 + x) * 4, a = d[k + 3];
    if (!a) { x++; continue; }
    let e = x + 1;
    while (e <= x1 && d[(y * 32 + e) * 4 + 3] === a && hex((y * 32 + e) * 4) === hex(k)) e++;
    rects += `<rect x="${x}" y="${y}" width="${e - x}" height="1" fill="${hex(k)}"${a < 255 ? ` fill-opacity="${(a / 255).toFixed(2)}"` : ''}/>`;
    x = e;
  }
  const vx = x0 - (side - w) / 2, vy = y0 - (side - h) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${side} ${side}" shape-rendering="crispEdges">${rects}</svg>\n`;
  // PNG: whole-number scale only, centred; `pad` px of tile around it.
  const png = (size, pad, fill) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
    if (fill) { x.fillStyle = fill; x.fillRect(0, 0, size, size); }
    const s = Math.max(1, Math.floor((size - 2 * pad) / side));
    x.drawImage(cv, x0, y0, w, h, Math.round((size - w * s) / 2), Math.round((size - h * s) / 2), w * s, h * s);
    return c.toDataURL('image/png').split(',')[1];
  };
  return { svg, p32: png(32, 0, null), p180: png(180, 22, bg), p192: png(192, 24, bg), p512: png(512, 64, bg) };
}, LIME);
await browser.close();

writeFileSync(out('favicon.svg'), res.svg);
writeFileSync(out('favicon-32.png'), Buffer.from(res.p32, 'base64'));
writeFileSync(out('apple-touch-icon.png'), Buffer.from(res.p180, 'base64'));
writeFileSync(out('icon-192.png'), Buffer.from(res.p192, 'base64'));
writeFileSync(out('icon-512.png'), Buffer.from(res.p512, 'base64'));
console.log('favicon set written to public/');
