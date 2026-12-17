import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as data from './data';
import { build, modelTemplates } from './model';
import type { ActError, Model, State, Status } from './types';

export type Phase = 'none' | 'running' | 'done'; // first-connect replay: none -> running -> done
export type ActResult = { ok: true; state: State } | { ok: false; error: ActError };

const FLASH_MS = 6000;
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Boots the data layer once and exposes its State. `act(promise)` awaits a data action (e.g. act(buy('cape'))). */
export function useLyfe() {
  const [state, setState] = useState<State | null>(null);
  const [status, setStatus] = useState<Status>({ state: 'loading' });
  const [flash, setFlash] = useState('');
  const [phase, setPhase] = useState<Phase>('none');
  const started = useRef(false), flashTimer = useRef(0), replayKey = useRef('');

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    data.start({ onState: (st, s) => { setState(st); if (s) setStatus(s); }, onStatus: setStatus });
  }, []);

  // Replay gate: Gainlings level up on screen first; setup prompts in Next wait until phase is 'done'.
  useEffect(() => {
    if (phase !== 'none' || !state?.sync?.firstSyncAt) return;
    const key = 'ld.replayed.' + (data.data.demo ? 'demo' : state.user?.id);
    if (localStorage.getItem(key) && !/[?&]replay\b/.test(location.search)) { setPhase('done'); return; }
    replayKey.current = key;
    if (reduced()) { localStorage.setItem(key, '1'); setPhase('done'); } else setPhase('running');
  }, [state, phase]);

  /** The replay component calls this when it ends. */
  const finishReplay = useCallback(() => {
    if (replayKey.current) localStorage.setItem(replayKey.current, '1');
    setPhase('done');
  }, []);

  const showFlash = useCallback((msg: string) => {
    setFlash(msg);
    clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(''), FLASH_MS);
  }, []);

  /** Resolves { ok, state } or { ok, error }. Errors flash in the header unless `quiet` (or a 401). */
  const act = useCallback(async (promise: Promise<State | null>, opts?: { quiet?: boolean }): Promise<ActResult> => {
    try {
      const st = await promise;
      if (st && typeof st === 'object' && st.user) setState(st);
      return { ok: true, state: st as State };
    } catch (e) {
      const error = e as ActError;
      if (!opts?.quiet && error?.status !== 401) showFlash(error?.message || 'Something went wrong');
      return { ok: false, error };
    }
  }, [showFlash]);

  const model = useMemo<Model | null>(() => {
    if (!state) return null;
    try { return build(state.workouts || [], modelTemplates(state.templates), { now: new Date() }); } catch (e) { console.error('model', e); return null; }
  }, [state]);

  return {
    state, status, model, flash, phase, showSetup: phase === 'done', finishReplay, act,
    demo: data.data.demo, connectUrl: data.data.connectUrl, signedOut: status.state === 'signed_out',
  };
}
