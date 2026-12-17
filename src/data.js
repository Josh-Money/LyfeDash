/* LyfeDash data layer: API client for the Supabase backend, plus demo mode (seed.json).
 * Plain browser script. Exposes LD.data = { start, connectUrl, demo, <actions> }.
 * Contract: CONTRACT.md "Front end" and "Wave 4 seams".
 */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis;
  var LD = (root.LD = root.LD || {});

  var KEY = 'ld.session';
  var FIRST_POLL_MS = 3000, FIRST_POLL_MAX = 120000, SYNC_POLL_MS = 5000, STALE_MS = 60000;
  var DEMO_MSG = 'Demo: connect Hevy to use this';
  var MESSAGES = {
    429: 'Hevy is rate limiting us. Try again in a few minutes',
    503: 'Hevy is busy. Try again in a moment',
  };

  var data = { demo: false, connectUrl: base() + '/oauth/start' };
  var run = null; // the live session started by start()

  function base() { return String((LD.config && LD.config.apiBase) || '').replace(/\/$/, ''); }

  function messageFor(status, error, path) {
    if (error === 'rate_limited') return MESSAGES[429];
    if (error === 'too_soon') return 'Synced a moment ago. Try again in a minute';
    if (error === 'conflicting_ranges') return 'The same exercise is in this routine twice. Give both rows the same range';
    if (status === 409 && /\/undo$/.test(path)) return 'Nothing to undo: the routine changed in Hevy';
    if (status === 409) return 'That is not possible right now';
    return MESSAGES[status] || 'Something went wrong. Try again';
  }

  function start(opts) {
    opts = opts || {};
    var f = opts.fetch || root.fetch.bind(root);
    var storage = opts.storage || root.localStorage;
    var loc = opts.location || root.location;
    var hist = opts.history || root.history;
    var now = opts.now || Date.now;
    var later = opts.setTimeout || root.setTimeout.bind(root);
    var doc = opts.document || root.document;
    var api0 = base();
    data.connectUrl = api0 + '/oauth/start';

    var onState = opts.onState || function () {}, onStatus = opts.onStatus || function () {};
    var status = null, lastJson = null, stopped = false, pending = false;
    var pollSince = 0, lastFetch = 0, tzSent = false;

    function setStatus(s) {
      var j = JSON.stringify(s);
      if (status && JSON.stringify(status) === j) return;
      status = s;
      onStatus(s);
    }

    // Fragment: #s=<session> or #auth_error=<code>; remove it either way.
    var hash = new URLSearchParams(String(loc.hash || '').replace(/^#/, ''));
    var token = hash.get('s'), authError = hash.get('auth_error');
    if (token) storage.setItem(KEY, token);
    if (token || authError) hist.replaceState(null, '', loc.pathname + (loc.search || ''));

    if (api0 === '' || /(^|[?&])demo(=|&|$)/.test(loc.search || '')) {
      data.demo = true;
      run = null;
      return f('seed.json').then(function (r) { return r.json(); }).then(function (seed) {
        setStatus({ state: 'demo' });
        lastJson = JSON.stringify(seed);
        onState(seed, status);
      }, function () { setStatus({ state: 'offline', message: 'Could not load the demo' }); });
    }

    data.demo = false;
    function signedOut(message) {
      stopped = true;
      setStatus(message ? { state: 'signed_out', message: message } : { state: 'signed_out' });
    }
    if (!storage.getItem(KEY)) {
      signedOut(authError ? (authError === 'access_denied' ? 'Hevy sign-in was cancelled' : 'Hevy sign-in failed. Try again') : '');
      return Promise.resolve();
    }

    function api(method, path, body) {
      var init = { method: method, headers: { 'X-LD-Session': storage.getItem(KEY) || '' } };
      if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
      return f(api0 + path, init).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.ok) return j;
          if (r.status === 401) { storage.removeItem(KEY); signedOut(); }
          var e = { status: r.status, error: j.error || 'error', message: messageFor(r.status, j.error, path) };
          if (j.conflicts) e.conflicts = j.conflicts;
          throw e;
        });
      }, function () { throw { status: 0, error: 'offline', message: 'You are offline' }; });
    }

    function schedule(ms) {
      if (pending || stopped) return;
      pending = true;
      later(function () { pending = false; load(); }, ms);
    }

    // Applies a fetched State; quiet = the caller already holds it (an action result).
    function apply(s, quiet) {
      var json = JSON.stringify(s), changed = json !== lastJson;
      lastJson = json;
      var sync = s.sync || {}, next = 0;
      if (!sync.firstSyncAt) {
        pollSince = pollSince || now();
        if (now() - pollSince >= FIRST_POLL_MAX) setStatus({ state: 'offline', message: 'Still reading your Hevy history. Reload in a minute to check again' });
        else { setStatus({ state: 'syncing' }); next = FIRST_POLL_MS; }
      } else if (sync.running) { setStatus({ state: 'syncing' }); next = SYNC_POLL_MS; }
      else setStatus({ state: 'live' });
      if (changed && !quiet) onState(s, status);
      if (next) schedule(next);
      var tz = (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) || '';
      if (!tzSent && tz && s.user && s.user.tz !== tz) { tzSent = true; api('PUT', '/api/profile', { tz: tz }).then(function (r) { if (r && r.user) apply(r); }, function () {}); } // the reply's weeks and streaks use the new zone
    }

    function load() {
      lastFetch = now();
      return api('GET', '/api/state').then(function (s) { apply(s); }, function (e) {
        if (e.status === 401) return;
        setStatus({ state: 'offline', message: e.message });
        schedule(SYNC_POLL_MS);
      });
    }

    if (doc && doc.addEventListener) {
      doc.addEventListener('visibilitychange', function () {
        if (!stopped && doc.visibilityState === 'visible' && now() - lastFetch > STALE_MS) load();
      });
    }

    run = { api: api, apply: apply, stop: function () { stopped = true; }, clear: function () { storage.removeItem(KEY); } };
    setStatus({ state: 'loading' });
    return load();
  }

  // Every action resolves to the new State (writes answer with it) or rejects with { status, error, message }.
  function act(method, path, body) {
    if (data.demo || !run) return Promise.reject(data.demo ? { status: 0, error: 'demo', message: DEMO_MSG } : { status: 401, error: 'signed_out', message: 'Signed out' });
    return run.api(method, path, body).then(function (s) { if (s && s.user) run.apply(s, true); return s; });
  }
  function seg(x) { return encodeURIComponent(x); }

  data.start = start;
  data.setupRoutine = function (id, body) { return act('POST', '/api/routines/' + seg(id) + '/setup', body); };
  data.answerPrompt = function (id, body) { return act('POST', '/api/prompts/' + seg(id), body); };
  data.undo = function (id) { return act('POST', '/api/changes/' + seg(id) + '/undo', {}); };
  data.setJump = function (tid, kg) { return act('POST', '/api/exercises/' + seg(tid), { jump_kg: kg }); };
  data.setGoal = function (n) { return act('PUT', '/api/goal', { goal: n }); };
  data.buy = function (id) { return act('POST', '/api/shop/buy', { id: id }); };
  data.equip = function (gid, slot, id) { return act('POST', '/api/shop/equip', { gainlingId: gid, slot: slot, id: id }); };
  data.setTz = function (tz) { return act('PUT', '/api/profile', { tz: tz }); };
  data.syncNow = function () { return act('POST', '/api/sync', {}); };
  // Logout and delete end the session whatever the server said (a 401 means it is already gone).
  function endSession(p) {
    var r = run;
    return p.then(function (x) { r.stop(); r.clear(); return x; }, function (e) { if (e.status === 401) return null; throw e; });
  }
  data.logout = function () { return endSession(act('POST', '/api/logout', {})); };
  data.deleteAccount = function () { return endSession(act('DELETE', '/api/account')); };

  LD.data = data;
  if (typeof module !== 'undefined') module.exports = data;
})();
