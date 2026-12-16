// STUB (interface fixed by the Wave 3 plan; owner 3c fills it in).

// First connect: every workout + routine page, templates, full XP replay, events_since, range_setup prompts.
export async function fullSync(uid: string): Promise<void> { throw new Error('TODO 3c: fullSync'); }

// Workout events since events_since, routines, new_exercise prompts. Sets sync_started_at / last_sync_at.
export async function incrementalSync(uid: string): Promise<void> { throw new Error('TODO 3c: incrementalSync'); }

// Cron body: for each user, incrementalSync, retry due pending_writes, re-run unprocessed webhook_events. Never throws.
export async function runCron(): Promise<void> { throw new Error('TODO 3c: runCron'); }
