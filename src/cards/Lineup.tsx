// "Who to dress": the squad stands in a line on a pixel floor. The chosen one is bigger, hops up and gets a glow in its colour (no name label; the card above shows it).
// Pick by tapping, by pressing and dragging along the line (touch or mouse), or with the arrow keys.
import { useRef } from 'react';
import { Gainling } from '@/gainlings/Gainling';
import { palette } from '@/gainlings/sprites';
import type { GainlingId } from '@/lib/types';

type Props = { list: { id: GainlingId; name: string }[]; value: GainlingId; onPick: (id: GainlingId) => void };

export function Lineup({ list, value, onPick }: Props) {
  const row = useRef<HTMLDivElement>(null), drag = useRef(false), btns = useRef<(HTMLButtonElement | null)[]>([]);
  const at = (x: number) => {
    const r = row.current!.getBoundingClientRect();
    return list[Math.min(list.length - 1, Math.max(0, Math.floor(((x - r.left) / r.width) * list.length)))];
  };
  const pick = (id: GainlingId) => { if (id !== value) onPick(id); };
  const move = (i: number) => { const x = list[(i + list.length) % list.length]; pick(x.id); btns.current[(i + list.length) % list.length]?.focus(); };
  return (
    <div className="px-2 pt-3">
      <div ref={row} role="radiogroup" aria-label="Who to dress" data-testid="lineup"
        className="flex cursor-grab touch-pan-y select-none items-end justify-around active:cursor-grabbing"
        onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); pick(at(e.clientX).id); }}
        onPointerMove={(e) => { if (drag.current) pick(at(e.clientX).id); }}
        onPointerUp={() => { drag.current = false; }} onPointerCancel={() => { drag.current = false; }}>
        {list.map((x, i) => {
          const on = x.id === value, p = palette(x.id);
          return (
            <button key={x.id} ref={(el) => { btns.current[i] = el; }} type="button" role="radio" aria-checked={on} aria-label={x.name} tabIndex={on ? 0 : -1}
              onClick={() => pick(x.id)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(i + 1); }
                else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(i - 1); }
                else if (e.key === 'Home') { e.preventDefault(); move(0); }
                else if (e.key === 'End') { e.preventDefault(); move(list.length - 1); }
              }}
              className="relative flex h-[58px] w-12 flex-col items-center justify-end rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2">
              <span className={'relative z-10 transition-transform duration-200 motion-reduce:transition-none ' + (on ? '-translate-y-2' : 'opacity-80')}>
                <Gainling type={x.id} form="toned" still size={on ? 44 : 34} />
              </span>
              <span className="absolute -bottom-[5px] h-2.5 rounded-[50%] transition-all duration-200 motion-reduce:transition-none"
                style={{ width: on ? 44 : 26, background: on ? p['2'] : 'rgba(120,110,170,.3)', boxShadow: on ? `0 0 14px 4px ${p['2']}` : 'none' }} />
            </button>
          );
        })}
      </div>
      <div aria-hidden className="mt-1 h-2 rounded-sm" style={{ background: 'repeating-linear-gradient(90deg, rgba(120,110,170,.45) 0 8px, rgba(120,110,170,.25) 8px 16px)' }} />
    </div>
  );
}
