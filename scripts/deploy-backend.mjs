// Deploys the hosted back end: link, db push, edge functions. Never sets secrets.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const REF = 'djteoxyhhtuxckrzdryh';
const run = (label, cmd) => {
  console.log(`> ${label}`);
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`deploy-backend: "${label}" failed (exit ${r.status ?? r.signal})`); process.exit(r.status || 1); }
};

let linked = '';
try { linked = readFileSync('supabase/.temp/project-ref', 'utf8').trim(); } catch {}
if (linked !== REF) run('link project', `npx supabase link --project-ref ${REF}`);
else console.log('> link project (already linked, skipped)');
run('push database migrations', 'npx supabase db push --remote');
run('deploy functions', 'npx supabase functions deploy oauth webhook api sync --no-verify-jwt');
console.log('deploy-backend: done');
