// STUB (interface fixed by the Wave 3 plan; owner 3a fills it in). Called by webhook and sync.

// CONTRACT "pipeline.processWorkout". Throws on failure (callers record the error); RateLimited is queued
// into pending_writes here and not rethrown.
export async function processWorkout(uid: string, workoutId: string): Promise<void> { throw new Error('TODO 3a'); }
