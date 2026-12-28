//! Naked Brain - the cloud closure (FarmBox Tasks on Supabase): opened in js/cloud/db.js, closed in js/cloud/lot-scan.js; shares session, farm, run, DG, TIMERS, show(), $() and el() with every js/cloud/* file -- the Log: the farm's board kept on this phone, its records in the outbox. Edit here, then run: python build.py
  // ── the Log's board (log_board: bays, crops, products, my records) ──
  // One kept copy per farm (KV log_board:<farm>), so that every form works without signal. It is read at every sync a
  // person asks for, after a record of this phone went up, and by the minute's quiet sync when the copy is older than
  // five minutes: the board is a heavier read than sync_since, and every phone of the farm asks for it.
  const LOG = { farmId: null, page: null, f: null, done: null, boards: new Map(), results: new Map(), landed: 0, reading: null, soon: null, saving: false, drafting: null };
  const logUid = () => (session && session.user && session.user.id) || '';
  // another person, or nobody: nothing of the last one stays in memory (forgetFarm, js/cloud/session.js)
  function logForget() {
    if (logDraftT) logDraftNow();                      // typed a moment ago: kept, under its own person's key
    clearTimeout(LOG.soon);
    LOG.boards.clear(); LOG.results.clear();
    Object.assign(LOG, { farmId: null, page: null, f: null, done: null, units: null, all: false });
  }
  const LOG_FRESH = 5 * 60000;
  const logBoardKey = id => 'log_board:' + id;
  async function logBoard(id) {
    if (!LOG.boards.has(id)) { const kept = await getKV(logBoardKey(id)).catch(() => null); if (kept && kept.board) LOG.boards.set(id, kept); }
    return (LOG.boards.get(id) || {}).board || null;
  }
  async function logKeepBoard(id, board, at) {
    const kept = { board, at };
    LOG.boards.set(id, kept);
    try { await setKV(logBoardKey(id), kept); } catch (e) { console.warn('the log board was not kept', e); }
  }
  function logSync(maxAge = 0) {
    LOG.reading = LOG.reading || logReadBoards(maxAge).finally(() => { LOG.reading = null; });
    return LOG.reading;
  }
  async function logReadBoards(maxAge) {
    if (!session || !navigator.onLine) return;
    const uid = logUid();
    for (const f of await dgFarmList()) {
      await logBoard(f.id);
      if (maxAge && Date.now() - ((LOG.boards.get(f.id) || {}).at || 0) < maxAge) continue;
      const asked = Date.now();
      try {
        const b = await api('/rest/v1/rpc/log_board', { method: 'POST', body: JSON.stringify({ p_farm: f.id }) });
        if (uid !== logUid()) return;                   // somebody else signed in meanwhile: this is the last person's
        if (!b || !Array.isArray(b.zones)) continue;
        // a record landed while this was read: it may not be in it, so it is read again (logSoon), not written over
        if (LOG.landed >= asked) { logSoon(); continue; }
        await logKeepBoard(f.id, b, asked);
      } catch (e) { if (logCode(e) !== 'PGRST202') console.warn('log_board:', e); }   // the kept copy stays; an older server has none
    }
    if (logOnScreen() && LOG.page === 'home') await logPaintHome();
  }
  function logSoon() { clearTimeout(LOG.soon); LOG.soon = setTimeout(() => logSync().catch(() => {}), 1500); }
  const logOnScreen = () => !!LOG.page && !$('log').classList.contains('hidden');

  // ── its records in the outbox ──
  // the rows still on this phone, the newest first (one row in memory at a time: scan, as the other lists)
  const logRows = async () => (await scan('outbox', r => (r.payload && r.payload.__log ? { id: r.id, dead: !!r.dead, error: r.error || '', at: r.at || 0, p: r.payload } : undefined)))
    .sort((a, b) => b.at - a.at);
  const logRowSaid = r => !!r.dead || (r.payload && r.payload.__log ? !!r.error && logFate(r.error) === 'aside' : refusedForGood({ message: r.error }));
  // what a record is called in Send everything now and in the footer's lists
  const logRowName = p => { const w = logWords({ ...(p.view || {}), kind: p.kind }); return [w.title, w.meta, p.view && p.view.day ? fmtDay(p.view.day) : null].filter(Boolean).join(', '); };
  // the flush sends one: the call, then what the server made of it goes on the kept board at once
  async function logSendRow(p) {
    const res = await api('/rest/v1/rpc/' + p.rpc, { method: 'POST', body: JSON.stringify({ p: p.args }) });
    LOG.landed = Date.now();
    LOG.results.set(p.client_run_id, { state: 'sent', res });
    try { await logOnBoard(p.farm_id, res); } catch (e) { console.warn('the log board was not updated', e); }
    logSoon();
  }
  function logFailed(p, e, dead) { LOG.results.set(p.client_run_id, { state: dead ? 'aside' : 'wait', error: String((e && e.message) || e || '') }); }
  async function logOnBoard(farmId, res, goneId) {
    const b = await logBoard(farmId);
    if (!b) return;
    const id = goneId || (res && res.id);
    const mine = (b.mine || []).filter(x => x.id !== id);
    if (res && res.kind !== 'planting') mine.unshift(res);          // the server lists no planting among one's own records
    b.mine = mine;
    if (res && res.kind === 'drain') {
      const z = (b.zones || []).find(x => x.id === res.zone_id);
      if (z && (!z.last_drain || String(res.at) >= String(z.last_drain.at))) z.last_drain = res;
    }
    // its days to wait are in the bays' holds only at the next reading: until then the harvest form says it from here
    b.new_sprays = (b.new_sprays || []).filter(x => x.id !== id);
    if (res && res.kind === 'spray') b.new_sprays.unshift(res);
    if (res && res.kind === 'spray' && (!b.last_spray || String(res.at) >= String(b.last_spray.at))) b.last_spray = res;
    await logKeepBoard(farmId, b, (LOG.boards.get(farmId) || {}).at || 0);
  }

  // ── a form half filled stays on the phone (KV logdraft:<person>:<farm>:<kind>), until it is saved or cleared ──
  const logDraftKey = f => ['logdraft', f.uid, f.farmId, f.kind, f.only || ''].join(':');
  let logDraftT = null;
  const logDraftNow = () => {
    clearTimeout(logDraftT); logDraftT = null;
    const f = LOG.f;
    if (!f || f.id || f.redo || !f.touched || LOG.saving) return LOG.drafting;
    // (kept in LOG.drafting: Save waits for it, or this write could land after the draft was taken away)
    return LOG.drafting = setKV(logDraftKey(f), { ref: f.ref, v: f.v, kept: Date.now() }).catch(e => console.warn('log draft not saved', e));
  };
  function logTouched() {
    const f = LOG.f;
    // the first thing typed in a new form gives it its day (it may have been open since yesterday, empty)
    if (f && !f.touched) { f.touched = true; if (!f.id && !f.redo) { f.v.day = todayISO(); if (f.dayBox) f.dayBox.value = f.v.day; } }
    clearTimeout(logDraftT); logDraftT = setTimeout(logDraftNow, 250);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (logDraftT) logDraftNow(); return; }
    // back on another day with a form open: what was typed keeps its day, and says so
    const f = LOG.f;
    if (f && f.shown !== todayISO() && logOnScreen()) { if (!f.touched && !f.id && !f.redo) f.v.day = todayISO(); else f.again = true; logPaintForm(); }
  });
  // the kinds with a form started on this farm; a draft nobody came back to for two weeks goes
  async function logDrafts(farmId) {
    const uid = logUid(), out = new Set(), old = Date.now() - 14 * 86400000;
    try {
      for (const [id, kept] of await scan('kv', r => [r.id, (r.v && r.v.kept) || 0], IDBKeyRange.bound('logdraft:', 'logdraft:\uffff'))) {
        if (kept < old) { await del('kv', id); continue; }
        const [, u, f, kind, only] = String(id).split(':');
        if (u === uid && f === farmId) out.add(kind);
      }
    } catch (e) { /* no mark on the buttons */ }
    return out;
  }
  // for Send everything now: this person's forms not saved yet, each with its farm and bay, and where it is opened again.
  // Somebody else's are theirs to finish: the Log opens only one's own
  // the bay of a draft begun from Digital scouting, for the same form opened from the Log
  async function logOnlyDraft(f) {
    const pre = ['logdraft', f.uid, f.farmId, f.kind, ''].join(':');
    return (await scan('kv', r => String(r.id).slice(pre.length), IDBKeyRange.bound(pre, pre + '\uffff'))).find(Boolean) || null;
  }
  async function logUnsaved() {
    const uid = logUid(), farms = await dgFarmList(), out = [];
    for (const [id, v] of await scan('kv', r => [r.id, (r.v && r.v.v) || {}], IDBKeyRange.bound('logdraft:', 'logdraft:\uffff'))) {
      const [, u, farmId, kind, only] = String(id).split(':'), unit = farms.find(x => x.id === farmId);
      if (u !== uid || !unit || !LOG_KINDS[kind]) continue;
      const b = await logBoard(farmId);
      if (!b || !b.may_write || (kind === 'planting' && !b.may_plant)) continue;
      const bays = (v.zones || [only || v.zone]).map(z => b.zones.find(x => x.id === z)).filter(Boolean).map(logBay).join(', ');
      out.push(`Not saved yet: ${[LOG_KINDS[kind].word, bays, farms.length > 1 ? unit.name : null].filter(Boolean).join(' · ')}. Open the Log and press Save.`);
    }
    return out;
  }
