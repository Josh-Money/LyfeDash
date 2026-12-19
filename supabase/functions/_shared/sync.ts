// CONTRACT "sync (cron)". Deps are injectable for tests; the public signatures take only the uid.
import { db, type Db, ok } from './db.ts';
import { hevy, RateLimited, Reauth } from './hevy.ts';
import { allRows, ensureTemplates, expectedEvents, insertXp, loadTemplates, loadWorkouts, openSetupForNewRoutines, saveRoutine, upsertWorkouts, type Hevy } from './store.ts';
import { Busy, undoChange, writeRoutine } from './routine_write.ts';
import { BACKGROUNDS, CATALOG } from './engine/xp.mjs';
import { inferRange, newExercises, rangesInHevy, setupCard } from './engine/ranges.mjs';
import { hevyRangeChanges, rangeGroups } from './range_plan.ts';

export type Deps = {
  d?: Db;
  hevy?: (uid: string) => Hevy;
  now?: () => Date;
  write?: typeof writeRoutine;
  process?: (uid: string, workoutId: string) => Promise<void>;
  stopAt?: number; // cron deadline (ms): paging stops with Deadline once it has passed
};

// The cron's time budget ran out mid-sync. events_since has not moved, so the next run redoes this user's sync.
export class Deadline extends Error {}

const MAX_ATTEMPTS = 5;
// Edge functions are stopped at 150 s wall clock on the free plan. Start no new user, page or retry after this; the
// next run carries on, longest-waiting users first.
const CRON_BUDGET_MS = 100_000;
const CLAIM_MS = 2 * 60_000;

async function ctx(deps: Deps, uid: string) {
  return {
    d: deps.d ?? db(),
    h: deps.hevy?.(uid) ?? hevy(uid),
    now: deps.now ?? (() => new Date()),
    past: () => (deps.now ?? (() => new Date()))().getTime() >= (deps.stopAt ?? Infinity),
  };
}

// shortcut: a backlog that alone takes longer than the budget never finishes (Hevy does not promise oldest-first events, so a
// partial run cannot move events_since). Takes ~1,000+ events since the last sync. Full syncs
// are not bounded (see incrementalSyncRun).
async function pages(h: Hevy, path: string, key: string, query: Record<string, string | number> = {}, past = () => false, onPage?: (n: number) => Promise<void>): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1;; page++) {
    if (page > 1 && past()) throw new Deadline('cron budget used up');
    const r = await h.get(path, { ...query, page, pageSize: 10 });
    out.push(...(r?.[key] ?? []));
    await onPage?.(out.length);
    if (page >= (r?.page_count ?? 1)) return out;
  }
}

const templateIdsOf = (items: any[]) => [...new Set(items.flatMap((x) => (x.exercises ?? []).map((e: any) => e.exercise_template_id)))] as string[];

// The partial unique index rejects a second open prompt of the same kind; that is the dedupe, so ignore it.
async function openPrompt(d: Db, row: Record<string, unknown>): Promise<void> {
  const { error } = await d.from('prompts').insert(row);
  if (error && (error as { code?: string }).code !== '23505') throw new Error(`insert prompt: ${error.message}`);
}

const setUser = async (d: Db, uid: string, patch: Record<string, unknown>) =>
  ok(await d.from('users').update(patch).eq('hevy_user_id', uid), 'update user');

const NO_PROGRESS = { sync_done: null, sync_total: null };

// First connect: every workout + routine page, templates, XP (from users.xp_since on), events_since, range_setup prompts.
async function fullSyncRun(uid: string, deps: Deps = {}): Promise<void> {
  const { d, h, now, past } = await ctx(deps, uid);
  await setUser(d, uid, { sync_started_at: now().toISOString() });
  const u = ok(await d.from('users').select('first_sync_at').eq('hevy_user_id', uid).maybeSingle(), 'read user') as any;
  // Progress for the sign-up screen; the total is best effort, null when the count call fails.
  let total: number | null = null;
  try { const r = await h.get('/v1/workouts/count'); if (Number.isInteger(r?.workout_count)) total = r.workout_count; } catch { /* progress without a total */ }
  await setUser(d, uid, { sync_done: 0, sync_total: total });
  const workouts = await pages(h, '/v1/workouts', 'workouts', {}, past, async (n) => { await setUser(d, uid, { sync_done: n }); });
  const routines = await pages(h, '/v1/routines', 'routines', {}, past);
  await upsertWorkouts(d, uid, workouts);
  for (const r of routines) await saveRoutine(d, uid, r);
  await ensureTemplates(d, h, uid, templateIdsOf([...workouts, ...routines]));
  await insertXp(d, uid, null); // full history replay
  if (!u?.first_sync_at) { // a re-run must not re-open setup cards the user already answered
    const all = await loadWorkouts(d, uid);
    const templates = await loadTemplates(d, uid);
    for (const r of routines) {
      await openPrompt(d, { hevy_user_id: uid, kind: 'range_setup', routine_id: r.id, template_id: null, payload: setupCard(r, all, templates) });
      ok(await d.from('routines').update({ seen_template_ids: templateIdsOf([r]) }).eq('hevy_user_id', uid).eq('id', r.id), 'set seen');
    }
  }
  const t = now().toISOString();
  const newest = workouts.map((w) => w.updated_at).sort().pop() ?? t;
  await setUser(d, uid, { events_since: newest, first_sync_at: u?.first_sync_at ?? t, last_sync_at: t, ...NO_PROGRESS });
}

