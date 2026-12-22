import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// Dev only: serve the demo seed (built into dist/seed.json by scripts/seed.mjs) at /seed.json.
const devSeed = (): Plugin => ({
  name: 'ld-dev-seed',
  apply: 'serve',
  configureServer(server) {
    const file = fileURLToPath(new URL('./dist/seed.json', import.meta.url));
    server.middlewares.use('/seed.json', (_req, res) => {
      if (!existsSync(file)) execFileSync(process.execPath, [fileURLToPath(new URL('./scripts/seed.mjs', import.meta.url))]);
      res.setHeader('Content-Type', 'application/json');
      res.end(readFileSync(file));
    });
  },
});

// `npm run dev:signup` (--mode signup): the root address opens the sign-up workbench instead of the app.
const signupPage = (): Plugin => ({
  name: 'ld-signup-page',
  apply: (_config, env) => env.command === 'serve' && env.mode === 'signup',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url === '/' || req.url?.startsWith('/?')) req.url = '/dev/signup.html';
      next();
    });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), devSeed(), signupPage()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Empty API base = demo mode (reads seed.json).
  define: { __API_BASE__: JSON.stringify(process.env.LD_API_BASE || '') },
});
