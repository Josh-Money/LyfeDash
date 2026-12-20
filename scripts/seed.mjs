// Builds dist/seed.json: a demo State from synthetic workouts (never real data), via the real engine.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eventsFor, summarize } from '../supabase/functions/_shared/engine/xp.mjs';
import { setupCard, inferRange, rangesInHevy, withRanges } from '../supabase/functions/_shared/engine/ranges.mjs';
import { planRoutine, rangeSummary, setupPlan } from '../supabase/functions/_shared/engine/overload.mjs';
import { startMax, weekSets, warmupSets, projection } from '../supabase/functions/_shared/engine/compounds.mjs';
import { changesFromPlan, changesFromTargets, applyChanges } from '../supabase/functions/_shared/engine/routine.mjs';

const DAY = 86400000;

// applyChanges returns a PUT body; fold it back into the GET shape (index, title) the page reads.
const apply = (get, changes, mode) => {
  const { routine } = applyChanges(get, changes, mode).body;
  return { ...get, exercises: get.exercises.map((e, i) => ({ ...e, sets: e.sets.map((s, j) => ({ ...s, ...routine.exercises[i].sets[j] })) })) };
};
const TZ = 'UTC';

// [id, title, primary, secondary, equipment, type, base kg (combined), jump, start, end, offset]
const X = {
  bench: ['Bench Press (Barbell)', 'chest', ['triceps', 'shoulders'], 'barbell', 'weight_reps', 60, 2.5, 6, 10, 0],
  ohp: ['Overhead Press (Barbell)', 'shoulders', ['triceps'], 'barbell', 'weight_reps', 40, 2.5, 6, 10, 1],
  incl: ['Incline Bench Press (Dumbbell)', 'chest', ['triceps', 'shoulders'], 'dumbbell', 'weight_reps', 40, 2, 8, 12, 2],
  lat: ['Lateral Raise (Dumbbell)', 'shoulders', [], 'dumbbell', 'weight_reps', 12, 2, 10, 15, 0],
  push: ['Triceps Pushdown', 'triceps', [], 'machine', 'weight_reps', 25, 2.5, 10, 15, 1],
  fly: ['Cable Fly', 'chest', ['shoulders'], 'machine', 'weight_reps', 15, 2.5, 8, 12, 0],
  row: ['Bent Over Row (Barbell)', 'upper_back', ['lats', 'biceps'], 'barbell', 'weight_reps', 50, 2.5, 6, 10, 0],
  pull: ['Lat Pulldown', 'lats', ['biceps'], 'machine', 'weight_reps', 45, 2.5, 8, 12, 2],
  srow: ['Seated Cable Row', 'lats', ['upper_back'], 'machine', 'weight_reps', 40, 2.5, 8, 12, 1],
  curl: ['Bicep Curl (Dumbbell)', 'biceps', ['forearms'], 'dumbbell', 'weight_reps', 16, 2, 8, 12, 0],
  face: ['Face Pull', 'shoulders', ['upper_back'], 'machine', 'weight_reps', 20, 2.5, 12, 15, 1],
  squat: ['Squat (Barbell)', 'quadriceps', ['glutes', 'hamstrings'], 'barbell', 'weight_reps', 80, 2.5, 5, 8, 0],
  rdl: ['Romanian Deadlift (Barbell)', 'hamstrings', ['glutes', 'lower_back'], 'barbell', 'weight_reps', 70, 2.5, 6, 10, 1],
  press: ['Leg Press', 'quadriceps', ['glutes'], 'machine', 'weight_reps', 120, 2.5, 8, 12, 2],
  calf: ['Standing Calf Raise', 'calves', [], 'machine', 'weight_reps', 50, 2.5, 10, 15, 0],
  raise: ['Hanging Leg Raise', 'abdominals', [], 'none', 'bodyweight_reps', null, 0, 8, 14, 0],
};
const PLAN = { push: ['bench', 'ohp', 'incl', 'lat', 'push'], pull: ['row', 'pull', 'srow', 'curl', 'face'], legs: ['squat', 'rdl', 'press', 'calf', 'raise'] };
const ROUTINES = { push: 'Push Day', pull: 'Pull Day', legs: 'Leg Day' };
const tid = (k) => 'demo-tpl-' + k;

