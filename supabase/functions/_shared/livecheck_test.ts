import { assertEquals } from 'jsr:@std/assert';
import { diffRoutines } from './livecheck.ts';

const mk = () => ({
  id: 'R1', title: 'LyfeDash test', updated_at: 'a',
  exercises: [
    { index: 0, title: 'Bench Press (Barbell)', exercise_template_id: 'T1', superset_id: 0, rest_seconds: 90, notes: '', pinned_notes: [{ id: 'n1', content: 'brace' }],
      sets: [{ index: 0, type: 'normal', weight_kg: 80, reps: 8, rep_range: { start: 8, end: 12 }, distance_meters: null, duration_seconds: null, custom_metric: null }] },
    { index: 1, title: 'Row', exercise_template_id: 'T2', superset_id: 0, rest_seconds: 60, notes: '', pinned_notes: [], sets: [] },
  ],
});
const edit = (f: (r: any) => void) => { const r = mk(); f(r); return diffRoutines(mk(), r); };

Deno.test('identical routines have no diff', () => assertEquals(diffRoutines(mk(), mk()), []));
Deno.test('pinned note id change only is ignored', () =>
  assertEquals(edit((r) => { r.exercises[0].pinned_notes[0].id = 'n2'; r.updated_at = 'b'; }), []));
Deno.test('note content change', () =>
  assertEquals(edit((r) => { r.exercises[0].pinned_notes[0].content = 'x'; }).length, 1));
Deno.test('superset change', () =>
  assertEquals(edit((r) => { r.exercises[1].superset_id = null; }), ['Row superset_id: 0 -> null']));
Deno.test('rest change', () =>
  assertEquals(edit((r) => { r.exercises[0].rest_seconds = 120; }), ['Bench Press (Barbell) rest_seconds: 90 -> 120']));
Deno.test('set added', () =>
  assertEquals(edit((r) => { r.exercises[0].sets.push({ ...r.exercises[0].sets[0] }); }), ['Bench Press (Barbell) set count: 1 -> 2']));
Deno.test('rep_range change', () =>
  assertEquals(edit((r) => { r.exercises[0].sets[0].rep_range = null; }).length, 1));
