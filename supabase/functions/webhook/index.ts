import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { db } from '../_shared/db.ts';
import { processWorkout } from '../_shared/pipeline.ts';
import { makeHandler } from './handler.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }; // deno check does not see the jsr d.ts global; runtime provides it

Deno.serve(makeHandler({
  db,
  process: (uid, workoutId) => processWorkout(uid, workoutId),
  waitUntil: (p) => EdgeRuntime.waitUntil(p),
  secret: () => Deno.env.get('HEVY_CLIENT_SECRET')!,
}));
