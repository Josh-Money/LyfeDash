import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert';
import { newToken, sha256hex } from './session.ts';

Deno.test('newToken is 43 chars base64url and unique', () => {
  const t = newToken();
  assert(/^[A-Za-z0-9_-]{43}$/.test(t));
  assertNotEquals(t, newToken());
});

Deno.test('sha256hex known vector', async () => {
  assertEquals(await sha256hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
