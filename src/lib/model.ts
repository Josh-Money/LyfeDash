/* LyfeDash model: raw Hevy workouts + templates -> Model (see CONTRACT.md). Pure: no DOM, no network. */
import type { HevySet, HevyWorkout, HevyTemplate, ModelTemplate, ModelWorkout, ModelExerciseEntry, ExerciseStat, Model } from './types';

// Mirrors the engine's isDumbbell (common.mjs). Everything that shows a weight uses this one, so the units agree.
export const isDumbbell = (t: { equipment?: string; title?: string } | null | undefined) => !!t && (t.equipment === 'dumbbell' || /\(Dumbbell\)/.test(t.title || ''));
export const isAssisted = (title?: string | null) => /\(Assisted\)/.test(title || ''); // weight_kg is assist, not load
export const epley = (w: number, r: number) => w * (1 + r / 30);
const round1 = (n: number) => Math.round(n * 10) / 10;
const isWorking = (s: HevySet) => !!s && s.type !== 'warmup';

const GROUPS: Record<string, string> = {
  chest: 'chest',
  upper_back: 'back', lats: 'back', lower_back: 'back', traps: 'back',
  shoulders: 'shoulders',
  biceps: 'biceps', forearms: 'biceps',
  triceps: 'triceps',
  quadriceps: 'legs', hamstrings: 'legs', glutes: 'legs', calves: 'legs', adductors: 'legs', abductors: 'legs',
  abdominals: 'core', obliques: 'core',
};

interface Sess {
  workout: ModelWorkout; entries: ModelExerciseEntry[]; topW: number | null; topR: number | null; e1rm: number | null;
  vol: { value: number; weight: number; reps: number } | null;
}
interface Stat {
  templateId: string; title: string; perHand: boolean; hasWeight: boolean; perSession: Sess[]; lastDate: Date | null; sessionIds: Record<string, Sess>;
}