// Goal and milestone rewards have no workout_id, so after a delete drop the ones the remaining workouts no longer earn.
// Then, if Gains went negative, take back bought items newest first (and unequip them) until the balance is >= 0.
async function revertRewards(d: Db, uid: string) {
  const keep = new Set((await expectedEvents(d, uid, null)).map((e) => e.key));
  const stale = (await allRows(d, 'xp_events', 'key, kind', uid, 'key')).filter((e) => (e.kind === 'goal' || e.kind === 'milestone') && !keep.has(e.key)).map((e) => e.key);
  if (stale.length) ok(await d.from('xp_events').delete().eq('hevy_user_id', uid).in('key', stale), 'delete stale xp');
  const gains = (await allRows(d, 'xp_events', 'key, gains', uid, 'key')).reduce((s, e) => s + (e.gains ?? 0), 0);
  const price = Object.fromEntries([...CATALOG, ...BACKGROUNDS].map((c: any) => [c.id, c.price as number]));
  for (let i = 0; i < 3; i++) {
    const read = ok(await d.from('users').select('cosmetics').eq('hevy_user_id', uid).maybeSingle(), 'read cosmetics')?.cosmetics;
    const owned: string[] = [...(read?.owned ?? [])];
    let balance = gains - owned.reduce((s, id) => s + (price[id] ?? 0), 0);
    const removed = new Set<string>();
    for (let j = owned.length - 1; j >= 0 && balance < 0; j--) {
      if (!price[owned[j]]) continue;
      balance += price[owned[j]];
      removed.add(owned[j]);
    }
    if (!removed.size) return;
    const equipped = Object.fromEntries(Object.entries(read.equipped ?? {}).map(([g, eq]) => [g, Object.fromEntries(Object.entries(eq as Record<string, string>).filter(([, id]) => !removed.has(id)))]));
    const cos = { ...read, owned: owned.filter((id) => !removed.has(id)), equipped };
    // compare-and-set on the cosmetics read, like the shop: a concurrent buy or equip misses the write and we retry
    const won = ok(await d.from('users').update({ cosmetics: cos }).eq('hevy_user_id', uid).eq('cosmetics', JSON.stringify(read)).select('hevy_user_id'), 'write cosmetics') as any[];
    if (won?.length) return;
  }
  throw new Busy('cosmetics busy');
}

// A deleted workout takes back what it caused: routine writes (newest first), open cards, hit/pb XP. Idempotent; Busy/RateLimited propagate so events_since stays put.
async function undoDeleted(d: Db, h: Hevy, uid: string, ids: string[], write: Deps['write'], now: () => Date) {
  const cs = ok(await d.from('changes').select('*').eq('hevy_user_id', uid).in('workout_id', ids).is('undone_at', null).order('created_at', { ascending: false }), 'read changes') as any[];
  for (const c of cs) if (c.diff?.length) await undoChange(d, h, uid, c, 'Undid (workout deleted)', write, now);
  ok(await d.from('prompts').update({ resolved_at: now().toISOString(), resolution: { dismissed: 'workout deleted' } }).eq('hevy_user_id', uid).in('workout_id', ids).is('resolved_at', null), 'resolve prompts');
  const gone = ok(await d.from('xp_events').delete().eq('hevy_user_id', uid).in('workout_id', ids).select('kind'), 'delete xp') as any[];
  // A first-session bonus moves to the Gainling's next qualifying workout; a full pass re-emits it (keys make the rest no-ops).
  if (gone?.some((e) => e.kind === 'first')) await insertXp(d, uid, null);
  await revertRewards(d, uid);
}

