/* LyfeDash data layer: API client for the Supabase backend, plus demo mode (seed.json).
 * Contract: CONTRACT.md "Front end" and "Edge functions".
 */
import { apiBase } from './config';
import type { ActError, State, Status } from './types';

const KEY = 'ld.session';
const FIRST_POLL_MS = 3000, FIRST_POLL_MAX = 120000, SYNC_POLL_MS = 5000, STALE_MS = 60000;
const DEMO_MSG = 'Demo: connect Hevy to use this';
const MESSAGES: Record<number, string> = {
  429: 'Hevy is rate limiting us. Try again in a few minutes',
  503: 'Hevy is busy. Try again in a moment',
};

export interface StartOpts {
  apiBase?: string;
  fetch?: typeof fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  location?: Pick<Location, 'hash' | 'search' | 'pathname'>;
  history?: Pick<History, 'replaceState'>;
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  document?: Pick<Document, 'addEventListener' | 'visibilityState'>;
  onState?: (s: State, status: Status | null) => void;
  onStatus?: (s: Status) => void;
}
interface Run { api: (method: string, path: string, body?: unknown) => Promise<any>; apply: (s: State, quiet?: boolean) => void; stop: () => void; clear: () => void }

const base = (o?: string) => (o ?? apiBase()).replace(/\/$/, '');
export const data = { demo: false, connectUrl: base() + '/oauth/start' };
let run: Run | null = null; // the live session started by start()

function messageFor(status: number, error: string | undefined, path: string) {
  if (error === 'rate_limited') return MESSAGES[429];
  if (error === 'too_soon') return 'Synced a moment ago. Try again in a minute';
  if (error === 'conflicting_ranges') return 'The same exercise is in this routine twice. Give both rows the same range';
  if (status === 409 && /\/redo$/.test(path)) return 'Nothing to redo: the routine changed in Hevy';
  if (status === 409 && /\/undo$/.test(path)) return 'Nothing to undo: the routine changed in Hevy';
  if (status === 409) return 'That is not possible right now';
  return MESSAGES[status] || 'Something went wrong. Try again';
}

