import { Gainling } from '@/gainlings/Gainling';
import { fmt } from '@/lib/fmt';
import { nextRoutine } from './next.logic';
import { compoundsLines, liftsLines, newestPb, squadLines } from './home.logic';
import { num, split } from './pbs.logic';
import { viewForm } from './six.logic';
import type { Ctx } from './ctx';

// Home: this week's count, then big doors: Squad across the top, then Lifts, Compounds and PBs. Open prompts pop up over it (see Prompts.tsx).
const DOOR = 'glass relative block min-h-[11.5rem] min-[720px]:min-h-[16rem] rounded-[30px] p-5 transition-transform active:translate-y-0.5 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#7fc42e]';
const WORD = 'block font-pixel text-[4.6rem] leading-[.8] tracking-[-.02em] min-[720px]:text-[5.2rem]';
const LINE = 'relative mt-4 block font-semibold';
const SUB = 'muted relative mt-0.5 block text-sm';

/** A loaded barbell in pixels, for the Lifts door. */
function Barbell() {
  return (
    <svg aria-hidden="true" viewBox="0 0 30 17" width="150" height="86" shapeRendering="crispEdges" className="absolute right-0 bottom-5">
      <rect x="0" y="7" width="30" height="3" fill="#9aa3b5" /><rect x="0" y="7" width="30" height="1" fill="#c9d0dc" />
      <rect x="4" y="1" width="4" height="15" fill="#14102b" /><rect x="5" y="2" width="2" height="13" fill="#ff4d6d" />
      <rect x="8" y="3" width="3" height="11" fill="#14102b" /><rect x="8.6" y="4" width="1.8" height="9" fill="#ffd23f" />
      <rect x="22" y="1" width="4" height="15" fill="#14102b" /><rect x="23" y="2" width="2" height="13" fill="#ff4d6d" />
      <rect x="19" y="3" width="3" height="11" fill="#14102b" /><rect x="19.6" y="4" width="1.8" height="9" fill="#ffd23f" />
    </svg>
  );
}

export function Home({ ctx }: { ctx: Ctx }) {
  const { state, model } = ctx;
  if (!state.sync?.firstSyncAt) return <p className="card muted">Reading your Hevy history…</p>;
  const now = Date.now();
  const S = state.gainlings;
  const lifts = liftsLines(nextRoutine(state.routines, now), now);
  const squad = S ? squadLines(S.gainlings, now) : null;
  const cps = state.compounds || [];
  const comp = compoundsLines(cps);
  const week = cps[0]?.week ?? 0;
  const pb = newestPb(model.exercises);
  const pbValue = pb ? (pb.best.unit === 'reps' ? num(pb.best.value) + ' reps' : pb.perHand ? fmt.perHand(pb.best.value) : fmt.kg(pb.best.value)) : '';
  return (
    <div className="grid gap-5 min-[720px]:grid-cols-3 min-[720px]:gap-4">
      {S && <p data-bg-text className="px-1 font-pixel text-xl min-[720px]:col-span-full min-[720px]:mb-8">{S.sessionsThisWeek} of {S.goal} sessions this week</p>}

      <a href="#/squad" data-testid="door-squad" className={DOOR + ' mt-8 min-[720px]:col-span-full min-[720px]:mt-4 min-[720px]:min-h-[13rem]'}>
        {S && (
          <span aria-hidden="true" className="absolute -top-10 right-3 flex items-end">
            {S.gainlings.slice(0, 4).map((g) => <Gainling key={g.id} type={g.id} form={viewForm(g)} mood={g.mood} size={48} />)}
          </span>
        )}
        <span className={WORD}>SQUAD</span>
        <span className={LINE}>{squad ? squad.line : 'Your Mites appear after the first sync'}</span>
        {squad && <span className={SUB}>{squad.sub}</span>}
      </a>

      <a href="#/lifts" data-testid="door-lifts" className={DOOR + ' overflow-hidden'}>
        <span className={WORD}>LIFTS</span>
        <span className={LINE}>{lifts.line}</span>
        <span className={SUB}>{lifts.sub}</span>
        <Barbell />
      </a>

      <a href="#/compounds" data-testid="door-compounds" className={DOOR + ' @container overflow-hidden'}>
        <span className="block font-pixel text-[min(13cqi,4.6rem)] leading-[.8] tracking-[-.02em]">COMPOUNDS</span>
        <span className={LINE}>{comp.line}</span>
        <span className={SUB}>{comp.sub}</span>
        <span aria-hidden="true" className="absolute right-5 bottom-5 flex gap-1.5">
          {[1, 2, 3, 4].map((w) => <span key={w} className={'h-7 w-7 rounded-md ' + (w < week ? 'bg-[#b8f06a]' : w === week ? 'bg-[#14102b] dark:bg-white' : 'bg-ink/10')} />)}
        </span>
      </a>

      <a href="#/pbs" data-testid="door-pbs" className={DOOR + ' overflow-hidden'}>
        {pb && <span aria-hidden="true" className="absolute -right-2 -bottom-8 font-num text-[9rem] leading-none font-bold text-transparent [-webkit-text-stroke:2px_rgb(20_16_43/.16)] dark:[-webkit-text-stroke:2px_rgb(255_255_255/.18)]">{num(pb.best.value)}</span>}
        <span className={WORD + ' relative'}><span aria-hidden="true">PB<span className="text-[.62em]">S</span></span><span className="sr-only">PBs</span></span>
        <span className={LINE}>{pb ? split(pb.title).name + ', ' + pbValue : 'No bests yet'}</span>
        <span className={SUB}>{pb ? 'Your newest best, set ' + fmt.date(pb.best.date) : 'Log a session in Hevy to set one'}</span>
      </a>
    </div>
  );
}
