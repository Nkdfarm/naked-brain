//! Naked Brain - the cloud closure (FarmBox Tasks on Supabase): opened in js/cloud/db.js, closed in js/cloud/lot-scan.js; shares session, farm, run, DG, TIMERS, show(), $() and el() with every js/cloud/* file -- Digital scouting: the label of a crop corrects the crop planner. Edit here, then run: python build.py
  // ── the crop label (29 Dec 2026, owner: "fix the crop planner during the digital scouting taking the picture of the crop
  // label with variety and transplanting date") ──
  // Anybody photographs it (the outbox, so also without signal); the AI reads it; a manager or the agronomist checks the
  // reading here and puts it on the planner. Only for the bays of a farm with a map.
  const LABELS = new Map();                    // farm|zone → what crop_labels answered
  const LABEL_HOME = new Map();                // farm → { may, open: { zone: n } }, for the start page
  const LABEL_PICS = new Map();                // a label's small picture, read once
  let labelTimer = null;
  const labelKey = (farmId, bay) => farmId + '|' + (bay && bay.zone_id);
  const labelDay = d => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.slice(0, 4) !== todayISO().slice(0, 4) ? { year: 'numeric' } : {}) }) : '');
  const labelCrop = c => [c.name, c.variety && !String(c.name).toLowerCase().includes(String(c.variety).toLowerCase()) ? c.variety : null].filter(Boolean).join(' · ');
  function labelWhy(e) {
    if (errKind(e) === 'net') return 'No answer. Close this and look at the label again when there is signal';
    let why = String((e && e.message) || e).replace(/^\d+ /, '');
    try { const j = JSON.parse(why); why = j.message || j.error || why; } catch (e2) { const m = /"message"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(why); if (m) why = m[1]; }
    return why.charAt(0).toUpperCase() + why.slice(1, 200);
  }
  async function labelRead(farmId, bay) {
    if (!bay || !navigator.onLine || !session) return;
    try {
      const L = await dgRpc('crop_labels', { p_farm: farmId, p_zone: bay.zone_id, p_have: [...LABEL_PICS.keys()] });
      (L.labels || []).forEach(l => { if (l.photo_data) LABEL_PICS.set(l.id, l.photo_data); delete l.photo_data; });
      LABELS.set(labelKey(farmId, bay), L);
    }
    catch (e) { /* kept as it was; a database without it: no labels here */ }
    // one is being read: looked at again in a few seconds, not at the next 20 s
    const L = LABELS.get(labelKey(farmId, bay));
    clearTimeout(labelTimer);
    if (L && (L.labels || []).some(l => ['queued', 'reading'].includes(l.status))) labelTimer = setTimeout(() => {
      if (!document.hidden && dgOpen() && DG.page === 'zone' && (DG.unitKey || {}).farmId === farmId) dgRefresh(false).catch(() => {});
    }, 5000);
  }
  async function labelHomeRead(farmId) {
    if (!mapBays(farmId).length) return;
    try { const r = await dgRpc('crop_labels', { p_farm: farmId }); LABEL_HOME.set(farmId, { may: !!r.may_apply, open: r.open || {} }); } catch (e) { /* kept */ }
  }
  // on the start page, for who may put them on the planner: a line that opens the first bay with labels to check
  function labelHomeRow(farmId) {
    const h = LABEL_HOME.get(farmId), b = h && h.may && mapBays(farmId).filter(x => h.open[x.zone_id]);
    if (!b || !b.length) return null;
    const n = b.reduce((a, x) => a + Number(h.open[x.zone_id]), 0), row = el('button', 'btn btn-block dg-reqs');
    row.textContent = ''; row.append(el('span', null, `{i:sprout} ${n} crop label${n === 1 ? '' : 's'} to check · ${b.map(x => 'Bay ' + x.n).join(', ')}`));
    row.type = 'button'; row.onclick = () => openBay(farmId, b[0].zone_id);
    return row;
  }

  // ── photographing one ──
  // the table or the row: the one chosen on the map, else asked for (a label with no place corrects nothing)
  async function labelPlace(farmId, bay) {
    const c = bayCellAt(bay, DG.place);
    if (c && !c.aside) return DG.place;
    return dgSheet(isLong(bay) ? 'Which row is the label of?' : 'Which table is the label of?', (card, done) => {
      const no = el('button', 'fb-btn', 'Cancel'), acts = el('div', 'fb-actions'); no.type = 'button'; no.onclick = () => done(null); acts.append(no);
      card.append(bayMap(bay, { small: true, tap: c1 => { if (!c1.aside) done({ row: c1.row, pole: c1.pole }); } }), acts);
    });
  }
  async function labelAdd(farmId, u, bay) {
    const place = await labelPlace(farmId, bay);
    if (!place) return;
    const r = await takeTrapPhoto('', 'The crop label: close, straight and in focus, so that you can read it yourself', 'health');
    if (r === 'cancel') return;
    const f = r || await dgPickFile();
    if (!f) return;
    let big, thumb, full;
    try {
      big = await shrinkPhoto(f, 2400, null);
      thumb = shrinkCanvas(big.canvas, 480, 0.6);
      full = await new Promise(res => big.canvas.toBlob(res, 'image/jpeg', 0.88));
      freeCanvas(big.canvas);
    } catch (e) { full = null; }
    if (!full) { showToast('That photo could not be read: try again', 'error'); return; }
    const cref = uuid(), path = dgPath(farmId, todayISO(), 'label', cref), t = await dgShotTime(f);
    await dgQueue({ rpc: 'crop_label_add', uploads: [{ path, blob: full, type: 'image/jpeg' }], chain: 'dg:' + cref,
      args: { p: { farm_id: farmId, client_ref: cref, zone_id: bay.zone_id, place, photo_path: path, photo_data: thumb, taken_at: new Date(t || Date.now()).toISOString() } },
      view: { kind: 'label', farm_id: farmId, unit_id: u.unit_id, thumb, place: labelPlaceName(bay, place) } });
    showToast(navigator.onLine ? 'Label saved: sending' : 'Label saved on this phone: it is read when there is signal', 'success');
  }
  const labelPlaceName = (bay, p) => { const c = bayCellAt(bay, p); return placeCode(bay, c ? { row: c.row, pole: c.pole } : p); };

  // ── the labels of the open bay ──
  function labelBox(farmId, u, bay, pendHere, canAdd) {
    // not read yet (no signal): a label can be photographed all the same. A map without `lines` is of a database without labels
    const L = LABELS.get(labelKey(farmId, bay)) || ('lines' in bay ? { labels: [], crops: [] } : null);
    if (!L) return null;
    const box = el('section', 'nm-labels'), waiting = pendHere.filter(r => r.payload.view.kind === 'label');
    box.setAttribute('aria-label', 'Crop labels');
    const row = (img, name, word, cls, go) => {
      const b = el(go ? 'button' : 'div', 'nm-label ' + (cls || '')), pic = el('img'), txt = el('span', 'nm-label-t'); pic.alt = '';
      if (img) pic.src = img;
      txt.append(el('b', null, name), el('span', null, word)); b.append(pic, txt);
      if (go) { b.type = 'button'; b.onclick = go; }
      return b;
    };
    waiting.forEach(r => box.append(row(r.payload.view.thumb, r.payload.view.place, r.dead ? 'Not sent: ' + labelWhy(r.error) : 'Sending', r.dead ? 'bad' : '')));
    (L.labels || []).forEach(l => {
      const rd = l.reading || {}, c = (L.crops || []).find(x => x.id === rd.crop_id);
      const read = [c ? c.name : rd.crop_text, rd.cultivar, labelDay(rd.day)].filter(Boolean).join(' · ');
      if (l.status === 'applied') { box.append(row(LABEL_PICS.get(l.id), l.place, `On the planner: ${l.done || ''}`, 'ok', () => labelDone(l, farmId, bay, L))); return; }
      const word = ['queued', 'reading'].includes(l.status) ? 'Reading the label' : l.status === 'failed' ? 'Not read' : read || 'Nothing could be read';
      box.append(row(LABEL_PICS.get(l.id), l.place, word + (['queued', 'reading'].includes(l.status) ? '' : L.may_apply ? ' · check it' : ' · a manager checks it'), l.status === 'failed' ? 'part' : '', () => labelSheet(l, farmId, bay, L)));
    });
    if (canAdd) {
      const at = bayCellAt(bay, DG.place), add = el('button', 'btn btn-block', `{i:sprout} Crop label${at && !at.aside ? ' of ' + labelPlaceName(bay, DG.place) : ''}`);
      add.type = 'button'; add.title = 'Photograph the label: its variety and transplanting day correct the crop planner'; add.onclick = () => labelAdd(farmId, u, bay);
      box.append(add);
    }
    return box.childNodes.length ? box : null;
  }
  // after a change on the planner: the labels, and the map with its crops, are read again
  async function labelMoved(farmId, bay) {
    const m = MAP.get(farmId); if (m) m.at = 0;
    await Promise.all([labelRead(farmId, bay), mapRead(farmId)]);
    if (dgOpen() && DG.page === 'zone' && !document.querySelector('.fb-sheet, .fb-cam, .fb-viewer')) { await dgPaintZone(); DG.lastSig = await dgPageSig(); }
  }
  // one call, with its button held; true when it went through
  async function labelCall(btns, name, args) {
    btns.forEach(b => { b.disabled = true; });
    try { return await dgRpc(name, args) || true; }
    catch (e) { showToast(labelWhy(e), 'error'); btns.forEach(b => { b.disabled = false; }); return null; }
  }
  function labelPhoto(l) {
    const img = el('img', 'dg-img big whole'); img.alt = 'The label'; if (LABEL_PICS.has(l.id)) img.src = LABEL_PICS.get(l.id);
    img.onclick = () => dgFullPhoto(l, img, 'Label · ' + l.place);
    img.tabIndex = 0; img.setAttribute('role', 'button'); img.setAttribute('aria-label', 'The label: open it large'); img.onkeydown = e => { if (e.key === 'Enter') img.onclick(); };
    return img;
  }
  async function labelDone(l, farmId, bay, L) {
    const out = await dgSheet('Label · ' + l.place, (card, done) => {
      card.append(labelPhoto(l), el('p', 'fb-meta', [`On the planner: ${l.done || ''}`, l.settled_by ? firstName(l.settled_by) : null, dgHm(l.settled_at)].filter(Boolean).join(' · ')));
      const acts = el('div', 'fb-actions'), ok = el('button', 'fb-btn', 'Close'); ok.type = 'button'; ok.onclick = () => done(null);
      if (L.may_apply && l.may_undo) { const un = el('button', 'fb-btn', 'Undo: as it was before'); un.type = 'button'; un.onclick = async () => { if (await labelCall([un, ok], 'crop_label_undo', { p_id: l.id })) done('undone'); }; acts.append(un); }
      else if (L.may_apply) card.append(el('p', 'fb-meta', 'To change it, use the crop planner on Naked Heart.'));
      acts.append(ok); card.append(acts);
    });
    if (out) { showToast('The planner is as it was before', 'success'); await labelMoved(farmId, bay); }
  }

  // ── checking one: what the planner says, what the label says, and Update planner ──
  async function labelSheet(l, farmId, bay, L) {
    const now = l.now || { crops: [] }, rd = l.reading || {}, busy = ['queued', 'reading'].includes(l.status), long = !!l.long, may = !!L.may_apply;
    const old = (now.crops || []);
    // the batch it is about: the only one there, or the one of the same crop
    const st = { plan: old.length === 1 ? old[0].plan_id : (old.filter(c => c.crop_id === rd.crop_id).length === 1 ? old.find(c => c.crop_id === rd.crop_id).plan_id : null), mode: null };
    const had = () => { const c = old.find(x => x.plan_id === st.plan); return long ? (now.row ? { ...now.row, name: (old[0] || {}).name, crop_id: (old[0] || {}).crop_id, planted: true } : null) : c || null; };
    const plannerWord = c => [c.name, c.cultivar || c.variety, c.day ? (c.planted === false ? 'planned ' : '') + labelDay(c.day) : null].filter(Boolean).join(' · ');
    let missed = false;
    const out = await dgSheet('Label · ' + l.place, (card, done) => {
      card.classList.add('nm-shot');
      card.append(labelPhoto(l));
      const said = el('dl', 'nm-said'), line = (k, v) => said.append(el('dt', null, k), el('dd', null, v));
      line('Planner', long ? (now.row ? plannerWord(had()) : old[0] ? `${old[0].name} · this row is not written down` : 'Nothing recorded') : old.map(plannerWord).join(' + ') || (now.state === 'empty' ? 'Empty' : 'Nothing recorded'));
      line('Label', busy ? 'Being read' : l.status === 'failed' ? 'Not read' + (l.error ? ': ' + l.error : '') : [rd.crop_text, rd.cultivar, rd.day ? labelDay(rd.day) : rd.day_text, rd.plants ? rd.plants + ' plants' : null].filter(Boolean).join(' · ') || 'Nothing could be read');
      card.append(said);
      if (rd.day_kind === 'sown') card.append(el('p', 'fb-meta', 'The date on the label is a sowing day: type the transplanting day.'));
      else if (!busy && l.status !== 'failed' && rd.day_text && !rd.day) card.append(el('p', 'fb-meta', 'The date is not sure: type it as you read it.'));
      if (rd.note) card.append(el('p', 'fb-meta', rd.note));
      const acts = el('div', 'fb-actions'), btn = (t, cls) => { const b = el('button', 'fb-btn' + (cls || ''), t); b.type = 'button'; return b; };
      const close = btn('Close'); close.onclick = () => done(null);
      const drop = btn('Remove'), again = btn('Read it again');
      let sure = false;
      drop.onclick = async () => { if (!sure) { sure = true; drop.textContent = 'Remove it for good?'; return; } if (await labelCall([drop], 'crop_label_dismiss', { p_id: l.id })) done('removed'); };
      again.onclick = async () => { if (await labelCall([again], 'crop_label_again', { p_id: l.id })) done('again'); };
      const canDrop = may || l.mine;
      if (busy || !may) {
        if (!may && !busy) card.append(el('p', 'fb-meta', 'A manager or the agronomist checks it and puts it on the planner.'));
        if (canDrop) acts.append(drop);
        if (!busy && l.status === 'failed' && l.may_ask) acts.append(again);
        acts.append(close); card.append(acts); return;
      }
      // the form: filled with the reading, every field a person's to correct
      const form = el('div', 'nm-form'), field = (name, inp) => { const w = el('label', null); w.append(el('span', null, name), inp); form.append(w); return inp; };
      const crop = el('select'), none = el('option', null, 'Choose the crop'); none.value = ''; crop.append(none);
      (L.crops || []).forEach(c => { const o = el('option', null, labelCrop(c)); o.value = c.id; crop.append(o); });
      const has = id => !!id && (L.crops || []).some(c => c.id === id);
      const setCrop = id => { crop.value = has(id) ? id : ''; };
      const cv = el('input'), day = el('input'), plants = el('input');
      cv.type = 'text'; cv.maxLength = 60; cv.autocomplete = 'off'; cv.value = rd.cultivar || ''; day.type = 'date'; day.max = L.today || todayISO(); day.value = rd.day || '';
      plants.type = 'number'; plants.inputMode = 'numeric'; plants.min = '1'; plants.value = rd.plants || '';
      const other = long && has(rd.crop_id) && old[0] && rd.crop_id !== old[0].crop_id;
      if (other) card.append(el('p', 'fb-meta', `The label says ${labelCrop(L.crops.find(c => c.id === rd.crop_id))}, the bay grows ${old[0].name}. If the whole bay changed, change it on the crop planner first.`));
      const which = el('div', 'fb-actions dg-chips'), mode = el('div'), told = el('p', 'fb-meta nm-told'), go = btn('Update planner', ' fb-btn-primary');
      // a day well after the one on the planner, or another crop: most often a new planting
      const guess = () => { const h = had(); if (!h || h.planted === false) return 'fix'; const later = day.value && h.day ? (Date.parse(day.value) - Date.parse(h.day)) / 864e5 : 0;
        return later > 21 || (later > 0 && crop.value && h.crop_id !== crop.value) ? 'new' : 'fix'; };
      const paint = () => {
        const h = had(), two = !long && old.length > 1, m = st.mode || guess();
        which.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === st.plan)));
        mode.hidden = !h || h.planted === false;
        mode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === m)));
        told.textContent = two && !st.plan ? 'Two crops stand there: choose which one the label is of.' : !h ? 'It is written down as planted there.' : h.planted === false ? 'It was planned: it is confirmed as planted that day.'
          : m === 'fix' ? 'The same plants: the planner had them wrong.' : long ? 'The row was planted again: what stood there stays in its note.' : 'Other plants took its place: the old batch is closed on the planner.';
        go.disabled = other || !crop.value || !day.value || (two && !st.plan) || (long && !cv.value.trim() && !(now.row || {}).cultivar);
        return m;
      };
      setCrop(rd.crop_id || (long ? (old[0] || {}).crop_id : (had() || {}).crop_id));
      if (rd.crop_text && !rd.crop_id && !long) { setCrop(''); card.append(el('p', 'fb-meta', `“${rd.crop_text}” is not a crop of the list for sure: choose it.`)); }
      if (!long && old.length > 1) { old.forEach(c => { const b = btn(plannerWord(c)); b.dataset.v = c.plan_id; b.onclick = () => { st.plan = c.plan_id; paint(); }; which.append(b); }); card.append(which); }
      if (long && old.length) { crop.disabled = has((old[0] || {}).crop_id); if (crop.disabled) crop.value = old[0].crop_id; }
      field('Crop', crop); field('Variety', cv); field('Transplanted', day); if (long) field('Plants (optional)', plants);
      const seg = el('div', 'fb-actions dg-chips'); [['fix', 'A correction'], ['new', 'A new planting']].forEach(([v, t]) => { const b = btn(t); b.dataset.v = v; b.onclick = () => { st.mode = v; paint(); }; seg.append(b); }); mode.append(seg);
      [crop, cv, day].forEach(x => { x.oninput = x.onchange = paint; });
      card.append(form, mode, told);
      go.onclick = async () => {
        const m = paint();
        if (go.disabled) return;
        const r = await labelCall([go, drop], 'crop_label_apply', { p: { id: l.id, mode: m, crop_id: crop.value, cultivar: cv.value.trim() || null, day: day.value, ...(long ? { plants: plants.value.trim() || null, seen: now.row || null } : { plan_id: st.plan, seen: old }) } });
        if (!r) { missed = true; if (!card.isConnected) await labelMoved(farmId, bay); }
        else if (card.isConnected) done({ said: r.said });
        else { showToast(`${l.place} on the planner: ${r.said}`, 'success'); await labelMoved(farmId, bay); }      // the sheet was closed meanwhile
      };
      if (l.status === 'failed' && l.may_ask) card.append(again);
      acts.append(drop, close, go); card.append(acts);
      paint();
    });
    if (!out) { if (missed) await labelMoved(farmId, bay); return; }          // refused: what is there now is read again
    if (out.said) showToast(`${l.place} on the planner: ${out.said}`, 'success'); else if (out === 'removed') showToast('Label removed', 'info');
    await labelMoved(farmId, bay);
  }
