// Tiny in-memory stand-in for the supabase-js builder, for tests only. Supports the calls our functions make:
// select / insert / upsert(onConflict, ignoreDuplicates) / update / delete with eq, is, in, lt, lte, order, limit, range,
// maybeSingle/single and select-after-write; rpc via injectable handlers; 23505 on unique-key inserts.
import type { Db } from './db.ts';

type Row = Record<string, any>;
type Res = { data: any; error: { message: string; code?: string } | null };

// Default unique keys; the prompts one mirrors the partial unique index (only open prompts collide).
const UNIQUE: Record<string, string[]> = {
  users: ['hevy_user_id'], workouts: ['hevy_user_id', 'id'], templates: ['hevy_user_id', 'id'], routines: ['hevy_user_id', 'id'],
  xp_events: ['hevy_user_id', 'key'], webhook_events: ['workout_id'], pending_writes: ['id'],
  prompts: ['hevy_user_id', 'kind', 'routine_id', 'template_id'],
};

export function fakeDb(
  seed: Record<string, Row[]> = {},
  o: { rpc?: Record<string, (args: any) => any>; unique?: Record<string, string[]>; defaults?: Record<string, Row> } = {},
): Db & { tables: Record<string, any[]> } {
  const store: Record<string, Row[]> = {};
  for (const [k, v] of Object.entries(seed)) store[k] = structuredClone(v);
  const tables = new Proxy(store, { get: (s, k) => (typeof k === 'string' ? s[k] ??= [] : undefined) });
  const uniq = (t: string) => o.unique?.[t] ?? UNIQUE[t];
  let n = 0;
  const from = (t: string) => {
    let op = 'select', vals: any = null, opts: any = {}, single = false, back = false, off = 0, lim = Infinity;
    const f: ((r: Row) => boolean)[] = [];
    const ord: [string, boolean, boolean][] = [];
    const run = (): Res => {
      const rows = tables[t];
      const hit = rows.filter((r) => f.every((p) => p(r)));
      let out: Row[] = hit;
      if (op === 'insert' || op === 'upsert') {
        out = [];
        for (const raw of ([] as Row[]).concat(vals)) {
          const v = structuredClone(raw);
          const cols = (opts.onConflict?.split(',') as string[] | undefined) ?? uniq(t);
          const dup = cols && rows.find((r) => cols.every((c) => (r[c] ?? null) === (v[c] ?? null)) && (t !== 'prompts' || r.resolved_at == null));
          if (dup) {
            if (op === 'insert') return { data: null, error: { message: 'duplicate key value', code: '23505' } };
            if (!opts.ignoreDuplicates) Object.assign(dup, v);
            continue;
          }
          const row = { ...o.defaults?.[t], ...v };
          if (t === 'prompts' || t === 'pending_writes') row.id ??= 'id' + ++n;
          rows.push(row); out.push(row);
        }
      } else if (op === 'update') hit.forEach((r) => Object.assign(r, structuredClone(vals)));
      else if (op === 'delete') {
        hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
        if (t === 'users') for (const k of Object.keys(store)) for (let i = store[k].length; i--;) if (hit.some((u) => u.hevy_user_id === store[k][i].hevy_user_id)) store[k].splice(i, 1); // FK on delete cascade
      }
      else {
        out = [...hit];
        // Postgres puts nulls last ascending, first descending, unless nullsFirst says otherwise.
        for (const [c, asc, nf] of [...ord].reverse()) out.sort((a, b) => {
          const an = a[c] == null, bn = b[c] == null;
          if (an || bn) return an === bn ? 0 : (an ? -1 : 1) * (nf ? 1 : -1);
          return (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (asc ? 1 : -1);
        });
        out = out.slice(off, off + lim);
      }
      out = structuredClone(out);
      const data = single ? out[0] ?? null : (op === 'select' || back) ? out : null;
      return { data, error: null };
    };
    const b: any = {
      select() { if (op !== 'select') back = true; return b; },
      insert(v: any) { op = 'insert'; vals = v; return b; },
      upsert(v: any, p: any = {}) { op = 'upsert'; vals = v; opts = p; return b; },
      update(v: any) { op = 'update'; vals = v; return b; },
      delete() { op = 'delete'; return b; },
      eq(c: string, v: any) { f.push((r) => v !== null && (r[c] === v || (typeof r[c] === 'object' && r[c] !== null && typeof v === 'string' && JSON.stringify(r[c]) === v))); return b; }, // like Postgres: = null is never true; a jsonb column matches its JSON text
      is(c: string, v: any) { f.push((r) => (r[c] ?? null) === v); return b; },
      in(c: string, v: any[]) { f.push((r) => v.includes(r[c])); return b; },
      lt(c: string, v: any) { f.push((r) => r[c] != null && r[c] < v); return b; },
      lte(c: string, v: any) { f.push((r) => r[c] != null && r[c] <= v); return b; },
      order(c: string, p: any) { const asc = p?.ascending !== false; ord.push([c, asc, p?.nullsFirst ?? !asc]); return b; },
      limit(x: number) { lim = x; return b; },
      range(a: number, z: number) { off = a; lim = z - a + 1; return b; },
      maybeSingle() { single = true; return b; },
      single() { single = true; return b; },
      then: (ok: any, bad: any) => Promise.resolve().then(run).then(ok, bad),
    };
    return b;
  };
  // Built-in forget_user mirrors the SQL; injected handlers override it.
  const builtin: Record<string, (args: any) => any> = {
    forget_user: async ({ p_uid }) => {
      await from('users').delete().eq('hevy_user_id', p_uid);
      await from('rate_windows').delete().in('key', ['put:' + p_uid, 'sync:' + p_uid]);
    },
  };
  const rpc = async (fn: string, args: any) => ({ data: (await (o.rpc?.[fn] ?? builtin[fn])?.(args)) ?? null, error: null });
  return { from, rpc, tables } as unknown as Db & { tables: Record<string, any[]> };
}
