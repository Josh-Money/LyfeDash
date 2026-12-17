const nf1 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const df = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
type D = Date | string | number;

export const fmt = {
  kg: (n: number) => nf1.format(n) + ' kg',
  perHand: (n: number) => nf1.format(n) + ' kg/hand',
  int: (n: number) => nf0.format(n),
  date: (d: D) => df.format(new Date(d)).replace(',', ''),
  min: (n: number) => nf0.format(n) + ' min',
  rel(d: D) {
    const s = (new Date(d).getTime() - Date.now()) / 1000;
    const a = Math.abs(s);
    if (a < 60) return 'just now';
    if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
    return rtf.format(Math.round(s / 86400), 'day');
  },
};
export type Fmt = typeof fmt;
