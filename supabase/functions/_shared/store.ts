// Shared by pipeline.ts and sync.ts: every read/write of the per-user Hevy mirror tables.
import { type Db, ok } from './db.ts';
import { RateLimited, Reauth, type hevy } from './hevy.ts';
import { eventsFor } from './engine/xp.mjs';
import { setupCard } from './engine/ranges.mjs';

export type Hevy = ReturnType<typeof hevy>;

const PAGE = 1000; // PostgREST returns at most 1000 rows per request
const CHUNK = 200;

// Every row of a per-user table, paged past the 1000-row cap; `pk` gives a stable order across pages.
export async function allRows(d: Db, table: string, cols: string, uid: string, pk = 'id'): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0;; from += PAGE) {
    const rows = ok(await d.from(table).select(cols).eq('hevy_user_id', uid).order(pk).range(from, from + PAGE - 1), `load ${table}`) as any[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

async function chunked(rows: any[], size: number, f: (part: any[]) => Promise<void>): Promise<void> {
  for (let i = 0; i < rows.length; i += size) await f(rows.slice(i, i + size));
}

// Upsert raw Hevy workouts into `workouts` (id, routine_id, start_time, updated_at, data).
export async function upsertWorkouts(d: Db, uid: string, workouts: any[]): Promise<void> {
  const rows = workouts.map((w) => ({ hevy_user_id: uid, id: w.id, routine_id: w.routine_id ?? null, start_time: w.start_time, updated_at: w.updated_at, data: w }));
  await chunked(rows, 50, async (part) => {
    ok(await d.from('workouts').upsert(part, { onConflict: 'hevy_user_id,id' }), 'upsert workouts');
  });
}

// Fetch and store any template ids not yet in `templates` for this user. Returns nothing; read with loadTemplates.
// Cost choice (CONTRACT leaves it open): a by-id GET is 1 request per template, the list is 1 request per 100 templates
// (Hevy's whole catalogue is several hundred, so ~5+ pages). So 1-3 missing ids go by id; more than that page the
// list until every wanted id is seen, then fetch any leftover (custom, or not on the page) by id.
export async function ensureTemplates(d: Db, h: Hevy, uid: string, templateIds: string[]): Promise<void> {
  const have = new Set((await allRows(d, 'templates', 'id', uid)).map((r) => r.id));
  const want = new Set(templateIds.filter((id) => id && !have.has(id)));
  if (!want.size) return;
  const found: any[] = [];
  if (want.size > 3) {
    for (let page = 1;; page++) {
      const r = await h.get('/v1/exercise_templates', { page, pageSize: 100 });
      for (const t of r?.exercise_templates ?? []) if (want.delete(t.id)) found.push(t);
      if (!want.size || page >= (r?.page_count ?? 1)) break;
    }
  }
  for (const id of want) {
    try {
      found.push(await h.get(`/v1/exercise_templates/${encodeURIComponent(id)}`));
    } catch (e) {
      if (e instanceof RateLimited || e instanceof Reauth) throw e; // a deleted template must not wedge sync; it stays unknown
    }
  }
  await chunked(found.map((t) => ({ hevy_user_id: uid, id: t.id, data: t })), CHUNK, async (part) => {
    ok(await d.from('templates').upsert(part, { onConflict: 'hevy_user_id,id' }), 'upsert templates');
  });
}

// All stored workouts (raw Hevy objects) for the user.
export async function loadWorkouts(d: Db, uid: string): Promise<any[]> {
  return (await allRows(d, 'workouts', 'id, data', uid)).map((r) => r.data);
}

// { [templateId]: raw Hevy template } for the user.
export async function loadTemplates(d: Db, uid: string): Promise<Record<string, any>> {
  return Object.fromEntries((await allRows(d, 'templates', 'id, data', uid)).map((r) => [r.id, r.data]));
}

// xp.eventsFor over all stored workouts (limited to workoutIds when given), with the user's goal_history, tz and xp_since.
export async function expectedEvents(d: Db, uid: string, workoutIds: string[] | null): Promise<any[]> {
  const u = ok(await d.from('users').select('goal_history, tz, xp_since').eq('hevy_user_id', uid).maybeSingle(), 'read user') as any;
  if (!u) throw new Error('unknown user');
  return eventsFor({
    workouts: await loadWorkouts(d, uid),
    templates: await loadTemplates(d, uid),
    goalHistory: u.goal_history,
    tz: u.tz,
    workoutIds,
    xpSince: u.xp_since,
  }) as any[];
}

// Insert expectedEvents into xp_events, on conflict (hevy_user_id, key) do nothing.
export async function insertXp(d: Db, uid: string, workoutIds: string[] | null): Promise<void> {
  const events = await expectedEvents(d, uid, workoutIds);
  const rows = events.map((e) => ({
    hevy_user_id: uid, key: e.key, kind: e.kind, gainling_id: e.gainlingId, xp: e.xp, gains: e.gains, at: e.at, workout_id: e.workoutId,
  }));
  await chunked(rows, 500, async (part) => {
    ok(await d.from('xp_events').upsert(part, { onConflict: 'hevy_user_id,key', ignoreDuplicates: true }), 'insert xp_events');
  });
}

// Save a raw routine GET into `routines` (data, updated_at); never touches enabled / seen_template_ids / writing_until.
export async function saveRoutine(d: Db, uid: string, routine: any): Promise<void> {
  ok(
    await d.from('routines').upsert({ hevy_user_id: uid, id: routine.id, data: routine, updated_at: routine.updated_at }, { onConflict: 'hevy_user_id,id' }),
    'save routine',
  );
}

// Routines not yet in `routines` (made in Hevy after first connect) are saved off and get one range_setup card,
// same as on first connect. Call before anything else saves them; the stored row is what marks a routine as known.
export async function openSetupForNewRoutines(d: Db, h: Hevy, uid: string, routines: any[]): Promise<void> {
  const known = new Set((await allRows(d, 'routines', 'id', uid)).map((r) => r.id));
  const fresh = routines.filter((r) => !known.has(r.id));
  if (!fresh.length) return;
  // Card first, row second: the row is what marks a routine known, so a crash in between reruns this
  // on the next sync or webhook, and the duplicate card is refused by the unique index.
  await ensureTemplates(d, h, uid, [...new Set<string>(fresh.flatMap((r) => (r.exercises ?? []).map((e: any) => e.exercise_template_id)))]);
  const [workouts, templates] = [await loadWorkouts(d, uid), await loadTemplates(d, uid)];
  for (const r of fresh) {
    const { error } = await d.from('prompts').insert({ hevy_user_id: uid, kind: 'range_setup', routine_id: r.id, template_id: null, payload: setupCard(r, workouts, templates) });
    if (error && error.code !== '23505') throw new Error(`insert prompt: ${error.message}`); // 23505: already open
    await saveRoutine(d, uid, r);
    const seen = [...new Set<string>((r.exercises ?? []).map((e: any) => e.exercise_template_id))];
    ok(await d.from('routines').update({ seen_template_ids: seen }).eq('hevy_user_id', uid).eq('id', r.id), 'set seen');
  }
}
