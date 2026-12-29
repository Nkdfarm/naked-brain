//! Naked Brain - the cloud closure (FarmBox Tasks on Supabase): opened in js/cloud/db.js, closed in js/cloud/lot-scan.js; shares session, farm, run, DG, TIMERS, show(), $() and el() with every js/cloud/* file -- the Log: its page, Written today, what became of a record, the offer in Digital scouting. Edit here, then run: python build.py
  // ── the Log's page: four buttons, and what I wrote ──
  const LOG_ICONS = { harvest: 'basket', drain: 'drop', spray: 'spray', planting: 'sprout' };
  const logBtn = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
  const logOn = iso => fmtDay(iso).replace(/^(Today|Yesterday|Tomorrow)$/, w => w.toLowerCase());      // a day inside a sentence
  const logSwap = nodes => { const f = document.createDocumentFragment(); nodes.filter(Boolean).forEach(n => f.append(n)); $('log').replaceChildren(f); $('log').dataset.page = LOG.page || ''; };   // (setAppMode reads which page it is)
  // (the painting is not waited for: Back counts as under way until its function ends, and a button tapped meanwhile
  // would open a form without a step of its own to come back from)
  function logHome() {
    LOG.page = 'home'; LOG.f = null; LOG.done = null;
    show('log', 'Log', () => { LOG.page = null; return showWeek(); });
    logPaintHome().catch(e => console.warn('log:', e));
  }
  async function openLog() {
    const units = await dgFarmList();
    if (!units.length) { showToast('No farm on this phone yet — sync when there is signal', 'error'); return; }
    // the unit chosen on the Tasks page, else the one looked at last, else the home one
    const unit = await getKV('unit').catch(() => null);
    LOG.farmId = (units.find(u => u.id === unit) || units.find(u => u.id === LOG.farmId) || units.find(u => farm && u.id === farm.id) || units[0]).id;
    LOG.units = units;
    logHome();
    logSync(60000).catch(() => {});
  }
  async function logPaintHome() {
    const board = await logBoard(LOG.farmId), rows = logOwn(await logRows(), logUid()).filter(r => r.p.farm_id === LOG.farmId), drafts = await logDrafts(LOG.farmId);
    if (LOG.page !== 'home') return;                 // a button was tapped meanwhile
    const out = [];
    if ((LOG.units || []).length > 1) {
      const row = el('div', 'fb-actions log-units');
      LOG.units.forEach(u => { const b = logBtn('fb-btn', u.name, () => { LOG.farmId = u.id; logPaintHome(); }); b.setAttribute('aria-pressed', String(u.id === LOG.farmId)); row.append(b); });
      out.push(row);
    }
    if (!board) out.push(el('div', 'config-hint', navigator.onLine ? 'The bays and crops are not on this phone yet. Try again in a moment.' : 'The bays and crops are not on this phone yet. Connect once, then tap ⟳: after that the Log works without signal.'));
    else if (!board.may_write) out.push(el('div', 'config-hint', 'You can read this farm, not write in its log.'));
    else {
      const grid = el('div', 'log-kinds');
      Object.keys(LOG_KINDS).filter(k => k !== 'planting' || board.may_plant).forEach(k => {
        const b = logBtn('log-kind', `{i:${LOG_ICONS[k]}}`, () => logOpen(k));
        b.append(el('b', null, LOG_KINDS[k].word));
        if (drafts.has(k)) b.append(el('small', null, 'not finished'));
        grid.append(b);
      });
      out.push(grid);
    }
    const mine = (board && board.mine) || [];
    out.push(el('div', 'fb-sec log-h', 'Written today'));
    if (!rows.length && !mine.length) out.push(el('div', 'config-hint', 'Nothing yet.'));
    rows.forEach(r => out.push(logCard({ ...(r.p.view || {}), kind: r.p.kind }, r.dead ? ['Not accepted', 'late'] : ['waiting to send', 'wait'], () => logDone(r.id))));
    const max = LOG.all ? mine.length : 8;
    mine.slice(0, max).forEach(m => out.push(logCard({ ...m, bay: logRecBay(m, board) }, null, () => logFix(m))));
    if (mine.length > max) out.push(logBtn('fb-btn log-more', `Show all ${mine.length}`, () => { LOG.all = true; logPaintHome(); }));
    logSwap(out);
  }
  function logRecBay(m, board) {
    const of = id => { const z = ((board && board.zones) || []).find(x => x.id === id); return z ? logBay(z) : null; };
    if (m.kind === 'spray') return [...(m.zone_ids || []).map(of), (logGone(m.zone_ids, m.zones, board && board.zones) || {}).label].filter(Boolean).join(', ') || (m.zones || []).join(', ');
    return of(m.zone_id) || (m.zone_name ? logBay({ name: m.zone_name }) : m.zone) || '';
  }
  function logCard(r, chip, onTap) {
    const w = logWords(r), b = logBtn('fb-card log-card', null, onTap), body = el('div', 'fb-body');
    body.append(el('div', 'fb-name', w.title), el('div', 'fb-meta', [r.day ? fmtDay(r.day) : null, w.meta].filter(Boolean).join(' · ')));
    b.append(body);
    if (chip) b.append(el('span', 'fb-chip ' + chip[1], chip[0]));
    return b;
  }
  // a record the server has: corrected and removed there, so with signal only
  function logFix(m) {
    if (!m.may_fix) { showToast('A manager corrects it from here on', 'info'); return; }
    if (!navigator.onLine) { showToast('Correcting a sent record needs a connection', 'error'); return; }
    logOpen(m.kind, { rec: m });
  }

  // ── what became of a record: sent (and what it says), waiting, or not accepted ──
  // `ref`: the record's own id on this phone. The page is drawn again when the flush has sent it or was refused.
  async function logDone(ref, given) {
    if (!logOnScreen()) { LOG.page = null; LOG.f = null; return; }      // left meanwhile: the record is in the outbox, or sent
    if (LOG.page === 'home') show('log', 'Log', logHome);     // from the list: a step of its own; from a form: in its place
    LOG.page = 'done'; LOG.f = null; LOG.done = { ref, since: Date.now(), ...(given || {}) };
    window.scrollTo(0, 0);
    await logPaintDone();
  }
  const LOG_SAY = { act: 'fb-hold', watch: 'log-note watch', check: 'log-note' };
  async function logPaintDone() {
    const D = LOG.done;
    if (!D) return;
    const row = D.res ? null : logOwn(await logRows(), logUid()).find(r => r.id === D.ref) || null, known = LOG.results.get(D.ref) || {};
    if (LOG.done !== D || LOG.page !== 'done') return;
    const res = D.res || (!row && known.state === 'sent' ? known.res : null);
    const state = res ? 'sent' : !row ? 'gone' : row.dead ? 'aside' : known.state === 'wait' || !navigator.onLine || Date.now() - D.since > 8000 ? 'wait' : 'sending';
    if (row) { D.kind = row.p.kind; D.farmId = row.p.farm_id; D.p = row.p; }
    const board = await logBoard(D.farmId || LOG.farmId), out = [], acts = el('div', 'log-acts');
    const hero = el('div', 'hero');
    hero.append(el('h1', null, { sent: 'Saved', sending: 'Sending…', wait: 'Kept on this phone', aside: 'Not accepted', gone: 'Sent' }[state]));
    out.push(hero);
    const view = res ? { ...res, bay: logRecBay(res, board) } : { ...((D.p && D.p.view) || {}), kind: D.kind };
    const w = logWords(view), card = el('div', 'fb-step');
    card.append(el('h4', null, w.title), el('div', 'fb-meta', [view.day ? fmtDay(view.day) : null, w.meta].filter(Boolean).join(' · ')));
    if (state !== 'gone') out.push(card);
    if (state === 'wait') out.push(el('div', 'log-note', 'It goes up by itself when there is signal. It can be corrected once it is sent.'));
    if (state === 'aside') out.push(el('div', 'fb-hold', logWhy(row.error)));
    if (res) logSaid(res).forEach(([level, text]) => out.push(el('div', LOG_SAY[level] || 'log-note', text)));
    if (state === 'aside') {
      acts.append(logBtn('btn btn-primary btn-lg btn-block', 'Correct it', () => logOpen(row.p.kind, { row })),
        logBtn('btn btn-block', 'Try again', async () => {
          LOG.results.delete(D.ref); D.since = Date.now();
          const now = await outboxRow(D.ref);
          if (now) await putAll('outbox', [{ ...now, dead: false }]);
          await logPaintDone(); await flush().catch(() => {}); logPaintDone();
        }),
        logBtn('btn btn-danger btn-block', 'Remove from this phone', async () => {
          if (!await askSheet({ title: 'Remove this record?', text: `${logRowName(row.p)}\n\nIt was never saved on the farm: removed here, it is gone.`, yes: 'Remove it', no: 'Keep it', danger: true })) return;
          await del('outbox', D.ref); paintFoot(); history.back();
        }));
    } else {
      acts.append(logBtn('btn btn-primary btn-lg btn-block', 'Done', () => history.back()));
      if (!D.edited && D.kind && !D.only) acts.append(logBtn('btn btn-block', { harvest: 'Another harvest', drain: 'Another bay', spray: 'Another spray', planting: 'Another planting' }[D.kind], () => logOpen(D.kind)));
    }
    out.push(acts);
    logSwap(out);
    if (state === 'sending') setTimeout(() => { if (LOG.done === D && LOG.page === 'done') logPaintDone(); }, 8200);
  }
  // what the server answered, as [level, text]
  function logSaid(r) {
    if (r.kind === 'drain') return (r.say || []).map(s => [s.level, s.text]);
    if (r.kind === 'harvest') return (r.flags || []).map(f => [f.code === 'hold' ? 'act' : 'watch', f.text]);
    if (r.kind === 'spray') return (r.products || []).filter(p => p.phi_unknown || p.phi_days > 0)
      .map(p => ['watch', p.phi_unknown ? `${p.name}: days to wait before picking not known, read the label` : `${p.name}: no picking for ${p.phi_days} day${p.phi_days === 1 ? '' : 's'}`]);
    return [];
  }
  // the flush sent or failed something: the page on screen follows
  function logRepaint() {
    if (!logOnScreen()) return;
    if (LOG.page === 'home') logPaintHome().catch(() => {}); else if (LOG.page === 'done') logPaintDone().catch(() => {});
  }

  // ── the offer in Digital scouting: a bay whose walk is finished, that drains and has no reading today ──
  // A line with two buttons in the zone's page; "Not today" and it is not said again that day.
  async function logDrainOffer(farmId, zoneId) {
    try {
      const day = todayISO(), board = await logBoard(farmId), zone = ((board && board.zones) || []).find(z => z.id === zoneId);
      if (!zone || !board.may_write) return null;
      const off = await getKV('log_offer_off');
      if (off && off.day === day && (off.ids || []).includes(zoneId)) return null;
      if (!logNoDrain(zone, day, (await logRows()).filter(r => !r.dead).map(r => r.p))) return null;
      const box = el('div', 'log-offer');
      box.append(el('span', null, `${logBay(zone)} has no drain reading today`));
      box.append(logBtn('fb-btn', 'Add it', () => {
        LOG.farmId = farmId;
        const unit = { ...(DG.unitKey || {}) };
        logOpen('drain', { zoneId, ret: async () => {
          LOG.page = null; LOG.f = null; LOG.done = null;
          DG.page = 'zone'; DG.unitKey = unit;
          show('task', dgUnit(unit.farmId, unit.unitId)?.name || 'Zone', () => dgLeaveZone());
          await dgPaintZone(); dgTick();
        } });
      }), logBtn('fb-btn log-off', '✕', async () => {
        box.remove();
        const now = await getKV('log_offer_off').catch(() => null);
        await setKV('log_offer_off', { day, ids: [...(now && now.day === day ? now.ids || [] : []), zoneId] }).catch(() => {});
      }));
      box.lastChild.setAttribute('aria-label', 'Not today'); box.lastChild.title = 'Not today';
      return box;
    } catch (e) { return null; }
  }
