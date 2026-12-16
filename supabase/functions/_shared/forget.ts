import type { Db } from './db.ts';

// Hevy Developer Terms s.9: erase everything of one user, atomically, in the forget_user RPC.
export async function forgetUser(d: Db, uid: string): Promise<void> {
  const { error } = await d.rpc('forget_user', { p_uid: uid });
  if (error) throw new Error(`forget user: ${error.message}`);
}
