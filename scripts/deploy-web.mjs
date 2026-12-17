// Builds with the hosted API base, checks the page, then deploys dist/ to Cloudflare Pages.
import { spawnSync } from 'node:child_process';

const base = process.env.LD_API_BASE || 'https://djteoxyhhtuxckrzdryh.supabase.co/functions/v1';
const run = (label, cmd) => {
  console.log(`> ${label}`);
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit', env: { ...process.env, LD_API_BASE: base } });
  if (r.status !== 0) { console.error(`deploy-web: "${label}" failed (exit ${r.status ?? r.signal})`); process.exit(r.status || 1); }
};

run('build', 'node build.mjs');
run('check dist', 'node scripts/check-dist.mjs');
run('deploy to Cloudflare Pages', 'npx wrangler@4 pages deploy dist --project-name lyfedash --branch main');
console.log('deploy-web: done');