function templates() {
  const out = {};
  for (const [k, [title, primary, secondary, equipment, type]] of Object.entries(X)) {
    out[tid(k)] = { id: tid(k), title, type, primary_muscle_group: primary, secondary_muscle_groups: secondary, equipment, is_custom: false };
  }
  return out;
}

const sets = (k, j) => {
  const [, , , , , base, jump, s, e, off] = X[k];
  const m = j + off, L = e - s + 1;
  const weight = base === null ? null : base + jump * Math.floor(m / L);
  const reps = base === null ? s + Math.floor(m / 3) : s + (m % L);
  return [0, 1, 2].map((i) => ({ index: i, type: 'normal', weight_kg: weight, reps, distance_meters: null, duration_seconds: null, rpe: null, custom_metric: null }));
};

function workouts(now) {
  const monday = new Date(now);
  monday.setUTCHours(0, 0, 0, 0);
  monday.setTime(monday.getTime() - ((monday.getUTCDay() + 6) % 7) * DAY - 29 * 7 * DAY);
  const days = [['push', 0], ['pull', 2], ['legs', 4]];
  const list = [];
  for (let w = 0; w < 30; w++) for (const [kind, d] of days) {
    const start = monday.getTime() + (w * 7 + d) * DAY + 17.5 * 3600000;
    if (start <= now.getTime() - 2 * 3600000) list.push({ kind, start });
  }
  const count = { push: 0, pull: 0, legs: 0 };
  for (const x of list) x.j = count[x.kind]++;
  return list.map((x, n) => {
    const iso = (t) => new Date(t).toISOString();
    return {
      id: 'demo-w-' + String(n + 1).padStart(3, '0'), title: ROUTINES[x.kind], routine_id: 'demo-r-' + x.kind, description: '',
      start_time: iso(x.start), end_time: iso(x.start + 3600000), updated_at: iso(x.start + 3600000), created_at: iso(x.start + 3600000),
      exercises: PLAN[x.kind].map((k, i) => ({
        index: i, title: X[k][0], notes: '', exercise_template_id: tid(k), superset_id: null,
        // Squat stalls: its last four sessions are identical.
        sets: sets(k, k === 'squat' ? Math.min(x.j, count.legs - 4) : x.j),
      })),
    };
  }).reverse(); // newest first
}

function routineOf(kind, latest, range) {
  return {
    id: 'demo-r-' + kind, title: ROUTINES[kind], folder_id: null, created_at: latest.created_at, updated_at: latest.updated_at,
    exercises: PLAN[kind].map((k, i) => {
      const done = latest.exercises.find((e) => e.exercise_template_id === tid(k));
      const r = range[k];
      return {
        index: i, title: X[k][0], rest_seconds: 90, notes: '', pinned_notes: [], exercise_template_id: tid(k), superset_id: null,
        sets: (done ? done.sets : sets(k, 0)).map((s) => ({ index: s.index, type: 'normal', weight_kg: s.weight_kg, reps: s.reps, rep_range: r ? { start: X[k][7], end: X[k][8] } : null, distance_meters: null, duration_seconds: null, custom_metric: null })),
      };
    }),
  };
}

