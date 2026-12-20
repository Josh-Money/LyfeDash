import { db as realDb, type Db, ok } from '../_shared/db.ts';
import { forgetUser } from '../_shared/forget.ts';
import { hevy as realHevy, RateLimited, Reauth } from '../_shared/hevy.ts';
import { json, preflight } from '../_shared/http.ts';
import { Busy, redoChange, type Group, undoChange, writeRoutine as realWrite } from '../_shared/routine_write.ts';
import { deleteSession, requireSession } from '../_shared/session.ts';
import { incrementalSync as realSync } from '../_shared/sync.ts';
import type { Hevy } from '../_shared/store.ts';
import { addWeeks, BACKGROUNDS, CATALOG, GAINLINGS, summarize, weekKey } from '../_shared/engine/xp.mjs';
import { rangesInHevy, withRanges } from '../_shared/engine/ranges.mjs';
import { changesFromTargets } from '../_shared/engine/routine.mjs';
import { deloadSummary } from '../_shared/engine/overload.mjs';
import { hevyRangeChanges, rangeGroups } from '../_shared/range_plan.ts';
import { allRows, loadWorkouts } from '../_shared/store.ts';
import { blockToRow, type Block, compoundsView, isCandidate, handBackRoutine, routinesWith, rowToBlock, warmupsOf, workingOf, writeWeek, writtenIn } from '../_shared/compounds_write.ts';
import { LIFTS, pickHeavy, startMax } from '../_shared/engine/compounds.mjs';

export type Deps = {
  db: Db;
  hevy: (uid: string) => Hevy;
  writeRoutine: typeof realWrite;
  incrementalSync: (uid: string) => Promise<void>;
  now: () => Date;
};

class HttpError extends Error {
  constructor(public status: number, public body: Record<string, unknown>) { super(String(body.error)); }
}
const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => new HttpError(status, { error, ...extra });

const int = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const validRange = (r: any) => r && int(r.start) && int(r.end) && r.start > 0 && r.start <= r.end;
const STEPS = ['grow', 'goal', 'routines'];
const validTz = (tz: unknown) => {
  try { new Intl.DateTimeFormat('en', { timeZone: tz as string }); return typeof tz === 'string' && tz !== ''; } catch { return false; }
};

