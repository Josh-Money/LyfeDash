// deno run -A --env-file=.env scripts/live-check.ts <hevy_user_id>
// Round-trips the Hevy routine titled "LyfeDash test" through toPutBody and reports what changed.
import { hevy } from '../supabase/functions/_shared/hevy.ts';
import { toPutBody } from '../supabase/functions/_shared/engine/routine.mjs';
import { unwrap } from '../supabase/functions/_shared/routine_write.ts';
import { diffRoutines } from '../supabase/functions/_shared/livecheck.ts';

const TITLE = 'LyfeDash test';
const ASK = 'Open LyfeDash test in the Hevy app. Is the routine note still there?';

const uid = Deno.args[0];
if (!uid) {
  console.error('usage: deno run -A --env-file=.env scripts/live-check.ts <hevy_user_id>');
  Deno.exit(1);
}
const h = hevy(uid);

const matches: any[] = [];
for (let page = 1;; page++) {
  const r = await h.get('/v1/routines', { page, pageSize: 10 });
  matches.push(...(r?.routines ?? []).filter((x: any) => x.title === TITLE));
  if (page >= (r?.page_count ?? 1)) break;
}
if (matches.length !== 1) {
  console.log(`Found ${matches.length} routines titled "${TITLE}", need exactly 1. Nothing was written.`);
  Deno.exit(1);
}

const path = `/v1/routines/${matches[0].id}`;
const before = unwrap(await h.get(path));
await Deno.mkdir('scratch', { recursive: true });
await Deno.writeTextFile('scratch/live-check-before.json', JSON.stringify(before, null, 2));

let diff: string[];
try {
  await h.put(path, toPutBody(before));
  diff = diffRoutines(before, unwrap(await h.get(path)));
} catch (e) {
  console.log(`Error after the write: ${(e as Error).message}. Restoring from scratch/live-check-before.json.`);
  await h.put(path, toPutBody(before));
  throw e;
}

if (diff.length) {
  diff.forEach((l) => console.log(l));
  console.log('FAIL');
  await h.put(path, toPutBody(before));
  console.log('Restored the exercises from scratch/live-check-before.json.');
} else console.log('PASS');
console.log(ASK);
if (diff.length) Deno.exit(1);