// Workout events since events_since, routines, new_exercise prompts. Sets sync_started_at / last_sync_at.
async function incrementalSyncRun(uid: string, deps: Deps = {}): Promise<void> {
  const { d, h, now, past } = await ctx(deps, uid);
  const u = ok(await d.from('users').select('first_sync_at, events_since').eq('hevy_user_id', uid).maybeSingle(), 'read user') as any;
  if (!u) return;
  // The first sync failed or never ran: retry it, without the cron deadline (it restarts from page 1 each time, so a
  // cut one would never finish; one full history is allowed to run on to the platform's limit).
  if (!u.first_sync_at) return fullSyncRun(uid, { ...deps, stopAt: undefined });
  await setUser(d, uid, { sync_started_at: now().toISOString() });

  const events = await pages(h, '/v1/workouts/events', 'events', { since: u.events_since ?? '1970-01-01T00:00:00Z' }, past);
  const updated = events.filter((e) => e.type === 'updated').map((e) => e.workout);
  const deleted = events.filter((e) => e.type === 'deleted').map((e) => e.id);
  if (deleted.length) ok(await d.from('workouts').delete().eq('hevy_user_id', uid).in('id', deleted), 'delete workouts');
  if (deleted.length) await undoDeleted(d, h, uid, deleted, deps.write, now);
  if (deleted.length) ok(await d.from('webhook_events').delete().eq('hevy_user_id', uid).in('workout_id', deleted).is('processed_at', null), 'drop queued deleted');
  const routines = await pages(h, '/v1/routines', 'routines', {}, past);
  await ensureTemplates(d, h, uid, templateIdsOf([...updated, ...routines]));
  if (updated.length) {
    // A routine workout new to us means its webhook never came (or has not yet). Queue it as one, so retryWebhooks
    // writes its targets; if the webhook does arrive, it finds this row and claims it the usual way. Queued before the
    // workout is stored: once stored it counts as known, so a failure in between would never queue it.
    const known = new Set((await allRows(d, 'workouts', 'id', uid)).map((r) => r.id));
    const missed = updated.filter((w) => w.routine_id && !known.has(w.id)).map((w) => ({ workout_id: w.id, hevy_user_id: uid, attempts: 0 }));
    if (missed.length) ok(await d.from('webhook_events').upsert(missed, { onConflict: 'workout_id', ignoreDuplicates: true }), 'queue missed webhooks');
    await upsertWorkouts(d, uid, updated);
  }
  // Every run, even with no new workouts: goal and milestone events are always checked, so a newly added milestone
  // (or a changed threshold) is backfilled for users already past it. Existing keys are no-ops.
  await insertXp(d, uid, updated.map((w) => w.id));
  await openSetupForNewRoutines(d, h, uid, routines); // before the save loop: a stored row means "known"
  for (const r of routines) await saveRoutine(d, uid, r);

  const write = deps.write ?? writeRoutine;
  const stored = ok(await d.from('routines').select('id, enabled, seen_template_ids, ranges').eq('hevy_user_id', uid), 'read routines') as any[];
  const enabled = new Map(stored.filter((r) => r.enabled).map((r) => [r.id, r]));
  const templates = await loadTemplates(d, uid);
  let workouts: any[] | null = null;
  for (const r of routines) {
    const row = enabled.get(r.id);
    if (!row) continue;
    for (const id of newExercises(r, row.seen_template_ids, templates)) {
      workouts ??= await loadWorkouts(d, uid);
      await openPrompt(d, {
        hevy_user_id: uid, kind: 'new_exercise', routine_id: r.id, template_id: id,
        payload: { suggestion: inferRange(id, workouts), title: templates[id]?.title },
      });
    }
    ok(await d.from('routines').update({ seen_template_ids: templateIdsOf([r]) }).eq('hevy_user_id', uid).eq('id', r.id), 'set seen');
    if (hevyRangeChanges(r, row.ranges).length) await replanHevyRanges(d, h, uid, r.id, write);
  }

  const stamps = events.map((e) => e.type === 'updated' ? e.workout.updated_at : e.deleted_at).filter(Boolean).sort();
  await setUser(d, uid, { last_sync_at: now().toISOString(), ...(stamps.length && { events_since: stamps.pop() }) });
}

// A range changed in the Hevy app: re-plan only those exercises, as a Settings save would, and store the new ranges.
// Checked again under the routine claim against a fresh GET. A busy or rate-limited write is skipped: the stored
// ranges are left as they were, so the next sync sees the change again and retries.
async function replanHevyRanges(d: Db, h: Hevy, uid: string, routineId: string, write: typeof writeRoutine) {
  try {
    let merged: Record<string, { start: number; end: number }> | null = null;
    await write(d, h, uid, routineId, async (raw) => {
      const row = ok(await d.from('routines').select('ranges').eq('hevy_user_id', uid).eq('id', routineId).maybeSingle(), 'read ranges') as any;
      const changed = hevyRangeChanges(raw, row?.ranges);
      if (!changed.length) return [];
      const next = { ...(row?.ranges ?? {}), ...rangesInHevy(raw) };
      merged = next;
      return rangeGroups(d, uid, raw, next, changed);
    });
    if (merged) ok(await d.from('routines').update({ ranges: merged }).eq('hevy_user_id', uid).eq('id', routineId), 'save ranges');
  } catch (e) {
    if (!(e instanceof Busy || e instanceof RateLimited)) throw e;
  }
}

