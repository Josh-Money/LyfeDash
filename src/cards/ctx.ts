import type { ActResult, Phase } from '@/lib/useLyfe';
import type { Model, State } from '@/lib/types';

/** What every card gets: the State, the model built from it, and `act` (awaits a data action and refreshes State). */
export interface Ctx {
  state: State; model: Model; phase: Phase; showSetup: boolean; finishReplay: () => void;
  act: (p: Promise<State | null>, opts?: { quiet?: boolean }) => Promise<ActResult>;
}
export const errText = (r: ActResult) => (!r.ok && r.error?.message) || 'Something went wrong';
