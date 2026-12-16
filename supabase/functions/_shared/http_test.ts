import { assert } from 'jsr:@std/assert';
import { preflight } from './http.ts';

Deno.test('preflight allows every method the api uses', () => {
  const r = preflight(new Request('http://x/api/account', { method: 'OPTIONS' }))!;
  const allowed = r.headers.get('Access-Control-Allow-Methods')!.split(/,\s*/);
  for (const m of ['GET', 'POST', 'PUT', 'DELETE']) assert(allowed.includes(m), m);
});
