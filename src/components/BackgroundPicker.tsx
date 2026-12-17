import { BgArt } from '@/components/Backdrop';
import { BG_OPTIONS, useBackground, useDark } from '@/lib/bg';

/** Thumbnail grid: a live preview of each background in the current theme. */
export function BackgroundPicker() {
  const [bg, setBg] = useBackground(), dark = useDark();
  return (
    <div role="radiogroup" aria-label="App background" className="mt-1 grid grid-cols-3 gap-2 min-[480px]:grid-cols-5">
      {BG_OPTIONS.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={bg === o.id} data-testid={'bg-' + o.id} onClick={() => setBg(o.id)}
          className={'flex flex-col items-center gap-1 rounded-[18px] p-1 text-center text-xs font-semibold ' + (bg === o.id ? 'bg-lime text-onlime outline outline-[3px] outline-ink' : 'bg-white/40 dark:bg-white/10')}>
          <span className="relative block h-20 w-full overflow-hidden rounded-[14px] border border-white/60"><BgArt id={o.id} dark={dark} /></span>
          {o.name}
        </button>
      ))}
    </div>
  );
}
