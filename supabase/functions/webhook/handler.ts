import type { Db } from '../_shared/db.ts';
import { Reauth } from '../_shared/hevy.ts';

const CLAIM_MS = 2 * 60_000;
const hex = (s: string) => s.length % 2 || /[^0-9a-f]/i.test(s) ? null : Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));

async function validSignature(secret: string, body: string, header: string | null): Promise<boolean> {
  const sig = hex((header ?? '').replace(/^sha256=/i, ''));
  if (!sig) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return await crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(body)); // constant time
}

export function makeHandler(deps: {
  db: () => Db;
  process: (uid: string, workoutId: string) => Promise<void>;
  waitUntil: (p: Promise<unknown>) => void;
  secret: () => string;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  const ok = () => new Response('ok', { status: 200 });
  return async (req: Request): Promise<Response> => {
    const body = await req.text();
    if (!await validSignature(deps.secret(), body, req.headers.get('hevy-signature'))) return new Response('unauthorized', { status: 401 });
    try { // from here on never non-200, or Hevy drops the URL
      const evt = JSON.parse(body);
      if (evt?.type !== 'workout.created' || !evt.workoutId || !evt.userId) return ok();
      const uid = String(evt.userId), workoutId = String(evt.workoutId), d = deps.db();
      const user = await d.from('users').select('hevy_user_id').eq('hevy_user_id', uid).maybeSingle();
      if (user.error || !user.data) return ok();
      await d.from('webhook_events').upsert({ workout_id: workoutId, hevy_user_id: uid }, { onConflict: 'workout_id', ignoreDuplicates: true });
      const ev = (await d.from('webhook_events').select('processed_at, claimed_until, attempts').eq('workout_id', workoutId).maybeSingle()).data;
      if (!ev || ev.processed_at || (ev.claimed_until && new Date(ev.claimed_until) > now())) return ok();
      // optimistic claim: a concurrent retry that read the same attempts count loses
      const claim = await d.from('webhook_events')
        .update({ claimed_until: new Date(now().getTime() + CLAIM_MS).toISOString(), attempts: ev.attempts + 1 })
        .eq('workout_id', workoutId).eq('attempts', ev.attempts).is('processed_at', null).select();
      if (!claim.data?.length) return ok();
      deps.waitUntil((async () => {
        try {
          await deps.process(uid, workoutId);
          await d.from('webhook_events').update({ processed_at: now().toISOString(), error: null }).eq('workout_id', workoutId);
        } catch (e) {
          if (e instanceof Reauth) return; // signed out or erased: the user's rows are gone, nothing to record
          console.error('webhook process failed', (e as Error)?.message);
          await d.from('webhook_events').update({ error: String((e as Error)?.message ?? e), claimed_until: null }).eq('workout_id', workoutId);
        }
      })().catch((e) => console.error('webhook bookkeeping failed', (e as Error)?.message)));
    } catch (e) {
      console.error('webhook error', (e as Error)?.message);
    }
    return ok();
  };
}
