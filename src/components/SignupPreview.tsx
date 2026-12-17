// shortcut: temporary. Runs the real sign-up flow (#/preview) on a copy of the signed-in user's State; nothing is written.
// Remove this file, the 'preview' route, setPreview in data.ts and the Settings link once the flow is signed off.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ctx } from '@/cards/ctx';
import { Onboarding, resetFlow } from '@/components/Onboarding';
import { setPreview } from '@/lib/data';
import type { Prompt, State } from '@/lib/types';

const TICK_MS = 400, READ_MS = 12000;

// A new user's view of this account: flow open, history being read, a setup card for every routine.
function fresh(st: State): State {
  const prompts: Prompt[] = st.routines.map((r) => ({
    id: 'preview-' + r.id, kind: 'range_setup', routine_id: r.id, template_id: null, created_at: new Date().toISOString(),
    payload: {
      title: r.title, routineId: r.id,
      rows: (r.data?.exercises ?? []).map((e, i) => {
        const rr = e.sets?.find((x) => x.rep_range)?.rep_range;
        return { exerciseIndex: e.index ?? i, templateId: e.exercise_template_id, title: e.title, start: rr?.start ?? 8, end: rr?.end ?? 12, basis: 'history' };
      }),
    },
  }));
  return {
    ...st, prompts,
    onboarding: { done: false, step: 'grow', suggestedGoal: st.onboarding?.suggestedGoal ?? 3 },
    sync: { ...st.sync, firstSyncAt: null, running: true, progress: { done: 0, total: st.workouts.length } },
  };
}

export function SignupPreview({ ctx }: { ctx: Ctx }) {
  const [s, setS] = useState(() => fresh(ctx.state));
  const cur = useRef(s);
  const put = (x: State) => { cur.current = x; setS(x); return x; };
  useEffect(() => {
    resetFlow();
    const t0 = Date.now(), total = cur.current.workouts.length;
    const iv = setInterval(() => {
      const x = cur.current;
      if (x.sync.firstSyncAt) return clearInterval(iv);
      const done = Date.now() - t0 >= READ_MS;
      put({ ...x, sync: done
        ? { ...x.sync, firstSyncAt: ctx.state.sync.firstSyncAt ?? new Date().toISOString(), running: false, progress: null }
        : { ...x.sync, progress: { done: Math.round((Date.now() - t0) / READ_MS * total), total } } });
    }, TICK_MS);
    // Answer the flow's writes on the local copy; anything else goes to the server as usual.
    setPreview((method, path, body: any) => {
      const x = cur.current;
      if (method === 'POST' && path === '/api/onboarding') {
        if (body?.done) { setTimeout(() => { location.hash = '#/settings'; }); return put({ ...x, onboarding: { ...x.onboarding!, done: true } }); }
        return put({ ...x, onboarding: { ...x.onboarding!, step: body.step } });
      }
      if (method === 'PUT' && path === '/api/goal') return put({ ...x, gainlings: { ...x.gainlings, goal: body.goal } });
      if (method === 'POST' && (/^\/api\/routines\/.+\/setup$/.test(path) || path === '/api/sync')) return x;
      return null;
    });
    return () => { clearInterval(iv); setPreview(null); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pctx = useMemo<Ctx>(() => ({
    ...ctx, state: s,
    act: async (p) => { try { const st = await p; return { ok: true, state: st ?? cur.current }; } catch (e: any) { return { ok: false, error: e }; } },
  }), [ctx, s]);
  return <Onboarding ctx={pctx} preview />;
}
