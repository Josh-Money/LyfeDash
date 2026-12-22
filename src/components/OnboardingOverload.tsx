// Sign-up, screen 3: three bench sessions play out. Each one is read, the next is written, and a Mite climbs a step.
import { useEffect, useState } from 'react';
import { Gainling } from '@/gainlings/Gainling';
import { DEMO, DEMO_RANGE } from './onboarding.logic';
import { reduced, useStage } from './OnboardingGrowth';

const LIFT_MS = 2300, WRITE_MS = 2900;
const HEIGHT = [16, 36, 56, 92]; // % of the stairs' box: two rep steps, then the weight step
const LAST = DEMO.length * 2 - 1; // beats alternate: lifted, written

export function Overload() {
  const [beat, setBeat] = useState(() => (reduced() ? LAST : 0));
  const mite = Math.max(56, Math.min(112, Math.round(useStage() * 0.26)));
  useEffect(() => {
    if (beat >= LAST) return;
    const t = setTimeout(() => setBeat(beat + 1), beat % 2 ? WRITE_MS : LIFT_MS);
    return () => clearTimeout(t);
  }, [beat]);
  const s = DEMO[beat >> 1], written = beat % 2 === 1, at = (beat + 1) >> 1;
  const kg = written ? s.nextKg : s.kg, reps = written ? s.next : s.did;
  return (
    <div className="flex flex-1 flex-col">
      <div className="grid items-center gap-4 min-[900px]:grid-cols-2 min-[900px]:gap-12">
        <div>
          <h1 tabIndex={-1} className="ob-title">Never guess your next weight</h1>
          <p className="ob-lead">Log a workout in Hevy. We read every set and write your next target into the routine.</p>
        </div>
        <div className="ob-panel relative">
          <p className="sr-only">Example: bench press, 60 kilos, 8 to 10 reps. Reps go up a session at a time. Once every set hits 10, the weight goes up to 62.5 kilos and reps start again from 8.</p>
          <div aria-hidden="true">
            <div className="flex items-baseline justify-between gap-3">
              <b>Bench Press</b><span className={'text-sm text-muted ' + (beat >= LAST ? 'invisible' : '')}><span className="font-num">{DEMO_RANGE.start}</span> to <span className="font-num">{DEMO_RANGE.end}</span> reps</span>
            </div>
            <p key={beat} className="ob-slam font-pixel mt-1 text-2xl leading-tight">{written ? 'Next time in Hevy' : 'You lift'}</p>
            <ul key={'r' + beat} className="mt-2 grid gap-1.5">
              {reps.map((r, i) => {
                const up = written && (kg > s.kg || r > s.did[i]);
                return (
                  <li key={i} className={'ob-set ' + (up ? 'ob-up' : '')} style={{ '--d': i * (written ? 0.12 : 0.35) + 's' } as React.CSSProperties}>
                    <span className="text-sm">Set <span className="font-num">{i + 1}</span></span>
                    <span className="font-num text-xl">{kg} kg</span><span className="font-num text-xl">{r} reps</span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 min-h-6 leading-snug font-semibold max-[419px]:text-[.9375rem]">{written ? s.why : 'Log it, and we read every set.'}</p>
          </div>
          {beat >= LAST && !reduced() && <button type="button" className="ob-link absolute top-1.5 right-4 text-sm underline" onClick={() => setBeat(0)}>Play again</button>}
        </div>
      </div>
      <div aria-hidden="true" className="ob-stairs">
        {HEIGHT.map((h, i) => (
          <div key={i} className={'ob-stair ' + (i <= at ? 'ob-stair-on' : '')} style={{ height: h + '%' }}>{i > 0 && <span className="font-num">{DEMO[i - 1].step}</span>}</div>
        ))}
        <div className="ob-climber" style={{ left: at * 25 + '%', bottom: HEIGHT[at] + '%' }}><span key={at} className={at ? 'ob-hop' : ''}><Gainling type="back" form={at === 3 ? 'buff' : 'toned'} size={mite} stripes={0} /></span></div>
      </div>
    </div>
  );
}
