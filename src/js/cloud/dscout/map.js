//! Naked Brain - the cloud closure (FarmBox Tasks on Supabase): opened in js/cloud/db.js, closed in js/cloud/lot-scan.js; shares session, farm, run, DG, TIMERS, show(), $() and el() with every js/cloud/* file -- Digital scouting: the farm's map (the start page, a bay, a photo's place). Edit here, then run: python build.py
  // ── the farm's map (29 Dec 2026, owner: "put the Naked Heart farm map when opening the digital scouting, the tasks under it") ──
  // dg_map: the bays with their rows, tables and crops. A farm without tables named by row and pole (FarmLab) has none: its
  // zones show as plain buttons. Kept in KV dg_map:<farm>, so the map is there without signal.
  // A place is a row and a pole (one every 2 m from the corridor): bay 3, row B, 12th pole = 3B12 = 24 m. It is sent apart
  // ({row, pole}), never as a trap's code, whose digits are metres.
  const MAP = new Map();
  const HOME = { days: new Map(), at: 0, busy: false, sig: '', kept: false };
  const MAP_KINDS = {
    rocket: ['Rocket', 'M8 14V3M8 5.5L5 4M8 5.5l3-1.5M8 8.5L4 7M8 8.5L12 7M8 11.5L5 10M8 11.5l3-1.5', 'rocket'],
    lettuce: ['Lettuce', 'M8 13.5V6M8 13.5C4 13.5 2 10.5 2.5 7C5.5 7.5 8 10 8 13.5M8 13.5C12 13.5 14 10.5 13.5 7C10.5 7.5 8 10 8 13.5M8 6C6 4.5 6.5 3 8 2C9.5 3 10 4.5 8 6', 'leaf'],
    spinach: ['Leaves', 'M8 14V6M8 11C4 9.5 3.5 5 8 2C12.5 5 12 9.5 8 11', 'leaf'],
    herbs: ['Herbs', 'M8 14V6M8 12.5C5 12.5 3.5 10.5 3.5 9C6.5 9 8 10.5 8 12.5M8 9.5C11 9.5 12.5 7.5 12.5 6C9.5 6 8 7.5 8 9.5M8 6C6.3 4.8 6.3 3 8 2C9.7 3 9.7 4.8 8 6', 'herbs'],
    pepper: ['Peppers', 'M8 5C4 3.8 3 7 4.2 10.5C5 13.5 7 14 8 12.8C9 14 11 13.5 11.8 10.5C13 7 12 3.8 8 5M8 5C8 3.5 8.6 2.5 10 2', 'pepper'],
    cucumber: ['Cucumber', 'M3.4 12.6C2 11 2.8 9 4.4 7.4L7.4 4.4C9 2.8 11 2 12.6 3.4C14 5 13.2 7 11.6 8.6L8.6 11.6C7 13.2 5 14 3.4 12.6M6.5 9.5v.1M9.5 6.5v.1', 'cucumber'],
    tomato: ['Tomato', 'M8 5C4.5 4 2.8 6.5 2.8 9C2.8 12 5.3 13.8 8 13.8C10.7 13.8 13.2 12 13.2 9C13.2 6.5 11.5 4 8 5M8 5V2M8 5L5.6 3.4M8 5l2.4-1.6', 'tomato'],
    strawberry: ['Strawberry', 'M8 5C5 4 3 5.5 3.4 8C4 11.2 6.3 13.4 8 14.2C9.7 13.4 12 11.2 12.6 8C13 5.5 11 4 8 5M8 5V2.4M6.3 8.3v.1M9.7 8.3v.1M8 11v.1', 'strawberry'],
    micro: ['Microgreens', 'M4 14V9M8 14V6M12 14V9M4 9C2.5 9 2 7.5 2 6.5C3.5 6.5 4 7.5 4 9M8 6C6.5 6 6 4.5 6 3.5C7.5 3.5 8 4.5 8 6M12 9C13.5 9 14 7.5 14 6.5C12.5 6.5 12 7.5 12 9', 'leaf'],
    other: ['Other', 'M8 14V6M8 9C5 9 4 7 4 5C7 5 8 7 8 9M8 7C11 7 12 5 12 3C9 3 8 5 8 7', 'other'],
  };
  // the kind of a crop by its name: the same rules as Naked Heart's planner (console/js/planner/types.js)
  const MAP_BY_NAME = [[/microgreen/, 'micro'], [/rocket|arugula/, 'rocket'], [/lettuce|escarole|fris[eé]e|radicchio|endive|m[aâ]che/, 'lettuce'], [/pepper|chilli|paprika/, 'pepper'],
    [/cucumber|courgette/, 'cucumber'], [/tomato/, 'tomato'], [/strawberr/, 'strawberry'], [/chard|spinach|kale|pak choi|tatsoi|mizuna|watercress/, 'spinach']];
  const mapKind = c => { const n = String(c.name || '').toLowerCase(), m = MAP_BY_NAME.find(([re]) => re.test(n));
    return m ? m[1] : ({ herbs: 'herbs', microgreens: 'micro', leafy: 'spinach', mixed_leafy: 'spinach' }[c.category] || 'other'); };
  const pad2 = n => String(n).padStart(2, '0');

  const mapBays = farmId => (MAP.get(farmId) || {}).bays || [];
  const mapBay = (farmId, id) => mapBays(farmId).find(b => b.zone_id === id || b.zone_id === (dgUnit(farmId, id) || {}).zone_id) || null;
  // rows from the left standing in the corridor, poles from the far end down to the corridor
  const bayRows = b => [...new Set([...(b.tables.some(t => t.row && t.pole) ? [] : b.rows || []), ...b.tables.map(t => t.row), ...bayAside(b).map(a => a.row)].filter(Boolean))].sort();
  const bayAside = b => [].concat(...(b.beside || [])).map(a => { const m = /^\d+([A-Z])(\d+)$/.exec((a && a.code) || ''); return m && { row: m[1], pole: +m[2], aside: a.label || 'No table', crops: [] }; }).filter(Boolean);
  // vines and strawberries have no tables: each row is one long strip, a place by itself (7F), the pole only if wanted
  const isLong = b => !b.tables.some(t => t.row && t.pole);
  // what grows on a table: beside plants that stand there, a plan nobody confirmed is not shown (as Naked Heart)
  const standing = t => { const c = t.crops || [], on = c.filter(x => x.planted !== false); return on.length && on.length < c.length ? { ...t, crops: on } : t; };
  function bayCells(b) {
    const named = b.tables.filter(t => t.row && t.pole).map(standing);
    if (named.length) return [...named, ...bayAside(b)];
    return bayRows(b).map(row => ({ ...standing(b.tables[0] || { crops: [] }), row, pole: null, line: (b.lines || []).find(l => l.row === row) || null }));
  }
  // the rows of a long bay by variety, as Naked Heart (cultivarLines): neighbouring rows of one variety planted within a
  // week are one block. A row nobody wrote down goes with them when it stands inside the block, or the bay has only one
  function bayGroups(b) {
    const rows = bayRows(b), at = l => rows.indexOf(l.row), blocks = [];
    (b.lines || []).filter(l => at(l) >= 0).sort((x, y) => at(x) - at(y)).forEach(l => {
      const g = blocks[blocks.length - 1];
      if (g && g.name === l.cultivar && Math.abs(Date.parse(l.day) - Date.parse(g.day)) <= 7 * 864e5) g.to = at(l); else blocks.push({ name: l.cultivar, day: l.day, from: at(l), to: at(l) });
    });
    if (blocks.length === 1) { blocks[0].from = 0; blocks[0].to = rows.length - 1; }
    const out = [];
    for (let i = 0; i < rows.length;) {
      const g = blocks.find(x => x.from <= i && i <= x.to), next = g ? g.to + 1 : Math.min(rows.length, ...blocks.filter(x => x.from > i).map(x => x.from));
      // the day is said only where it tells two plantings of the same variety apart
      out.push({ at: i, n: next - i, name: g ? g.name : '', day: g && blocks.some(x => x !== g && x.name === g.name) ? g.day : null });
      i = next;
    }
    return out;
  }
  // the table a pole falls on: the last one that starts before it, else the row's first
  function bayCellAt(b, place) {
    const r = place ? bayCells(b).filter(c => c.row === place.row).sort((x, y) => x.pole - y.pole) : [];
    return r.filter(c => c.pole <= place.pole).pop() || r[0] || null;
  }
  const placeCode = (b, p) => (b && p ? `${b.n}${p.row}${p.pole ? pad2(p.pole) : ''}` : '');
  const placeOf = code => { const m = /^\d+([A-Z])(\d{1,2})?$/.exec(code || ''); return m ? { row: m[1], pole: m[2] ? +m[2] : null } : null; };
  const samePlace = (a, b) => (!a && !b) || (!!a && !!b && a.row === b.row && a.pole === b.pole);
  const cellWord = c => !c ? '' : c.aside || (c.out ? 'Out of service' : [(c.crops || []).map(x => x.name).join(' + '), c.line && c.line.cultivar, c.state === 'check' ? 'planted?' : null].filter(Boolean).join(' · ')
    || (c.state === 'empty' ? 'Empty' : 'Not known'));
  // the bay in one word: how it grows (tables), or what grows in it (one crop for the whole bay)
  function bayKind(b) {
    if (b.type === 'ebb_flow') return 'EBB';
    if (b.type === 'nft') return 'NFT';
    return [...new Set(b.tables.flatMap(t => standing(t).crops || []).map(c => MAP_KINDS[mapKind(c)][0]))].slice(0, 2).join(', ');
  }
  // a cell's colour: its crops side by side, each as wide as its gutters when they are known. As on Naked Heart: planned but not confirmed is dashed with a "?", not known
  // is dashed with a "?" and no colour, experiments are hatched, empty is plain
  function cellPaint(node, c) {
    const cols = (c.crops || []).map(x => `var(--crop-${MAP_KINDS[mapKind(x)][2]})`);
    if (c.aside || c.out) { node.classList.add('aside'); return; }
    if (!cols.length) { node.classList.add('none'); if (c.state !== 'empty') node.classList.add('ask'); return; }
    if (c.state === 'check') node.classList.add('ask', 'maybe');
    const u = (c.crops || []).map(x => Number(x.units) || 0), w = u.every(x => x > 0) ? u : u.map(() => 1), sum = w.reduce((a, x) => a + x, 0);
    let from = 0; const stops = cols.map((x, i) => { const to = from + 100 * w[i] / sum, t = `${x} ${from}% ${to}%`; from = to; return t; });
    node.style.setProperty('--fill', cols.length === 1 ? cols[0] : `linear-gradient(90deg, ${stops.join(', ')})`);
  }
  function mapGlyph(c) {
    const k = (c.crops || [])[0], s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', k && !c.out ? MAP_KINDS[mapKind(k)][1] : c.aside || c.out || c.state === 'empty' ? 'M5.5 8h5' : 'M5.6 6A2.4 2.4 0 1 1 8 8.6V9.8M8 12v.1'); s.append(p);
    return s;
  }
  // the map of a bay. place: what is selected; counts: photos by table ("B10" → 2); tap(cell)
  function bayMap(b, { place = null, counts = {}, small = false, tap }) {
    const rows = bayRows(b), cells = bayCells(b), poles = [...new Set(cells.map(c => c.pole))].sort((x, y) => y - x), on = bayCellAt(b, place);
    const long = isLong(b), groups = long ? bayGroups(b) : [], top = groups.some(g => g.name) ? 1 : 0;
    const box = el('div', 'nm-bay' + (small ? ' small' : '') + (long ? ' long' : '') + (rows.length > 6 ? ' many' : ''));
    box.style.gridTemplateColumns = `${long ? '' : '22px '}repeat(${rows.length}, minmax(0, 1fr))`;
    box.style.gridTemplateRows = `${top ? 'auto ' : ''}repeat(${poles.length}, minmax(0, 1fr)) 18px`;
    const first = long ? 1 : 2;
    const put = (n, r, c) => { n.style.gridRow = r; n.style.gridColumn = c; box.append(n); };
    if (top) groups.forEach(g => { const h = el('span', 'nm-var' + (g.name ? '' : ' none'), g.name || '?'); if (g.day) h.append(el('small', null, labelDay(g.day))); put(h, 1, `${g.at + 1} / span ${g.n}`); });
    if (!long) poles.forEach((p, i) => put(el('span', 'nm-pole', pad2(p)), i + 1, 1));
    cells.forEach(c => {
      const code = placeCode(b, c), n = counts[c.row + c.pole] || 0, sel = !!on && on.row === c.row && on.pole === c.pole;
      const t = el('button', 'nm-cell' + (sel ? ' on' : '')); t.type = 'button';
      cellPaint(t, c);
      t.setAttribute('aria-pressed', String(sel));
      t.setAttribute('aria-label', [code, cellWord(c), n ? `${n} photo${n === 1 ? '' : 's'}` : null].filter(Boolean).join(', '));
      if (!small || !(c.crops || []).length) t.append(mapGlyph(c));
      if (c.state === 'check' && !c.out) t.append(el('span', 'nm-q', '?'));
      t.append(el('span', 'nm-code', code));
      if (n) t.append(el('span', 'nm-n', String(n)));
      t.onclick = () => tap(c, sel);
      put(t, poles.indexOf(c.pole) + 1 + top, rows.indexOf(c.row) + first);
    });
    rows.forEach((r, i) => put(el('span', 'nm-row', r), poles.length + 1 + top, i + first));
    return box;
  }
  // the place of a photo, never required: the map to tap, then the row and the pole one by one. st.place is read and written
  function placeCard(farmId, b, st) {
    const box = el('section', 'nm-place'), last = Math.min(99, (MAP.get(farmId) || {}).last || 25), rows = bayRows(b), long = isLong(b);
    box.setAttribute('aria-label', 'Place, optional');
    const set = p => { st.place = p; paint(); };
    const step = (name, value, less, more) => {
      const s = el('div', 'nm-step'), a = el('button', null, '−'), z = el('button', null, '+'), w = el('span', null, name + ' ');
      a.type = z.type = 'button'; a.setAttribute('aria-label', name + ', one less'); z.setAttribute('aria-label', name + ', one more');
      a.disabled = !less; z.disabled = !more; a.onclick = () => set(less); z.onclick = () => set(more);
      w.append(el('b', null, value)); s.append(a, w, z);
      return s;
    };
    function paint() {
      const p = st.place, head = el('div', 'nm-place-h');
      head.append(el('b', null, p ? placeCode(b, p) : 'Place'),
        el('span', null, p ? [cellWord(bayCellAt(b, p)), p.pole ? `${p.pole * 2} m from the corridor` : null].filter(Boolean).join(' · ') : 'Optional: tap where the photo was taken'));
      if (p) { const x = el('button', null, 'Clear'); x.type = 'button'; x.onclick = () => set(null); head.append(x); }
      box.replaceChildren(head, bayMap(b, { place: p, small: true, tap: c => set({ row: c.row, pole: c.pole }) }));
      if (!p) return;
      const i = rows.indexOf(p.row), at = (row, pole) => (row && (pole == null ? long : pole >= 1 && pole <= last) ? { row, pole } : null), steps = el('div', 'nm-steps');
      steps.append(step('Row', p.row, at(rows[i - 1], p.pole), at(rows[i + 1], p.pole)), step('Pole', p.pole ? pad2(p.pole) : '–', p.pole ? at(p.row, p.pole > 1 ? p.pole - 1 : long ? null : 0) : null, at(p.row, (p.pole || 0) + 1)));
      box.append(steps);
    }
    paint();
    return box;
  }
  // the place of a photo already taken
  function dgPlaceSheet(it, farmId, bay) {
    const st = { place: placeOf(it.pos_code) }, was = st.place;
    return dgSheet('Where was it taken?', (card, done) => {
      const ok = el('button', 'fb-btn fb-btn-primary', 'Save'), no = el('button', 'fb-btn', 'Cancel'), acts = el('div', 'fb-actions'); ok.type = no.type = 'button';
      ok.onclick = async () => {
        if (samePlace(st.place, was)) return done(null);
        await dgQueue({ rpc: 'dg_edit_item', args: { p: { kind: 'observation', id: it.id, place: st.place } }, chain: 'dg:' + it.id,
                        view: { kind: 'edit', farm_id: farmId, ref_id: it.id, fields: { pos_code: placeCode(bay, st.place) || null } } });
        done(true);
      };
      no.onclick = () => done(null);
      acts.append(ok, no); card.append(placeCard(farmId, bay, st), acts);
    });
  }

  // ── reading it ──
  async function mapRead(farmId) {
    const cur = MAP.get(farmId);
    if (cur && cur.at && Date.now() - cur.at < 600000) return;
    try {
      const m = await dgRpc('dg_map', { p_farm: farmId });
      MAP.set(farmId, { ...m, at: Date.now() });
      await setKV('dg_map:' + farmId, { ...m, at: 0 });
    } catch (e) { if (!cur) MAP.set(farmId, { bays: [], at: /PGRST202|404/.test(String((e && e.message) || e)) ? Date.now() : 0 }); }   // no such function yet: plain buttons, as FarmLab
  }
  // what this phone read last, before the first call answers
  async function homeKept(farms) {
    if (HOME.kept) return;
    for (const f of farms) {
      const [m, d] = await Promise.all([getKV('dg_map:' + f.id), getKV('dg_home:' + f.id)]).catch(() => []);
      if (m && !MAP.has(f.id)) MAP.set(f.id, m);
      if (d && d.day === todayISO() && !HOME.days.has(f.id)) HOME.days.set(f.id, d);
    }
    HOME.kept = farms.length > 0;
  }
  const homeDay = farmId => { const d = HOME.days.get(farmId); return d && d.day === todayISO() ? d.dg : null; };
  // the map (or the zone buttons) stands for the day's scouting tasks of that farm
  const homeCovers = farmId => ((homeDay(farmId) || {}).units || []).length > 0;
  function homeKeep(farmId, day, dg) {
    if (day !== todayISO()) return;
    HOME.days.set(farmId, { day, dg });
    setKV('dg_home:' + farmId, { day, dg }).catch(() => {});
  }
  const weekOnScreen = () => fbOnScreen() && !$('week').classList.contains('hidden');
  async function homeRead() {
    if (HOME.busy || Date.now() - HOME.at < 15000 || !navigator.onLine || !session) return;
    HOME.busy = true; HOME.at = Date.now();
    const shape = fs => JSON.stringify(fs.map(f => [homeCovers(f.id), mapBays(f.id).length]));
    let farms = [], before = '', failed = false;
    try {
      farms = await dgFarmList(); before = shape(farms);
      for (const f of farms) {
        const day = todayISO();
        await Promise.all([mapRead(f.id).then(() => labelHomeRead(f.id)), dgRpc('dg_day', { p_farm: f.id, p_day: day }).then(dg => homeKeep(f.id, day, dg)).catch(() => { failed = true; })]);
      }
      if (farms[0]) { try { DG.reqs = (await dgRpc('dg_my_requests', { p_farm: farms[0].id })) || []; } catch (e) { /* kept as it was */ } }
      try { DG.unsent = await dgUnsentRounds(); } catch (e) { /* kept as it was */ }
    } finally { HOME.busy = false; if (failed || !farms.length) HOME.at = 0; }      // not read: the next pass asks again
    if (!weekOnScreen()) return;
    // the first answer changes the list under the map too (the scouting tasks leave it, zones become bays)
    if (before !== shape(farms) && !document.querySelector('.fb-sheet, .fb-undo.show')) showWeek(); else paintHome();
  }

  // what the others photograph shows on the map within a minute, a read that failed is made again
  setInterval(() => { if (!document.hidden && weekOnScreen()) homeRead().catch(() => {}); }, 60000);

  // ── names: "Zone 3" of a farm with a map is Bay 3 on the phone, "Zone 3A02" the table 3A02 (as Naked Heart) ──
  const bayName = (farmId, s) => typeof s !== 'string' || !mapBays(farmId).length ? s
    : s.replace(/\bZone (\d+[A-Z]\d{2})\b/g, '$1').replace(/\bZone (\d+)( · .*)?$/, 'Bay $1').replace(/\bZone (\d+)\b(?!-)/g, 'Bay $1');

  // ── the start page: the map of each unit, over the tasks ──
  function homeFoot(u) {
    const cs = dgCounters(u), due = cs.filter(c => c.target > 0 && c.due !== false), n = cs.reduce((a, c) => a + c.done, 0);
    const got = due.reduce((a, c) => a + Math.min(c.done, c.target), 0), of = due.reduce((a, c) => a + c.target, 0);
    return got >= of ? (n ? ['ok', `✓ ${n}`] : ['', of ? 'To do' : '–']) : n ? ['part', `${got} of ${of}`] : ['', 'To do'];
  }
  async function paintHome() {
    const box = $('map'), farms = await dgFarmList(), unit = await getKV('unit').catch(() => null), today = todayISO();
    await homeKept(farms);
    const shown = farms.some(f => f.id === unit) ? farms.filter(f => f.id === unit) : farms;
    let views = []; try { views = (await all('outbox')).filter(r => !r.dead && r.payload && r.payload.__dg && r.payload.view && r.payload.day === today).map(r => r.payload.view); } catch (e) { views = []; }
    const out = [];
    for (const f of shown) {
      const units = (homeDay(f.id) || {}).units || [], bays = mapBays(f.id), used = new Set();
      const tile = (name, kind, u, b) => {
        const t = el('button', 'nm-tile'); t.type = 'button';
        const now = u && dgWithPending(u, views.filter(v => v.farm_id === f.id && v.unit_id === u.unit_id)), [cls, word] = now ? homeFoot(now) : ['', '–'];
        const h = el('span', 'nm-tile-h'); h.append(el('b', null, name)); if (kind) h.append(el('small', null, kind));
        t.append(h);
        if (b) {
          const g = el('span', 'nm-mini'), rows = bayRows(b), cells = bayCells(b), groups = isLong(b) ? bayGroups(b) : null;
          const poles = [...new Set(cells.map(c => c.pole))].sort((x, y) => y - x);
          g.style.gridTemplateColumns = `repeat(${rows.length}, minmax(0, 1fr))`; g.style.gridTemplateRows = `repeat(${poles.length}, minmax(0, 1fr))`;
          // a long bay: one block for each variety; the tables one by one
          if (groups) groups.forEach(q => { const i = el('i'); cellPaint(i, cells[q.at]); i.style.gridColumn = `${q.at + 1} / span ${q.n}`; g.append(i); });
          else cells.forEach(c => { const i = el('i'); cellPaint(i, c); i.style.gridRow = poles.indexOf(c.pole) + 1; i.style.gridColumn = rows.indexOf(c.row) + 1; g.append(i); });
          t.append(g);
        }
        t.append(el('span', 'nm-foot ' + cls, word));
        t.setAttribute('aria-label', [name, kind, word === '–' ? null : word].filter(Boolean).join(', '));
        t.disabled = !u;
        t.onclick = () => openBay(f.id, u.unit_id);
        return t;
      };
      if (!units.length && !bays.length) {
        out.push(el('div', 'config-hint', navigator.onLine ? 'Reading the map…' : 'No signal, and the map was not read today on this phone.'));
        continue;
      }
      const card = el('section', 'nm-card'); card.setAttribute('aria-label', 'Map of ' + f.name);
      if (shown.length > 1) card.append(el('div', 'nm-farm', f.name));
      for (let i = 0; i < bays.length; i += 4) {
        const line = el('div', 'nm-line');
        bays.slice(i, i + 4).forEach(b => {
          const u = units.find(x => x.zone_id === b.zone_id || x.unit_id === b.zone_id); if (u) used.add(u.unit_id);
          line.append(tile('Bay ' + b.n, bayKind(b), u, b));
        });
        card.append(line, el('div', 'nm-corridor', 'Corridor'));
      }
      const rest = units.filter(u => !used.has(u.unit_id));
      if (rest.length) { const line = el('div', 'nm-line'); rest.forEach(u => line.append(tile(u.name || 'Zone', '', u, null))); card.append(line); }
      out.push(card);
      { const lab = labelHomeRow(f.id); if (lab) out.push(lab); }
    }
    if (DG.unsent.length) out.push(dgUnsentBox(DG.unsent));
    if (DG.reqs.length) {
      const rq = el('button', 'btn btn-block dg-reqs', `{i:message} ${DG.reqs.length} photo${DG.reqs.length === 1 ? '' : 's'} waiting for your opinion`);
      rq.onclick = () => openDigital({ requests: true });
      out.push(rq);
    }
    const sig = out.map(x => x.outerHTML).join('');
    if (sig !== HOME.sig || !box.firstChild) { HOME.sig = sig; box.replaceChildren(...out); }      // nothing moved: no flicker
  }

  // ── a bay, from the map: painted at once from what was read last, then read again; Back is the map ──
  let bayOpening = false;
  async function openBay(farmId, unitId) {
    if (bayOpening) return;                    // a double tap opens it once
    bayOpening = true;
    try { await openBayNow(farmId, unitId); } finally { bayOpening = false; }
  }
  async function openBayNow(farmId, unitId) {
    dgPrune();
    const today = todayISO();
    if (DG.day !== today) dgSetDay(today);
    const tok = DG.token;
    DG.farms = await dgFarmList();
    if (!(DG.data.get(farmId) || {}).dg) {
      const k = await getKV(`dg_cache:${farmId}:${today}`).catch(() => null), dg = homeDay(farmId);
      if (k || dg) DG.data.set(farmId, { rep: null, sig: null, at: Date.now(), ...(k || {}), dg: dg || k.dg, stale: false });
    }
    if (tok !== DG.token) return;
    DG.home = true; DG.view = 'zones'; DG.page = 'zone'; DG.post = null; DG.place = null; DG.unitKey = { farmId, unitId }; DG.lastSig = '';
    await dgPaintZone();
    show('task', 'Bay', () => dgLeaveZone());
    dgZoneBar();
    dgTick();
    dgRefresh(true).catch(() => {});
  }
  // the top bar of a bay: its name and how many photos it has today
  function dgZoneBar() {
    const { farmId, unitId } = DG.unitKey || {}, u = dgUnit(farmId, unitId), b = mapBay(farmId, unitId);
    if (DG.page !== 'zone') return;
    const t = $('title'); t.textContent = b ? 'Bay ' + b.n : (u && u.name) || 'Zone';
    if (b && bayKind(b)) t.append(' ', el('small', null, bayKind(b)));
    const n = ((dgRepUnit(farmId, unitId) || {}).photos || []).length;
    barSide(el('span', null, [DG.day === todayISO() ? null : fmtDay(DG.day), `${n} photo${n === 1 ? '' : 's'}`].filter(Boolean).join(' · ')));
  }
  // the map of the open bay: a tap chooses the place of the next photo, a second tap lets it go
  function dgBayMap(bay, ru, pend, pendHere, canFile) {
    const box = el('section', 'nm-map'), counts = {}; box.setAttribute('aria-label', 'Map of the bay');
    const add = code => { const c = bayCellAt(bay, placeOf(code)); if (c) counts[c.row + c.pole] = (counts[c.row + c.pole] || 0) + 1; };
    ((ru && ru.photos) || []).forEach(p => add(dgEdited(p, pend.filter(r => r.payload.view.ref_id === p.id)).it.pos_code));
    pendHere.forEach(r => { if (r.payload.view.kind === 'photo') add(r.payload.view.pos_code); });
    box.append(bayMap(bay, { place: DG.place, counts, tap: (c, on) => { if (!canFile) return; DG.place = on ? null : { row: c.row, pole: c.pole }; dgPaintZone(); } }), el('div', 'nm-corridor', 'Corridor'));
    return box;
  }
  // the camera and the phone's gallery, always under the thumb; a day gone by: the gallery only
  function dgShootBar(farmId, u, ru, bay, canAdd) {
    const bar = el('div', 'nm-shoot'), row = el('div'), at = bay && DG.place ? ' at ' + placeCode(bay, DG.place) : '';
    const gal = el('button', 'btn' + (canAdd ? ' nm-gal' : ' btn-primary'), canAdd ? '{i:image}' : '{i:image} Photos from the gallery' + at);
    gal.type = 'button'; gal.setAttribute('aria-label', 'Add photos from the phone gallery'); gal.onclick = () => dgAddFromGallery(farmId, u, ru);
    row.append(gal);
    if (canAdd) { const cam = el('button', 'btn btn-primary', '{i:camera} ' + (at ? 'Photo' + at : 'Take a photo')); cam.type = 'button'; cam.onclick = () => dgAddPhoto(farmId, u, ru); row.append(cam); }
    bar.append(row);
    return bar;
  }
  const RISK_ORDER = ['red', 'orange', 'yellow', 'green'];
  // a photo in the bay's grid: the picture (a tap opens it with its comments) and its place under it
  function dgPhotoTile(p, farmId, D, pend, bay) {
    const mine = pend.filter(r => r.payload.view.ref_id === p.id), { it, removing, edit } = dgEdited(p, mine);
    const box = el('div', 'dg-ph' + (removing ? ' gone' : '')), pic = el('button', 'dg-ph-pic'), img = el('img'); box.dataset.ref = p.id;
    img.alt = ''; img.dataset.thumb = p.id; { const t = dgThumb(p.id, p.photo_data); if (t) img.src = t; }
    pic.type = 'button'; pic.append(img); pic.disabled = removing;
    pic.setAttribute('aria-label', [dgItemTitle('observation', it, p), it.pos_code, p.by ? firstName(p.by) : null, dgHm(p.taken_at)].filter(Boolean).join(', '));
    const lv = RISK_ORDER.find(x => x === noteLevelOf(it) || dgAiChips('observation', p).some(c => c.level === x));
    if (lv) pic.append(el('span', 'fb-risk-dot ' + lv));
    const s = dgSocialText(dgSocialWith(p.social, dgPendReact(mine, 'ai', null), dgPendNotes(mine)));
    if (s) pic.append(el('span', 'dg-ph-c', '{i:message}'));
    pic.onclick = () => dgOpenPost(p.id, 'zone');
    const word = removing ? 'Deleting' : Object.keys(edit).length && !('pos_code' in edit) ? 'Sending' : it.pos_code;
    let tag;
    if (bay && !removing && dgMayChange(p, D)) {
      tag = el('button', 'dg-ph-tag' + (word ? '' : ' add'), word || '+ Place'); tag.type = 'button';
      tag.setAttribute('aria-label', it.pos_code ? `Place ${it.pos_code}: change it` : 'Say where it was taken');
      tag.onclick = () => dgPlaceSheet(it, farmId, bay);
    } else tag = el('span', 'dg-ph-tag', word || dgHm(p.taken_at));
    box.append(pic, tag);
    return box;
  }
  function dgPendingTile(r) {
    const v = r.payload.view, box = el('div', 'dg-ph'), pic = el('span', 'dg-ph-pic'), img = el('img'); img.alt = ''; if (v.thumb) img.src = v.thumb;
    pic.append(img); box.append(pic, el('span', 'dg-ph-tag' + (r.dead ? ' bad' : ''), r.dead ? 'Not sent' : [v.pos_code, 'sending'].filter(Boolean).join(' · ')));
    if (r.dead) box.title = String(r.error || '');
    return box;
  }
