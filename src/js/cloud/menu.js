//! Naked Brain - the cloud closure (FarmBox Tasks on Supabase): opened in js/cloud/db.js, closed in js/cloud/lot-scan.js; shares session, farm, run, DG, TIMERS, show(), $() and el() with every js/cloud/* file -- the menu (☰) and what the top bar says on its right. Edit here, then run: python build.py
  // ── the menu (29 Dec 2026, owner: "hide the capture / gallery pages with a hamburger menu in the top bar") ──
  // On the start page, in Capture and in the Gallery; every other page has its Back there.
  const barSide = node => { const s = $('side'); if (s) s.replaceChildren(...(node ? [node] : [])); };
  function menuGo(fn, home = false) {
    // a checklist or a form of the Log left open under Capture stays open: it is finished or left first
    const inside = ['run', 'log'].some(v => !$(v).classList.contains('hidden') && (v !== 'log' || $(v).dataset.page === 'form'));
    const here = fbOnScreen();
    setAppMode('sop', !inside);
    if (inside) { if (here || !home) showToast('Finish or leave what is open here first', 'info'); return; }
    fn();
  }
  // the menu is a step of the phone's history: Back closes it, and a choice in it runs once that step is taken back
  let menuThen = null;
  function menuBack() {                          // from popstate (screens.js); true when it was the menu's step
    if (!menuThen) return false;
    const m = menuThen; menuThen = null;
    m.shut(); if (m.run) m.run();
    return true;
  }
  async function openMenu() {
    if (document.querySelector('.nb-menu')) return;
    const mode = ['capture', 'gallery'].find(m => document.body.classList.contains('mode-' + m)) || 'sop';
    const over = el('div', 'nb-menu'), nav = el('nav'); nav.setAttribute('aria-label', 'Menu');
    const me = menuThen = { run: null, shut: () => { over.remove(); removeEventListener('keydown', key); } };
    const close = run => { if (menuThen !== me || me.gone) return; me.gone = true; me.run = run || null; over.style.visibility = 'hidden'; history.back(); }, key = e => { if (e.key === 'Escape') close(); };
    const item = (icon, word, fn, on) => { const b = el('button', on ? 'on' : null, `{i:${icon}} ${word}`); b.type = 'button'; if (on) b.setAttribute('aria-current', 'page'); b.onclick = () => close(fn); nav.append(b); };
    const brand = el('div', 'nb-menu-h'); brand.append(el('b', null, 'NAKED'), el('span', null, 'Brain')); nav.append(brand);
    item('pin', 'Scouting and tasks', () => (session ? menuGo(() => showWeek(), true) : setAppMode('sop')), mode === 'sop');
    if (session) {
      item('image', 'Photo feed', () => menuGo(() => { DG.view = 'feed'; openDigital({}); }));
      item('clock', 'Scouting, other days', () => menuGo(() => { DG.view = 'zones'; openDigital({}); }));
      item('sprout', 'Note on the greenhouse', () => menuGo(async () => {
        const fs = await dgFarmList(), unit = await getKV('unit').catch(() => null), f = fs.find(x => x.id === unit) || fs[0];
        if (f) openGreenhouse({ farm_id: f.id, day: todayISO(), extra: false, task_id: null }, () => showWeek());
      }));
      item('clipboard', 'Farm log', () => menuGo(() => openLog()));
      item('qr', 'Scan a label', () => menuGo(() => $('scan').click()));
    }
    nav.append(el('hr'));
    item('mic', 'Capture a note', () => setAppMode('capture'), mode === 'capture');
    if (session) item('camera', 'Gallery', () => setAppMode('gallery'), mode === 'gallery');
    nav.append(el('hr'));
    if (session) item('upload', 'Send everything now', () => sendAllNow());
    if (session) item('refresh', 'Sync', () => sync(false));
    item('settings', 'Settings', () => openSettings());
    const foot = el('p', null, ''); nav.append(foot);
    over.append(nav); over._close = () => close();
    over.onclick = e => { if (e.target === over) close(); };
    addEventListener('keydown', key);
    document.body.append(over);
    history.pushState({ nbMenu: true }, '');
    nav.tabIndex = -1; nav.focus({ preventScroll: true });
    if (!session) return;
    try {
      const n = await tx('outbox', 'readonly', s => s.count()), at = await getKV('synced_at');
      foot.textContent = [n ? `${n} waiting to be sent` : 'Everything sent', at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null].filter(Boolean).join(' · ');
    } catch (e) { /* no line */ }
  }
  document.querySelectorAll('[data-menu]').forEach(b => b.addEventListener('click', openMenu));
