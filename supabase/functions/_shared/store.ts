// STUB (interface fixed by the Wave 3 plan; owner 3c fills it in). Shared by pipeline.ts and sync.ts.
import type { Db } from './db.ts';
import type { hevy } from './hevy.ts';

export type Hevy = ReturnType<typeof hevy>;

// Upsert raw Hevy workouts into `workouts` (id, routine_id, start_time, updated_at, data).
export async function upsertWorkouts(d: Db, uid: string, workouts: any[]): Promise<void> { throw new Error('TODO 3c'); }

// Fetch and store any template ids not yet in `templates` for this user. Returns nothing; read with loadTemplates.
export async function ensureTemplates(d: Db, h: Hevy, uid: string, templateIds: string[]): Promise<void> { throw new Error('TODO 3c'); }

// All stored workouts (raw Hevy objects) for the user.
export async function loadWorkouts(d: Db, uid: string): Promise<any[]> { throw new Error('TODO 3c'); }

// { [templateId]: raw Hevy template } for the user.
export async function loadTemplates(d: Db, uid: string): Promise<Record<string, any>> { throw new Error('TODO 3c'); }

// Run xp.eventsFor over all stored workouts (limited to workoutIds when given) and insert into xp_events,
// on conflict (hevy_user_id, key) do nothing. Reads goal_history and tz from users.
export async function insertXp(d: Db, uid: string, workoutIds: string[] | null): Promise<void> { throw new Error('TODO 3c'); }

// Save a raw routine GET into `routines` (data, updated_at); never touches enabled / seen_template_ids / writing_until.
export async function saveRoutine(d: Db, uid: string, routine: any): Promise<void> { throw new Error('TODO 3c'); }