// Bench is in Push Day only, so Push Day is its heavy routine; squat is offered but not set up.
function compoundsDemo(now, all, push, legs) {
  const tId = tid('bench'), max = startMax(all, tId, null, now), goalKg = 120;
  const working = push.exercises.find((e) => e.exercise_template_id === tId).sets.filter((s) => s.type === 'normal');
  const goalDate = iso0(now.getTime() + 10 * 7 * DAY);
  const cand = (k, r) => ({ templateId: tid(k), title: X[k][0], routineIds: [r.id], prefill: true, suggestedHeavyRoutineId: r.id });
  return {
    compounds: [{
      lift: 'bench', templateId: tId, title: X.bench[0], focus: 'slightly', heavyRoutineId: push.id, lightRoutineIds: [],
      week: 2, max, goalKg, goalDate, projection: projection({ max, goalKg, goalDate, lift: 'bench', now }),
      thisWeek: { heavy: weekSets({ focus: 'slightly', week: 2, max, day: 'heavy', routineWorking: working }), warmup: warmupSets({ lift: 'bench', week: 2, max, day: 'heavy' }), light: null },
    }],
    compoundCandidates: { squat: [cand('squat', legs)], bench: [cand('bench', push)], deadlift: [] },
  };
}
const iso0 = (t) => new Date(t).toISOString().slice(0, 10);

