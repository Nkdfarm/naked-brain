//! Naked Brain - the cloud closure (FarmBox Tasks on Supabase): opened in js/cloud/db.js, closed in js/cloud/lot-scan.js; shares session, farm, run, DG, TIMERS, show(), $() and el() with every js/cloud/* file -- sign-in session and token refresh. Edit here, then run: python build.py
  // ── session ─────────────────────────────────────────────────────────────
  let session = null;
  try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) {}
  const saveSession = s => {
    session = s ? { ...s, expires_at: Date.now() + (s.expires_in || 3600) * 1000 - 60000 } : null;
    session ? localStorage.setItem(SESSION_KEY, JSON.stringify(session)) : localStorage.removeItem(SESSION_KEY);
    paintAccount();
  };

  async function signIn(email, password) {
    const r = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error_description || d.msg || d.message || 'sign-in failed');
    // somebody else than the last person on this phone, whose session ended by itself (no Sign out): the last
    // person's farm copies are forgotten (what they did not send stays, and goes up under this sign-in, as before)
    let changed = false;
    try { changed = await personChanged(d.user && d.user.id); } catch (e) { changed = false; }
    saveSession(d);
    return { ...d, changed };
  }
  let authWanted = false;    // the session was refused while something else was on screen: the form shows with the list
  // 0.11.146 (review of 16 Nov): the session as this phone's storage holds it now — another window of the app (the
  // installed one and a browser tab) may have refreshed it meanwhile, and the token kept here is then the used one
  const storedSession = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; } };
  addEventListener('storage', e => {
    if (e.key !== SESSION_KEY) return;
    try { session = JSON.parse(e.newValue || 'null'); } catch (x) { return; }
    try { paintAccount(); } catch (x) { /* drawn at the next screen */ }
  });
  let refreshing = null;
  function refresh() {
    refreshing = refreshing || doRefresh().finally(() => { refreshing = null; });
    return refreshing;
  }
  async function doRefresh() {
    // another window refreshed already: its new token is taken, not the used one sent again (which signs out)
    const st = storedSession();
    if (st?.refresh_token && st.refresh_token !== session?.refresh_token) {
      session = st;
      if (!session.expires_at || Date.now() < session.expires_at) return true;
    }
    if (!session?.refresh_token) return false;
    try { return await refreshOnce(); }
    catch (e) {
      // the connection dropped before the answer (not the time limit, not a status): tried once more in two seconds,
      // inside the server's reuse interval — a lost answer had already used the token, and the next try much later
      // was refused and signed the person out
      if (/^\d{3} |no answer in time/.test(String((e && e.message) || ''))) throw e;
      await new Promise(res => setTimeout(res, 2000));
      return refreshOnce();
    }
  }
  async function refreshOnce() {
    if (!session?.refresh_token) return false;
    const sent = session.refresh_token;
    // the same time limit as api() — 45 s for the request and its small answer: a refresh that never answered held
    // every call waiting on it. Cut, it is a network failure like any other: the session is kept (only the server's
    // no ends it, below), and the callers get an error with no status, as when the connection drops.
    const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
    const limit = ctl ? setTimeout(() => { try { ctl.abort(); } catch (e) { /* gone already */ } }, 45000) : null;
    try {
      const r = await fetch(`${URL_BASE}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: sent }),
        ...(ctl ? { signal: ctl.signal } : {})
      });
      // only a refused token ends the session (0.11.55): a 5xx or 429 is the server's trouble, not the worker's
      if (r.status === 400 || r.status === 401 || r.status === 403) {
        // 0.11.146: refused because another window used it first — its newer session is in storage: taken, kept signed in.
        // The session is ended only while storage still holds the refused token.
        const now = storedSession();
        if (now?.refresh_token && now.refresh_token !== sent) { session = now; try { paintAccount(); } catch (e) { /* later */ } return true; }
        saveSession(null);
        // said, and back to the sign-in form, as Naked Heart does: the list used to stay on screen with nothing sent and
        // not a word. Never over an open checklist or task page — there the form comes with the list (showWeek).
        try {
          showToast('Please sign in again — your work is kept on this phone', 'error');
          if (fbOnScreen() && !$('week').classList.contains('hidden')) show('auth', 'Sign in', null); else authWanted = true;
        } catch (e) { /* the app's next start shows the form anyway */ }
        return false;
      }
      if (!r.ok) throw new Error(`${r.status} the sign-in server is busy, try again`);
      saveSession(await r.json());
      return true;
    } catch (e) {
      if (ctl && ctl.signal.aborted && !/^\d{3} /.test(String((e && e.message) || ''))) throw new Error('no answer in time');
      throw e;
    } finally { clearTimeout(limit); }
  }
  // 0.11.118: Capture runs on the person's own session (edge function `capture`) — this is how it asks for it
  window.fbBearer = async () => {
    if (!session) return null;
    try { if (session.expires_at && Date.now() > session.expires_at - 30000) await refresh(); } catch (e) { /* tried */ }
    return session ? { token: session.access_token, apikey: ANON, base: URL_BASE } : null;
  };
  // Every call to Supabase goes through here: it refreshes an expired token once.
  async function api(path, opts = {}, retry = true) {
    if (!session) throw new Error('signed out');
    if (session.expires_at && Date.now() > session.expires_at) await refresh();
    // the refresh was refused and ended the session: said as "signed out", not as a script error on the next line
    if (!session) throw new Error('signed out');
    // a time limit: with signal bars and no throughput a request never answered, and the one flush and the one sync
    // waited on it for minutes — nothing else was sent meanwhile. 45 s for a small request (under 20 kB); 5 minutes
    // for a photo or a report that carries pictures, and longer for a bigger file — the time 2 kB a second needs — so
    // that a slow link still gets it through (a cut request starts again from nothing: with 45 s up to 100 kB and 4 kB a
    // second above, a scouting report on a weak greenhouse link was cut at every pass and never arrived). A caller that brings its own signal keeps it. The error carries no status, so it reads as a network failure
    // everywhere: the outbox row waits and is tried again, never set aside.
    const own = opts.signal || typeof AbortController === 'undefined' ? null : new AbortController();
    const isBlob = typeof Blob !== 'undefined' && opts.body instanceof Blob;
    const bytes = isBlob ? (opts.body.size || 0) : typeof opts.body === 'string' ? opts.body.length : 0;
    const bigBody = isBlob || bytes > 20000;
    const cut = () => { try { own.abort(); } catch (e) { /* gone already */ } };
    let limit = own ? setTimeout(cut, Math.max(bigBody ? 300000 : 45000, Math.round(bytes / 2))) : null;
    let r, said401 = '';
    try {
      r = await fetch(URL_BASE + path, {
        ...opts,
        ...(own ? { signal: own.signal } : {}),
        headers: { apikey: ANON, Authorization: 'Bearer ' + session.access_token,
                   'Content-Type': 'application/json', ...(opts.headers || {}) }
      });
      // the answer has begun, and its body is read under a limit of its own: the first one ended here, and a body
      // that stopped coming held the flush and the sync just the same. Thirty minutes, or the time 2 kB a second needs
      // when the answer says it is longer. Thirty and not ten: a compressed answer does not say its length, and the
      // first whole sync on a weak link must not be cut and start again from nothing. It is one limit for the whole
      // body, not one that starts again with every piece.
      if (own) { clearTimeout(limit); limit = setTimeout(cut, Math.max(1800000, Math.round((Number(r.headers.get('content-length')) || 0) / 2))); }
      // 0.11.146 (review of 16 Nov): Storage says an expired token with a 400 or a 403 ("jwt expired"), not a 401 — a
      // phone whose clock runs behind sent one, and its photos were set aside for good. Refreshed and tried once too.
      const storageNo = retry && (r.status === 400 || r.status === 403) && path.startsWith('/storage/');
      if ((r.status === 401 || storageNo) && retry) {
        // the token is tried again below. What the server said is a few words: five seconds for them, no more — read
        // under the body's long limit, a 401 that stopped coming held the retry, the flush and the sync with it
        if (own) { clearTimeout(limit); limit = setTimeout(cut, 5000); }
        try { said401 = await r.text(); } catch (e) { /* the status says enough */ }
        if (r.status !== 401 && !/jwt expired|exp" claim|exp claim|token is expired|invalid jwt/i.test(said401)) throw new Error(`${r.status} ${said401.slice(0, 160)}`);
      } else {
        if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
        return r.status === 204 ? null : await r.json();
      }
    } catch (e) {
      // cut by the limit: no status on it, so a network failure to everybody; an answer with a status stays what it is
      if (own && own.signal.aborted && !/^\d{3} /.test(String((e && e.message) || ''))) throw new Error('no answer in time');
      throw e;
    } finally { clearTimeout(limit); }
    if (await refresh()) return api(path, opts, false);
    throw new Error(`${r.status} ${said401.slice(0, 160)}`);
  }

  // ── the farm's copies on this phone (17 Nov 2026) ───────────────────────
  // Sign out used to leave the farm on the phone (tasks, procedures, people, the gallery list…), read by whoever signed
  // in next. Only the server's copies go now — what the next sync reads again; never the outbox, a draft, a photo or
  // anything a person wrote (Sign out clears its timers and open checklist itself, as before: wiring.js).
  const FARM_STORES = ['tasks', 'sops', 'versions', 'steps', 'positions', 'traps', 'task_workers', 'workers'];
  const FARM_KV = ['farm', 'me', 'who', 'cursor', 'synced_at', 'sisters', 'wphotos', 'task_times', 'clock', 'feedback_on',
    'scouting_state', 'ipm_threshold', 'gallery_list', 'dg_counts'];
  const FARM_KV_PREFIX = ['dg_map:', 'dg_home:', 'dg_feed:', 'dg_people:', 'dg_cache:', 'log_board:'];
  async function forgetFarm() {
    logForget();                                         // the Log's boards and the form open in it (js/cloud/log/store.js)
    for (const st of FARM_STORES) await tx(st, 'readwrite', s => s.clear());
    const open = await getKV('run_open').catch(() => null);
    const keys = (await tx('kv', 'readonly', s => s.getAllKeys())).map(String).filter(k => FARM_KV.includes(k)
      || FARM_KV_PREFIX.some(x => k.startsWith(x)) || (k === 'timers' && !open));   // a checklist still open keeps its timer
    await tx('kv', 'readwrite', s => keys.forEach(k => s.delete(k)));
  }
  // at a sign-in: another person than the last one on this phone (a session that ended by itself) has the last one's
  // copies forgotten; what was not sent stays and goes up under the new sign-in, as before
  async function personChanged(now) {
    if (!now) return false;
    const prev = await getKV('auth_user').catch(() => null);
    const changed = !!prev && prev !== now;
    if (changed) {
      // the last person's session ended by itself: as Sign out does, the new person does not get their timers or open
      // checklist (its draft stays, and Send everything now sends it) — review of 17 Nov 2026
      await setKV('timers', null).catch(() => {}); TIMERS = {};
      await setKV('run_open', null).catch(() => {});
      await forgetFarm();
    }
    await setKV('auth_user', now);
    return changed;
  }
