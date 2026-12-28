//! Naked Brain - the cloud closure (FarmBox Tasks on Supabase): opened in js/cloud/db.js, closed in js/cloud/lot-scan.js; shares session, farm, run, DG, TIMERS, show(), $() and el() with every js/cloud/* file -- the Log: the four forms. Edit here, then run: python build.py
  // ── the four forms ──
  // LOG.f: { kind, farmId, uid, ref, v (what is typed), board, rows (the outbox, for the sprays), id + rec (a sent record
  // being corrected), redo (a refused one), again (reopened, or open since another day: its day is said), gone (logGone),
  // only (opened from Digital scouting), touched }. A choice (a bay, a crop) draws the form again; typing only moves the
  // figures under it (live), so the keyboard never closes.
  async function logOpen(kind, { rec = null, row = null, zoneId = null, ret = null } = {}) {
    const farmId = row ? row.p.farm_id : LOG.farmId, board = await logBoard(farmId);
    if (!board) { showToast('The bays and crops are not on this phone yet — sync when there is signal', 'error'); return; }
    const f = { kind, farmId, board, uid: logUid(), ref: uuid(), v: {}, only: zoneId || null, rows: (await logRows().catch(() => [])).map(r => r.p) };
    if (row) {
      const day = (row.p.form || {}).day || (row.p.view || {}).day || todayISO();
      Object.assign(f, { ref: row.id, redo: true, v: logAgain(kind, row.p.form, board, day), at: row.p.args.at || null, at_day: day, again: true });
      if (kind === 'spray') f.gone = logGone(f.v.zones, (row.p.view || {}).codes, board.zones);
    }
    else if (rec) Object.assign(f, { id: rec.id, rec, v: logFromRecord(kind, rec, board) });
    else {
      f.v = await logBlank(kind, board);
      let kept = await getKV(logDraftKey(f)).catch(() => null);
      // a form begun from Digital scouting is finished from here too: its offer may be gone (the bay read by somebody else, the next day)
      if (!zoneId && !(kept && kept.v)) { const z = await logOnlyDraft(f).catch(() => null); if (z) { f.only = z; kept = await getKV(logDraftKey(f)).catch(() => null); } }
      if (kept && kept.v) {
        f.v = { ...f.v, ...logAgain(kind, kept.v, board, farmDay(kept.kept)) }; f.touched = f.again = true;
        // a draft whose record is in the outbox, or went, is a new record: under the old id the server would answer with that one
        if (kept.ref && !LOG.results.has(kept.ref) && !await outboxRow(kept.ref)) f.ref = kept.ref;
        if (kind === 'spray') f.gone = logGone(f.v.zones, [], board.zones);
      }
      if (zoneId && !f.v.zone) logPickBay(f, zoneId);
    }
    const title = rec || row ? `Correct · ${LOG_KINDS[kind].word}` : LOG_KINDS[kind].word;
    if (rec && kind === 'spray') f.gone = logGone(rec.zone_ids, rec.zones, board.zones);
    const inPlace = logOnScreen() && (LOG.page === 'done' || LOG.page === 'form');      // (it may be behind another page)
    LOG.page = 'form'; LOG.f = f; LOG.done = null; LOG.saving = false;
    // Back keeps what is typed (logDraftNow), and goes where the form was opened from
    if (inPlace) $('title').textContent = title;
    else show('log', title, async () => { await logDraftNow(); return ret ? ret() : logHome(); });
    window.scrollTo(0, 0);
    logPaintForm();
  }
  const logZones = f => f.kind === 'drain' ? f.board.zones.filter(z => z.drain) : f.kind === 'planting' ? f.board.zones.filter(z => (z.positions || []).length) : f.board.zones;
  const logZone = f => (f.board.zones || []).find(z => z.id === f.v.zone) || null;
  const logStanding = f => ((logZone(f) || {}).crops || []).find(c => c.crop_id === f.v.crop) || null;
  async function logBlank(kind, board) {
    const day = todayISO();
    if (kind === 'harvest') return { zone: null, crop: null, plan: null, q: {}, waste: '', src: 'weighed', final: false, day };
    if (kind === 'drain') return { zone: null, drippers_in: '1', drippers_out: '1', day };
    if (kind === 'planting') return { zone: null, position: null, crop: null, rows: [{ cultivar: '', plants: '' }], day };
    const me = await getKV('me').catch(() => null);
    const name = ((await all('workers').catch(() => [])).find(w => w.id === me) || {}).name || '';
    return { zones: [], tanks: '', tank_l: logFmt((board.last_spray || {}).tank_l), products: [], operator: name, reason: '', method: 'spray', day };
  }
  // a sent record as its form: everything it holds, since a correction replaces it whole
  function logFromRecord(kind, r, board) {
    if (kind === 'harvest') {
      const lines = r.lines || [], q = {};
      lines.forEach(l => { q[l.cultivar] = { kg: logFmt(l.kg), pieces: logFmt(l.pieces), reject_pieces: l.reject_pieces ?? null }; });
      if (!lines.length) q[''] = { kg: logFmt(r.kg), pieces: logFmt(r.pieces) };
      return { zone: r.zone_id || null, crop: r.crop_id || null, plan: r.crop_plan_id || null, q, waste: logFmt(r.waste_kg), src: r.weight_source === 'average' ? 'average' : 'weighed', day: r.day,
               other: !!r.crop_id && !(((board.zones || []).find(z => z.id === r.zone_id) || {}).crops || []).some(c => c.crop_id === r.crop_id) };
    }
    if (kind === 'drain') return { zone: r.zone_id, day: r.day, note: r.note || null, drippers_in: logFmt(r.drippers_in) || '1', drippers_out: logFmt(r.drippers_out) || '1',
      ...Object.fromEntries(LOG_DRAIN.map(([k]) => [k, logFmt(r[k])])) };
    return { ...logRepeat(r, board.zones), zones: [...(r.zone_ids || [])], operator: r.operator || '', day: r.day, note: r.note || null };
  }
  function logPickBay(f, id) {
    const v = f.v; v.zone = id;
    const z = logZone(f) || {};
    if (f.kind === 'drain') { const d = z.last_drain || {}; v.drippers_in = logFmt(d.drippers_in) || '1'; v.drippers_out = logFmt(d.drippers_out) || '1'; }
    if (f.kind === 'harvest') { v.other = !(z.crops || []).length; logPickCrop(f, (z.crops || []).length === 1 ? z.crops[0].crop_id : null); }
    if (f.kind === 'planting') v.position = (z.positions || []).length === 1 ? z.positions[0].id : null;
  }
  function logPickCrop(f, id) {
    f.v.crop = id; f.v.final = false;
    f.v.plan = (logStanding(f) || {}).plan_id || null;
  }
  // the lines of a harvest: the cultivars standing there; one line when the board knows none, or when the record being
  // corrected was written as one weight
  function logNames(f) {
    const cv = ((logStanding(f) || {}).cultivars || []).map(c => c.name), r = f.rec;
    if (r && r.crop_id === f.v.crop) { const had = (r.lines || []).map(l => l.cultivar); return had.length ? [...new Set([...had, ...cv])] : ['']; }
    return cv.length ? cv : [''];
  }

  // ── the parts ──
  const logSec = (title, ...nodes) => { const s = el('section', 'log-sec'); if (title) s.append(el('div', 'fb-sec', title)); nodes.filter(Boolean).forEach(n => s.append(n)); return s; };
  // one field, its label above it; o: the object that holds it, k: its key
  function logField(label, o, k, live, { mode = 'decimal', list = null, hint = '' } = {}) {
    const w = el('label', 'log-f'), i = el('input', 'fb-num');
    w.append(el('span', null, label), i);
    i.type = 'text'; i.inputMode = mode; i.autocomplete = 'off'; i.value = o[k] ?? ''; if (hint) i.placeholder = hint;
    if (list) i.setAttribute('list', list);
    i.oninput = () => { o[k] = i.value; logTouched(); if (live) live(); };
    return w;
  }
  function logBays(f, many) {
    const box = el('div', 'log-bays');
    logZones(f).forEach(z => {
      const on = many ? f.v.zones.includes(z.id) : f.v.zone === z.id;
      const b = logBtn('fb-btn log-bay', logBay(z), () => {
        if (many) f.v.zones = on ? f.v.zones.filter(x => x !== z.id) : [...f.v.zones, z.id];
        else if (!on) logPickBay(f, z.id);
        logTouched(); logPaintForm();
      });
      const crops = (z.crops || []).map(c => c.crop);
      if (crops.length) b.append(el('small', null, crops[0] + (crops.length > 1 ? ` +${crops.length - 1}` : '')));
      b.setAttribute('aria-pressed', String(on));
      box.append(b);
    });
    if (many && f.gone) {                                // the record's bays that are no longer on the board
      const on = f.gone.ids.some(id => f.v.zones.includes(id)), b = logBtn('fb-btn log-bay', f.gone.label, () => {
        f.v.zones = [...f.v.zones.filter(x => !f.gone.ids.includes(x)), ...(on ? [] : f.gone.ids)]; logTouched(); logPaintForm(); });
      b.setAttribute('aria-pressed', String(on)); box.append(b);
    }
    if (!box.childNodes.length) box.append(el('div', 'config-hint', f.kind === 'drain' ? 'No bay of this farm drains from bags.' : 'No bay on this phone.'));
    return box;
  }
  function logSelect(options, value, empty, onPick, label) {
    const s = el('select', 'fb-who-sel');
    [...(empty ? [['', empty]] : []), ...options].forEach(([v, t]) => { const o = el('option', null, t); o.value = v; s.append(o); });
    s.value = value || ''; s.setAttribute('aria-label', label);
    s.onchange = () => { onPick(s.value || null); logTouched(); logPaintForm(); };
    return s;
  }
  function logToggle(f, key, options) {
    const box = el('div', 'segmented');
    options.forEach(([val, text]) => {
      const b = logBtn(null, text, () => { f.v[key] = val; logTouched(); [...box.children].forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
      b.setAttribute('aria-pressed', String(f.v[key] === val));
      box.append(b);
    });
    return box;
  }
  function logDay(f) {
    const w = el('label', 'log-f log-day'), i = el('input', 'fb-num'), today = todayISO();
    i.type = 'date'; i.max = today; i.value = f.v.day || today; f.dayBox = i;
    i.onchange = () => { const day = i.value || todayISO(); logTouched(); f.v.day = i.value = day; if (f.again || f.kind === 'harvest') logPaintForm(); };
    w.append(el('span', null, 'Day'), i);
    return w;
  }

  function logPaintForm() {
    const f = LOG.f;
    if (!f || LOG.page !== 'form') return;
    const y = window.scrollY, today = todayISO();
    f.shown = today;
    const parts = { harvest: logFormHarvest, drain: logFormDrain, spray: logFormSpray, planting: logFormPlanting }[f.kind](f);
    if (f.again && !f.id && f.v.day !== today) {
      const n = el('div', 'log-note watch log-forday');
      n.append(el('span', null, `This form is for ${logOn(f.v.day)}.`), logBtn('fb-btn', 'Make it today', () => { logTouched(); f.v.day = todayISO(); logPaintForm(); }));
      parts.unshift(n);
    }
    const miss = el('div', 'fb-hold log-miss hidden'); miss.setAttribute('role', 'alert');
    const save = logBtn('btn btn-primary btn-lg btn-block log-save', f.id ? 'Save the correction' : 'Save', () => logSave(f, miss, save));
    const acts = el('div', 'log-acts'); acts.append(miss, save);
    if (f.id) acts.append(logBtn('btn btn-danger btn-block', 'Remove this record', () => logRemove(f)));
    else if (f.touched && !f.redo) acts.append(logBtn('fb-btn log-clear', 'Clear the form', async () => {
      clearTimeout(logDraftT); LOG.f = null; await del('kv', logDraftKey(f)).catch(() => {});
      logOpen(f.kind, { zoneId: f.only });
    }));
    logSwap([...parts, acts]);
    window.scrollTo(0, y);
  }

  function logFormHarvest(f) {
    const v = f.v, z = logZone(f), out = [logSec('Bay', logBays(f))];
    if (!z && !v.crop) return out;
    const crops = (z && z.crops) || [], row = el('div', 'fb-actions');
    crops.forEach(c => { const b = logBtn('fb-btn', c.crop, () => { v.other = false; logPickCrop(f, c.crop_id); logTouched(); logPaintForm(); });
      b.setAttribute('aria-pressed', String(!v.other && v.crop === c.crop_id)); row.append(b); });
    if (crops.length) { const b = logBtn('fb-btn', 'Another crop', () => { v.other = true; logPickCrop(f, null); logTouched(); logPaintForm(); });
      b.setAttribute('aria-pressed', String(!!v.other)); row.append(b); }
    out.push(logSec('Crop', crops.length ? row : null,
      v.other ? logSelect(f.board.crops.map(c => [c.id, c.name]), v.crop, 'Choose the crop', id => logPickCrop(f, id), 'Another crop') : null));
    if (!v.crop) return out;
    const day = v.day || todayISO();
    logHolds(z, v.crop, day).forEach(h => out.push(el('div', 'fb-hold', `{i:alert} ${h.product}, sprayed ${logOn(h.done_on)}: ${h.unknown || !h.until ? 'days to wait not known, read the label' : `do not pick until ${logOn(h.until)}`}`)));
    logSprayed(f.board, f.rows, z, v.crop, day).forEach(h => out.push(el('div', 'fb-hold', `{i:alert} ${h.product}, sprayed ${logOn(h.done_on)}: days to wait not known yet, read the label`)));
    const st = logStanding(f), list = el('div', 'log-lines');
    v.names = logNames(f); v.q = v.q || {};
    v.names.forEach(name => {
      const q = v.q[name] = v.q[name] || { kg: '', pieces: '' }, usual = (((st && st.cultivars) || []).find(c => c.name === name) || {}).avg_g;
      const line = el('div', 'log-line'), head = el('div', 'log-line-h'), avg = el('span', 'log-avg');
      const live = () => {
        const g = logAvg(q.kg, q.pieces), off = logOff(g, usual);
        avg.className = 'log-avg' + (off ? ' off' : '');
        nbLabel(avg, g == null ? '' : `${g} g a piece` + (off ? ` · usually ${Math.round(usual)} g. Check the scale?` : ''));
      };
      if (name) head.append(el('b', null, name));
      head.append(avg);
      const two = el('div', 'log-row');
      two.append(logField('kg', q, 'kg', live), logField('Pieces, if counted', q, 'pieces', live, { mode: 'numeric' }));
      line.append(head, two); list.append(line); live();
    });
    const rej = el('div', 'log-row'); rej.append(logField('Rejects, kg', v, 'waste'), logDay(f));
    out.push(logSec('Weight', list, rej, logToggle(f, 'src', [['weighed', 'On the scale'], ['average', 'From an average']])));
    if (v.plan && !f.id) {
      const b = logBtn('fb-btn log-final', 'Last picking of this crop', () => { v.final = !v.final; b.setAttribute('aria-pressed', String(v.final)); logTouched(); });
      b.setAttribute('aria-pressed', String(!!v.final)); out.push(b);
    }
    return out;
  }

  function logFormDrain(f) {
    const v = f.v, z = logZone(f), out = [logSec('Bay', logBays(f))];
    if (!z) return out;
    const pct = el('div', 'log-pct');
    const live = () => {
      const p = logDrainPct(v);
      pct.className = 'log-pct' + (p > 100 ? ' off' : '');
      nbLabel(pct, p == null ? 'Drain –' : `Drain ${p} %`);
      if (p > 100) pct.append(el('small', null, 'The tray catches more drippers than entered.'));
      else if (z.last_drain && z.last_drain.pct != null && z.last_drain.id !== f.id) pct.append(el('small', null, `last ${logFmt(z.last_drain.pct)} %, ${logOn(z.last_drain.day)}`));
    };
    const three = side => { const r = el('div', 'log-row three'); r.append(logField('ml', v, side + '_ml', live), logField('EC', v, side + '_ec', live), logField('pH', v, side + '_ph', live)); return r; };
    out.push(logSec('In at the dripper', three('inlet')), logSec('Out of the bag', three('drain')));
    const n = el('div', 'log-row');
    n.append(logField('Drippers in the cup', v, 'drippers_in', live, { mode: 'numeric' }), logField('Drippers over the tray', v, 'drippers_out', live, { mode: 'numeric' }));
    const d = el('div', 'log-row'); d.append(logDay(f));
    out.push(logSec(null, n), pct, d);
    live();
    return out;
  }

  function logFormSpray(f) {
    const v = f.v, last = f.board.last_spray, out = [];
    if (last && !f.id && !f.redo) out.push(logBtn('btn btn-block log-repeat', '{i:refresh} Repeat the last spray', () => {
      Object.assign(v, logRepeat(last, f.board.zones)); logTouched(); logPaintForm(); }));
    out.push(logSec('Bays', logBays(f, true)));
    const all_ = el('div', 'fb-meta'), t = el('div', 'log-row');
    const live = () => { const a = logNum(v.tanks), b = logNum(v.tank_l); all_.textContent = a > 0 && b > 0 ? `${logFmt(a * b)} L in all` : ''; };
    t.append(logField('Tanks', v, 'tanks', live), logField('Litres a tank', v, 'tank_l', live));
    out.push(logSec('Water', t, all_)); live();
    const list = el('div', 'log-lines');
    v.products.forEach((p, i) => {
      const r = el('div', 'log-prod'), u = el('select', 'fb-num');
      LOG_UNITS.forEach(x => { const o = el('option', null, x); o.value = x; u.append(o); });
      u.value = LOG_UNITS.includes(p.unit) ? p.unit : 'ml'; u.setAttribute('aria-label', 'Unit of ' + p.name);
      u.onchange = () => { p.unit = u.value; logTouched(); };
      const x = logBtn('fb-btn log-x', '✕', () => { v.products.splice(i, 1); logTouched(); logPaintForm(); });
      x.setAttribute('aria-label', 'Take away ' + p.name);
      const dose = logField('a tank', p, 'dose');
      r.append(el('b', null, p.name), dose, u, x);
      list.append(r);
    });
    out.push(logSec('Products, dose a tank', v.products.length ? list : null, logSearch(f)));
    out.push(logSec(null, logField('Who sprayed', v, 'operator', null, { mode: 'text' }), logField('Why (pest, disease)', v, 'reason', null, { mode: 'text' })));
    const m = el('label', 'log-f'); m.append(el('span', null, 'How'), logSelect(LOG_METHODS, v.method || 'spray', null, x => { v.method = x; }, 'How'));
    const d = el('div', 'log-row'); d.append(m, logDay(f));
    out.push(d);
    return out;
  }
  // the products by name: the ones used before first; a name the list does not have is taken as typed
  function logSearch(f) {
    const box = el('div', 'log-search'), hits = el('div', 'log-hits');
    const o = { q: '' }, field = logField(f.v.products.length ? 'Add another product' : 'Search a product', o, 'q', () => paint(), { mode: 'search' });
    const add = p => { f.v.products.push({ product_id: p.id || null, name: p.name, dose: logFmt(p.dose), unit: p.unit || 'ml' }); logTouched(); logPaintForm(); };
    const paint = () => {
      hits.textContent = '';
      const q = o.q.trim(), found = logFind(f.board.products, q, q ? 8 : 4).filter(p => !f.v.products.some(x => x.product_id === p.id));
      found.forEach(p => { const b = logBtn('fb-btn', p.name, () => add(p)); if (p.dose != null) b.append(el('small', null, `${logFmt(p.dose)} ${p.unit}`)); hits.append(b); });
      if (q && !found.some(p => String(p.name).trim().toLowerCase() === q.toLowerCase())) hits.append(logBtn('fb-btn log-free', `Add “${q}” as typed`, () => add({ name: q })));
    };
    box.append(field, hits); paint();
    return box;
  }

  function logFormPlanting(f) {
    const v = f.v, z = logZone(f), out = [logSec('Bay', logBays(f))];
    if (!z) return out;
    const ps = z.positions || [];
    if (ps.length > 1) out.push(logSec('Position', logSelect(ps.map(p => [p.id, p.code]), v.position, 'Choose the position', id => { v.position = id; }, 'Position')));
    out.push(logSec('Crop', logSelect(f.board.crops.map(c => [c.id, c.name]), v.crop, 'Choose the crop', id => { v.crop = id; }, 'Crop')));
    if ((z.crops || []).some(c => c.crop_id === v.crop)) out.push(el('div', 'log-note watch', 'This crop already stands in this bay. If it was planted there in the last week, the rows written here are added to it.'));
    const known = [...new Set(f.board.zones.flatMap(x => (x.crops || []).filter(c => c.crop_id === v.crop).flatMap(c => (c.cultivars || []).map(k => k.name))))];
    const dl = el('datalist'); dl.id = 'log-cultivars'; known.forEach(k => { const o = el('option'); o.value = k; dl.append(o); });
    const list = el('div', 'log-lines'), sum = el('div', 'fb-meta'), pos = ps.find(p => p.id === v.position);
    const live = () => { const n = v.rows.reduce((a, r) => a + (logNum(r.plants) || 0), 0); sum.textContent = n ? `${n} plants` + (pos && pos.capacity ? ` of ${logFmt(pos.capacity)} places` : '') : ''; };
    v.rows.forEach((r, i) => {
      const w = el('div', 'log-plant');
      w.append(logField(`Row ${i + 1}, cultivar`, r, 'cultivar', null, { mode: 'text', list: 'log-cultivars' }), logField('Plants', r, 'plants', live, { mode: 'numeric' }));
      if (v.rows.length > 1) { const x = logBtn('fb-btn log-x', '✕', () => { v.rows.splice(i, 1); logTouched(); logPaintForm(); }); x.setAttribute('aria-label', `Take away row ${i + 1}`); w.append(x); }
      list.append(w);
    });
    const d = el('div', 'log-row'); d.append(logDay(f));
    out.push(logSec('Rows', dl, list, logBtn('fb-btn', '+ Add a row', () => { v.rows.push({ ...v.rows[v.rows.length - 1] }); logTouched(); logPaintForm(); }), sum), d);
    live();
    return out;
  }

  // ── saving ──
  // the words of the record while it is still on this phone (logWords reads them as it reads the server's)
  function logView(f, args) {
    const z = logZone(f), day = f.v.day || todayISO(), crop = (f.board.crops.find(c => c.id === f.v.crop) || logStanding(f) || {});
    const base = { zone_id: f.v.zone || null, bay: z ? logBay(z) : '', day };
    if (f.kind === 'harvest') return { ...base, crop: (logStanding(f) || {}).crop || crop.name || '', kg: args.lines.length ? args.lines.reduce((a, l) => a + l.kg, 0) : args.kg || 0,
      pieces: args.lines.reduce((a, l) => a + (l.pieces || 0), 0) || args.pieces || null, waste_kg: args.waste_kg || null };
    if (f.kind === 'drain') return { ...base, pct: logDrainPct(f.v), inlet_ec: args.inlet_ec ?? null, drain_ec: args.drain_ec ?? null };
    if (f.kind === 'spray') {
      const on = f.board.zones.filter(x => args.zone_ids.includes(x.id)), gone = f.gone && f.gone.ids.some(id => args.zone_ids.includes(id)) ? [f.gone.label] : [];
      return { day, codes: [...on.map(z => z.code), ...gone], bay: [...on.map(logBay), ...gone].join(', '), products: args.products.map(p => ({ name: p.name })), tanks: args.tanks || null };
    }
    return { ...base, crop: crop.name || '', plants: args.rows.reduce((a, r) => a + r.plants, 0) };
  }
  async function logSave(f, missBox, btn) {
    if (LOG.saving) return;
    const c = { farm_id: f.farmId, ref: f.ref, id: f.id || null, user: f.uid, orig: f.rec || null, today: todayISO(), now: Date.now(), at: f.at || null, at_day: f.at_day || null };
    f.v.day = f.v.day || c.today;
    if (f.kind === 'harvest') f.v.names = f.v.crop ? logNames(f) : [''];
    const { args, miss } = logArgs(f.kind, f.v, c);
    missBox.classList.toggle('hidden', !miss.length);
    missBox.textContent = miss.join(' · ');
    if (miss.length) return;
    LOG.saving = true; btn.disabled = true;
    try {
      if (f.id) {
        if (!navigator.onLine) throw new Error('Failed to fetch');
        const res = await api('/rest/v1/rpc/' + LOG_KINDS[f.kind].rpc, { method: 'POST', body: JSON.stringify({ p: args }) });
        LOG.landed = Date.now();
        await logOnBoard(f.farmId, res).catch(() => {});
        logSoon(); liveSay();
        if (LOG.f === f) await logDone(null, { res, kind: f.kind, farmId: f.farmId, edited: true });
        return;
      }
      clearTimeout(logDraftT);
      LOG.results.delete(f.ref);
      await LOG.drafting;
      // the record goes in and its draft goes out in one step: a draft left behind would send the next one under this id
      await queueRows([{ id: f.ref, payload: logPayload(f.kind, args, f.v, logView(f, args), c), tries: 0, at: Date.now() }], f.redo ? null : logDraftKey(f));
      flush().catch(e => console.warn('flush:', e)).finally(logRepaint);
      paintFoot();
      if (LOG.f === f) await logDone(f.ref, { kind: f.kind, farmId: f.farmId, only: !!f.only });
    } catch (e) {
      // not in the outbox, or a correction the server did not take: the form stays as it is, and says why
      const k = errKind(e);
      missBox.classList.remove('hidden');
      missBox.textContent = k === 'net' ? 'No signal: not saved. Try again where there is signal.' : k === 'busy' && logFate(e) === 'wait' ? 'The server is busy: not saved. Try again in a minute.'
        : k === 'out' ? 'Please sign in again.' : f.id ? logWhy(e) : 'Could not save on this phone: ' + String((e && e.message) || e).slice(0, 100);
    } finally { LOG.saving = false; btn.disabled = false; }
  }
  async function logRemove(f) {
    if (LOG.saving) return;
    if (!navigator.onLine) { showToast('Removing a sent record needs a connection', 'error'); return; }
    const w = logWords({ ...f.rec, bay: logRecBay(f.rec, f.board) });
    if (!await askSheet({ title: 'Remove this record?', text: [w.title, w.meta].filter(Boolean).join('\n\n'), yes: 'Remove it', no: 'Keep it', danger: true })) return;
    LOG.saving = true;
    try {
      await api('/rest/v1/rpc/log_remove', { method: 'POST', body: JSON.stringify({ p_kind: f.kind, p_id: f.id }) });
      LOG.landed = Date.now();
      await logOnBoard(f.farmId, null, f.id).catch(() => {});
      logSoon(); liveSay();
      showToast('Removed', 'success');
      history.back();
    } catch (e) { showToast(errKind(e) === 'net' ? 'No signal: not removed' : 'Not removed: ' + logWhy(e).slice(0, 110), 'error'); }
    finally { LOG.saving = false; }
  }
