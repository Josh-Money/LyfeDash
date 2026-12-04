/* LyfeDash data layer: db snapshot + live Hevy refresh + per-user goals/seen/overrides.
 * Plain browser script. Exposes LD.data = { start, goals, markSeen, overrides, approve }.
 * Capabilities are reached only through `await claude.use(name)`; each may be null.
 */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis;
  var LD = (root.LD = root.LD || {});

  var SERVER = 'Hevy';
  var PAGE_SIZE = 10;
  var REFETCH_MS = 180000;
  var CACHE_OPTS = { staleTime: 60000, gcTime: 604800000 }; // 7 d replay window
  var MAX_PAGES = 200;
  var SEEN_CAP = 1000;
  var LS_KEY = 'ld.cache.v1';

  var MESSAGES = {
    needs_reauth: 'Reconnect Hevy in claude.ai Settings → Connectors',
    server_not_connected: 'Add the Hevy connector in claude.ai Settings → Connectors',
    selection_required: 'Choose which Hevy connector to use when claude.ai asks, then reload',
    not_in_manifest: 'Hevy is turned off for this page',
    blocked_by_policy: 'Your organisation blocks Hevy here',
    approval_required: 'Allow LyfeDash to read your Hevy workouts',
    consent_required: 'Hevy isn’t allowed for this page yet',
    lifecycle: 'Live refresh is not available in this view',
    transient: 'Could not reach Hevy; showing the last data',
  };
  var LIFECYCLE = { not_granted: 1, capability_disabled: 1, capability_removed: 1 };

  function createDataLayer() {
    var h = {};               // handlers
    var opts = {};
    var byId = Object.create(null);
    var templates = {};
    var status = { storedAt: null, state: 'snapshot', message: undefined };
    var lastSig = null;
    var mcp = null, db = null, uid = null;
    var unsubs = [];
    var backfilling = false;
    var lookedUp = Object.create(null); // template ids already searched
    var approving = false;
    var userState = { goals: [], seen: [], overrides: {} };
    var stateSettled = false;         // stateReady resolved (loaded, timed out, or no db)
    var stateLoaded = false;          // a server (non-cache) state snapshot has been applied
    var sentSeen = null, sentOverrides = null; // JSON last handed to onSeen / onOverrides
    var serverJson = null;            // last state JSON known to be in db
    var stateRef = null;
    var stateReady = null;            // promise: user state loaded (or given up)
    var writeChain = Promise.resolve();

    function now() { return opts.now ? opts.now() : Date.now(); }
    function call(fn) { try { if (fn) fn.apply(null, [].slice.call(arguments, 1)); } catch (e) { report(e); } }
    function report(e) { try { (root.console || console).error('[LD.data]', e); } catch (_) {} }
    function jitter(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function withTimeout(p, ms) {
      return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(null); }, ms); })]);
    }
    function clone(x) { return JSON.parse(JSON.stringify(x)); }

    /* ---------- merge + emit ---------- */
    function ts(w) { var t = Date.parse(w && (w.updated_at || w.end_time || w.start_time)); return isNaN(t) ? 0 : t; }
    function mergeWorkouts(list) {
      var changed = false;
      (list || []).forEach(function (w) {
        if (!w || !w.id) return;
        var cur = byId[w.id];
        if (!cur || ts(w) > ts(cur)) { byId[w.id] = w; changed = true; }
      });
      return changed;
    }
    function mergeTemplates(t) {
      if (!t || typeof t !== 'object') return;
      Object.keys(t).forEach(function (k) { if (t[k] && !templates[k]) templates[k] = t[k]; });
    }
    function workoutList() {
      return Object.keys(byId).map(function (k) { return byId[k]; })
        .sort(function (a, b) { return (Date.parse(b.start_time) || 0) - (Date.parse(a.start_time) || 0); });
    }
    function setStatus(patch) {
      var next = { storedAt: status.storedAt, state: status.state, message: undefined };
      Object.keys(patch).forEach(function (k) { next[k] = patch[k]; });
      if (!next.needsApproval) delete next.needsApproval;
      if (next.message === undefined) delete next.message;
      if (JSON.stringify(next) === JSON.stringify(status)) return;
      status = next;
      call(h.onStatus, status);
    }
    function emit(force) {
      var list = workoutList();
      var sig = list.length + '|' + list.map(function (w) { return w.id + ts(w); }).join(',') + '|' + Object.keys(templates).length;
      if (!force && sig === lastSig) return;
      lastSig = sig;
      saveCache();
      call(h.onWorkouts, list, templates, status);
    }

    /* ---------- localStorage convenience cache ---------- */
    function ls() { try { return root.localStorage || null; } catch (_) { return null; } }
    function loadCache() {
      try {
        var s = ls(); var raw = s && s.getItem(LS_KEY);
        if (!raw) return null;
        var c = JSON.parse(raw);
        mergeWorkouts(c.workouts); mergeTemplates(c.templates);
        return c;
      } catch (_) { return null; }
    }
    function saveCache() {
      try {
        var s = ls(); if (!s) return;
        s.setItem(LS_KEY, JSON.stringify({ workouts: workoutList(), templates: templates, storedAt: status.storedAt }));
      } catch (_) {}
    }

    /* ---------- db snapshot ---------- */
    function startSnapshot() {
      return new Promise(function (resolve) {
        var done = false;
        var timer = setTimeout(function () {
          if (done) return;
          done = true;
          if (!Object.keys(byId).length) setStatus({ state: status.state, message: 'Saved workouts can’t be reached yet' });
          resolve(false);
        }, opts.dbTimeoutMs || 10000);
        var ref;
        try { ref = db.doc('snapshot/main'); } catch (e) { report(e); clearTimeout(timer); resolve(false); return; }
        unsubs.push(ref.onSnapshot(function (snap) {
          if (snap && snap.exists) {
            ingestSnapshot(snap.data() || {}).then(function () { if (!snap.metadata || !snap.metadata.fromCache) finish(true); });
          } else if (!snap || !snap.metadata || !snap.metadata.fromCache) finish(false);
        }, function () { finish(false); }));
        function finish(ok) { if (done) return; done = true; clearTimeout(timer); resolve(ok); }
      });
    }
    // Snapshot is { workouts, templates, takenAt } or, when larger than one
    // 256 KiB doc, { parts: ["w0","w1",...], templates, takenAt } with each
    // snapshot/<part> = { workouts: [...] }.
    function ingestSnapshot(d) {
      var parts = Array.isArray(d.parts) ? d.parts : [];
      return Promise.all(parts.map(function (p) {
        try { return db.doc('snapshot/' + p).get().then(function (s) { return s.exists ? (s.data() || {}).workouts : []; }, function () { return []; }); }
        catch (e) { return Promise.resolve([]); }
      })).then(function (lists) {
        mergeWorkouts(d.workouts);
        lists.forEach(mergeWorkouts);
        mergeTemplates(d.templates);
        var taken = typeof d.takenAt === 'number' ? d.takenAt : Date.parse(d.takenAt);
        if (status.state !== 'live' && !isNaN(taken) && (status.storedAt == null || taken > status.storedAt)) {
          setStatus({ storedAt: taken, message: status.message, needsApproval: status.needsApproval });
        }
        emit();
      });
    }

    /* ---------- live (mcp) ---------- */
    function readTool(tool, input) {
      var tries = 0;
      function attempt() {
        return mcp.callTool(SERVER, tool, input, { cache: CACHE_OPTS }).catch(function (e) {
          if (e && e.retryable && tries++ === 0) {
            return jitter((e.retryAfterMs || 0) + 300 + Math.random() * 1200).then(attempt);
          }
          throw e;
        });
      }
      return attempt();
    }
    function payloadOf(result) {
      var p = result && result.payload;
      if (typeof p === 'string') { try { p = JSON.parse(p); } catch (_) { p = null; } }
      return p && typeof p === 'object' ? p : null;
    }
    function handlePage1(result) {
      var p = payloadOf(result);
      if (!p) return Promise.resolve();
      var cache = result.cache;
      var knownBefore = Object.create(null);
      Object.keys(byId).forEach(function (k) { knownBefore[k] = 1; });
      var page = p.workouts || [];
      var overlap = page.some(function (w) { return w && knownBefore[w.id]; });
      mergeWorkouts(page);
      setStatus({
        storedAt: cache ? cache.storedAt : now(),
        state: cache && cache.revalidating ? 'refreshing' : 'live',
      });
      emit(true);
      var more = !overlap && page.length > 0 && (p.page_count || 1) > 1;
      return (more ? backfill(p.page_count, knownBefore) : Promise.resolve()).then(lookupTemplates);
    }
    // Pages 2..n until a page holds a workout known before page 1 arrived.
    function backfill(pageCount, knownBefore) {
      if (backfilling) return Promise.resolve();
      backfilling = true;
      var p = 2;
      function step() {
        if (p > Math.min(pageCount, MAX_PAGES)) return Promise.resolve();
        return readTool('get_user_workouts', { page: p, pageSize: PAGE_SIZE }).then(function (r) {
          var pl = payloadOf(r);
          var ws = (pl && pl.workouts) || [];
          var hit = ws.some(function (w) { return w && knownBefore[w.id]; });
          mergeWorkouts(ws);
          emit();
          if (pl && pl.page_count) pageCount = pl.page_count;
          p++;
          if (hit || !ws.length) return;
          return step();
        });
      }
      return step().catch(handleError).then(function () { backfilling = false; });
    }
    function lookupTemplates() {
      if (!mcp) return Promise.resolve();
      var need = Object.create(null); // templateId -> title
      Object.keys(byId).forEach(function (k) {
        (byId[k].exercises || []).forEach(function (ex) {
          var id = ex && ex.exercise_template_id;
          if (id && !templates[id] && !lookedUp[id] && ex.title) need[id] = ex.title;
        });
      });
      var ids = Object.keys(need);
      if (!ids.length) return Promise.resolve();
      ids.forEach(function (id) { lookedUp[id] = 1; });
      var titles = []; ids.forEach(function (id) { if (titles.indexOf(need[id]) < 0) titles.push(need[id]); });
      return readTool('search_hevy_exercises', { queries: titles }).then(function (r) {
        var pl = payloadOf(r);
        var searches = (pl && pl.searches) || {};
        var added = false;
        ids.forEach(function (id) {
          var s = searches[need[id]];
          var res = (s && s.results) || [];
          var hit = res.filter(function (x) { return x && x.id === id; })[0] ||
            res.filter(function (x) { return x && String(x.title).toLowerCase() === String(need[id]).toLowerCase(); })[0];
          if (!hit) return;
          templates[id] = {
            title: hit.title || need[id],
            primary: hit.primary_muscle_group || null,
            secondary: hit.secondary_muscle_groups || [],
            equipment: hit.equipment || null,
          };
          added = true;
        });
        if (added) emit();
      }, function (e) {
        ids.forEach(function (id) { if (e && e.retryable) delete lookedUp[id]; });
        report(e);
      });
    }
    function handleError(e) {
      var code = (e && e.code) || 'upstream_error';
      if (code === 'user_changed') { stop(); return; }
      if (code === 'approval_required') {
        setStatus({ state: 'offline', message: MESSAGES.approval_required, needsApproval: true });
        return;
      }
      if (MESSAGES[code]) { setStatus({ state: 'offline', message: MESSAGES[code] }); return; }
      if (code in LIFECYCLE) {
        setStatus({ state: Object.keys(byId).length ? 'snapshot' : 'offline', message: MESSAGES.lifecycle });
        return;
      }
      // Transient / tool / unknown: keep last data, flag it.
      setStatus({ state: 'offline', message: MESSAGES.transient });
    }
    function startLive() {
      setStatus({ state: 'refreshing' });
      var retried = false;
      try {
        unsubs.push(mcp.watchTool(SERVER, 'get_user_workouts', { page: 1, pageSize: PAGE_SIZE }, function (ev) {
          if (ev.type === 'data') {
            handlePage1(ev.result).catch(report);
          } else {
            var e = ev.error || {};
            handleError(e);
            // A retryable failure: one nudge per refresh, with jitter.
            if (e.retryable && !retried && mcp.invalidate) {
              retried = true;
              jitter((e.retryAfterMs || 0) + 500 + Math.random() * 1500).then(function () {
                return mcp.invalidate(SERVER, 'get_user_workouts', { page: 1, pageSize: PAGE_SIZE });
              }).catch(function () {});
            }
          }
        }, { cache: CACHE_OPTS, refetchInterval: REFETCH_MS }));
      } catch (e) { report(e); handleError({ code: 'bad_request' }); }
    }
    function approve() {
      if (!mcp || approving) return Promise.resolve(false);
      approving = true;
      return mcp.callTool(SERVER, 'get_user_workouts', { page: 1, pageSize: PAGE_SIZE }, { cache: { staleTime: CACHE_OPTS.staleTime, gcTime: CACHE_OPTS.gcTime, refresh: true } })
        .then(function (r) { return handlePage1(r).then(function () { return true; }); }, function (e) { handleError(e); return false; })
        .then(function (ok) { approving = false; return ok; });
    }

    /* ---------- per-user state (goals, seen, overrides) ---------- */
    function normalizeState(d) {
      var o = d && d.overrides, overrides = {};
      if (o && typeof o === 'object' && !Array.isArray(o)) {
        Object.keys(o).forEach(function (k) { if (o[k] != null) overrides[k] = o[k]; });
      }
      return {
        goals: Array.isArray(d && d.goals) ? d.goals.slice() : [],
        seen: Array.isArray(d && d.seen) ? d.seen.slice() : [],
        overrides: overrides,
      };
    }
    // onSeen only once seen has really loaded (never from cache / no db); onOverrides once state settled.
    function syncSideCallbacks() {
      if (stateLoaded) {
        var s = JSON.stringify(userState.seen);
        if (s !== sentSeen) { sentSeen = s; call(h.onSeen, userState.seen.slice()); }
      }
      if (stateSettled) {
        var o = JSON.stringify(userState.overrides);
        if (o !== sentOverrides) { sentOverrides = o; call(h.onOverrides, clone(userState.overrides)); }
      }
    }
    function startUserState() {
      stateReady = new Promise(function (resolve) {
        if (!db || !uid) { resolve(); return; }
        var settled = false;
        var timer = setTimeout(done, opts.dbTimeoutMs || 10000);
        function done() { if (!settled) { settled = true; clearTimeout(timer); resolve(); } }
        try { stateRef = db.doc('data/users/' + uid + '/state'); } catch (e) { report(e); stateRef = null; done(); return; }
        unsubs.push(stateRef.onSnapshot(function (snap) {
          var d = snap && snap.exists ? snap.data() || {} : null;
          var pending = !!(snap && snap.metadata && snap.metadata.hasPendingWrites);
          var fromCache = !!(snap && snap.metadata && snap.metadata.fromCache);
          if (!pending) {
            var incoming = normalizeState(d);
            serverJson = d ? JSON.stringify(incoming) : null;
            if (!fromCache) stateLoaded = true;
            if (JSON.stringify(incoming) !== JSON.stringify(userState)) {
              var goalsChanged = JSON.stringify(incoming.goals) !== JSON.stringify(userState.goals);
              userState = incoming;
              if (goalsChanged) call(h.onGoals, userState.goals.slice());
            }
            syncSideCallbacks();
          }
          if (!fromCache) done();
        }, function () { stateRef = null; done(); }));
      }).then(function () { stateSettled = true; syncSideCallbacks(); });
      return stateReady;
    }
    function persist() {
      var body = clone(userState);
      var json = JSON.stringify(body);
      writeChain = writeChain.then(function () {
        if (!stateRef || json === serverJson) return;
        return stateRef.set(body).then(function () { serverJson = json; }, function (e) {
          report(e);
          if (e && e.code === 'invalid_argument') stateRef = null; // view-only: stop trying
        });
      });
      return writeChain;
    }
    function mutate(fn) {
      return (stateReady || Promise.resolve()).then(function () {
        var before = JSON.stringify(userState);
        var goalsBefore = JSON.stringify(userState.goals);
        var result = fn();
        if (JSON.stringify(userState) === before) return result;
        if (JSON.stringify(userState.goals) !== goalsBefore) call(h.onGoals, userState.goals.slice());
        syncSideCallbacks();
        return persist().then(function () { return result; });
      });
    }
    var goals = {
      add: function (goal) {
        return mutate(function () {
          var g = {};
          Object.keys(goal || {}).forEach(function (k) { g[k] = goal[k]; });
          if (!g.id) g.id = 'g' + now().toString(36) + Math.random().toString(36).slice(2, 6);
          if (!g.createdAt) g.createdAt = new Date(now()).toISOString();
          userState = { goals: userState.goals.concat([g]), seen: userState.seen, overrides: userState.overrides };
          return g;
        });
      },
      update: function (id, patch) {
        return mutate(function () {
          userState = {
            goals: userState.goals.map(function (g) {
              if (g.id !== id) return g;
              var n = {}; Object.keys(g).forEach(function (k) { n[k] = g[k]; });
              Object.keys(patch || {}).forEach(function (k) { if (k !== 'id') n[k] = patch[k]; });
              return n;
            }),
            seen: userState.seen,
            overrides: userState.overrides,
          };
        });
      },
      remove: function (id) {
        return mutate(function () {
          userState = { goals: userState.goals.filter(function (g) { return g.id !== id; }), seen: userState.seen, overrides: userState.overrides };
        });
      },
    };
    function markSeen(ids) {
      return mutate(function () {
        var seen = userState.seen.slice();
        (ids || []).forEach(function (id) { if (id && seen.indexOf(id) < 0) seen.push(id); });
        if (seen.length > SEEN_CAP) seen = seen.slice(seen.length - SEEN_CAP);
        userState = { goals: userState.goals, seen: seen, overrides: userState.overrides };
      });
    }
    var overrides = {
      // pattern null/undefined removes the override for that template.
      set: function (templateId, pattern) {
        return mutate(function () {
          if (!templateId) return;
          var next = {};
          Object.keys(userState.overrides).forEach(function (k) { next[k] = userState.overrides[k]; });
          if (pattern != null) next[templateId] = pattern; else delete next[templateId];
          userState = { goals: userState.goals, seen: userState.seen, overrides: next };
        });
      },
    };

    /* ---------- boot ---------- */
    function stop() { unsubs.splice(0).forEach(function (u) { try { u(); } catch (_) {} }); }
    function use(name) {
      var c = root.claude;
      if (!c || typeof c.use !== 'function') return Promise.resolve(null);
      return Promise.resolve().then(function () { return c.use(name); }).catch(function () { return null; });
    }
    function start(handlers, options) {
      h = handlers || {};
      opts = options || {};
      var cached = loadCache();
      if (cached && cached.storedAt) status = { storedAt: cached.storedAt, state: 'snapshot' };
      emit(true);
      call(h.onStatus, status);

      var pDb = use('db'), pMcp = use('mcp'), pUser = use('user');
      var dbDone = pDb.then(function (d) {
        db = d;
        return d ? startSnapshot() : false;
      });
      var userDone = Promise.all([pDb, pUser]).then(function (r) {
        var u = r[1];
        return u && r[0] ? Promise.resolve(u.id()).catch(function () { return null; }) : null;
      }).then(function (id) { uid = id; return startUserState(); }).then(function () {
        if (!uid || !db) call(h.onGoals, userState.goals.slice());
      });
      var liveDone = pMcp.then(function (m) {
        mcp = m;
        if (m) startLive();
        return dbDone; // look up templates once the snapshot's map is in
      }).then(function () {
        if (!mcp) {
          setStatus({ state: Object.keys(byId).length ? 'snapshot' : 'offline',
            message: Object.keys(byId).length ? undefined : 'No workouts yet — live refresh isn’t available here' });
        }
      });
      return Promise.all([dbDone, userDone, liveDone]).then(function () { return api; });
    }

    var api = { start: start, goals: goals, markSeen: markSeen, overrides: overrides, approve: approve, stop: stop };
    return api;
  }

  var instance = createDataLayer();
  LD.data = {
    start: instance.start,
    goals: instance.goals,
    markSeen: instance.markSeen,
    overrides: instance.overrides,
    approve: instance.approve,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = LD.data;
})();