export function makeHandler(deps: Deps) {
  const { db: d, now } = deps;

  // `cosmetics` lays a not-yet-saved wardrobe over the stored one (a purchase checks its balance on it).
  async function buildState(uid: string, cosmetics?: unknown) {
    const mine = (t: string, cols = '*') => d.from(t).select(cols).eq('hevy_user_id', uid);
    const all = async (t: string, cols: string, pk: string, by: string, asc: boolean) =>
      (await allRows(d, t, cols, uid, pk)).sort((a, b) => (a[by] < b[by] ? -1 : a[by] > b[by] ? 1 : 0) * (asc ? 1 : -1));
    const [u, ev, wk, tp, rt, es, ch, pr, cp]: any[] = await Promise.all([
      mine('users').maybeSingle().then(ok),
      all('xp_events', '*', 'key', 'at', true),
      all('workouts', 'id, routine_id, start_time, data', 'id', 'start_time', false),
      all('templates', 'id, data', 'id', 'id', true),
      all('routines', 'id, data, enabled, ranges', 'id', 'id', true),
      all('exercise_settings', '*', 'template_id', 'template_id', true),
      mine('changes').order('created_at', { ascending: false }).limit(30).then(ok),
      mine('prompts').is('resolved_at', null).order('created_at', { ascending: true }).then(ok),
      all('compounds', '*', 'lift', 'lift', true),
    ]);
    if (!u) throw new Error('user missing');
    const t = now();
    const events = ev.map((e: any) => ({ key: e.key, kind: e.kind, gainlingId: e.gainling_id, xp: Number(e.xp), gains: e.gains, at: e.at, workoutId: e.workout_id }));
    const workouts = wk.map((w: any) => w.data);
    const templates = Object.fromEntries(tp.map((x: any) => [x.id, x.data]));
    const running = !!u.sync_started_at && (!u.last_sync_at || u.sync_started_at > u.last_sync_at) &&
      +t - +new Date(u.sync_started_at) < 10 * 60 * 1000;
    // Average sessions a week over the last 8 full weeks, rounded, clamped 2-7; 3 with no workouts at all.
    const recent = new Set(Array.from({ length: 8 }, (_, i) => addWeeks(weekKey(t, u.tz), -(i + 1))));
    const perWeek = workouts.filter((w: any) => recent.has(weekKey(w.start_time, u.tz))).length / 8;
    const suggestedGoal = workouts.length ? Math.min(7, Math.max(2, Math.round(perWeek))) : 3;
    return {
      user: { id: u.hevy_user_id, username: u.username, profile_pic: u.profile_pic, tz: u.tz },
      sync: {
        firstSyncAt: u.first_sync_at, lastSyncAt: u.last_sync_at, running,
        progress: running && !u.first_sync_at ? { done: u.sync_done ?? 0, total: u.sync_total ?? null } : null,
      },
      onboarding: { done: !!u.onboarded_at, step: u.onboarding_step, suggestedGoal },
      gainlings: summarize({ events, workouts, templates, goalHistory: u.goal_history, cosmetics: cosmetics ?? u.cosmetics, tz: u.tz, now: t, xpSince: u.xp_since }),
      xpEvents: events.map(({ key, kind, gainlingId, xp, gains, at, workoutId }: any) => ({ key, kind, gainlingId, xp, gains, at, workoutId })),
      workouts,
      templates,
      routines: rt.map((r: any) => ({
        id: r.id, title: r.data?.title, enabled: r.enabled, data: r.data && withRanges(r.data, r.ranges ?? {}),
        lastPerformed: wk.find((w: any) => w.routine_id === r.id)?.start_time ?? null, // wk is newest first
      })),
      exerciseSettings: Object.fromEntries(es.map((s: any) => [s.template_id, { jump_kg: s.jump_kg, stall_reset_at: s.stall_reset_at }])),
      changes: ch,
      prompts: pr,
      ...compoundsView(cp, rt, templates, workouts, t),
    };
  }

  const tplOf = async (uid: string, id: string) =>
    ok(await d.from('templates').select('data').eq('hevy_user_id', uid).eq('id', id).maybeSingle())?.data;
  const update = async (table: string, patch: object, match: Record<string, unknown>) => {
    let q: any = d.from(table).update(patch);
    for (const [k, v] of Object.entries(match)) q = v === null ? q.is(k, null) : q.eq(k, v); // eq(k, null) matches no row in Postgres
    ok(await q);
  };
  const setUser = (uid: string, patch: object) => update('users', patch, { hevy_user_id: uid });
  const stallReset = async (uid: string, templateId: string) =>
    ok(await d.from('exercise_settings').upsert({ hevy_user_id: uid, template_id: templateId, stall_reset_at: now().toISOString() }, { onConflict: 'hevy_user_id,template_id' }));

  async function setup(uid: string, routineId: string, body: any) {
    const row = ok(await d.from('routines').select('id, enabled, ranges').eq('hevy_user_id', uid).eq('id', routineId).maybeSingle());
    if (!row) throw bad('not_found', 404);
    if (typeof body.enabled !== 'boolean') throw bad('bad_enabled');
    const ranges = body.ranges ?? {};
    for (const [i, r] of Object.entries(ranges)) if (!/^\d+$/.test(i) || !validRange(r)) throw bad('bad_range');
    if (body.enabled) {
      let merged: Record<string, { start: number; end: number }> = {};
      const res = await deps.writeRoutine(d, deps.hevy(uid), uid, routineId, (raw) => {
        const byTemplate: Record<string, { start: number; end: number }> = {};
        for (const [i, r] of Object.entries(ranges)) {
          const ex = raw.exercises?.[+i];
          if (!ex) continue;
          const prev = byTemplate[ex.exercise_template_id], cur = r as { start: number; end: number };
          // Ranges are stored per template, so rows for the same exercise must agree.
          if (prev && (prev.start !== cur.start || prev.end !== cur.end)) throw bad('conflicting_ranges');
          byTemplate[ex.exercise_template_id] = cur;
        }
        const stored: Record<string, { start: number; end: number }> = row.ranges ?? {};
        merged = { ...stored, ...rangesInHevy(raw), ...byTemplate };
        // Already on (Settings): re-plan only the exercises whose range changed, so a save leaves the others'
        // targets (a weight jump, a deload) alone. Turning it on plans every exercise. Compare against the stored
        // ranges, not Hevy's: a Hevy edit that sync has not re-planned yet (it was busy) still counts as a change.
        const changed = [...new Set([
          ...Object.keys(byTemplate).filter((t) => stored[t]?.start !== byTemplate[t].start || stored[t]?.end !== byTemplate[t].end),
          ...hevyRangeChanges(raw, stored),
        ])];
        return rangeGroups(d, uid, raw, merged, row.enabled ? changed : undefined);
      });
      // Mark today's exercises as seen, so sync's new_exercise check starts from the routine as enabled.
      const seen = [...new Set((res?.routine?.exercises ?? []).map((e: any) => e.exercise_template_id).filter(Boolean))];
      await update('routines', { enabled: true, ranges: merged, seen_template_ids: seen }, { hevy_user_id: uid, id: routineId });
    }
    // Turning a routine off (the sign-up flow's change of mind) stops future writes; targets already written stay, with their undo.
    else await update('routines', { enabled: false }, { hevy_user_id: uid, id: routineId });
    await update('prompts', { resolved_at: now().toISOString(), resolution: { enabled: body.enabled, ranges } },
      { hevy_user_id: uid, kind: 'range_setup', routine_id: routineId, resolved_at: null });
  }

  async function answer(uid: string, id: string, body: any) {
    const p = ok(await d.from('prompts').select('*').eq('hevy_user_id', uid).eq('id', id).is('resolved_at', null).maybeSingle());
    if (!p) throw bad('not_found', 404);
    if (p.kind === 'range_setup') throw bad('use_setup');
    const choice = body.choice, pay = p.payload ?? {};
    if (!(p.kind === 'stall' ? ['deload', 'hold', 'range'] : ['range']).includes(choice)) throw bad('bad_choice');
    if (choice === 'deload' && !pay.deload?.length) throw bad('no_deload');
    const range = body.range ?? pay.range ?? pay.suggestion; // fall back to the prompt's own suggestion
    if (choice === 'range' && !validRange(range)) throw bad('bad_range');
    const tid = p.template_id as string;
    const tpl = (await tplOf(uid, tid)) ?? { title: pay.title };
    await deps.writeRoutine(d, deps.hevy(uid), uid, p.routine_id, async (routine): Promise<Group[]> => {
      const idx = (routine.exercises ?? []).findIndex((e: any) => e.exercise_template_id === tid);
      const ex = routine.exercises?.[idx];
      if (choice === 'hold') return [{ kind: 'hold', summary: `${tpl.title} held at current targets`, changes: [] }];
      if (!ex) return [];
      if (choice === 'deload') {
        return [{ kind: 'deload', summary: deloadSummary(ex, tpl, pay.deload), changes: changesFromTargets(routine, idx, tid, pay.deload) }];
      }
      const stored = ok(await d.from('routines').select('ranges').eq('hevy_user_id', uid).eq('id', p.routine_id).maybeSingle())?.ranges ?? {};
      const merged = { ...stored, ...rangesInHevy(routine), [tid]: range };
      await update('routines', { ranges: merged }, { hevy_user_id: uid, id: p.routine_id });
      return rangeGroups(d, uid, routine, merged, [tid], p.kind !== 'stall');
    });
    if (p.kind === 'stall') await stallReset(uid, tid);
    await update('prompts', { resolved_at: now().toISOString(), resolution: { choice, range: choice === 'range' ? range : null } }, { id });
  }

  async function undo(uid: string, id: string) {
    const c = ok(await d.from('changes').select('*').eq('hevy_user_id', uid).eq('id', id).maybeSingle());
    if (!c) throw bad('not_found', 404);
    if (c.kind === 'undo' || c.kind === 'compound' || !c.diff?.length) throw bad('not_undoable');
    if (c.undone_at) throw bad('already_undone', 409, { conflicts: [] });
    const r = await undoChange(d, deps.hevy(uid), uid, c, 'Undid', deps.writeRoutine, now);
    if (!r.applied.length) throw bad('conflict', 409, { conflicts: r.conflicts });
  }

  async function redo(uid: string, id: string) {
    const c = ok(await d.from('changes').select('*').eq('hevy_user_id', uid).eq('id', id).maybeSingle());
    if (!c) throw bad('not_found', 404);
    if (c.kind === 'undo' || c.kind === 'compound' || !c.diff?.length) throw bad('not_undoable');
    if (!c.undone_at) throw bad('not_undone', 409, { conflicts: [] });
    const r = await redoChange(d, deps.hevy(uid), uid, c, deps.writeRoutine);
    if (!r.applied.length) throw bad('conflict', 409, { conflicts: r.conflicts });
  }

  async function setGoal(uid: string, body: any) {
    if (!int(body.goal) || body.goal < 2 || body.goal > 7) throw bad('bad_goal');
    const u = ok(await d.from('users').select('tz, goal_history, onboarded_at').eq('hevy_user_id', uid).maybeSingle())!;
    if (body.immediate && u.onboarded_at) throw bad('not_onboarding'); // only the sign-up flow may start a goal this week
    const week = weekKey(now(), u.tz);
    const fromWeek = body.immediate ? week : addWeeks(week, 1);
    const hist = (u.goal_history ?? []).filter((e: any) => e.fromWeek !== fromWeek);
    await setUser(uid, { goal_history: [...hist, { goal: body.goal, fromWeek }] });
  }

  // While the flow is open the step may move either way (Back on the goal and routines steps); once finished it changes nothing.
  async function onboarding(uid: string, body: any) {
    if (body.done === true) return update('users', { onboarded_at: now().toISOString() }, { hevy_user_id: uid, onboarded_at: null });
    if (!STEPS.includes(body.step)) throw bad('bad_step');
    await update('users', { onboarding_step: body.step }, { hevy_user_id: uid, onboarded_at: null });
  }

  // Compare-and-set on the cosmetics read: a concurrent buy or equip makes the write miss, and we retry on the new value.
  // Returns the State after a purchase (built once, with the new wardrobe); equip returns nothing.
  async function shop(uid: string, kind: 'buy' | 'equip', body: any): Promise<unknown> {
    for (let i = 0; i < 3; i++) {
      const read = ok(await d.from('users').select('cosmetics').eq('hevy_user_id', uid).maybeSingle())!.cosmetics;
      const cos = { owned: [] as string[], equipped: {} as Record<string, Record<string, string>>, ...read };
      const item = [...CATALOG, ...BACKGROUNDS].find((c: any) => c.id === body.id);
      let state: any;
      if (kind === 'buy') {
        if (!item) throw bad('bad_item');
        if (cos.owned.includes(item.id) || !item.price) throw bad('owned', 409);
        cos.owned = [...cos.owned, item.id];
        state = await buildState(uid, cos); // spent counts owned items, so a negative balance means too expensive
        if (state.gainlings.gains.balance < 0) throw bad('too_expensive', 409);
      } else {
        const slots = new Set([...CATALOG, ...BACKGROUNDS].map((c: any) => c.slot));
        if (!GAINLINGS.some((g: any) => g.id === body.gainlingId) || !slots.has(body.slot)) throw bad('bad_target');
        if (body.id !== null) {
          if (!item || item.slot !== body.slot) throw bad('bad_item');
          if (item.price && !cos.owned.includes(item.id)) throw bad('not_owned', 409);
        }
        const eq = { ...cos.equipped[body.gainlingId] };
        if (body.id === null) delete eq[body.slot]; else eq[body.slot] = body.id;
        cos.equipped = { ...cos.equipped, [body.gainlingId]: eq };
      }
      const won = ok(await d.from('users').update({ cosmetics: cos }).eq('hevy_user_id', uid).eq('cosmetics', JSON.stringify(read)).select('hevy_user_id'));
      if (won?.length) return state;
    }
    throw new Busy('cosmetics busy');
  }

  // Sets a lift's block up, or changes it. First setup writes week 1; a new focus / heavy day rewrites the current week;
  // goal-only changes touch nothing in Hevy.
  async function compound(uid: string, lift: string, body: any) {
    if (!LIFTS.includes(lift)) throw bad('bad_lift');
    if (!['very', 'slightly', 'inline'].includes(body.focus)) throw bad('bad_focus');
    const goalKg = body.goalKg ?? null, goalDate = body.goalDate ?? null;
    if (goalKg !== null && !(typeof goalKg === 'number' && isFinite(goalKg) && goalKg > 0)) throw bad('bad_goal');
    if (goalDate !== null && !(typeof goalDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(goalDate) && Date.parse(goalDate) > +now())) throw bad('bad_date');
    const routines = (await allRows(d, 'routines', 'id, data, enabled', uid)) as { id: string; data: any; enabled: boolean }[];
    const tpl = typeof body.templateId === 'string' ? await tplOf(uid, body.templateId) : null;
    const containing = isCandidate(tpl, lift) ? routinesWith(routines, body.templateId) : [];
    if (!containing.length) throw bad('bad_template');
    if (body.heavyRoutineId != null && !containing.includes(body.heavyRoutineId)) throw bad('bad_heavy');
    const curRow = ok(await d.from('compounds').select('*').eq('hevy_user_id', uid).eq('lift', lift).maybeSingle());
    const cur: Block | null = curRow?.enabled ? rowToBlock(curRow) : null;
    if (cur && cur.templateId !== body.templateId) throw bad('turn_off_first', 409);
    const workouts = await loadWorkouts(d, uid);
    const title = tpl.title;
    const pick = pickHeavy(workouts, body.templateId, now());
    const heavy: string = body.heavyRoutineId ?? (cur && containing.includes(cur.heavyRoutineId) ? cur.heavyRoutineId : containing.includes(pick) ? pick : containing[0]);
    if (!routines.find((r) => r.id === heavy)?.enabled) throw bad('routine_off');
    let b: Block;
    if (cur) b = { ...cur, focus: body.focus, heavyRoutineId: heavy, goalKg, goalDate };
    else {
      const max = startMax(workouts, body.templateId, heavy, now());
      if (max === null) throw bad('no_history');
      b = { lift, templateId: body.templateId, focus: body.focus, heavyRoutineId: heavy, max, maxStart: max, week: 1, misses: 0, goalKg, goalDate, layout: { max, routines: {} }, enabled: true };
    }
    const after = writtenIn(b, containing);
    // Routines still holding block sets (saved in the layout) that the block no longer writes: hand them back.
    const dropped = Object.keys(b.layout.routines ?? {}).filter((id) => !after.includes(id));
    // Layout comes from the stored routines (before any write), so a failed write can be retried without saving block sets as the layout.
    // Each routine added remembers the max it was saved at, so handing it back scales it once (not from the block's start max).
    const lay = { ...b.layout, routines: { ...b.layout.routines }, maxes: { ...b.layout.maxes }, warmups: { ...b.layout.warmups } };
    for (const id of after) {
      const data = routines.find((r) => r.id === id)?.data;
      if (!lay.routines![id]) { lay.routines![id] = workingOf(data, b.templateId); lay.maxes![id] = b.max; }
      // Blocks from before warm-ups were written have no snapshot: take the user's own now, before the first rewrite.
      if (!lay.warmups![id]) lay.warmups![id] = warmupsOf(data, b.templateId);
    }
    const saved = { ...b, layout: lay };
    ok(await d.from('compounds').upsert({ ...blockToRow(uid, saved, now()), ...(cur ? {} : { started_at: now().toISOString() }) }, { onConflict: 'hevy_user_id,lift' }));
    // Always run the writes: a retry after a failure picks up where it stopped, and a no-op change makes no PUT.
    for (const id of dropped) {
      await handBackRoutine(d, deps.hevy(uid), uid, deps.writeRoutine, saved, title, id);
      delete lay.routines![id];
      delete lay.maxes![id];
      delete lay.warmups![id];
      ok(await d.from('compounds').update({ layout: lay, updated_at: now().toISOString() }).eq('hevy_user_id', uid).eq('lift', lift));
    }
    for (const id of after) await writeWeek(d, deps.hevy(uid), uid, deps.writeRoutine, saved, title, id, id === heavy ? 'heavy' : 'light');
  }

  async function compoundOff(uid: string, lift: string) {
    const row = ok(await d.from('compounds').select('*').eq('hevy_user_id', uid).eq('lift', lift).maybeSingle());
    if (!row?.enabled) throw bad('not_found', 404);
    const b = rowToBlock(row), title = (await tplOf(uid, b.templateId))?.title ?? lift;
    for (const id of Object.keys(b.layout.routines ?? {})) await handBackRoutine(d, deps.hevy(uid), uid, deps.writeRoutine, b, title, id);
    ok(await d.from('compounds').update({ enabled: false, updated_at: now().toISOString() }).eq('hevy_user_id', uid).eq('lift', lift));
  }

  async function route(req: Request, uid: string): Promise<Response> {
    const segs = new URL(req.url).pathname.split('/').filter(Boolean);
    const [a, b, c] = segs.slice(segs.indexOf('api') + 1);
    const m = req.method;
    const body = m === 'GET' ? {} : await req.json().catch(() => ({}));
    const done = async () => json(200, await buildState(uid)); // writes answer with the new State
    if (m === 'GET' && a === 'state') return done();
    if (m === 'POST' && a === 'routines' && b && c === 'setup') await setup(uid, b, body);
    else if (m === 'POST' && a === 'prompts' && b) await answer(uid, b, body);
    else if (m === 'POST' && a === 'changes' && b && c === 'undo') await undo(uid, b);
    else if (m === 'POST' && a === 'changes' && b && c === 'redo') await redo(uid, b);
    else if (m === 'POST' && a === 'exercises' && b) {
      if (body.jump_kg !== null && !(typeof body.jump_kg === 'number' && body.jump_kg >= 0 && isFinite(body.jump_kg))) throw bad('bad_jump'); // 0 = no weight progression
      ok(await d.from('exercise_settings').upsert({ hevy_user_id: uid, template_id: b, jump_kg: body.jump_kg }, { onConflict: 'hevy_user_id,template_id' }));
    } else if (m === 'PUT' && a === 'goal') await setGoal(uid, body);
    else if (m === 'POST' && a === 'onboarding') await onboarding(uid, body);
    else if (m === 'POST' && a === 'shop' && (b === 'buy' || b === 'equip')) {
      const st = await shop(uid, b, body);
      if (st) return json(200, st);
    }
    else if (m === 'PUT' && a === 'profile') {
      if (!validTz(body.tz)) throw bad('bad_tz');
      await setUser(uid, { tz: body.tz });
    } else if (m === 'PUT' && a === 'compounds' && b) await compound(uid, b, body);
    else if (m === 'DELETE' && a === 'compounds' && b) await compoundOff(uid, b);
    else if (m === 'POST' && a === 'sync') {
      if (!ok(await d.rpc('take_rate', { p_key: 'sync:' + uid, p_max: 1, p_window_s: 60 }))) throw bad('too_soon', 429);
      await deps.incrementalSync(uid);
    } else if (m === 'POST' && a === 'logout') {
      await deleteSession(d, req);
      return json(200, { ok: true });
    } else if (m === 'DELETE' && a === 'account' && !b) {
      await forgetUser(d, uid); // sessions cascade too, so the same token now gets 401
      return json(200, { ok: true, hevyDisconnect: 'Disconnect Muscle Mites in Hevy: Profile settings > Apps and AI plugins' });
    } else throw bad('not_found', 404);
    return done();
  }

  return async (req: Request): Promise<Response> => {
    const pre = preflight(req);
    if (pre) return pre;
    try {
      const uid = await requireSession(d, req, now());
      if (!uid) return json(401, { error: 'signed_out' });
      return await route(req, uid);
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, e.body);
      if (e instanceof Busy) return json(503, { error: 'busy' });
      if (e instanceof RateLimited) return json(503, { error: 'rate_limited' });
      if (e instanceof Reauth) return json(401, { error: 'signed_out' });
      console.error('api error', e instanceof Error ? e.message : e);
      return json(500, { error: 'server' });
    }
  };
}

if (import.meta.main) {
  Deno.serve(makeHandler({ db: realDb(), hevy: (uid) => realHevy(uid), writeRoutine: realWrite, incrementalSync: realSync, now: () => new Date() }));
}
