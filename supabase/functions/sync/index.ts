// Cron entry. Schedule it (a human runs this once in the SQL editor; no migration does it) every 3 h at a fixed
// random minute M in 1-59, never on the hour. Replace <M>, <PROJECT_REF> and <SERVICE_ROLE_KEY>:
//
//   select cron.schedule('lyfedash-sync', '<M> */3 * * *', $$
//     select net.http_post(
//       url := 'https://<PROJECT_REF>.supabase.co/functions/v1/sync',
//       headers := jsonb_build_object('Authorization', 'Bearer <SERVICE_ROLE_KEY>'),
//       timeout_milliseconds := 120000
//     );
//   $$);
//
// Needs the pg_cron and pg_net extensions enabled. The function rejects any other caller with 401.
import { runCron } from '../_shared/sync.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }; // runtime provides it

function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

Deno.serve((req) => {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const got = req.headers.get('authorization') ?? '';
  if (!key || !same(got, `Bearer ${key}`)) return new Response('unauthorized', { status: 401 });
  EdgeRuntime.waitUntil(runCron()); // a full cron can outlast the pg_net timeout; answer now, finish in the background
  return new Response('ok');
});
