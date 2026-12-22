import { test } from 'node:test';
import assert from 'node:assert/strict';

test("the Gains popup's amounts match the backend's Gains rules", async () => {
  const { readFileSync } = await import('node:fs');
  const xp = readFileSync(new URL('../supabase/functions/_shared/engine/xp.mjs', import.meta.url), 'utf8');
  const header = readFileSync(new URL('../src/components/Header.tsx', import.meta.url), 'utf8');
  const val = (name) => Number(new RegExp(name + '\\s*=\\s*(\\d+)').exec(xp)[1]);
  const shown = Object.fromEntries([...header.matchAll(/\['([^']+)', (\d+)\]/g)].map((m) => [m[1], Number(m[2])]));
  assert.deepEqual(shown, { 'Log a session': val('WORKOUT_GAINS'), 'Set a PB': val('PB_GAINS'), 'Hit your weekly goal': val('GOAL_GAINS') });
});
