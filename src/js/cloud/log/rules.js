//! Naked Brain - the cloud closure (FarmBox Tasks on Supabase): opened in js/cloud/db.js, closed in js/cloud/lot-scan.js; shares session, farm, run, DG, TIMERS, show(), $() and el() with every js/cloud/* file -- the Log: pure rules (numbers, averages, drain %, what is sent, what a refusal means). Tests: node tools/test_log_rules.mjs. Edit here, then run: python build.py
  // ══ The Log (28 Dec 2026): harvest, drain, spray and planting written in one place ══════════════════════════
  // Nothing in this file touches the page, the database or the network: tools/test_log_rules.mjs runs it as it is.
  const LOG_KINDS = { harvest: { word: 'Harvest', rpc: 'log_harvest' }, drain: { word: 'Drain', rpc: 'log_drain' },
                      spray: { word: 'Spray', rpc: 'log_treatment' }, planting: { word: 'Planting', rpc: 'log_planting' } };
  const LOG_METHODS = [['spray', 'Spray'], ['drench', 'Drench'], ['bait', 'Bait'], ['dose', 'In the water'], ['other', 'Other']];
  const LOG_UNITS = ['ml', 'L', 'g', 'kg', 'piece'];

  // a number as typed, with a decimal comma or point: null when empty, NaN when it is no usable number
  function logNum(s) {
    const t = String(s ?? '').replace(/\s/g, '').replace(',', '.');
    if (!t) return null;
    return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
  }
  const logFmt = n => (n == null || Number.isNaN(Number(n)) ? '' : String(Math.round(Number(n) * 1000) / 1000));
  // a bay by its short name: "Zone 6 · Grow bags · cucumbers" is "Zone 6"
  const logBay = z => String((z && (z.name || z.code)) || '').replace(/^(\S+ \S+) · .+$/, '$1') || 'Bay';

  // grams a piece, and whether that is more than 30 % off what it usually is
  function logAvg(kg, pieces) {
    const k = logNum(kg), n = logNum(pieces);
    return k > 0 && n > 0 ? Math.round(1000 * k / n) : null;
  }
  const logOff = (avg, usual) => avg != null && Number(usual) > 0 && Math.abs(avg - Number(usual)) > 0.3 * Number(usual);

  // the share of the water given that drains out: each side by its own number of drippers
  function logDrainPct(v) {
    const inMl = logNum(v.inlet_ml), out = logNum(v.drain_ml), di = logNum(v.drippers_in), dn = logNum(v.drippers_out);
    return inMl > 0 && out >= 0 && out != null && di > 0 && dn > 0 ? Math.round(100 * (out / dn) / (inMl / di)) : null;
  }

  // the holds on this crop in this bay that still stand on that day; until = null: the period is not known
  const logHolds = (zone, cropId, day) => ((zone && zone.holds) || [])
    .filter(h => h.crop_id === cropId && String(h.done_on || '') <= day && (h.unknown || !h.until || h.until > day));

  // the last spray as a form: every field, only the bays and never the day or who sprays today
  function logRepeat(last, zones) {
    const here = new Set((zones || []).map(z => z.id));
    return { zones: (last.zone_ids || []).filter(id => here.has(id)), tanks: logFmt(last.tanks), tank_l: logFmt(last.tank_l),
      method: last.method || 'spray', reason: last.reason || '',
      products: (last.products || []).map(p => ({ product_id: p.product_id || null, name: p.name || '', dose: logFmt(p.dose), unit: p.unit || 'ml' })) };
  }
  // the bays of a record that are no longer on the board: { ids, label } or null. The record names its bays by code in the
  // order of the codes, not of the ids: what is left once the known ones are taken out names them, all together
  function logGone(ids, codes, zones) {
    const by = new Map((zones || []).map(z => [z.id, z])), gone = (ids || []).filter(id => !by.has(id));
    if (!gone.length) return null;
    const known = new Set((ids || []).filter(id => by.has(id)).map(id => by.get(id).code));
    return { ids: gone, label: (codes || []).filter(k => k && !known.has(k)).join(', ') || 'A bay no longer listed' };
  }
  // the sprays on this bay the server's holds do not say yet: still in the outbox (rows: payloads, whoever wrote them and
  // refused ones too, since the bay was sprayed all the same), or sent after the board was read (board.new_sprays)
  function logSprayed(board, rows, zone, cropId, day) {
    const out = [], said = new Set(((zone && zone.holds) || []).filter(h => h.crop_id === cropId).map(h => `${h.product}|${h.done_on}`));
    const add = (ids, on, products) => {
      if (!zone || !(ids || []).includes(zone.id) || !on || on > day) return;
      const names = (products || []).map(p => p.name).filter(n => n && !said.has(`${n}|${on}`));
      names.forEach(n => said.add(`${n}|${on}`));
      if (names.length) out.push({ product: names.join(' + '), done_on: on });
    };
    (rows || []).filter(p => p && p.__log && p.kind === 'spray').forEach(p => add((p.args || {}).zone_ids, (p.view || {}).day, (p.args || {}).products));
    ((board && board.new_sprays) || []).forEach(r => add(r.zone_ids, r.day, r.products));
    return out;
  }
  // a form opened again (a draft, a refused record): the day it was started on, and the batch that stands there now
  function logAgain(kind, v, board, day) {
    const o = JSON.parse(JSON.stringify(v || {})), z = ((board && board.zones) || []).find(x => x.id === o.zone);
    o.day = o.day || day;
    if (o.zone && !z) o.zone = null;
    if (kind === 'harvest' && o.crop) {
      const st = ((z && z.crops) || []).find(c => c.crop_id === o.crop), plan = (st && st.plan_id) || null;
      if (plan !== (o.plan || null)) o.final = false;
      o.plan = plan;
      if (!st) o.other = true;
    }
    if (kind === 'planting' && o.position && !((z && z.positions) || []).some(p => p.id === o.position)) o.position = null;
    return o;
  }
  // the rows of this person; what somebody else wrote on this phone goes up as always, it is only not shown to the next one
  const logOwn = (rows, uid) => rows.filter(r => !r.p.user || r.p.user === uid);
  // products by any part of their name, the used ones first; two with one name are shown once
  function logFind(products, text, max = 8) {
    const q = String(text || '').trim().toLowerCase(), seen = new Set(), out = [];
    const list = (products || []).filter(p => (q ? String(p.name).toLowerCase().includes(q) : p.used));
    for (const p of [...list.filter(x => x.used), ...list.filter(x => !x.used)]) {
      const k = String(p.name).trim().toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k); out.push(p);
      if (out.length >= max) break;
    }
    return out;
  }

  // ── what is sent ──
  // c: { farm_id, ref | id, user, today, now (ms), orig (the record being corrected), at + at_day (a refused record's own
  // moment and its day) }. v.day is always a day, never "today": saved on another day it is still that one
  // each gives { args, miss }: miss = what is still wrong, in words; nothing is sent while it holds something
  const logIds = c => (c.id ? { id: c.id } : { client_ref: c.ref });
  // the moment of a reading or a spray: now when it is today's, only the day when it is another one's. A refused record
  // whose day was not touched keeps its own moment. A sent one whose day was not touched sends nothing (the server keeps
  // its time); moved, it takes its hour along, except to today, where that hour may not have come yet
  function logWhen(v, c) {
    const day = v.day || c.today;
    if (c.id && c.orig) return day === c.orig.day ? {} : { day, ...(c.orig.time && day !== c.today ? { time: c.orig.time } : {}) };
    if (c.at && day === c.at_day && Date.parse(c.at) <= c.now) return { at: c.at };
    return day === c.today ? { at: new Date(c.now).toISOString() } : { day };
  }
  const logBadDay = (v, c) => (v.day && v.day > c.today ? ['The day cannot be in the future'] : []);
  // names: the cultivars asked for, or [''] for one weight without a cultivar. q: key → { kg, pieces, reject_pieces }
  function logHarvestArgs(v, c) {
    const miss = logBadDay(v, c), lines = [], args = { farm_id: c.farm_id, ...logIds(c), day: v.day || c.today };
    if (v.plan) args.crop_plan_id = v.plan;
    else if (v.zone && v.crop) { args.zone_id = v.zone; args.crop_id = v.crop; }
    else if (c.id && v.crop) args.crop_id = v.crop;
    else miss.push(v.zone ? 'Choose the crop' : 'Choose the bay');
    let any = false;
    for (const name of v.names || ['']) {
      const x = (v.q || {})[name] || {}, kg = logNum(x.kg), n = logNum(x.pieces), of = name ? ` of ${name}` : '';
      if (Number.isNaN(kg)) { miss.push(`The kg${of}: not a number`); continue; }
      if (Number.isNaN(n) || (n != null && !Number.isInteger(n))) { miss.push(`The pieces${of}: a whole number`); continue; }
      if (n > 0 && !(kg > 0)) { miss.push(`Write the kg${of}`); continue; }
      if (kg > 0) any = true;
      if (!name) { if (kg > 0) { args.kg = kg; if (n > 0) args.pieces = n; } }
      else if (kg > 0 || x.reject_pieces > 0) lines.push({ cultivar: name, kg: kg || 0, pieces: n > 0 ? n : null, reject_pieces: x.reject_pieces ?? null });
    }
    const waste = logNum(v.waste);
    if (Number.isNaN(waste)) miss.push('The rejects: not a number');
    else if (waste > 0) { args.waste_kg = waste; any = true; }
    if (!any && !miss.length) miss.push('Write a weight');
    args.lines = lines;
    // a total of pieces the form could not show (an older record: lines by cultivar, the count only in all) is kept when
    // the record is corrected; a count that was in the form and was cleared is gone
    const had = (c.orig && c.orig.lines) || [];
    if (lines.length && !lines.some(l => l.pieces) && had.length && !had.some(l => l.pieces) && c.orig.pieces && c.orig.crop_id === v.crop) args.pieces = c.orig.pieces;
    args.weight_source = v.src === 'average' ? 'average' : 'weighed';
    args.final = !!(v.final && v.plan && !c.id);
    return { args, miss };
  }
  const LOG_DRAIN = [['inlet_ml', 'In, ml', 99999], ['inlet_ec', 'In, EC', 10], ['inlet_ph', 'In, pH', 14],
                     ['drain_ml', 'Out, ml', 99999], ['drain_ec', 'Out, EC', 20], ['drain_ph', 'Out, pH', 14]];
  function logDrainArgs(v, c) {
    const miss = logBadDay(v, c), args = { farm_id: c.farm_id, ...logIds(c), zone_id: v.zone, ...logWhen(v, c) };
    if (!v.zone) miss.push('Choose the bay');
    let any = false;
    for (const [k, word, max] of LOG_DRAIN) {
      const n = logNum(v[k]);
      if (Number.isNaN(n)) miss.push(`${word}: not a number`);
      else if (n > max) miss.push(`${word}: ${max} at the most`);
      else if (n != null) { args[k] = n; any = true; }
    }
    for (const [k, word] of [['drippers_in', 'Drippers in the cup'], ['drippers_out', 'Drippers in the tray']]) {
      const n = logNum(v[k]);
      if (n == null || !Number.isInteger(n) || n < 1 || n > 200) miss.push(`${word}: 1 to 200`); else args[k] = n;
    }
    if (!any && !miss.length) miss.push('Write what you measured');
    if (v.note) args.note = v.note;
    return { args, miss };
  }
  function logSprayArgs(v, c) {
    const miss = logBadDay(v, c), args = { farm_id: c.farm_id, ...logIds(c), ...logWhen(v, c), zone_ids: [...(v.zones || [])],
      method: LOG_METHODS.some(m => m[0] === v.method) ? v.method : 'spray' };
    if (!args.zone_ids.length) miss.push('Choose the bays');
    for (const [k, word, max] of [['tanks', 'Tanks', 1000], ['tank_l', 'Litres a tank', 100000]]) {
      const n = logNum(v[k]);
      if (Number.isNaN(n) || n > max) miss.push(`${word}: not a usable number`); else if (n > 0) args[k] = n;
    }
    args.products = [];
    for (const p of v.products || []) {
      const name = String(p.name || '').trim(), dose = logNum(p.dose);
      if (!name) continue;
      if (Number.isNaN(dose)) { miss.push(`The dose of ${name}: not a number`); continue; }
      args.products.push({ ...(p.product_id ? { product_id: p.product_id } : {}), name: name.slice(0, 120), ...(dose != null ? { dose } : {}),
                           unit: LOG_UNITS.includes(p.unit) ? p.unit : 'ml' });
    }
    if (!args.products.length && !miss.length) miss.push('Add what was sprayed');
    if (args.products.length > 12) miss.push('At most 12 products');
    const op = String(v.operator || '').trim(), why = String(v.reason || '').trim();
    if (op) args.operator = op.slice(0, 120);
    if (why) args.reason = why.slice(0, 300);
    if (v.note) args.note = v.note;
    return { args, miss };
  }
  function logPlantArgs(v, c) {
    const miss = logBadDay(v, c), args = { farm_id: c.farm_id, client_ref: c.ref, position_id: v.position || null, crop_id: v.crop || null, day: v.day || c.today, rows: [] };
    if (!v.zone) miss.push('Choose the bay'); else if (!v.position) miss.push('Choose the position');
    if (!v.crop) miss.push('Choose the crop');
    (v.rows || []).forEach((r, i) => {
      const cv = String(r.cultivar || '').trim(), n = logNum(r.plants);
      if (!cv && n == null) return;                     // an empty row is no row
      if (!cv) miss.push(`Row ${i + 1}: which cultivar`);
      else if (!(n > 0) || !Number.isInteger(n)) miss.push(`Row ${i + 1}: how many plants`);
      else args.rows.push({ row_no: args.rows.length + 1, cultivar: cv.slice(0, 60), plants: n });
    });
    if (!args.rows.length && !miss.length) miss.push('Write one row');
    return { args, miss };
  }
  const logArgs = (kind, v, c) => ({ harvest: logHarvestArgs, drain: logDrainArgs, spray: logSprayArgs, planting: logPlantArgs }[kind])(v, c);
  // the outbox row's payload: the call as it is sent, the form as it was typed (to correct it when it is refused) and
  // the words of its line in "Written today"
  const logPayload = (kind, args, v, view, c) => ({ __log: true, client_run_id: c.ref, kind, rpc: LOG_KINDS[kind].rpc, farm_id: c.farm_id, user: c.user || null,
    args, form: JSON.parse(JSON.stringify(v)), view, made: new Date(c.now).toISOString() });

  // ── what a failure means ──
  // 'aside' = the server said no for good: set aside with its reason, to correct. 'wait' = it goes again by itself: no
  // signal, the server's trouble (5xx, 408, 429), a sign-in to renew (401), and a server that does not have the Log yet
  // (404 PGRST202). A record gone (P0002) comes as a 500: the code decides before the status.
  const LOG_NO = ['42501', '22023', 'P0002', '23P01'];
  const logCode = e => (/"code"\s*:\s*"([0-9A-Z]+)"/.exec(String((e && e.message) || e || '')) || [])[1] || '';
  function logFate(e) {
    const m = /^(\d{3}) /.exec(String((e && e.message) || e || '')), st = m ? Number(m[1]) : 0, code = logCode(e);
    if (!st || st === 401 || code === 'PGRST202') return 'wait';
    if (LOG_NO.includes(code)) return 'aside';
    return st >= 400 && st < 500 && ![408, 429].includes(st) ? 'aside' : 'wait';
  }
  // the server's own sentence out of an error (cut at 160 characters by api(), so its end may be missing)
  function logWhy(e) {
    const t = String((e && e.message) || e || '').replace(/^\d{3} /, '');
    const m = /"message"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(t);
    const s = (m ? m[1].replace(/\\(.)/g, '$1') : t).trim() || 'no reason given';
    return s[0].toUpperCase() + s.slice(1);
  }

  // ── the words of a line ──
  // a record of the server, or the view of one still on this phone, as its line: { title, meta }
  function logWords(r) {
    const kg = r.kg > 0 ? `${logFmt(r.kg)} kg` : null;
    const meta = r.kind === 'harvest' ? [r.crop, kg, r.pieces ? `${r.pieces} pieces` : null, r.waste_kg > 0 ? `${logFmt(r.waste_kg)} kg rejects` : null]
      : r.kind === 'drain' ? [r.pct != null ? `${logFmt(r.pct)} % drain` : null, r.inlet_ec != null || r.drain_ec != null ? `EC ${logFmt(r.inlet_ec) || '–'} in, ${logFmt(r.drain_ec) || '–'} out` : null]
      : r.kind === 'spray' ? [(r.products || []).map(p => p.name).join(' + '), r.tanks ? `${logFmt(r.tanks)} tank${Number(r.tanks) === 1 ? '' : 's'}` : null]
      : [r.crop, r.plants ? `${r.plants} plants` : null];
    return { title: [(LOG_KINDS[r.kind] || {}).word || 'Record', r.bay].filter(Boolean).join(' · '), meta: meta.filter(Boolean).join(' · ') };
  }
  // a bay that drains and has no reading that day, on the server or still on this phone (rows: outbox payloads)
  function logNoDrain(zone, day, rows) {
    return !!zone && !!zone.drain && !(zone.last_drain && zone.last_drain.day === day)
      && !(rows || []).some(p => p && p.__log && p.kind === 'drain' && p.view && p.view.zone_id === zone.id && p.view.day === day);
  }