// A failed sync clears sync_started_at, so State.sync.running goes false at once instead of after 10 min. A sync cut
// by the cron deadline keeps it: the cron orders users by it, so the cut user goes to the back instead of starving the rest.
async function clearingStart(run: () => Promise<void>, uid: string, deps: Deps): Promise<void> {
  try {
    await run();
  } catch (e) {
    if (e instanceof Deadline) throw e;
    try { const { d } = await ctx(deps, uid); await setUser(d, uid, { sync_started_at: null, ...NO_PROGRESS }); } catch { /* the user may be gone (Reauth) */ }
    throw e;
  }
}
export const fullSync = (uid: string, deps: Deps = {}) => clearingStart(() => fullSyncRun(uid, deps), uid, deps);
export const incrementalSync = (uid: string, deps: Deps = {}) => clearingStart(() => incrementalSyncRun(uid, deps), uid, deps);

const backoffMin = (attempts: number) => Math.min(5 * 2 ** attempts, 240);

async function retryPending(d: Db, uid: string, now: () => Date, process: NonNullable<Deps['process']>, stopAt = Infinity) {
  const due = ok(await d.from('pending_writes').select('id, workout_id, attempts').eq('hevy_user_id', uid).lte('next_try_at', now().toISOString()), 'read pending') as any[];
  for (const p of due) {
    if (now().getTime() >= stopAt) return; // the rest stay due for the next run
    try {
      await process(uid, p.workout_id);
      ok(await d.from('pending_writes').delete().eq('id', p.id), 'delete pending');
    } catch (e) {
      if (e instanceof Reauth) throw e; // user signed out or erased: their rows are gone
      console.error('pending write failed', uid, (e as Error)?.message);
      const next = new Date(now().getTime() + backoffMin(p.attempts) * 60_000).toISOString();
      await d.from('pending_writes').update({ attempts: p.attempts + 1, next_try_at: next }).eq('id', p.id);
    }
  }
}

async function retryWebhooks(d: Db, uid: string, now: () => Date, process: NonNullable<Deps['process']>, stopAt = Infinity) {
  const rows = ok(await d.from('webhook_events').select('workout_id, attempts, claimed_until').eq('hevy_user_id', uid).is('processed_at', null).lt('attempts', MAX_ATTEMPTS), 'read webhook_events') as any[];
  for (const w of rows) {
    if (now().getTime() >= stopAt) return;
    if (w.claimed_until && new Date(w.claimed_until) > now()) continue;
    // compare-and-set on claimed_until so a concurrent webhook retry cannot claim the same row
    const q = d.from('webhook_events').update({ claimed_until: new Date(now().getTime() + CLAIM_MS).toISOString(), attempts: w.attempts + 1 }).eq('workout_id', w.workout_id).is('processed_at', null);
    const won = ok(await (w.claimed_until ? q.eq('claimed_until', w.claimed_until) : q.is('claimed_until', null)).select(), 'claim webhook_event') as any[];
    if (!won.length) continue;
    try {
      await process(uid, w.workout_id);
      await d.from('webhook_events').update({ processed_at: now().toISOString(), error: null }).eq('workout_id', w.workout_id);
    } catch (e) {
      if (e instanceof Reauth) throw e; // user signed out or erased
      await d.from('webhook_events').update({ error: String((e as Error)?.message ?? e).slice(0, 500), claimed_until: null }).eq('workout_id', w.workout_id);
    }
  }
}

// Cron body: for each user (least recently started first, until the time budget runs out), incrementalSync, retry due pending_writes, re-run unprocessed webhook_events. Never throws.
export async function runCron(deps: Deps = {}): Promise<void> {
  try {
    const d = deps.d ?? db();
    const now = deps.now ?? (() => new Date());
    const process = deps.process ?? (await import('./pipeline.ts')).processWorkout;
    // Least recently started first: every sync sets sync_started_at, and only a failed one clears it.
    const users = ok(await d.from('users').select('hevy_user_id').order('sync_started_at', { ascending: true, nullsFirst: true }), 'list users') as any[];
    const stopAt = now().getTime() + CRON_BUDGET_MS;
    for (const { hevy_user_id: uid } of users) {
      if (now().getTime() >= stopAt) break;
      try {
        await incrementalSync(uid, { ...deps, d, stopAt });
        await retryPending(d, uid, now, process, stopAt);
        await retryWebhooks(d, uid, now, process, stopAt);
      } catch (e) {
        if (e instanceof Deadline) break; // budget used up; this user goes to the back of the next run
        if (!(e instanceof Reauth)) console.error('cron failed for a user', (e as Error)?.message); // Reauth: signed out, skip quietly
      }
    }
  } catch (e) {
    console.error('cron failed', (e as Error)?.message);
  }
}
