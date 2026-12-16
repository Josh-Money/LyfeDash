import { assertEquals } from 'jsr:@std/assert';
import { fakeDb } from './fake_db.ts';
import { ensureTemplates, insertXp, loadTemplates, loadWorkouts, saveRoutine, upsertWorkouts, type Hevy } from './store.ts';

const wk = (id: string, start: string, kg: number) => ({
  id, routine_id: null, start_time: start, updated_at: start,
  exercises: [{ index: 0, exercise_template_id: 'T1', sets: [{ index: 0, type: 'normal', weight_kg: kg, reps: 8 }] }],
});
const tpl = (id: string) => ({ id, title: id, type: 'weight_reps', primary_muscle_group: 'chest', secondary_muscle_groups: [], equipment: 'barbell', is_custom: false });
const user = { hevy_user_id: 'u1', goal_history: [], tz: 'UTC' };

Deno.test('upsertWorkouts + loadWorkouts round trip, update replaces', async () => {
  const db = fakeDb();
  const tables = db.tables;
  await upsertWorkouts(db, 'u1', [wk('a', '2026-01-01T00:00:00Z', 50)]);
  await upsertWorkouts(db, 'u1', [wk('a', '2026-01-01T00:00:00Z', 60), wk('b', '2026-01-02T00:00:00Z', 70)]);
  assertEquals(tables.workouts.length, 2);
  assertEquals((await loadWorkouts(db, 'u1')).find((w) => w.id === 'a').exercises[0].sets[0].weight_kg, 60);
  assertEquals(await loadWorkouts(db, 'u2'), []);
});

Deno.test('ensureTemplates: few ids go by id, only the missing ones', async () => {
  const db = fakeDb({ templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }] });
  const paths: string[] = [];
  const h = { get: (p: string) => (paths.push(p), Promise.resolve(tpl(p.split('/').pop()!))) } as unknown as Hevy;
  await ensureTemplates(db, h, 'u1', ['T1', 'T2', 'T2']);
  assertEquals(paths, ['/v1/exercise_templates/T2']);
  assertEquals(Object.keys(await loadTemplates(db, 'u1')).sort(), ['T1', 'T2']);
});

Deno.test('ensureTemplates: many ids page the list, leftovers by id, unknown ones skipped', async () => {
  const db = fakeDb();
  const paths: string[] = [];
  const h = {
    get: (p: string, q?: any) => {
      paths.push(q ? `${p}?page=${q.page}` : p);
      if (p === '/v1/exercise_templates') return Promise.resolve({ page_count: 3, exercise_templates: q.page === 1 ? ['A', 'B', 'C'].map(tpl) : [] });
      if (p.endsWith('/D')) return Promise.resolve(tpl('D'));
      return Promise.reject(new Error('404'));
    },
  } as unknown as Hevy;
  await ensureTemplates(db, h, 'u1', ['A', 'B', 'C', 'D', 'GONE']);
  assertEquals(paths, ['/v1/exercise_templates?page=1', '/v1/exercise_templates?page=2', '/v1/exercise_templates?page=3', '/v1/exercise_templates/D', '/v1/exercise_templates/GONE']);
  assertEquals(Object.keys(await loadTemplates(db, 'u1')).sort(), ['A', 'B', 'C', 'D']);
});

Deno.test('insertXp is idempotent and respects workoutIds', async () => {
  const db = fakeDb({ users: [user], templates: [{ hevy_user_id: 'u1', id: 'T1', data: tpl('T1') }] });
  const tables = db.tables;
  await upsertWorkouts(db, 'u1', [wk('a', '2026-01-01T10:00:00Z', 50), wk('b', '2026-01-03T10:00:00Z', 60)]);
  await insertXp(db, 'u1', ['b']);
  const keys = tables.xp_events.map((e) => e.key);
  assertEquals(keys.some((k) => k.startsWith('hit:b:T1')), true);
  assertEquals(keys.some((k) => k.startsWith('hit:a:')), false);
  assertEquals(tables.xp_events[0].gainling_id !== undefined, true);
  await insertXp(db, 'u1', null);
  await insertXp(db, 'u1', null);
  assertEquals(new Set(tables.xp_events.map((e) => e.key)).size, tables.xp_events.length);
});

Deno.test('saveRoutine keeps enabled and seen_template_ids', async () => {
  const db = fakeDb({ routines: [{ hevy_user_id: 'u1', id: 'r1', data: {}, enabled: true, seen_template_ids: ['T1'] }] });
  const tables = db.tables;
  await saveRoutine(db, 'u1', { id: 'r1', updated_at: '2026-01-01T00:00:00Z', exercises: [] });
  assertEquals(tables.routines[0].enabled, true);
  assertEquals(tables.routines[0].seen_template_ids, ['T1']);
  assertEquals(tables.routines[0].updated_at, '2026-01-01T00:00:00Z');
});