export function buildSeed(now = new Date()) {
  const tpls = templates();
  const all = workouts(now);
  const latest = (kind) => all.find((w) => w.routine_id === 'demo-r-' + kind);
  const iso = (t) => new Date(t).toISOString();
  const at = (w, min) => iso(Date.parse(w.end_time) + min * 60000);

  // Push: Lateral Raise had its range confirmed two weeks ago; Cable Fly is new (no range, no history).
  const pushW = latest('push'), legsW = latest('legs'), pullW = latest('pull');
  const pushPlan = { bench: 1, ohp: 1, incl: 1, push: 1 };
  let push = routineOf('push', pushW, pushPlan);
  push.exercises.push({
    index: 5, title: X.fly[0], rest_seconds: 90, notes: '', pinned_notes: [], exercise_template_id: tid('fly'), superset_id: null,
    sets: [0, 1, 2].map((i) => ({ index: i, type: 'normal', weight_kg: 15, reps: 10, rep_range: null, distance_meters: null, duration_seconds: null, custom_metric: null })),
  });
  const latIdx = PLAN.push.indexOf('lat');
  // The page sees routines with ranges overlaid; Hevy itself holds fixed reps and no range.
  const latRange = { start: 10, end: 15 };
  const [{ targets: latTargets }] = setupPlan({ routine: withRanges(push, { [tid('lat')]: latRange }), workouts: all, templates: tpls, exerciseSettings: {}, templateIds: [tid('lat')] });
  const rangeChange = changesFromTargets(push, latIdx, tid('lat'), latTargets);
  const pushRaw = apply(push, rangeChange, 'forward'); // what Hevy holds: changes are built against this
  push = withRanges(pushRaw, { [tid('lat')]: latRange });
  const mk = (id, kind, w, routine, summary, diff, createdAt, extra = {}) => ({
    id, routine_id: routine, workout_id: w ? w.id : null, kind, summary, diff, conflicts: [], created_at: createdAt, undone_at: null, undo_of: null, ...extra,
  });
  const changes = [mk('demo-c-range', 'range', null, 'demo-r-push', rangeSummary(tpls[tid('lat')], latRange, latTargets, push.exercises[latIdx]), rangeChange, iso(now.getTime() - 14 * DAY))];

  // Enabled routines get the pipeline's own plan for their latest workout.
  const prompts = [];
  const exerciseSettings = { [tid('lat')]: { jump_kg: 2, stall_reset_at: null } };
  let legs = routineOf('legs', legsW, { squat: 1, rdl: 1, press: 1, calf: 1, raise: 1 });
  const applied = {};
  for (const [kind, routine, w, raw] of [['push', push, pushW, pushRaw], ['legs', legs, legsW, legs]]) {
    const { plans } = planRoutine({ routine, workout: w, workouts: all, templates: tpls, exerciseSettings, openPromptTemplateIds: [tid('fly')] });
    let cur = raw;
    plans.forEach((p, n) => {
      if (p.status === 'stall') {
        const ex = routine.exercises[p.exerciseIndex];
        prompts.push({ id: 'demo-p-stall', kind: 'stall', routine_id: routine.id, template_id: p.templateId, created_at: at(w, 1), payload: { count: p.stall.count, deload: p.stall.deload, range: ex.sets[0].rep_range, title: X[PLAN[kind][p.exerciseIndex]][0] } });
      }
      const ch = changesFromPlan(cur, p);
      if (!ch.length) return;
      cur = apply(cur, ch, 'forward');
      changes.push(mk(`demo-c-${kind}-${n}`, 'target', w, routine.id, p.summary, ch, at(w, 1)));
    });
    applied[kind] = cur;
  }
  // One target change was undone (the pipeline's, then reverted by the user).
  const target = changes.filter((c) => c.kind === 'target' && c.routine_id === 'demo-r-push')[1];
  if (target) {
    target.undone_at = at(pushW, 30);
    changes.push(mk('demo-c-undo', 'undo', pushW, 'demo-r-push', 'Undid: ' + target.summary, target.diff, at(pushW, 30), { undo_of: target.id }));
    applied.push = apply(applied.push, target.diff, 'undo');
  }
  // apply cleared the ranges on changed sets (as Hevy holds them); State shows them from the store.
  for (const [kind, routine] of [['push', push], ['legs', legs]]) applied[kind] = withRanges(applied[kind], rangesInHevy(routine));
  changes.sort((a, b) => b.created_at.localeCompare(a.created_at));

  prompts.push({ id: 'demo-p-new', kind: 'new_exercise', routine_id: 'demo-r-push', template_id: tid('fly'), created_at: at(pushW, 1), payload: { suggestion: inferRange(tid('fly'), all), title: X.fly[0] } });
  // Pull Day is off: its rep ranges are inferred from history for the setup card.
  const pull = routineOf('pull', pullW, {});
  prompts.push({ id: 'demo-p-setup', kind: 'range_setup', routine_id: 'demo-r-pull', template_id: null, created_at: iso(now.getTime() - 3 * DAY), payload: setupCard(pull, all, tpls) });

  const goalHistory = [];
  const events = eventsFor({ workouts: all, templates: tpls, goalHistory, tz: TZ });
  const cosmetics = { owned: ['sweatband', 'shades', 'towel'], equipped: { chest: { head: 'sweatband' }, arms: { face: 'shades' }, legs: { neck: 'towel' } } };
  const gainlings = summarize({ events, workouts: all, templates: tpls, goalHistory, cosmetics, tz: TZ, now });
  const last = (kind) => (all.find((w) => w.routine_id === 'demo-r-' + kind) || {}).start_time || null;

  return {
    user: { id: 'demo', username: 'demo_lifter', profile_pic: null, tz: TZ },
    sync: { firstSyncAt: all[all.length - 1].created_at, lastSyncAt: iso(now.getTime() - 20 * 60000), running: false, progress: null },
    onboarding: { done: true, step: 'routines', suggestedGoal: 3 },
    gainlings,
    xpEvents: events.sort((a, b) => a.at.localeCompare(b.at)).map(({ kind, gainlingId, xp, gains, at: when }) => ({ kind, gainlingId, xp, gains, at: when })),
    workouts: all,
    templates: tpls,
    routines: [
      { id: 'demo-r-push', title: ROUTINES.push, enabled: true, data: withRanges(applied.push, { [tid('lat')]: latRange }), lastPerformed: last('push') },
      { id: 'demo-r-pull', title: ROUTINES.pull, enabled: false, data: pull, lastPerformed: last('pull') },
      { id: 'demo-r-legs', title: ROUTINES.legs, enabled: true, data: applied.legs, lastPerformed: last('legs') },
    ],
    exerciseSettings,
    ...compoundsDemo(now, all, applied.push, legs),
    changes: changes.slice(0, 30),
    prompts: prompts.sort((a, b) => a.created_at.localeCompare(b.created_at)),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'seed.json');
  mkdirSync(dirname(out), { recursive: true });
  const json = JSON.stringify(buildSeed());
  writeFileSync(out, json);
  console.log('dist/seed.json', (json.length / 1024).toFixed(1) + ' KB');
}