export function start(opts: StartOpts = {}): Promise<void> {
  const f = opts.fetch || globalThis.fetch.bind(globalThis);
  const storage = opts.storage || globalThis.localStorage;
  const loc = opts.location || globalThis.location;
  const hist = opts.history || globalThis.history;
  const now = opts.now || Date.now;
  const later = opts.setTimeout || globalThis.setTimeout.bind(globalThis);
  const doc = opts.document || globalThis.document;
  const api0 = base(opts.apiBase);
  data.connectUrl = api0 + '/oauth/start';

  const onState = opts.onState || (() => {}), onStatus = opts.onStatus || (() => {});
  let status: Status | null = null, lastJson: string | null = null, stopped = false, pending = false;
  let pollSince = 0, lastFetch = 0, tzSent = false, wasRunning = false;

  function setStatus(s: Status) {
    if (status && JSON.stringify(status) === JSON.stringify(s)) return;
    status = s;
    onStatus(s);
  }

  // Fragment: #s=<session> or #auth_error=<code>; remove it either way.
  const hash = new URLSearchParams(String(loc.hash || '').replace(/^#/, ''));
  const token = hash.get('s'), authError = hash.get('auth_error');
  if (token) storage.setItem(KEY, token);
  if (token || authError) hist.replaceState(null, '', loc.pathname + (loc.search || ''));

  if (api0 === '' || /(^|[?&])demo(=|&|$)/.test(loc.search || '')) {
    data.demo = true;
    run = null;
    return f('seed.json').then((r) => r.json()).then((seed: State) => {
      setStatus({ state: 'demo' });
      lastJson = JSON.stringify(seed);
      onState(seed, status);
    }, () => { setStatus({ state: 'offline', message: 'Could not load the demo' }); });
  }

  data.demo = false;
  function signedOut(message?: string) {
    stopped = true;
    setStatus(message ? { state: 'signed_out', message } : { state: 'signed_out' });
  }
  if (!storage.getItem(KEY)) {
    signedOut(authError ? (authError === 'access_denied' ? 'Hevy sign-in was cancelled' : 'Hevy sign-in failed. Try again') : '');
    return Promise.resolve();
  }

  function api(method: string, path: string, body?: unknown): Promise<any> {
    const headers: Record<string, string> = { 'X-LD-Session': storage.getItem(KEY) || '' };
    const init: RequestInit = { method, headers };
    if (body !== undefined) { headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
    return f(api0 + path, init).then((r) =>
      r.json().catch(() => ({})).then((j: any) => {
        if (r.ok) return j;
        if (r.status === 401) { storage.removeItem(KEY); signedOut(); }
        const e: ActError = { status: r.status, error: j.error || 'error', message: messageFor(r.status, j.error, path) };
        if (j.conflicts) e.conflicts = j.conflicts;
        throw e;
      }), () => { throw { status: 0, error: 'offline', message: 'You are offline' } as ActError; });
  }

  function schedule(ms: number) {
    if (pending || stopped) return;
    pending = true;
    later(() => { pending = false; load(); }, ms);
  }

  // Applies a fetched State; quiet = the caller already holds it (an action result).
  function apply(s: State, quiet?: boolean) {
    const json = JSON.stringify(s), changed = json !== lastJson;
    lastJson = json;
    const sync = s.sync || ({} as State['sync']);
    let next = 0;
    if (sync.running && !wasRunning) pollSince = 0; // a retry (Try again) gets a fresh polling window
    wasRunning = !!sync.running;
    if (!sync.firstSyncAt) {
      pollSince = pollSince || now();
      if (now() - pollSince >= FIRST_POLL_MAX) setStatus({ state: 'offline', message: 'Still reading your Hevy history. Reload in a minute to check again' });
      else { setStatus({ state: 'syncing' }); next = FIRST_POLL_MS; }
    } else if (sync.running) { setStatus({ state: 'syncing' }); next = SYNC_POLL_MS; }
    else setStatus({ state: 'live' });
    if (changed && !quiet) onState(s, status);
    if (next) schedule(next);
    const tz = (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) || '';
    if (!tzSent && tz && s.user && s.user.tz !== tz) { tzSent = true; api('PUT', '/api/profile', { tz }).then((r) => { if (r && r.user) apply(r); }, () => {}); } // the reply's weeks and streaks use the new zone
  }

  function load(): Promise<void> {
    lastFetch = now();
    return api('GET', '/api/state').then((s) => { apply(s); }, (e: ActError) => {
      if (e.status === 401) return;
      setStatus({ state: 'offline', message: e.message });
      schedule(SYNC_POLL_MS);
    });
  }

  if (doc && doc.addEventListener) {
    doc.addEventListener('visibilitychange', () => {
      if (!stopped && doc.visibilityState === 'visible' && now() - lastFetch > STALE_MS) load();
    });
  }

  run = { api, apply, stop: () => { stopped = true; }, clear: () => { storage.removeItem(KEY); } };
  setStatus({ state: 'loading' });
  return load();
}

// shortcut: temporary sign-up preview (#/preview). While set, it answers the flow's writes locally; null = send for real.
let preview: ((method: string, path: string, body: unknown) => State | null) | null = null;
export const setPreview = (f: typeof preview) => { preview = f; };

// Every action resolves to the new State (writes answer with it) or rejects with { status, error, message }.
function act(method: string, path: string, body?: unknown): Promise<State> {
  const local = preview?.(method, path, body);
  if (local) return Promise.resolve(local);
  if (data.demo || !run) return Promise.reject(data.demo ? { status: 0, error: 'demo', message: DEMO_MSG } as ActError : { status: 401, error: 'signed_out', message: 'Signed out' } as ActError);
  const r = run;
  return r.api(method, path, body).then((s) => { if (s && s.user) r.apply(s, true); return s; });
}
const seg = encodeURIComponent;

// Logout and delete end the session whatever the server said (a 401 means it is already gone).
function endSession(p: Promise<State>) {
  const r = run;
  return p.then((x) => { r?.stop(); r?.clear(); return x; }, (e: ActError) => { if (e.status === 401) return null; throw e; });
}

export const setupRoutine = (id: string, body: unknown) => act('POST', '/api/routines/' + seg(id) + '/setup', body);
export const answerPrompt = (id: string, body: unknown) => act('POST', '/api/prompts/' + seg(id), body);
export const undo = (id: string) => act('POST', '/api/changes/' + seg(id) + '/undo', {});
export const redo = (id: string) => act('POST', '/api/changes/' + seg(id) + '/redo', {});
export const setJump = (tid: string, kg: number | null) => act('POST', '/api/exercises/' + seg(tid), { jump_kg: kg });
export const setGoal = (n: number, immediate?: boolean) => act('PUT', '/api/goal', immediate ? { goal: n, immediate: true } : { goal: n });
export const onboardingStep = (step: 'grow' | 'goal' | 'routines') => act('POST', '/api/onboarding', { step });
export const finishOnboarding = () => act('POST', '/api/onboarding', { done: true });
export const buy = (id: string) => act('POST', '/api/shop/buy', { id });
export const equip = (gainlingId: string, slot: string, id: string | null) => act('POST', '/api/shop/equip', { gainlingId, slot, id });
export const setTz = (tz: string) => act('PUT', '/api/profile', { tz });
export const setCompound = (lift: string, body: unknown) => act('PUT', '/api/compounds/' + seg(lift), body);
export const stopCompound = (lift: string) => act('DELETE', '/api/compounds/' + seg(lift));
export const syncNow = () => act('POST', '/api/sync', {});
export const logout = () => endSession(act('POST', '/api/logout', {}));
export const deleteAccount = () => endSession(act('DELETE', '/api/account'));