export function build(rawWorkouts: Partial<HevyWorkout>[] | null | undefined, templates?: Record<string, Partial<ModelTemplate>> | null, opts: { now?: Date | number | string } = {}): Model {
  const tpls = templates || {};
  const now = opts.now ? new Date(opts.now) : new Date();

  // dedupe by id, keep newest updated_at
  const byId: Record<string, Partial<HevyWorkout>> = {};
  (rawWorkouts || []).forEach((w) => {
    if (!w || w.id == null) return;
    const prev = byId[w.id];
    if (!prev || new Date(w.updated_at || 0) >= new Date(prev.updated_at || 0)) byId[w.id] = w;
  });

  const workouts: ModelWorkout[] = Object.keys(byId).map((id) => {
    const w = byId[id];
    const start = new Date(w.start_time as string), end = new Date(w.end_time || (w.start_time as string));
    let volume = 0, nsets = 0;
    const exercises: ModelExerciseEntry[] = [];
    (w.exercises || []).forEach((e) => {
      const ph = isDumbbell(tpls[e.exercise_template_id] || { title: e.title }), assisted = isAssisted(e.title);
      const sets = (e.sets || []).filter(isWorking).map((s) => {
        const raw = !assisted && (s.weight_kg as number) > 0 ? (s.weight_kg as number) : null;
        volume += (raw || 0) * (s.reps || 0);
        return { weight: raw == null ? null : (ph ? raw / 2 : raw), reps: s.reps == null ? null : s.reps, type: s.type };
      });
      if (!sets.length) return;
      nsets += sets.length;
      exercises.push({ templateId: e.exercise_template_id, title: e.title, sets, pb: false });
    });
    return {
      id: w.id as string, title: w.title as string, start, end,
      minutes: Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000)),
      volume, sets: nsets, exercises,
    };
  });
  workouts.sort((a, b) => b.start.getTime() - a.start.getTime());

  // ---------- exercises ----------
  const stats: Record<string, Stat> = {}, order: Stat[] = [];
  workouts.slice().reverse().forEach((w) => { // oldest first
    w.exercises.forEach((e) => {
      if (!e.templateId) return;
      let st = stats[e.templateId];
      if (!st) {
        st = stats[e.templateId] = { templateId: e.templateId, title: e.title, perHand: isDumbbell(tpls[e.templateId] || { title: e.title }), hasWeight: false, perSession: [], lastDate: null, sessionIds: {} };
        order.push(st);
      }
      st.title = e.title; // latest title wins
      let topW: number | null = null, topR: number | null = null, bestE: number | null = null, bestV = null as { value: number; weight: number; reps: number } | null;
      e.sets.forEach((s) => {
        const r = s.reps || 0;
        if (s.weight != null) {
          st.hasWeight = true;
          if (topW == null || s.weight > topW) topW = s.weight;
          if (r >= 1 && r <= 12) { const x = epley(s.weight, r); if (bestE == null || x > bestE) bestE = x; }
          if (r >= 1) { const v = s.weight * r; if (!bestV || v > bestV.value) bestV = { value: v, weight: s.weight, reps: r }; }
        }
        if (s.reps != null && (topR == null || s.reps > topR)) topR = s.reps;
      });
      let sess = st.sessionIds[w.id];
      if (!sess) { sess = st.sessionIds[w.id] = { workout: w, entries: [], topW: null, topR: null, e1rm: null, vol: null }; st.perSession.push(sess); }
      sess.entries.push(e);
      if (topW != null && (sess.topW == null || topW > sess.topW)) sess.topW = topW;
      if (topR != null && (sess.topR == null || topR > sess.topR)) sess.topR = topR;
      if (bestE != null && (sess.e1rm == null || bestE > sess.e1rm)) sess.e1rm = bestE;
      if (bestV && (!sess.vol || bestV.value > sess.vol.value)) sess.vol = bestV;
      st.lastDate = w.start;
    });
  });

  const exercises: ExerciseStat[] = order.map((st) => {
    const kind = st.hasWeight ? 'weight' : 'bodyweight';
    const unit = kind === 'weight' ? 'kg' : 'reps';
    const key = kind === 'weight' ? 'topW' : 'topR';
    let best: ExerciseStat['best'] | null = null, e1: { value: number; date: Date } | null = null, bv: { value: number; weight: number; reps: number; date: Date } | null = null;
    const series: { date: Date; value: number }[] = [];
    let prevTop: number | null = null;
    st.perSession.forEach((s) => {
      const d = s.workout.start, top = s[key];
      if (top != null) {
        series.push({ date: d, value: top });
        if (prevTop != null && top > prevTop) s.entries.forEach((e) => { e.pb = true; });
        if (!best || top > best.value) best = { value: top, unit, date: d };
        prevTop = prevTop == null ? top : Math.max(prevTop, top);
      }
      if (s.e1rm != null && (!e1 || s.e1rm > e1.value)) e1 = { value: s.e1rm, date: d };
      if (s.vol && (!bv || s.vol.value > bv.value)) bv = { value: s.vol.value, weight: s.vol.weight, reps: s.vol.reps, date: d };
    });
    const t = tpls[st.templateId];
    const e1f = e1 as { value: number; date: Date } | null, bvf = bv as { value: number; weight: number; reps: number; date: Date } | null;
    return {
      templateId: st.templateId, title: st.title, perHand: st.perHand, kind,
      group: (t && t.primary && GROUPS[t.primary]) || null,
      primary: (t && t.primary) || null,
      best: best || { value: 0, unit, date: st.lastDate as Date },
      e1rm: kind === 'weight' && e1f ? { value: round1(e1f.value), date: e1f.date } : null,
      bestSetVolume: kind === 'weight' && bvf ? { value: round1(bvf.value), weight: bvf.weight, reps: bvf.reps, date: bvf.date } : null,
      series,
      lastDate: st.lastDate as Date, sessions: st.perSession.length,
    };
  });
  exercises.sort((a, b) => b.lastDate.getTime() - a.lastDate.getTime());

  return { now, workouts, exercises };
}

// Raw Hevy templates -> the model's shape.
export function modelTemplates(raw: Record<string, HevyTemplate> | null | undefined): Record<string, ModelTemplate> {
  const out: Record<string, ModelTemplate> = {};
  for (const id of Object.keys(raw || {})) {
    const t = (raw as Record<string, HevyTemplate>)[id];
    out[id] = { title: t.title, primary: t.primary_muscle_group, secondary: t.secondary_muscle_groups, equipment: t.equipment, type: t.type };
  }
  return out;
}
