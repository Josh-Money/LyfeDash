// Shapes from CONTRACT.md ("Edge functions", "Front end", "Gainlings") and the demo seed.
export type GainlingId = 'chest' | 'back' | 'shoulders' | 'arms' | 'legs' | 'core';
export type Form = 'scrawny' | 'toned' | 'buff' | 'swole';
export type Mood = 'tired' | 'ok' | 'weak'; // tired = recovering (trained in the last 48h), weak = neglected (nothing for 7 days)
export type OnboardingStep = 'grow' | 'goal' | 'routines';
export type Slot = 'head' | 'face' | 'neck' | 'hands' | 'back';

export interface HevySet { index?: number; type: string; weight_kg: number | null; reps: number | null; rep_range?: { start: number; end: number } | null; [k: string]: unknown }
export interface HevyExercise { index?: number; title: string; exercise_template_id: string; sets: HevySet[]; [k: string]: unknown }
export interface HevyWorkout {
  id: string; title: string; routine_id: string | null; start_time: string; end_time: string; updated_at: string; created_at: string;
  exercises: HevyExercise[];
}
export interface HevyTemplate {
  id: string; title: string; type: string; primary_muscle_group: string; secondary_muscle_groups: string[]; equipment: string; is_custom?: boolean;
}

export interface Gainling {
  id: GainlingId; name: string; label: string; xp: number; level: number; form: Form; legend: boolean; mood: Mood; lastTrainedAt: string | null; bg: string;
  stripes: number; xpForLevel: number; xpForNext: number | null; setsThisWeek: number; setsLastWeek: number;
  topLifts: { templateId: string; title: string; best: { value: number; unit: 'kg' | 'reps' } }[];
  equipped: Partial<Record<Slot, string>>;
}
export interface Milestone { id: string; name: string; kind: string; at: number; reward: number; progress: number; earned: boolean }
export interface Gainlings {
  gainlings: Gainling[]; goal: number; nextGoal: number | null; streak: number; sessionsThisWeek: number; volumeThisWeek: number;
  gains: { balance: number; earned: number; spent: number }; owned: string[]; milestones: Milestone[];
}
export interface XpEvent { kind: 'hit' | 'pb' | 'goal' | 'milestone' | 'first' | 'workout' | 'welcome'; gainlingId: GainlingId | null; xp: number; gains: number; at: string; key?: string; workoutId?: string | null }

export interface RangeRow { exerciseIndex: number; templateId: string; title: string; start: number; end: number; basis: string }
export interface Prompt {
  id: string; kind: 'stall' | 'new_exercise' | 'range_setup'; routine_id: string; template_id: string | null; created_at: string;
  // stall: { count, deload, range, title }; new_exercise: { suggestion, title }; range_setup: { routineId, title, rows }
  payload: {
    title: string; count?: number; deload?: { setIndex: number; weight_kg: number; reps: number }[] | null; range?: { start: number; end: number } | null;
    suggestion?: { start: number; end: number; basis: string }; routineId?: string; rows?: RangeRow[];
  };
}
export interface Change {
  id: string; routine_id: string; workout_id: string | null; kind: string; summary: string; diff: unknown[];
  conflicts: unknown[]; created_at: string; undone_at: string | null; undo_of: string | null;
}
export interface Routine { id: string; title: string; enabled: boolean; lastPerformed: string | null; data: { updated_at?: string; exercises: HevyExercise[]; [k: string]: unknown } }

export interface State {
  user: { id: string; username: string; profile_pic: string | null; tz: string };
  sync: { firstSyncAt: string | null; lastSyncAt: string | null; running: boolean; progress?: { done: number; total: number | null } | null };
  onboarding?: { done: boolean; step: OnboardingStep; suggestedGoal: number }; // absent in demo
  gainlings: Gainlings;
  xpEvents: XpEvent[];
  workouts: HevyWorkout[];
  templates: Record<string, HevyTemplate>;
  routines: Routine[];
  exerciseSettings: Record<string, { jump_kg: number | null; stall_reset_at: string | null }>;
  changes: Change[];
  prompts: Prompt[];
  compounds?: Compound[];
  compoundCandidates?: Partial<Record<Lift, CompoundCand[]>>;
}

export type Lift = 'squat' | 'bench' | 'deadlift';
export type CompoundFocus = 'very' | 'slightly' | 'inline';
export interface CompoundSet { weight_kg: number; reps: number }
export interface CompoundCand { templateId: string; title: string; routineIds: string[]; prefill: boolean; suggestedHeavyRoutineId: string }
export interface Compound {
  lift: Lift; templateId: string; title: string | null; focus: CompoundFocus; heavyRoutineId: string; lightRoutineIds: string[];
  week: number; max: number; goalKg: number | null; goalDate: string | null;
  projection: { reached: boolean; blocksNeeded: number | null; weeksNeeded: number | null; weeksLeft: number | null; onTrack: boolean | null };
  thisWeek: { heavy: (CompoundSet | null)[]; warmup?: CompoundSet[] | null; light: CompoundSet[] | null };
}

export type StatusState = 'signed_out' | 'loading' | 'syncing' | 'live' | 'demo' | 'offline';
export interface Status { state: StatusState; message?: string }
export interface ActError { status: number; error: string; message: string; conflicts?: unknown[] }

// Model (model.ts output)
export interface ModelTemplate { title: string; primary: string; secondary: string[]; equipment: string; type: string }
export interface ModelSet { weight: number | null; reps: number | null; type: string }
export interface ModelExerciseEntry { templateId: string; title: string; sets: ModelSet[]; pb: boolean }
export interface ModelWorkout { id: string; title: string; start: Date; end: Date; minutes: number; volume: number; sets: number; exercises: ModelExerciseEntry[] }
export interface ExerciseStat {
  templateId: string; title: string; perHand: boolean; kind: 'weight' | 'bodyweight'; group: string | null; primary: string | null;
  best: { value: number; unit: 'kg' | 'reps'; date: Date };
  e1rm: { value: number; date: Date } | null;
  bestSetVolume: { value: number; weight: number; reps: number; date: Date } | null;
  series: { date: Date; value: number }[]; lastDate: Date; sessions: number;
}
export interface Model { now: Date; workouts: ModelWorkout[]; exercises: ExerciseStat[] }
