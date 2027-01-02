/* Jarlight UI: every DOM screen and dialog, plus the game controller. Agent C. */
(function (JL) {
  'use strict';

  // ------------------------------------------------------------------
  // Fail-soft access to the other modules
  // ------------------------------------------------------------------
  const warned = {};
  function fnOf(mod, fn) {
    const m = JL[mod];
    if (m && typeof m[fn] === 'function') return m[fn].bind(m);
    if (!warned[mod + '.' + fn]) { warned[mod + '.' + fn] = true; console.error('[ui] missing JL.' + mod + '.' + fn); }
    return null;
  }
  function call(mod, fn, ...args) {
    const f = fnOf(mod, fn);
    if (!f) return undefined;
    try { return f(...args); } catch (e) { console.error('[ui] JL.' + mod + '.' + fn + ' failed', e); return undefined; }
  }
  const R = (fn, ...args) => call('rules', fn, ...args);
  const V = (fn, ...args) => call('render', fn, ...args);
  const M = (fn, ...args) => call('meta', fn, ...args);
  function emit(evt, data) { if (JL.bus) JL.bus.emit(evt, data); }
  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
  // Wait for a render promise, but never longer than ms (input is never blocked by this).
  function waitFor(p, ms) {
    if (!p || typeof p.then !== 'function') return Promise.resolve();
    return Promise.race([Promise.resolve(p).catch(() => {}), sleep(ms)]);
  }
  function meta() { return (JL.meta && JL.meta.get) ? JL.meta.get() : { level: 1, stars: 0, glimmers: 0, boosters: { spare: 0, lantern: 0 }, lanes: [0, 0, 0, 0, 0], album: [], streak: 0, daily: { results: {} }, lives: { on: false } }; }
  function setting(k, d) { const v = call('settings', 'get', k); return v === undefined ? d : v; }
  function dollars(n) { return JL.meta && JL.meta.dollars ? JL.meta.dollars(n) : '$' + (n * 0.04).toFixed(2); }
  function priceText(n) { return n + ' Glimmers (' + dollars(n) + ' at the smallest pack)'; }

  const MAX_SPARES = 2;
  const STAR = '\u2605', GLIM = '\u2726';

  // ------------------------------------------------------------------
  // DOM helpers
  // ------------------------------------------------------------------
  let doc, root, topEl, midEl, bottomEl, dlgLayer, toastEl;
  function el(tag, cls, text) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function add(parent, ...kids) {
    for (const k of kids) {
      if (k == null || k === false) continue;
      parent.appendChild(typeof k === 'string' ? doc.createTextNode(k) : k);
    }
    return parent;
  }
  // A labelled button; every press emits 'button' {id}.
  function btn(id, label, onClick, o) {
    o = o || {};
    const b = el('button', 'btn' + (o.cls ? ' ' + o.cls : ''));
    b.type = 'button';
    b.dataset.id = id;
    if (o.icon) add(b, el('span', 'btn-icon', o.icon)).lastChild.setAttribute('aria-hidden', 'true');
    add(b, el('span', 'btn-label', label));
    if (o.sub) add(b, el('span', 'btn-sub', o.sub));
    if (o.disabled) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
    if (o.pressed != null) b.setAttribute('aria-pressed', o.pressed ? 'true' : 'false');
    if (o.role) b.setAttribute('role', o.role);
    if (o.checked != null) b.setAttribute('aria-checked', o.checked ? 'true' : 'false');
    if (o.aria) b.setAttribute('aria-label', o.aria);
    b.addEventListener('click', (ev) => {
      if (b.disabled) return;
      const dlg = b.closest && b.closest('.dialog');
      if (dlg && dlg.dataset.armed !== '1') { ev.preventDefault(); return; } // stray pour taps can't hit a dialog button
      emit('button', { id });
      try { onClick && onClick(ev); } catch (e) { console.error('[ui] button ' + id, e); }
    });
    return b;
  }
  function stat(value, label, cls) {
    const s = el('div', 'stat' + (cls ? ' ' + cls : ''));
    add(s, el('span', 'stat-val', String(value)), el('span', 'stat-label', label));
    return s;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  // bottomRows: when given, the bottom bar stacks these rows (home: main button row over the nav row),
  // so the insets sent to render cover everything the DOM puts over the scene.
  function setBars(top, mid, bottom, bottomRows, status) {
    clear(topEl); clear(midEl); clear(bottomEl);
    const main = el('div', 'top-main');
    add(main, ...(top || []));
    add(topEl, main);
    if (status && status.length) { const st = el('div', 'top-status'); add(st, ...status); add(topEl, st); }
    topEl.classList.toggle('has-status', !!(status && status.length));
    add(midEl, ...(mid || []));
    if (bottomRows) {
      for (const r of bottomRows) { const row = el('div', 'bar-row'); add(row, ...r); add(bottomEl, row); }
    } else add(bottomEl, ...(bottom || []));
    bottomEl.classList.toggle('rows', !!bottomRows);
    bottomEl.classList.toggle('empty', !(bottomRows || (bottom && bottom.length)));
    midEl.className = 'mid mid-' + (screen || 'none');
    fitLayout();
    syncInsets();
  }

  // ------------------------------------------------------------------
  // Fit pass: text never spills out of its button, chip, stat or bar.
  // CSS wraps text first; when a single word still can't fit (narrow phone, Android text scaling),
  // the bar switches to a roomier layout. Runs after every bar change, on resize and when the font loads.
  // ------------------------------------------------------------------
  function spills(e) { return e.scrollWidth > e.clientWidth + 1; }
  function anySpill(container) {
    if (!container || !container.getBoundingClientRect) return false;
    if (spills(container)) return true;
    for (const e of container.querySelectorAll('.btn, .btn-label, .btn-sub, .stat, .stat-val, .stat-label, .top-title, .top-center, .top-heading, .app-name, .moon-line, .top-moon, .moon-name, .cap, .top-stats')) {
      if (e.offsetParent !== null && spills(e)) return true;
    }
    return false;
  }
  const BOTTOM_STEPS = ['', 'fit-2col', 'fit-1col'];
  const TOP_STEPS = ['', 'fit-wrap'];
  function stepFit(container, steps) {
    for (const c of steps) if (c) container.classList.remove(c);
    if (!container.isConnected || !container.getBoundingClientRect().width) return;
    for (let i = 1; i < steps.length && anySpill(container); i++) {
      if (steps[i - 1]) container.classList.remove(steps[i - 1]);
      container.classList.add(steps[i]);
    }
  }
  function fitLayout() {
    if (!topEl || !bottomEl) return;
    try {
      stepFit(topEl, TOP_STEPS);
      for (const c of BOTTOM_STEPS) if (c) bottomEl.classList.remove(c);
      if (bottomEl.classList.contains('rows')) {
        // home: the main button row stays a row (its labels wrap); the nav row can stack.
        // Build 5: Home's main row (News & Events, Light, Play) always stays one row; its labels wrap and shrink instead.
        for (const r of bottomEl.querySelectorAll('.bar-row')) {
          if (r.querySelector('.news-orb')) { r.classList.add('home-main-row'); continue; }
          stepFit(r, BOTTOM_STEPS);
        }
      } else stepFit(bottomEl, BOTTOM_STEPS);
    } catch (e) { console.error('[ui] fit', e); }
  }
  function refit() { fitLayout(); syncInsets(); }

  // ------------------------------------------------------------------
  // Toasts and dialogs
  // ------------------------------------------------------------------
  let toastTimer = null;
  function toast(text) {
    if (!toastEl) return;
    toastEl.textContent = text;
    // Build 3: during play a note sits over the top bar, never over the shelf or Granny Moon.
    toastEl.classList.toggle('toast-top', screen === 'level' || screen === 'daily');
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), text.length > 60 ? 4200 : 2400);
  }

  let dialogOpen = false;
  // spec: {title, lines:[string|Node], buttons:[{id,label,sub,primary,cls,disabled,onClick,keep}], cls}
  function openDialog(spec) {
    timerAccrue();
    clear(dlgLayer);
    const box = el('div', 'dialog' + (spec.cls ? ' ' + spec.cls : ''));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.dataset.armed = '0';
    const h = el('h2', 'dialog-title', spec.title || '');
    h.id = 'dlg-title';
    box.setAttribute('aria-labelledby', 'dlg-title');
    add(box, h);
    for (const ln of spec.lines || []) add(box, typeof ln === 'string' ? el('p', 'dialog-text', ln) : ln);
    const row = el('div', 'dialog-buttons');
    for (const b of spec.buttons || []) {
      add(row, btn(b.id, b.label, () => { if (!b.keep) closeDialog(); b.onClick && b.onClick(); },
        { cls: 'btn-big' + (b.primary ? ' btn-primary' : '') + (b.cls ? ' ' + b.cls : ''), sub: b.sub, disabled: b.disabled }));
    }
    add(box, row);
    add(dlgLayer, box);
    dlgLayer.classList.add('open');
    dialogOpen = true;
    const arm = () => { box.dataset.armed = '1'; box.classList.add('armed'); };
    if (JL.ui.ARM_MS > 0) setTimeout(arm, JL.ui.ARM_MS); else arm();
    try { const first = row.querySelector('button:not([disabled])'); if (first) first.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    return box;
  }
  function closeDialog() {
    if (!dlgLayer) return;
    clear(dlgLayer);
    dlgLayer.classList.remove('open');
    dialogOpen = false;
    if (game && game.timer) game.timer.lastTs = nowMs();
  }
  function confirmDialog(title, text, yesLabel, noLabel, onYes, onNo) {
    openDialog({ title, lines: [text], buttons: [
      { id: 'confirm-yes', label: yesLabel, primary: true, onClick: onYes },
      { id: 'confirm-no', label: noLabel, onClick: onNo }
    ] });
  }

  // ------------------------------------------------------------------
  // Theme, reduced motion, insets
  // ------------------------------------------------------------------
  // Build 3: Jarlight has one colour scheme of its own (JL.THEMES[0]); there is no theme picker.
  function applyTheme() {
    const t = (JL.THEMES || [])[0];
    if (!t) return;
    const de = doc.documentElement;
    for (const k in t.tokens) de.style.setProperty(k, t.tokens[k]);
    if (t.sky) { de.style.setProperty('--sky-top', t.sky.top); de.style.setProperty('--sky-mid', t.sky.mid); de.style.setProperty('--sky-horizon', t.sky.horizon); }
    de.setAttribute('data-theme', t.id);
    de.style.colorScheme = t.dark ? 'dark' : 'light';
    let mt = doc.querySelector('meta[name="theme-color"]');
    if (!mt && doc.head) { mt = doc.createElement('meta'); mt.setAttribute('name', 'theme-color'); doc.head.appendChild(mt); }
    if (mt) mt.setAttribute('content', t.tokens['--bg']);
    V('setTheme', t);
  }
  function applyReduced(on) {
    doc.documentElement.classList.toggle('reduced-motion', !!on);
    V('setReducedMotion', !!on);
  }
  let lastInsets = { top: -1, bottom: -1 };
  function measureInsets() {
    if (!topEl || !bottomEl) return;
    let t = topEl.getBoundingClientRect().height, b = bottomEl.getBoundingClientRect().height;
    if (!t) t = 64;
    if (!b) b = bottomEl.classList.contains('empty') ? 0 : 96;
    t = Math.round(t); b = Math.round(b);
    if (t !== lastInsets.top || b !== lastInsets.bottom) {
      lastInsets = { top: t, bottom: b };
      V('setInsets', { top: t, bottom: b });
      doc.documentElement.style.setProperty('--top-h', t + 'px');
      doc.documentElement.style.setProperty('--bottom-h', b + 'px');
    }
  }
  function syncInsets() {
    measureInsets();
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf === 'function') raf(measureInsets); else setTimeout(measureInsets, 0);
  }

  // ------------------------------------------------------------------
  // Shared bits
  // ------------------------------------------------------------------
  let screen = null;       // 'home' | 'level' | 'daily' | 'dailyResult' | 'album' | 'settings' | 'shop' | 'events'
  let sceneName = null;    // last emitted 'scene'
  let game = null;         // the running shelf, see beginGame
  let skyTimer = null;

  function setScene(renderScene, name) {
    V('setScene', renderScene);
    if (renderScene !== 'level') dawnTo(null);
    if (name !== sceneName) { sceneName = name; emit('scene', { name }); }
  }
  function phaseNow() { return call('moon', 'phase', new Date()) || null; }
  function phaseLabel(p) { return p ? ((p.emoji ? p.emoji + ' ' : '') + p.name) : ''; }
  function moonNight() {
    const d = new Date();
    if (call('moon', 'isFull', d)) return 'full';
    if (call('moon', 'isNew', d)) return 'new';
    return null;
  }
  function hamletFocus() { const l = meta().lanes; for (let i = 0; i < l.length; i++) if (l[i] < 6) return i; return l.length - 1; }
  function setHamlet() { V('setHamlet', { lanes: meta().lanes.slice(), focus: hamletFocus() }); }
  function levelCount() { return (JL.levels && JL.levels.count) || (JL.levels && JL.levels.pack && JL.levels.pack.length) || 60; }
  function todayKey() { return JL.util.dateKey(new Date()); }
  function stopSkyTimer() { if (skyTimer) { clearInterval(skyTimer); skyTimer = null; } }
  function untilMidnight() {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
    const mins = Math.max(1, Math.ceil((next - now) / 60000));
    const h = Math.floor(mins / 60), m = mins % 60;
    return 'Next sky in ' + (h ? h + ' h ' : '') + m + ' min';
  }
  function countSleeping(st) {
    let n = 0;
    for (const j of (st && st.jars) || []) for (const it of j.items || []) if (it.s) n++;
    return n;
  }
  function countDone(st) { let n = 0; for (const j of (st && st.jars) || []) if (j.done) n++; return n; }
  function numId(def) { return typeof def.id === 'number' ? def.id : 0; }

  function navBar(current) {
    const items = [
      ['nav-daily', 'Tonight\u2019s Sky', '\u{1F319}', openDaily],
      ['nav-album', 'Album', '\u2728', showAlbum],
      ['nav-shop', 'Shop', '\u{1F6CD}\uFE0F', showShop],
      ['nav-settings', 'Settings', '\u2699\uFE0F', showSettings]
    ];
    return items.map(([id, label, icon, fn, sub]) => {
      const key = id.slice(4);
      const b = btn(id, label, fn, { cls: 'nav-btn' + (current === key ? ' current' : ''), icon, sub });
      if (current === key) b.setAttribute('aria-current', 'page');
      return b;
    });
  }
  function homeButton(onClick) { return btn('home', 'Home', onClick || goHome, { cls: 'top-btn', icon: '\u2302' }); }
  function countsStats() {
    const s = meta();
    const out = [stat(s.stars, 'Stars', 'stat-stars'), stat(s.glimmers, 'Glimmers', 'stat-glim')];
    if (s.lives && s.lives.on) { const li = M('livesInfo') || {}; out.push(stat(li.count, 'Lives')); }
    return out;
  }

  // ------------------------------------------------------------------
  // Dawn: the level clock (CONTRACT-v2 B)
  // ------------------------------------------------------------------
  let ticker = null;
  function nowMs() { const p = globalThis.performance; return (p && typeof p.now === 'function') ? p.now() : Date.now(); }
  function fmtTime(sec) { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), r = sec % 60; return m + ':' + (r < 10 ? '0' : '') + r; }
  // Optional render hook: guarded so a render.js without it stays quiet.
  function dawnTo(f) {
    const r = JL.render;
    if (r && typeof r.setDawn === 'function') { try { r.setDawn(f); } catch (e) { console.error('[ui] JL.render.setDawn failed', e); } }
  }
  function newTimer(mode, def) {
    if (mode !== 'level') return null;
    const t = M('timerFor', def);
    if (!t) return null;
    return { kind: t.kind, target: t.target, limit: t.limit, extra: 0, ms: 0, started: false, lastTs: 0, lastSec: -1, swiftMissed: false };
  }
  function limitOf(t) { return t.limit + t.extra; }
  function dawnFrac(t) { return t.kind === 'dawn' ? JL.util.clamp(t.ms / 1000 / limitOf(t), 0, 1) : null; }
  function clockRuns(g) {
    return !!(g && g.timer && g.timer.started && !g.over && game === g && !dialogOpen && screen === 'level' && !(doc && doc.hidden));
  }
  // Add the time since the last look, but only while the clock runs (dialogs, a hidden page and other screens pause it).
  function timerAccrue() {
    const g = game; if (!g || !g.timer) return;
    const t = g.timer, n = nowMs();
    if (clockRuns(g)) t.ms += Math.min(1500, Math.max(0, n - t.lastTs));
    t.lastTs = n;
  }
  function startTicker() { if (!ticker) ticker = setInterval(timerTick, 200); }
  function stopTicker() { if (ticker) { clearInterval(ticker); ticker = null; } }
  function startClock(g) {
    const t = g.timer; if (!t || t.started) return;
    t.started = true; t.lastTs = nowMs(); t.lastSec = -1;
    startTicker();
  }
  function timerTick() {
    const g = game;
    if (!g || !g.timer) { stopTicker(); return; }
    timerAccrue();
    if (!clockRuns(g)) return;
    const t = g.timer;
    const sec = Math.floor(t.ms / 1000);
    if (sec !== t.lastSec) { t.lastSec = sec; onClockSecond(g, sec); }
  }
  function onClockSecond(g, sec) {
    const t = g.timer;
    if (!t.swiftMissed && sec > t.target) t.swiftMissed = true;
    if (t.kind === 'dawn') {
      const lim = limitOf(t), left = Math.max(0, lim - sec);
      emit('timer', { left, limit: lim, target: t.target, kind: 'dawn' });
      if (left > 0 && left <= 10) emit('timeLow', { left });
      dawnTo(dawnFrac(t));
      showClock(g);
      if (t.ms >= lim * 1000) onDawn(g);
    } else {
      dawnTo(null);
      if (!t.swiftMissed) emit('timer', { left: Math.max(0, t.target - sec), limit: null, target: t.target, kind: 'swift' });
      showClock(g);
    }
  }
  // The clock capsule in the top bar.
  function showClock(g) {
    const t = g && g.timer, c = g && g.clockEl;
    if (!t || !c) return;
    const sec = Math.floor(t.ms / 1000);
    let text, cls = 'cap clock';
    if (t.kind === 'dawn') {
      const left = Math.max(0, limitOf(t) - sec);
      text = 'Dawn in ' + fmtTime(left);
      cls += ' clock-dawn' + (left <= 10 ? ' low' : left <= 30 ? ' warm' : '');
      c.setAttribute('aria-label', 'Time until dawn ' + fmtTime(left));
    } else if (t.swiftMissed) {
      text = 'Swift missed'; cls += ' clock-missed';
      c.setAttribute('aria-label', 'Swift time missed');
    } else {
      text = 'Swift ' + fmtTime(t.target - sec); cls += ' clock-swift';
      c.setAttribute('aria-label', 'Swift bonus time left ' + fmtTime(t.target - sec));
    }
    if (g.clockBumpUntil && nowMs() < g.clockBumpUntil) cls += ' bump';
    if (c.textContent !== text) c.textContent = text;
    if (c.className !== cls) c.className = cls;
  }

  function onDawn(g) {
    if (g.over || game !== g) return;
    g.over = true;
    g.sel = null;
    V('setSelected', null);
    V('setDoze', true);
    emit('dawn', {});
    showDawnFail(g);
  }
  function showDawnFail(g) {
    const st = g.state;
    const left = R('movesLeft', st);
    const jammed = !!R('isJammed', st);
    const stuck = jammed || !canFinish(st); // build 4: never sell time on a shelf that can't be finished
    const canMore = (typeof left !== 'number' || left > 0) && !stuck;
    const have = meta().glimmers;
    const lines = [], buttons = [];
    if (canMore) {
      const price = M('continuePrice', g.contIdx, false);
      lines.push('The night is over before the shelf. Thirty more seconds of dark can still be bought.');
      buttons.push({ id: 'continue-time', label: '+30 seconds — ' + priceText(price), primary: true,
        sub: (have < price ? 'Not enough: you have ' : 'You have ') + have + ' Glimmers', disabled: have < price,
        keep: true, onClick: () => continueTime(g, price) });
    } else {
      lines.push(stuck ? 'The night is over, and this shelf can\u2019t be finished from here.' : 'The night is over, and no moves are left.');
    }
    buttons.push({ id: 'try-again', label: 'Try again', onClick: () => { M('loseLevel', g.def, {}); startLevel(g.def.id); } });
    buttons.push({ id: 'fail-home', label: 'Home', cls: 'btn-quiet', onClick: () => { M('loseLevel', g.def, {}); goHome(); } });
    openDialog({ title: 'Dawn broke', cls: 'dialog-fail dialog-dawn', lines, buttons });
  }
  function continueTime(g, price) {
    if (game !== g) return;
    if (!M('spend', price)) { toast('Not enough Glimmers'); return; }
    closeDialog();
    g.contIdx++;
    g.addedSecs = (g.addedSecs || 0) + ((JL.meta && JL.meta.ECON && JL.meta.ECON.timeContinue) || 30);
    g.timer.extra += (JL.meta && JL.meta.ECON && JL.meta.ECON.timeContinue) || 30;
    g.timer.lastTs = nowMs(); g.timer.lastSec = -1;
    g.clockBumpUntil = nowMs() + 2500; // the clock capsule sparkles to show the added time
    g.over = false;
    g.seq++;
    V('setDoze', false);
    dawnTo(dawnFrac(g.timer));
    renderGameChrome();
    startTicker();
  }

  // ------------------------------------------------------------------
  // Home
  // ------------------------------------------------------------------
  function goHome() {
    closeDialog();
    stopSkyTimer();
    game = null;
    screen = 'home';
    setScene('home', 'home');
    V('setGauge', null); V('setDoze', false); V('showHand', null); V('setSelected', null);
    const p = phaseNow();
    if (p) V('setMoon', p);
    setHamlet();
    const s = meta();
    const task = M('nextTask');
    const canLight = task && s.stars >= task.cost;
    const count = levelCount();
    const levelsLeft = s.level <= count;

    const title = el('div', 'top-title');
    add(title, el('span', 'app-name', 'Jarlight'), p ? el('span', 'moon-line', phaseLabel(p)) : null);
    const stats = el('div', 'top-stats'); add(stats, ...countsStats());

    // Build 4: the streak plate and the Events button sit above the notes (Home only, never during play).
    const ev = M('eventInfo');
    const topRow = el('div', 'home-top');
    add(topRow, streakPlate(), btn('events', 'Events', showEvents, { cls: 'events-btn', icon: '\u{1F4C5}', sub: ev ? ev.name : null }));
    const notes = el('div', 'home-notes');
    {
      const nt = tonightNight();
      if (nt.holiday) add(notes, el('p', 'note', nt.holiday.name + ': Tonight\u2019s Sky pays 2 stars.'));
      else if (nt.moon === 'full') add(notes, el('p', 'note', 'Full Moon Night: Tonight\u2019s Sky pays 2 stars.'));
      else if (nt.moon === 'new') add(notes, el('p', 'note', 'New Moon Night: the darkest sky, the most stars.'));
    }
    if (ev) add(notes, el('p', 'note', eventLine(ev)));
    {
      const key = todayKey();
      const played = M('dailyPlayed', key);
      add(notes, el('p', 'note', 'Tonight\u2019s Sky: ' + (played ? 'played (' + played.moves + ' moves, par ' + played.par + ')' : 'a new puzzle is up')));
    }
    if (s.streak > 0 && s.level >= 11) {
      const fb = M('streakBoosters') || {};
      if (fb.lantern) add(notes, el('p', 'note', 'Glow streak ' + s.streak + (fb.spare ? ': free Lantern and Spare Jar next level' : ': free Lantern next level')));
    }
    {
      const seen = s.seenPieces || {};
      if (s.level >= 11 && s.level <= 24 && !seen['clock-swift']) add(notes, el('p', 'note', 'Levels from 11 have a Swift time: finish inside it for 2 extra Glimmers. The clock starts on your first pour.'));
      if (s.level >= 25 && !seen['clock-dawn']) add(notes, el('p', 'note', 'Levels from 25 have a dawn limit: finish before dawn breaks. The clock starts on your first pour.'));
    }
    if (!canLight && levelsLeft && task) add(notes, el('p', 'note', 'Next in the hamlet: ' + task.name + ', ' + task.laneName + ' (' + task.cost + ' ' + STAR + '; you have ' + s.stars + ')'));
    if (!task) add(notes, el('p', 'note', 'Every lane is lit and all five constellations are back.'));

    const mainRow = [];
    if (canLight) {
      mainRow.push(btn('light', 'Light: ' + task.name + ' (' + task.cost + ' ' + STAR + ')', lightTask, { cls: 'btn-main btn-primary pulse grow2', sub: task.laneName }));
      if (levelsLeft) mainRow.push(btn('play', 'Play level ' + s.level, () => startLevel(s.level), { cls: 'btn-main grow1' }));
    } else if (levelsLeft) {
      mainRow.push(btn('play', 'Play level ' + s.level, () => startLevel(s.level), { cls: 'btn-main btn-primary grow2' }));
    } else {
      mainRow.push(btn('play', 'All ' + count + ' levels done: more soon', null, { cls: 'btn-main grow2', disabled: true }));
    }
    // Build 5: the News & Events orb sits in the bottom row beside Play; with the panels hidden the sky is fully clear.
    mainRow.unshift(newsOrb(ev, s));
    setBars([title, stats], panelsHidden() ? [] : [topRow, notes], null, [mainRow, navBar('home')]);
    homeTips();
  }

  // ---- Build 5: show or hide the Home panels so the whole hamlet can be seen ----
  // Each time the game opens the panels show first, so their news is seen once per session; once hidden they stay
  // hidden for the rest of that session (also after levels), and open again the next time the game is opened.
  const SEEN_KEY = 'jarlight.panels.seen.v1';
  let panelsOff = false;
  function store() { try { return globalThis.localStorage || null; } catch (e) { return null; } }
  function panelsHidden() { return panelsOff; }
  function panelsNow(ev, s) {
    const played = !!M('dailyPlayed', todayKey());
    return { week: ev ? ev.name + ':' + (ev.start || ev.week || '') : '', daily: todayKey() + ':' + (played ? 1 : 0), streak: (s.streak | 0) + ':' + (M('dailyStreak', todayKey()) | 0) };
  }
  function panelsSeen() { const st = store(); try { return JSON.parse((st && st.getItem(SEEN_KEY)) || 'null') || {}; } catch (e) { return {}; } }
  function markPanelsSeen(ev, s) { const st = store(); try { if (st) st.setItem(SEEN_KEY, JSON.stringify(panelsNow(ev, s))); } catch (e) { /* ignore */ } }
  function togglePanels() { panelsOff = !panelsOff; goHome(); }
  function newsOrb(ev, s) {
    if (!panelsHidden()) {
      markPanelsSeen(ev, s);
      return btn('news', 'Hide news', togglePanels, { cls: 'btn-main news-orb', icon: '\u{1F3EE}' });
    }
    // Hidden: a gold badge counts what is new since the panels were last open.
    const now = panelsNow(ev, s), seen = panelsSeen();
    let fresh = 0;
    if (now.week !== seen.week) fresh++;
    if (now.daily !== seen.daily && !M('dailyPlayed', todayKey())) fresh++;
    if (now.streak !== seen.streak) fresh++;
    const b = btn('news', 'News & Events', togglePanels, { cls: 'btn-main news-orb' + (fresh ? ' has-news' : ''), icon: '\u{1F3EE}' });
    if (fresh) { const badge = el('span', 'panels-badge', String(fresh)); badge.setAttribute('aria-label', fresh + ' new'); add(b, badge); }
    return b;
  }


  // ---- Build 5: one short card the first time the player meets each system (no up-front tour) ----
  // Each card shows once (remembered on this device) and can be skipped; Settings > How to play lists them all.
  const TIPS_KEY = 'jarlight.tips.seen.v1';
  const TIPS = [
    { id: 'pour', title: 'Pouring', icon: '\u{1FAD9}', lines: [
      'Tap a jar, then tap the jar to pour into. The top fireflies pour onto the same colour or into an empty jar, as many as fit.',
      'A jar is finished when it holds every firefly of one colour. Finish every colour to win the level.'] },
    { id: 'light', title: 'Stars light the hamlet', icon: '\u2B50', lines: [
      'Every win gives you Stars. Spend them on Home with the gold Light button to light windows, lamps and lanterns in the hamlet.',
      'Each lane has 6 tasks. Light all 6 and its constellation comes back to the sky, with a lane chest of Glimmers and boosters.'] },
    { id: 'glimmers', title: 'Glimmers', icon: '\u2726', lines: [
      'Glimmers come from wins: 3 a level, 6 on hard levels, 5 for Tonight\u2019s Sky and 10 from each lane chest.',
      'Spend them in the Shop on boosters, or on extra moves when a level is close.'] },
    { id: 'boosters', title: 'Boosters', icon: '\u{1F3EE}', lines: [
      'Spare Jar adds one empty jar to the shelf. Lantern wakes every sleeping firefly.',
      'Both buttons sit under the shelf in each level. Lane chests and glow streaks also give them free.'] },
    { id: 'sleeping', title: 'Sleeping fireflies', icon: '\u{1F4A4}', lines: [
      'A sleeping firefly hides its colour. It wakes when it reaches the top of its jar, and a jar can\u2019t be finished while one sleeps in it.',
      'A Lantern wakes them all at once.'] },
    { id: 'lids', title: 'Dew-stuck lids', icon: '\u{1F512}', lines: [
      'A jar with a lid can\u2019t be poured into or out of. Finish any jar and every stuck lid opens.'] },
    { id: 'moves', title: 'Granny Moon\u2019s moves', icon: '\u{1F315}', lines: [
      'Granny Moon counts the moves you have left. When she runs out, she dozes off and the level ends.',
      'Undo takes back a pour and Restart starts the shelf again. Extra moves are only offered when they can still win.'] },
    { id: 'daily', title: 'Tonight\u2019s Sky', icon: '\u{1F319}', lines: [
      'One new puzzle each night, the same all day. A win pays 1 Star and 5 Glimmers, and 2 Stars on full moon and holiday nights.',
      'Play it on days in a row to build your daily streak.'] },
    { id: 'events', title: 'Weekly events', icon: '\u{1F4C5}', lines: [
      'One free event runs each week, Monday to Sunday. It adds something to your wins while it lasts.',
      'Moon and holiday nights change Tonight\u2019s Sky. The News & Events button on Home shows what is on now.'] },
    { id: 'streaks', title: 'Streaks', icon: '\u{1F525}', lines: [
      'Glow streak counts first-try wins in a row from level 11. Three in a row start the next level with a free Lantern.',
      'Daily streak counts the days in a row you win Tonight\u2019s Sky.'] },
    { id: 'clock', title: 'Swift time and dawn', icon: '\u23F1', lines: [
      'From level 11 each level has a Swift time: finish inside it for 2 extra Glimmers.',
      'From level 25 each level also has a dawn limit: finish before dawn breaks. The clock starts on your first pour.'] },
    { id: 'album', title: 'Constellation album', icon: '\u2728', lines: [
      'Each lane you finish in the hamlet brings one constellation back. The album keeps every one you restore, with its story.'] }
  ];
  function tipsSeen() { const st = store(); try { return JSON.parse((st && st.getItem(TIPS_KEY)) || 'null') || {}; } catch (e) { return {}; } }
  function markTip(ids) { const st = store(); const seen = tipsSeen(); for (const id of ids) seen[id] = 1; try { if (st) st.setItem(TIPS_KEY, JSON.stringify(seen)); } catch (e) { /* ignore */ } }
  function tipById(id) { return TIPS.find(t => t.id === id) || null; }
  function tipBox(t) {
    const box = el('div', 'tip-body');
    for (const ln of t.lines) add(box, el('p', 'dialog-text', ln));
    return box;
  }
  // Shows the card once; then() runs after it is closed, or at once when the card was seen before.
  function tipOnce(id, then) {
    const t = tipById(id);
    if (!t || tipsSeen()[id] || dialogOpen) { if (then) then(); return false; }
    markTip([id]);
    openDialog({ title: t.icon + ' ' + t.title, cls: 'dialog-tip', lines: [tipBox(t), el('p', 'dialog-text dim', 'All of these are in Settings > How to play.')], buttons: [
      { id: 'tip-ok', label: 'Got it', primary: true, onClick: () => { if (then) then(); } },
      { id: 'tip-skip', label: 'Skip all tips', onClick: () => { markTip(TIPS.map(x => x.id)); if (then) then(); } }
    ] });
    return true;
  }
  // Home: at most one card per visit, after any other dialog has had its turn.
  function homeTips() {
    setTimeout(() => {
      if (screen !== 'home' || dialogOpen) return;
      const s = meta();
      const task = M('nextTask');
      const order = [];
      if (task && s.stars >= task.cost) order.push('light');
      if (s.glimmers > 0 && s.level >= 2) order.push('glimmers');
      if (s.level >= 3) order.push('boosters');
      if (M('eventInfo') && s.level >= 3) order.push('events');
      if (s.streak > 0 || (M('dailyStreak', todayKey()) | 0) > 0) order.push('streaks');
      if (s.level >= 11) order.push('clock');
      if (s.album && s.album.length) order.push('album');
      const seen = tipsSeen();
      const next = order.find(id => !seen[id]);
      if (next) tipOnce(next);
    }, 450);
  }
  function showHowTo() {
    closeDialog(); stopSkyTimer();
    game = null; screen = 'howto';
    setScene('home', 'home');
    V('setGauge', null); V('showHand', null);
    setHamlet();
    const sheet = el('section', 'sheet howto-sheet');
    add(sheet, el('h2', 'sheet-title', 'How to play'));
    for (const t of TIPS) {
      const card = el('article', 'howto-card');
      const ic = el('span', 'howto-icon', t.icon); ic.setAttribute('aria-hidden', 'true');
      const txt = el('div', 'howto-text');
      add(txt, el('h3', 'howto-name', t.title));
      for (const ln of t.lines) add(txt, el('p', 'sheet-text', ln));
      add(card, ic, txt);
      add(sheet, card);
    }
    add(sheet, btn('tips-reset', 'Show the tip cards again', () => { const st = store(); try { if (st) st.removeItem(TIPS_KEY); } catch (e) { /* ignore */ } toast('Tip cards will show again as you meet each part.'); }, { cls: 'btn-big' }));
    const title = el('div', 'top-title'); add(title, el('span', 'app-name', 'How to play'));
    const stats = el('div', 'top-stats'); add(stats, ...countsStats());
    setBars([btn('back', 'Settings', showSettings, { cls: 'top-btn', icon: '\u2190' }), title, stats], [sheet], navBar('settings'));
  }

  // ------------------------------------------------------------------
  // Build 4: streaks plate, weekly events, moon and holiday nights
  // ------------------------------------------------------------------
  function evNow() { return call('events', 'now') || new Date(); }
  function tonightNight() { return call('events', 'night', todayKey()) || { holiday: null, moon: moonNight(), special: false }; }
  function eventLine(ev) {
    let t = 'This week: ' + ev.name + ' (' + ev.short;
    if (ev.id === 'festival') t += ', ' + ev.toNext + (ev.toNext === 1 ? ' win' : ' wins') + ' to go';
    return t + ').';
  }
  // The glow streak (first-try wins in a row, from level 11) and the daily streak, on one crafted plate.
  function streakPlate() {
    const s = meta();
    const ds = M('dailyStreak', todayKey()) || 0;
    const plate = el('div', 'streak-plate');
    plate.setAttribute('role', 'group');
    plate.setAttribute('aria-label', 'Streaks: glow streak ' + s.streak + ', daily streak ' + ds);
    const cell = (cls, icon, label, val, unit) => {
      const c = el('div', 'streak-cell ' + cls);
      const ic = el('span', 'streak-icon', icon); ic.setAttribute('aria-hidden', 'true');
      const v = el('span', 'streak-num');
      add(v, el('span', 'streak-val', String(val)), unit ? el('span', 'streak-unit', unit) : null);
      const txt = el('div', 'streak-text');
      add(txt, el('span', 'streak-label', label), v);
      add(c, ic, txt);
      return c;
    };
    add(plate,
      cell('streak-glow', '\u2726', 'Glow streak', s.streak, s.streak === 1 ? 'win' : 'wins'),
      cell('streak-daily', '\u{1F319}', 'Daily streak', ds, ds === 1 ? 'night' : 'nights'));
    return plate;
  }
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function keyDate(k) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : new Date(); }
  function dayLabel(k) { const d = keyDate(k); return DOW[d.getDay()] + ' ' + d.getDate() + ' ' + MON[d.getMonth()]; }
  function rangeLabel(a, b) {
    if (!b || a === b) return dayLabel(a);
    const da = keyDate(a), db = keyDate(b);
    return da.getMonth() === db.getMonth() ? da.getDate() + '\u2013' + db.getDate() + ' ' + MON[db.getMonth()] : da.getDate() + ' ' + MON[da.getMonth()] + ' \u2013 ' + db.getDate() + ' ' + MON[db.getMonth()];
  }
  function showEvents() {
    closeDialog(); stopSkyTimer();
    game = null; screen = 'events';
    setScene('home', 'home');
    V('setGauge', null); V('showHand', null);
    setHamlet();
    const today = JL.util.dateKey(evNow());
    const sheet = el('section', 'sheet events-sheet');
    add(sheet, el('h2', 'sheet-title', 'Events'),
      el('p', 'sheet-text', 'One event runs each week, Monday to Sunday in your local time. Moon and holiday nights change Tonight\u2019s Sky. Every event is free.'));
    const info = M('eventInfo');
    const wks = call('events', 'weeks', evNow(), 4) || [];
    add(sheet, el('h3', 'sheet-sub', 'This week'));
    wks.forEach((w, i) => {
      if (i === 1) add(sheet, el('h3', 'sheet-sub', 'Coming up'));
      const card = el('article', 'event-card' + (i === 0 ? ' now' : ''));
      const ic = el('span', 'event-icon', w.icon); ic.setAttribute('aria-hidden', 'true');
      const txt = el('div', 'event-text');
      const when = i === 0 ? (w.daysLeft === 0 ? 'Ends tonight' : 'Ends ' + dayLabel(w.end) + ' (' + (w.daysLeft + 1) + ' days left)') : rangeLabel(w.start, w.end);
      add(txt, el('h4', 'event-name', w.name), el('p', 'event-when', when), el('p', 'event-gives', w.gives));
      if (i === 0 && info && info.id === 'festival') add(txt, el('p', 'event-progress', 'Wins this week: ' + info.wins + '. Next free Lantern in ' + info.toNext + (info.toNext === 1 ? ' win.' : ' wins.') + (info.lanterns ? ' Lanterns earned: ' + info.lanterns + '.' : '')));
      add(card, ic, txt);
      add(sheet, card);
    });
    add(sheet, el('h3', 'sheet-sub', 'Moon and holiday nights'), el('p', 'sheet-text dim', 'The next 30 days. Holiday and full moon nights don\u2019t add up; Starfall Week\u2019s extra star does.'));
    const list = el('div', 'night-list');
    const ns = call('events', 'nights', evNow(), 30) || [];
    if (!ns.length) add(list, el('p', 'sheet-text', 'No special nights in the next 30 days.'));
    for (const n of ns) {
      const row = el('article', 'night-row night-' + n.kind);
      const ic = el('span', 'night-icon', n.kind === 'full' ? '\u{1F315}' : n.kind === 'new' ? '\u{1F311}' : '\u2728'); ic.setAttribute('aria-hidden', 'true');
      const txt = el('div', 'event-text');
      const isNow = n.start <= today && today <= n.end;
      add(txt, el('h4', 'event-name', n.name), el('p', 'event-when', (isNow ? 'Tonight \u00b7 ' : '') + rangeLabel(n.start, n.end)), el('p', 'event-gives', n.gives));
      add(row, ic, txt);
      add(list, row);
    }
    add(sheet, list);
    const title = el('div', 'top-title'); add(title, el('span', 'app-name', 'Events'));
    const stats = el('div', 'top-stats'); add(stats, ...countsStats());
    setBars([homeButton(), title, stats], [sheet], navBar('events'));
    tipOnce('events');
  }

  function lightTask() {
    const r = M('buyTask');
    if (!r) { toast('Not enough stars yet'); goHome(); return; }
    emit('taskDone', { lane: r.lane, task: r.task });
    setHamlet();
    if (r.laneDone) {
      emit('laneDone', { lane: r.lane });
      goHome();
      const c = r.chest || {};
      openDialog({ title: r.laneName + ' is lit', cls: 'dialog-lane', lines: [
        r.constellation + ' is back in the sky.',
        el('p', 'lore', r.lore || ''),
        'Lane chest: +' + (c.glimmers || 0) + ' Glimmers, +' + (c.lantern || 0) + ' Lantern, +' + (c.spare || 0) + ' Spare Jar.'
      ], buttons: [
        { id: 'lane-album', label: 'See the album', primary: true, onClick: showAlbum },
        { id: 'lane-close', label: 'Back to the hamlet', onClick: goHome }
      ] });
    } else {
      toast(r.name + ': ' + r.laneName);
      goHome();
    }
  }

  // ------------------------------------------------------------------
  // The game controller (levels and Tonight's Sky)
  // ------------------------------------------------------------------
  function startLevel(n) {
    closeDialog();
    const def = call('levels', 'get', n);
    if (!def) { toast('Level ' + n + ' is not ready yet'); goHome(); return; }
    if (M('canPlay') === false) { livesDialog(n); return; }
    beginGame('level', def, null, null);
  }

  function livesDialog(n) {
    const li = M('livesInfo') || {};
    const mins = li.nextAt ? Math.max(1, Math.ceil((li.nextAt - Date.now()) / 60000)) : 30;
    const price = (JL.meta && JL.meta.ECON) ? JL.meta.ECON.livesRefill : 25;
    openDialog({ title: 'Out of lives', lines: ['Granny Moon is resting. The next life comes back in ' + mins + ' min.'], buttons: [
      { id: 'lives-refill', label: 'Refill lives: ' + price + ' Glimmers', sub: dollars(price) + ' at the smallest pack', primary: true, disabled: meta().glimmers < price,
        onClick: () => { if (M('refillLives')) startLevel(n); else goHome(); } },
      { id: 'lives-wait', label: 'Wait', onClick: goHome }
    ] });
  }

  function beginGame(mode, def, resumeState, dateKey) {
    closeDialog();
    stopSkyTimer();
    let state = resumeState || R('create', def);
    if (!state || !Array.isArray(state.jars)) {
      game = null;
      openDialog({ title: 'Something went wrong', lines: ['This shelf could not be set up. Please reload the page.'], buttons: [{ id: 'err-home', label: 'Home', primary: true, onClick: goHome }] });
      return;
    }
    const free = (mode === 'level' && numId(def) >= 11) ? (M('streakBoosters') || { lantern: 0, spare: 0 }) : { lantern: 0, spare: 0 };
    game = {
      mode, def, state, dateKey,
      history: [], sel: null,
      hand: (def.hand && def.hand.length) ? { steps: def.hand, i: 0 } : null,
      contIdx: 0, poured: !!resumeState, over: false, seq: 0,
      free: { lantern: free.lantern || 0, spare: free.spare || 0 },
      timer: newTimer(mode, def), addedMoves: 0, addedSecs: 0, swift: false
    };
    screen = mode;
    setScene('level', mode === 'daily' ? 'daily' : 'level');
    const p = phaseNow(); if (p) V('setMoon', p);
    setHamlet();
    V('setDoze', false);
    V('setLevel', state);
    V('setSelected', null);
    V('showHand', game.hand ? game.hand.steps[0] : null);
    if (def.sleeping && def.sleeping.length) M('markSeen', 'sleeping');
    if (def.lids && def.lids.length) M('markSeen', 'lids');
    {
      const levelTips = [];
      if (mode !== 'daily' && def.budget != null) levelTips.push('moves');
      if (def.sleeping && def.sleeping.length) levelTips.push('sleeping');
      if (def.lids && def.lids.length) levelTips.push('lids');
      const runTips = () => { const seen = tipsSeen(); const id = levelTips.find(x => !seen[x]); if (id) tipOnce(id, runTips); };
      runTips();
    }
    dawnTo(game.timer ? dawnFrac(game.timer) : null);
    updateGauge();
    renderGameChrome();
    // First Swift level and first Dawn level: say once how the clock works.
    if (game.timer) {
      const piece = 'clock-' + game.timer.kind;
      if (!(meta().seenPieces || {})[piece]) {
        M('markSeen', piece); // explained on the win screen before and on Home, never over the shelf
      }
    }
  }

  function updateGauge(pulse) {
    const g = game; if (!g) return;
    if (g.mode === 'daily' || g.state.budget == null) { V('setGauge', null); return; }
    const left = R('movesLeft', g.state);
    const gauge = { movesLeft: (typeof left === 'number' ? Math.max(0, left) : 0), budget: g.state.budget };
    if (pulse) gauge.pulse = true;
    V('setGauge', gauge);
  }

  function boosterSub(type) {
    const g = game, s = meta();
    const free = g ? g.free[type] : 0;
    if (free > 0) return free + ' free';
    const have = s.boosters[type] || 0;
    if (have > 0) return have + ' left';
    const price = M('boosterPrice', type);
    return price + ' ' + GLIM;
  }

  function bandLabel(def) { return def.band === 'hard' ? 'Hard' : def.band === 'tricky' ? 'Tricky' : ''; }
  function renderGameChrome() {
    const g = game; if (!g) return;
    const st = g.state, def = g.def, s = meta();
    const center = el('div', 'top-center');
    const info = el('div', 'level-info');
    info.setAttribute('aria-live', 'polite');
    const status = [];
    g.clockEl = null;
    if (g.mode === 'daily') {
      add(center, el('span', 'top-heading', 'Tonight\u2019s Sky'));
      status.push(el('span', 'cap moves', 'Moves ' + st.moves + (def.par != null ? ' \u00b7 par ' + def.par : '')));
      const p = phaseNow();
      const right = el('div', 'top-moon');
      add(right, el('span', 'moon-emoji', p && p.emoji ? p.emoji : ''), el('span', 'moon-name', p ? p.name : ''));
      setBars([homeButton(leaveGame), center, right], [], [
        btn('undo', 'Undo', undo, { cls: 'bar-btn', icon: '\u21B6', sub: 'Free', disabled: !g.history.length }),
        btn('restart', 'Restart', restart, { cls: 'bar-btn', icon: '\u21BB', sub: 'Moves count' })
      ], null, status);
      // Build 3: nothing sits over the shelf during play. The daily rules show on Home.
    } else {
      const left = R('movesLeft', st);
      const band = bandLabel(def);
      add(center, el('span', 'top-heading', 'Level ' + def.id), band ? el('span', 'band band-' + def.band, band) : null);
      if (st.budget != null) {
        const n = Math.max(0, left);
        const bump = g.movesBumpUntil && nowMs() < g.movesBumpUntil ? ' bump' : '';
        const ml = el('span', 'cap moves' + (n <= 2 ? ' low critical' : n <= 5 ? ' low' : '') + bump, (n === 1 ? 'Last move' : 'Moves ' + n));
        ml.setAttribute('aria-label', n + (n === 1 ? ' move left' : ' moves left'));
        status.push(ml);
      }
      if (g.timer) { g.clockEl = el('span', 'cap clock'); status.push(g.clockEl); }
      const right = el('div', 'top-stats'); add(right, stat(s.glimmers, 'Glimmers', 'stat-glim'));
      setBars([homeButton(leaveGame), center, right], [], [
        btn('undo', 'Undo', undo, { cls: 'bar-btn', icon: '\u21B6', sub: 'Free', disabled: !g.history.length }),
        btn('restart', 'Restart', restart, { cls: 'bar-btn', icon: '\u21BB', sub: (g.poured && def.budget != null) ? 'Is a loss' : 'Free' }),
        btn('spare', 'Spare Jar', useSpare, { cls: 'bar-btn', icon: '\u{1FAD9}', sub: boosterSub('spare'), disabled: (st.spares || 0) >= MAX_SPARES }),
        btn('lantern', 'Lantern', useLantern, { cls: 'bar-btn', icon: '\u{1F3EE}', sub: boosterSub('lantern') })
      ], null, status);
      showClock(g);
      // Build 3: no capsules over the shelf. The glow streak shows on Home and on the win screen,
      // free boosters show on their own buttons ("1 free"), and added moves or seconds show in the counters.
    }
  }

  function onJarTap(i) {
    const g = game;
    if (!g || g.over || dialogOpen || (screen !== 'level' && screen !== 'daily')) return;
    if (!JL.rules) return;
    const st = g.state;
    if (g.sel === null) {
      const run = R('topRun', st, i);
      if (run) { g.sel = i; V('setSelected', i); emit('tap', { jar: i }); }
      else { emit('invalid', { from: i, to: null }); V('flash', i); }
      return;
    }
    const from = g.sel;
    g.sel = null;
    V('setSelected', null);
    if (from === i) { emit('invalid', { from, to: i }); return; }
    if (!R('canPour', st, from, i)) { emit('invalid', { from, to: i }); V('flash', i); return; }
    doPour(from, i);
  }

  async function doPour(from, to) {
    const g = game;
    const prev = g.state;
    const res = R('pour', prev, from, to);
    if (!res || !res.state) { emit('invalid', { from, to }); V('flash', to); return; }
    g.history.push(prev);
    if (g.history.length > 300) g.history.shift();
    timerAccrue();
    if (g.timer && !g.timer.started) startClock(g);
    g.state = res.state;
    g.poured = true;
    const seq = ++g.seq;
    const completed = res.completed || [], unlocked = res.unlocked || [];
    emit('pour', { from, to, n: res.n, colour: res.colour });
    const base = countDone(prev);
    completed.forEach((j, k) => {
      const jar = res.state.jars[j];
      const colour = jar && jar.items && jar.items[0] ? jar.items[0].c : res.colour;
      emit('jarDone', { jar: j, colour, order: base + k });
    });
    if (res.woke) emit('wake', { count: res.woke });
    if (unlocked.length) emit('unlock', { jars: unlocked });
    const anim = V('update', g.state, { pour: { from, to, n: res.n, colour: res.colour }, completed, woke: res.woke || 0, unlocked });
    advanceHand(from, to);
    if (g.mode === 'daily') M('saveDailyRun', g.dateKey, g.state);
    updateGauge(true);
    renderGameChrome();
    if (g.mode !== 'daily' && g.state.budget != null) {
      const left = R('movesLeft', g.state);
      if (typeof left === 'number' && left <= 5) emit('movesLow', { left: Math.max(0, left) });
    }

    if (R('isWon', g.state)) {
      g.swift = !!(g.timer && g.timer.ms / 1000 <= g.timer.target);
      g.over = true;
      // Build 3: celebrate the instant the last firefly lands, not after the jar-complete animation.
      await waitFor(anim && anim.landed ? anim.landed : anim, 600);
      if (game !== g) return;
      onWin(g);
      return;
    }
    if (g.mode !== 'daily' && g.state.budget != null && R('movesLeft', g.state) <= 0) {
      g.over = true;
      await waitFor(anim, 900);
      if (game !== g || g.seq !== seq) return;
      showFail(g);
      return;
    }
    // Build 4: say so the moment the shelf can no longer be finished, however many moves are left,
    // not only when no pour is left (Joshua was stuck on level 25 with one pour that led nowhere).
    if (R('isJammed', g.state) || !canFinish(g.state)) {
      await waitFor(anim, 700);
      if (game !== g || g.seq !== seq || g.over) return;
      showJam(g);
    }
  }

  // ---- Dead ends (build 4) ----
  const DEAD_K = 60; // the solver looks this many pours ahead; every level and daily is won in far fewer
  function canFinish(st) {
    if (!st || R('isWon', st)) return true;
    const r = R('canWinWithin', st, DEAD_K);
    return r !== false; // only a firm "no" counts as a dead end
  }
  // How many pours to take back to reach a shelf that can still be finished (0 = none found).
  function poursBack(g) {
    for (let i = g.history.length - 1, n = 1; i >= 0 && n <= 40; i--, n++) if (canFinish(g.history[i])) return n;
    return 0;
  }
  function undoMany(n) {
    const g = game;
    if (!g || g.over || !n || g.history.length < n) return;
    const target = g.history[g.history.length - n];
    g.history.length = g.history.length - n;
    // Like Undo: the pours come back off the shelf, the moves already made still count.
    g.state = Object.assign({}, target, { moves: g.state.moves, budget: g.state.budget, spares: g.state.spares });
    g.seq++; g.sel = null;
    closeDialog();
    V('setSelected', null);
    V('setLevel', g.state);
    if (g.hand) { V('showHand', null); g.hand = null; }
    if (g.mode === 'daily') M('saveDailyRun', g.dateKey, g.state);
    updateGauge();
    renderGameChrome();
  }

  function advanceHand(from, to) {
    const g = game; if (!g || !g.hand) return;
    const step = g.hand.steps[g.hand.i];
    if (step && step[0] === from && step[1] === to) {
      g.hand.i++;
      const next = g.hand.steps[g.hand.i];
      V('showHand', next || null);
      if (!next) g.hand = null;
    } else { V('showHand', null); g.hand = null; }
  }

  function undo() {
    const g = game;
    if (!g || g.over) return;
    if (!g.history.length) { toast('Nothing to undo'); return; }
    const prev = g.history.pop();
    // Undo takes the pour back but gives no move back, so the gauge stays honest.
    g.state = Object.assign({}, prev, { moves: g.state.moves, budget: g.state.budget });
    g.seq++;
    g.sel = null;
    closeDialog();
    V('setSelected', null);
    V('setLevel', g.state);
    if (g.hand) { V('showHand', null); g.hand = null; }
    if (g.mode === 'daily') M('saveDailyRun', g.dateKey, g.state);
    updateGauge();
    renderGameChrome();
  }

  function restart() {
    const g = game; if (!g) return;
    if (g.mode === 'daily') {
      confirmDialog('Start the shelf again?', 'The jars go back to the start. Moves you have made tonight still count.', 'Start again', 'Keep playing', () => {
        if (game !== g) return;
        const fresh = R('create', g.def); if (!fresh) return;
        g.state = Object.assign({}, fresh, { moves: g.state.moves });
        g.history = []; g.sel = null; g.seq++;
        V('setSelected', null); V('setLevel', g.state);
        M('saveDailyRun', g.dateKey, g.state);
        renderGameChrome();
      });
      return;
    }
    // levels without a budget (1-3) can't be lost, so their restart is always free
    if (!g.poured || g.def.budget == null) { beginGame('level', g.def, null, null); return; }
    confirmDialog('Restart this level?', 'Restarting counts as a loss.', 'Restart', 'Keep playing', () => {
      if (game !== g) return;
      M('loseLevel', g.def, {});
      startLevel(g.def.id);
    });
  }

  function leaveGame() {
    const g = game;
    if (g && g.mode !== 'daily' && g.over && g.def.budget != null && !R('isWon', g.state)) {
      // out of moves (the fail dialog may not be up yet): leaving now is the loss it already is
      M('loseLevel', g.def, { needed: g.failNeeded });
      goHome();
      return;
    }
    if (!g || g.mode === 'daily' || !g.poured || g.over || g.def.budget == null) { goHome(); return; }
    confirmDialog('Leave this level?', 'Leaving after your first pour counts as a loss.', 'Leave', 'Keep playing', () => {
      if (game !== g) return;
      M('loseLevel', g.def, {});
      goHome();
    });
  }

  // ---- Boosters ----
  function boosterName(type) { return type === 'spare' ? 'Spare Jar' : 'Lantern'; }
  // Use a free charge, then one from the inventory, else offer to buy one with Glimmers.
  function useBoosterFlow(type, apply) {
    const g = game;
    if (g.free[type] > 0) { g.free[type]--; apply(); return; }
    if (M('useBooster', type)) { apply(); return; }
    const price = M('boosterPrice', type);
    const have = meta().glimmers;
    if (have < price) {
      openDialog({ title: 'Not enough Glimmers', lines: [
        'A ' + boosterName(type) + ' costs ' + priceText(price) + '. You have ' + have + ' Glimmers.',
        'Win levels to earn more: 3 Glimmers a win, 6 on hard levels, 5 for Tonight\u2019s Sky.'
      ], buttons: [{ id: 'nobuy-ok', label: 'OK', primary: true }] });
      return;
    }
    openDialog({ title: 'Buy a ' + boosterName(type) + '?', lines: [
      priceText(price) + '. It is used on this shelf right away.', 'You have ' + have + ' Glimmers.'
    ], buttons: [
      { id: 'buy-' + type, label: 'Buy for ' + price + ' Glimmers', primary: true, onClick: () => { if (game === g && M('spend', price)) apply(); } },
      { id: 'buy-cancel', label: 'Not now' }
    ] });
  }

  function useSpare() {
    const g = game;
    if (!g || g.over || g.mode === 'daily') return;
    if ((g.state.spares || 0) >= MAX_SPARES) { toast('The shelf has room for ' + MAX_SPARES + ' Spare Jars at most'); return; }
    useBoosterFlow('spare', () => applySpare(g));
  }
  function applySpare(g) {
    if (game !== g) return;
    const ns = R('addSpareJar', g.state);
    if (!ns) return;
    g.state = ns;
    g.history = g.history.map(h => R('addSpareJar', h) || h);
    g.seq++; g.sel = null;
    closeDialog();
    V('setSelected', null);
    V('setLevel', ns);
    renderGameChrome();
    toast('A Spare Jar is on the shelf');
  }
  function useLantern() {
    const g = game;
    if (!g || g.over || g.mode === 'daily') return;
    if (!countSleeping(g.state)) { toast('No sleeping fireflies on this shelf'); return; }
    useBoosterFlow('lantern', () => applyLantern(g));
  }
  function applyLantern(g) {
    if (game !== g) return;
    const count = countSleeping(g.state);
    const prev = g.state;
    // wakeAllInfo (rules extra) also says which jars waking completed; wakeAll alone is the contract.
    const info = (JL.rules && typeof JL.rules.wakeAllInfo === 'function') ? R('wakeAllInfo', prev) : { state: R('wakeAll', prev), woke: count, completed: [], unlocked: [] };
    if (!info || !info.state) return;
    const ns = info.state;
    g.state = ns;
    g.history = g.history.map(h => R('wakeAll', h) || h);
    g.seq++; g.sel = null;
    V('setSelected', null);
    emit('wake', { count: info.woke != null ? info.woke : count });
    const base = countDone(prev);
    (info.completed || []).forEach((j, k) => {
      const jar = ns.jars[j];
      emit('jarDone', { jar: j, colour: jar && jar.items[0] ? jar.items[0].c : 0, order: base + k });
    });
    if (info.unlocked && info.unlocked.length) emit('unlock', { jars: info.unlocked });
    const anim = V('update', ns, { woke: info.woke != null ? info.woke : count, completed: info.completed || [], unlocked: info.unlocked || [] });
    renderGameChrome();
    if (R('isWon', ns)) { timerAccrue(); g.swift = !!(g.timer && g.timer.started && g.timer.ms / 1000 <= g.timer.target); g.over = true; waitFor(anim, 1600).then(() => { if (game === g) onWin(g); }); return; }
    if (R('isJammed', ns) || !canFinish(ns)) showJam(g);
  }

  // ---- Jam ----
  function showJam(g) {
    const st = g.state;
    const jammed = R('isJammed', st);
    emit('jam', { stuck: !jammed });
    const back = poursBack(g);
    const title = jammed ? 'No pours left' : 'This shelf can\u2019t be finished';
    const why = jammed ? 'Every jar is stuck.' : 'From here the jars can\u2019t all be sorted, whatever you pour next.';
    const fix = back ? ' Going back ' + back + (back === 1 ? ' pour' : ' pours') + ' gets you to a shelf that can still be finished. Undo is free; moves you have made still count.' : '';
    const buttons = [];
    if (back) buttons.push({ id: 'jam-back', label: back === 1 ? 'Undo 1 pour' : 'Undo ' + back + ' pours', sub: 'Free', primary: true, onClick: () => undoMany(back) });
    else buttons.push({ id: 'jam-undo', label: 'Undo', sub: 'Free', primary: true, disabled: !g.history.length, onClick: undo });
    if (g.mode === 'daily') {
      buttons.push({ id: 'jam-restart', label: 'Start the shelf again', sub: 'Moves still count', onClick: restart });
      openDialog({ title, lines: [why + fix], buttons });
      return;
    }
    const full = (st.spares || 0) >= MAX_SPARES;
    const spareHelps = !full && canFinish(R('addSpareJar', st));
    if (spareHelps) buttons.push({ id: 'jam-spare', label: 'Spare Jar', sub: boosterSub('spare'), onClick: useSpare });
    if (countSleeping(st) && canFinish(R('wakeAll', st))) buttons.push({ id: 'jam-lantern', label: 'Lantern', sub: boosterSub('lantern'), onClick: useLantern });
    buttons.push({ id: 'jam-restart', label: 'Restart', sub: 'Counts as a loss', cls: 'btn-quiet', onClick: restart });
    const helps = spareHelps ? ' A Spare Jar would also let you finish from here.' : '';
    openDialog({ title, lines: [why + fix + helps], buttons });
  }

  // ---- Fail ----
  async function showFail(g) {
    g.over = true;
    g.sel = null;
    V('setSelected', null);
    V('setDoze', true);
    await sleep(30); // let the doze frame draw before the solver runs
    if (game !== g) return;
    const st = g.state;
    let offer = null, needed = null;
    if (R('canWinWithin', st, 5)) {
      offer = { type: 'moves', price: M('continuePrice', g.contIdx, false) };
      const sol = R('solve', st, { maxNodes: 50000 });
      if (Array.isArray(sol)) needed = sol.length;
    } else {
      const sp = (st.spares || 0) < MAX_SPARES ? R('addSpareJar', st) : null;
      if (sp && R('canWinWithin', sp, 5)) {
        offer = { type: 'spare', price: M('continuePrice', g.contIdx, true) };
        const sol = R('solve', sp, { maxNodes: 50000 });
        if (Array.isArray(sol)) needed = sol.length;
      } else {
        const sol = R('solve', st, { maxNodes: 200000 });
        if (Array.isArray(sol)) needed = sol.length;
      }
    }
    if (game !== g) return;
    g.failNeeded = needed;
    emit('fail', { needed });
    const have = meta().glimmers;
    const lines = [];
    const buttons = [];
    if (offer) {
      // Build 4: say plainly that the offer is checked, so extra moves are never sold on a lost shelf.
      const n = needed != null ? ' (it takes ' + needed + (needed === 1 ? ' move' : ' moves') + ')' : '';
      lines.push(offer.type === 'moves'
        ? 'Granny Moon checked the shelf: five more moves can still finish it' + n + '. Extra moves are only ever offered when they can win.'
        : 'Granny Moon checked the shelf: five more moves and a Spare Jar can still finish it' + n + '. Extra moves are only ever offered when they can win.');
      const label = offer.type === 'moves'
        ? '+5 moves \u2014 ' + priceText(offer.price)
        : '+5 moves and a Spare Jar \u2014 ' + priceText(offer.price);
      buttons.push({ id: offer.type === 'moves' ? 'continue' : 'continue-spare', label, primary: true,
        sub: (have < offer.price ? 'Not enough: you have ' : 'You have ') + have + ' Glimmers', disabled: have < offer.price,
        keep: true, onClick: () => continueGame(g, offer) });
    } else {
      lines.push(needed != null ? 'About ' + needed + ' more moves were needed.' : 'This shelf can\u2019t be finished from here.');
    }
    // v0.6.0: a rewarded ad for +5 moves, only when ads are switched on (off in this build) and never on hard levels.
    if (offer && offer.type === 'moves' && JL.ads && JL.ads.available(g.def)) {
      buttons.push({ id: 'continue-ad', label: 'Watch an ad: +5 moves', sub: 'Free, up to ' + JL.ads.CONFIG.dailyCap + ' a day', keep: true, onClick: async () => {
        if (await JL.ads.rewarded()) continueGame(g, { type: 'moves', price: 0 });
        else toast('No ad was available. Try again later.');
      } });
    }
    buttons.push({ id: 'try-again', label: 'Try again', onClick: () => { M('loseLevel', g.def, { needed }); startLevel(g.def.id); } });
    buttons.push({ id: 'fail-home', label: 'Home', cls: 'btn-quiet', onClick: () => { M('loseLevel', g.def, { needed }); goHome(); } });
    openDialog({ title: 'Granny Moon dozed off', cls: 'dialog-fail', lines, buttons });
  }

  function continueGame(g, offer) {
    if (game !== g) return;
    if (!M('spend', offer.price)) { toast('Not enough Glimmers'); return; }
    closeDialog();
    g.contIdx++;
    g.addedMoves = (g.addedMoves || 0) + 5;
    g.movesBumpUntil = nowMs() + 2500; // the moves capsule sparkles to show the added moves
    let ns = g.state;
    if (offer.type === 'spare') {
      const sp = R('addSpareJar', ns);
      if (sp) { ns = sp; g.history = g.history.map(h => R('addSpareJar', h) || h); }
    }
    ns = Object.assign({}, ns, { budget: (ns.budget || 0) + 5 });
    g.state = ns;
    g.over = false;
    g.seq++;
    V('setDoze', false);
    V('setLevel', ns);
    updateGauge();
    renderGameChrome();
  }

  // ---- Win ----
  async function onWin(g) {
    V('showHand', null);
    if (g.mode === 'daily') { onDailyWin(g); return; }
    const firstTry = (M('attemptsFor', g.def) || 0) === 0;
    const r = M('winLevel', g.def, { firstTry, swift: g.swift }) || { stars: 1, glimmers: 0, streak: 0, freeBoosters: {} };
    emit('win', { levelId: g.def.id, daily: false });
    if (r.swift) emit('swift', {});
    await waitFor(V('celebrateWin'), 1300);
    if (game !== g) return;
    setHamlet();
    showWinDialog(g, r);
  }

  function showWinDialog(g, r) {
    const s = meta();
    const id = g.def.id;
    const lines = [];
    const gains = el('div', 'gains');
    add(gains, stat('+' + r.stars, r.stars === 1 ? 'Star' : 'Stars', 'stat-stars'), stat('+' + r.glimmers, 'Glimmers', 'stat-glim'));
    if (r.swift) {
      const badge = el('div', 'swift-badge');
      add(badge, el('span', 'swift-word', 'Swift!'), el('span', 'swift-sub', '+' + (r.swiftBonus || 2) + ' Glimmers for finishing inside ' + fmtTime(g.timer.target)));
      lines.push(badge);
    }
    lines.push(gains);
    const eb = eventBadge(r.bonuses);
    if (eb) lines.push(eb);
    if (g.timer) {
      const took = Math.floor(g.timer.ms / 1000);
      lines.push(el('p', 'dialog-text dim', 'Your time ' + fmtTime(took) + ' \u00b7 Swift time ' + fmtTime(g.timer.target)));
    }
    if (numId(g.def) === 10) lines.push('From level 11 each level has a Swift time: finish inside it for 2 extra Glimmers. The clock starts on your first pour.');
    if (numId(g.def) === 24) lines.push('From level 25 each level has a dawn limit: finish before dawn breaks. The clock starts on your first pour.');
    if (numId(g.def) >= 11) {
      const fb = r.freeBoosters || {};
      let t = 'Glow streak ' + r.streak;
      if (fb.spare) t += ': the next level starts with a free Lantern and a free Spare Jar.';
      else if (fb.lantern) t += ': the next level starts with a free Lantern.';
      else if (r.streak > 0) t += ' (3 first-try wins in a row earn a free Lantern).';
      lines.push(t);
    }
    const task = M('nextTask');
    const canLight = task && s.stars >= task.cost;
    if (canLight) lines.push('You have ' + s.stars + ' ' + (s.stars === 1 ? 'star' : 'stars') + ' to light the hamlet.');
    const hasNext = id + 1 <= levelCount();
    const firstLight = canLight && s.lanes.every(n => n === 0);
    openDialog({ title: 'Level ' + id + ' complete', cls: 'dialog-win', lines, buttons: [
      { id: 'win-next', label: hasNext ? 'Next level' : 'All levels done', primary: !firstLight, disabled: !hasNext, onClick: () => startLevel(id + 1) },
      { id: 'win-home', label: canLight ? 'Home: light a window' : 'Home', primary: firstLight, onClick: goHome }
    ] });
  }

  // Build 4: names the week's event (or the night) on the win screen when it added something.
  function eventBadge(bonuses) {
    if (!bonuses || !bonuses.length) return null;
    const b = el('div', 'event-badge');
    for (const x of bonuses) {
      const ln = el('p', 'event-badge-line');
      add(ln, el('span', 'event-badge-name', x.source + ':'), ' ' + x.text);
      add(b, ln);
    }
    return b;
  }

  // ------------------------------------------------------------------
  // Tonight's Sky
  // ------------------------------------------------------------------
  function openDaily() {
    closeDialog();
    if (!tipsSeen().daily) { tipOnce('daily', openDaily); return; }
    const key = todayKey();
    const played = M('dailyPlayed', key);
    if (played) { showDailyResult({ key, result: played }); return; }
    const def = call('daily', 'get', key);
    if (!def) {
      goHome();
      openDialog({ title: 'Tonight\u2019s Sky', lines: ['Tonight\u2019s puzzle isn\u2019t ready yet. ' + untilMidnight() + '.'], buttons: [{ id: 'daily-none-ok', label: 'OK', primary: true }] });
      return;
    }
    let resume = M('dailyRun', key);
    if (resume && (!Array.isArray(resume.jars) || resume.jars.length < (def.jars || []).length)) resume = null;
    beginGame('daily', def, resume, key);
  }

  async function onDailyWin(g) {
    const key = g.dateKey;
    // Build 4: the full moon counts if it is full now or at 9 pm tonight (the date the Events sheet lists).
    const full = !!call('moon', 'isFull', new Date()) || call('events', 'moonNight', key) === 'full';
    const rewards = M('winLevel', g.def, { fullMoon: full }) || { stars: 1, glimmers: 5 };
    const res = M('dailyResult', key, { moves: g.state.moves, par: g.def.par }) || { rating: 1, streak: 1 };
    emit('win', { levelId: g.def.id, daily: true });
    await waitFor(V('celebrateWin'), 1300);
    if (game !== g) return;
    showDailyResult({ key, result: { moves: g.state.moves, par: g.def.par, rating: res.rating }, rewards });
  }

  function showDailyResult(o) {
    closeDialog();
    stopSkyTimer();
    game = null;
    screen = 'dailyResult';
    setScene('home', 'home');
    V('setGauge', null); V('setDoze', false); V('showHand', null);
    setHamlet();
    const r = o.result;
    const p = phaseNow();
    const text = call('share', 'dailyText', { dateKey: o.key, phase: p, rating: r.rating, moves: r.moves, par: r.par })
      || ('Jarlight \u00b7 ' + o.key + ' \u00b7 ' + r.moves + ' moves (par ' + r.par + ')');
    const streak = M('dailyStreak', o.key) || 0;
    const glow = meta().streak || 0;

    const title = el('div', 'top-title');
    add(title, el('span', 'app-name', 'Tonight\u2019s Sky'), p ? el('span', 'moon-line', phaseLabel(p)) : null);
    const stats = el('div', 'top-stats'); add(stats, ...countsStats());

    const card = el('section', 'sheet daily-card');
    add(card, el('h2', 'sheet-title', o.rewards ? 'Tonight\u2019s Sky is lit' : 'You played tonight\u2019s sky'));
    const top = el('div', 'daily-top');
    const info = el('div', 'daily-info');
    const rating = el('p', 'rating', '\u{1FAD9}'.repeat(r.rating) + '\u25AB\uFE0F'.repeat(3 - r.rating));
    rating.setAttribute('aria-label', r.rating + ' of 3 jars');
    add(info, rating, el('p', 'big-line', r.moves + ' moves (par ' + r.par + ')'),
      el('p', 'sheet-text', 'Daily streak: ' + streak + (streak === 1 ? ' night' : ' nights')),
      el('p', 'sheet-text', 'Glow streak: ' + glow));
    if (o.rewards) add(info, el('p', 'sheet-text', '+' + o.rewards.stars + ' ' + (o.rewards.stars === 1 ? 'star' : 'stars') + ', +' + o.rewards.glimmers + ' Glimmers'));
    const eb = o.rewards ? eventBadge(o.rewards.bonuses) : null;

    // Build 4: the picture card for clips and screenshots, drawn on the device (no network).
    const cardOpts = { dateKey: o.key, phase: p, rating: r.rating, moves: r.moves, par: r.par, dailyStreak: streak, glowStreak: glow,
      colours: dailyColours(o.key), night: call('events', 'night', o.key) || null };
    const fig = el('figure', 'card-preview');
    const img = el('img', 'card-img');
    img.alt = 'Picture card: Jarlight, Tonight\u2019s Sky ' + o.key + ', ' + r.moves + ' moves, par ' + r.par + ', ' + r.rating + ' of 3 stars';
    img.width = 216; img.height = 270;
    add(fig, img);
    let cardCanvas = null;
    const drawPreview = () => {
      try {
        cardCanvas = call('share', 'makeCard', cardOpts) || null;
        if (cardCanvas && cardCanvas.toDataURL) img.src = cardCanvas.toDataURL('image/png');
      } catch (e) { console.error('[ui] share card', e); }
    };
    drawPreview();
    try { if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(() => { if (screen === 'dailyResult' && img.isConnected) drawPreview(); }, () => {}); } catch (e) { /* no font API */ }
    add(top, fig, info);
    add(card, top);
    if (eb) add(card, eb);

    const ifb = el('p', 'img-feedback', '');
    ifb.setAttribute('aria-live', 'polite');
    const imgBtn = btn('share-image', 'Share image', () => {
      if (!cardCanvas) drawPreview();
      ifb.textContent = 'Sharing\u2026';
      Promise.resolve(call('share', 'shareImage', cardCanvas, cardOpts)).then(res => {
        ifb.textContent = res === 'shared' ? 'Shared' : res === 'downloaded' ? 'Saved as a PNG picture. If no file appears, press and hold the picture to save it.' : res === 'cancelled' ? '' : 'Could not share. Press and hold the picture to save it.';
      }).catch(() => { ifb.textContent = 'Could not share. Press and hold the picture to save it.'; });
    }, { cls: 'btn-big btn-primary', icon: '\u{1F5BC}\uFE0F', sub: 'A picture for clips and posts' });
    add(card, imgBtn, ifb);

    const pre = el('pre', 'share-text', text);
    pre.setAttribute('aria-label', 'Share card text');
    const fb = el('p', 'share-feedback', '');
    fb.setAttribute('aria-live', 'polite');
    const shareBtn = btn('share', 'Share text', () => {
      fb.textContent = 'Sharing\u2026';
      const pr = call('share', 'share', text);
      Promise.resolve(pr).then(res => {
        fb.textContent = res === 'shared' ? 'Shared' : res === 'copied' ? 'Copied' : 'Could not share. You can copy the text above.';
      }).catch(() => { fb.textContent = 'Could not share. You can copy the text above.'; });
    }, { cls: 'btn-big', icon: '\u2934\uFE0F', sub: 'Or copy it' });
    const next = el('p', 'sheet-text next-sky', untilMidnight());
    add(card, pre, shareBtn, fb, next);
    skyTimer = setInterval(() => {
      if (screen !== 'dailyResult') { stopSkyTimer(); return; }
      if (todayKey() !== o.key) { stopSkyTimer(); next.textContent = 'A new sky is up.'; return; }
      next.textContent = untilMidnight();
    }, 30000);
    setBars([homeButton(), title, stats], [card], navBar('daily'));
    o.shareText = text;
  }
  // The firefly colours of that night's puzzle (for the picture card's jar row).
  function dailyColours(key) {
    const def = call('daily', 'get', key);
    const seen = [];
    for (const j of (def && def.jars) || []) for (const c of j) if (seen.indexOf(c) < 0) seen.push(c);
    return seen.length ? seen.sort((a, b) => a - b) : [0, 1, 2, 3, 4];
  }

  // ------------------------------------------------------------------
  // Album
  // ------------------------------------------------------------------
  // Rough star patterns (x, y in a 100 x 90 box) and the lines that join them.
  const PATTERNS = [
    { pts: [[12, 34], [30, 26], [45, 28], [60, 32], [62, 52], [84, 56], [86, 30]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
    { pts: [[8, 30], [28, 58], [48, 40], [66, 62], [90, 34]], lines: [[0, 1], [1, 2], [2, 3], [3, 4]] },
    { pts: [[26, 14], [48, 6], [72, 18], [40, 48], [50, 45], [60, 42], [30, 82], [76, 80]], lines: [[0, 1], [1, 2], [0, 3], [3, 4], [4, 5], [5, 2], [3, 6], [5, 7]] },
    { pts: [[50, 8], [50, 40], [50, 86], [14, 52], [86, 30]], lines: [[0, 1], [1, 2], [3, 1], [1, 4]] },
    { pts: [[48, 8], [66, 12], [44, 36], [60, 40], [40, 68], [58, 72]], lines: [[0, 1], [0, 2], [2, 3], [3, 5], [5, 4], [4, 2]] }
  ];
  function constellationSvg(i, lit) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 90');
    svg.setAttribute('class', 'constellation' + (lit ? ' lit' : ''));
    svg.setAttribute('aria-hidden', 'true');
    const pat = PATTERNS[i];
    for (const [a, b] of pat.lines) {
      const l = doc.createElementNS(NS, 'line');
      l.setAttribute('x1', pat.pts[a][0]); l.setAttribute('y1', pat.pts[a][1]);
      l.setAttribute('x2', pat.pts[b][0]); l.setAttribute('y2', pat.pts[b][1]);
      svg.appendChild(l);
    }
    for (const [x, y] of pat.pts) {
      const c = doc.createElementNS(NS, 'circle');
      c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', lit ? 3.4 : 2.4);
      svg.appendChild(c);
    }
    return svg;
  }
  function showAlbum() {
    closeDialog(); stopSkyTimer();
    game = null; screen = 'album';
    setScene('home', 'home');
    V('setGauge', null); V('showHand', null);
    setHamlet();
    const s = meta();
    const lanes = (JL.meta && JL.meta.LANES) || [];
    const sheet = el('section', 'sheet');
    add(sheet, el('h2', 'sheet-title', 'Constellation album'),
      el('p', 'sheet-text', 'Each finished lane brings a constellation back. Pages are earned only in play.'));
    const list = el('div', 'album-list');
    lanes.forEach((ln, i) => {
      const lit = s.album.indexOf(i) >= 0 || s.lanes[i] >= 6;
      const card = el('article', 'album-card' + (lit ? ' lit' : ''));
      const txt = el('div', 'album-text');
      add(txt, el('h3', 'album-name', ln.constellation),
        el('p', 'album-status', lit ? 'Restored with ' + ln.name : 'Not back yet: ' + ln.name + ', ' + s.lanes[i] + ' of 6 tasks'),
        lit ? el('p', 'lore', ln.lore) : null);
      add(card, constellationSvg(i, lit), txt);
      add(list, card);
    });
    add(sheet, list);
    const title = el('div', 'top-title'); add(title, el('span', 'app-name', 'Album'));
    const stats = el('div', 'top-stats'); add(stats, ...countsStats());
    setBars([homeButton(), title, stats], [sheet], navBar('album'));
    tipOnce('album');
  }

  // ------------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------------
  function showSettings() {
    closeDialog(); stopSkyTimer();
    game = null; screen = 'settings';
    setScene('home', 'home');
    V('setGauge', null); V('showHand', null);
    setHamlet();
    // Build 3: no theme picker (Joshua: the game has its own colours).
    const sheet = el('section', 'sheet');
    add(sheet, el('h2', 'sheet-title', 'Settings'), btn('howto', 'How to play', showHowTo, { cls: 'btn-big btn-primary', icon: '\u{1F4D6}', sub: 'Every rule and reward, in one place' }), el('h3', 'sheet-sub', 'Sound and motion'));
    const sw = el('div', 'switch-list');
    [['sound', 'Sound', 'Pours, corks and chimes'], ['music', 'Music', 'Home and level tunes'], ['vibration', 'Vibration', 'Short buzz on pours'], ['reducedMotion', 'Reduced motion', 'Fewer moving lights']].forEach(([k, label, hint]) => {
      const on = !!setting(k, k !== 'reducedMotion');
      add(sw, btn('switch-' + k, label + ': ' + (on ? 'On' : 'Off'), () => { call('settings', 'set', k, !on); }, { cls: 'switch' + (on ? ' on' : ''), role: 'switch', checked: on, sub: hint }));
    });
    const PLd = JL.playlog || {};
    const dev = !!(PLd.devOn && PLd.devOn());
    add(sheet, sw);
    if (dev) {
      add(sheet, el('h3', 'sheet-sub', 'Play log'));
      const PL = JL.playlog || {};
      const n = PL.all ? PL.all().length : 0;
      const fresh = PL.newSinceSent ? PL.newSinceSent() : n;
      const sent = PL.sentAt ? PL.sentAt() : null;
      add(sheet, el('p', 'sheet-text', n + (n === 1 ? ' play' : ' plays') + ' saved on this device' + (sent ? ', ' + fresh + ' new since your last send.' : '.') + ' Send the log to Claude so your play can be read.' + (PL.formOn && PL.formOn() ? ' Each play is also sent to your play log form' + (PL.formWaiting() ? ' (' + PL.formWaiting() + ' waiting for a connection).' : '.') : '')),
        btn('send-log', 'Send play log', sendPlayLog, { cls: 'btn-big btn-primary', icon: '\u{1F4E4}', sub: 'Opens your share menu with the log file', disabled: !n }),
        btn('copy-log', 'Copy play log', copyPlayLog, { cls: 'btn-big', icon: '\u{1F4CB}', sub: 'Copies the log as text to paste into Claude', disabled: !n }));
    }
    add(sheet, el('h3', 'sheet-sub', 'Help and privacy'));
    {
      const site = 'https://fourier18.github.io/jarlight/';
      const open = page => () => { try { window.open(site + page, '_blank', 'noopener'); } catch (e) { location.href = site + page; } };
      add(sheet, btn('support', 'Support', open('support.html'), { cls: 'btn-big', icon: '\u{1F4AC}', sub: 'Questions and how to report a problem' }),
        btn('privacy', 'Privacy policy', open('privacy.html'), { cls: 'btn-big', icon: '\u{1F512}', sub: 'What the game keeps and sends' }));
    }
    add(sheet, el('h3', 'sheet-sub', 'Progress'));
    add(sheet, btn('reset', 'Reset progress', () => {
      confirmDialog('Reset all progress?', 'Levels, stars, Glimmers, boosters, the hamlet, the album and the daily streak go back to the start. Settings stay as they are.', 'Reset progress', 'Cancel', () => {
        M('reset');
        startLevel(1);
      });
    }, { cls: 'btn-big btn-danger' }));
    {
      const PL = JL.playlog || {};
      const ver = el('p', 'sheet-text dim', 'Jarlight ' + (JL.VERSION || '') + '. ' + (PL.formOn && PL.formOn()
        ? 'Progress is saved on this device. Each play is also sent to your play log form.'
        : 'Everything is saved on this device only; nothing is sent anywhere.'));
      // Developer switch: five taps on this line within three seconds.
      let taps = [];
      ver.addEventListener('click', () => {
        const now = Date.now(); taps = taps.filter(t => now - t < 3000); taps.push(now);
        if (taps.length >= 5 && PL.setDev) { taps = []; const on = !PL.devOn(); PL.setDev(on); toast('Developer play log ' + (on ? 'on' : 'off')); showSettings(); }
      });
      add(sheet, ver);
    }
    const title = el('div', 'top-title'); add(title, el('span', 'app-name', 'Settings'));
    const stats = el('div', 'top-stats'); add(stats, ...countsStats());
    setBars([homeButton(), title, stats], [sheet], navBar('settings'));
  }

  // ---- Build 5: send the play log from any version (Pages, installed app, Claude page) ----
  function playLogText() {
    const PL = JL.playlog || {};
    const plays = PL.all ? PL.all() : [];
    const s = meta();
    return JSON.stringify({ game: 'Jarlight', version: JL.VERSION, exported: new Date().toISOString(), where: location.host || 'app',
      progress: { level: s.level, stars: s.stars, glimmers: s.glimmers, lanes: s.lanes, streak: s.streak }, count: plays.length, plays });
  }
  function logSent() { if (JL.playlog && JL.playlog.markSent) JL.playlog.markSent(); toast('Play log sent'); if (screen === 'settings') showSettings(); }
  async function sendPlayLog() {
    const text = playLogText();
    const name = 'jarlight-play-log-' + todayKey() + '.json';
    try {
      if (typeof File === 'function' && navigator.canShare) {
        const file = new File([text], name, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Jarlight play log' }); logSent(); return; }
      }
      if (navigator.share && text.length < 60000) { await navigator.share({ title: 'Jarlight play log', text }); logSent(); return; }
    } catch (e) {
      if (e && e.name === 'AbortError') return; // closed the share menu
      console.error('[ui] share', e);
    }
    // No share menu here: download the file, and copy it too.
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Play log saved as ' + name);
      if (JL.playlog && JL.playlog.markSent) JL.playlog.markSent();
    } catch (e) { copyPlayLog(); }
  }
  async function copyPlayLog() {
    const text = playLogText();
    try { await navigator.clipboard.writeText(text); toast('Play log copied: paste it into Claude'); if (JL.playlog && JL.playlog.markSent) JL.playlog.markSent(); return; } catch (e) { /* fall through */ }
    const ta = el('textarea', 'log-text'); ta.value = text; ta.readOnly = true; ta.setAttribute('aria-label', 'Play log text');
    openDialog({ title: 'Play log', lines: ['Select all of this text, copy it, and paste it into Claude.', ta], buttons: [{ id: 'log-close', label: 'Done', primary: true }] });
    setTimeout(() => { try { ta.focus(); ta.select(); } catch (e) { /* ignore */ } }, 50);
  }

  // ------------------------------------------------------------------
  // Shop preview
  // ------------------------------------------------------------------
  function showShop() {
    closeDialog(); stopSkyTimer();
    game = null; screen = 'shop';
    setScene('home', 'home');
    V('setGauge', null); V('showHand', null);
    setHamlet();
    const s = meta();
    const E = (JL.meta && JL.meta.ECON) || { continuePrices: [45, 95, 145, 195], continueWithSpare: 105 };
    const sheet = el('section', 'sheet');
    add(sheet, el('h2', 'sheet-title', 'Shop'), ...((JL.pay && JL.pay.available()) ? [] : [el('p', 'preview-banner', 'Preview: no real payments')]),
      el('p', 'sheet-text', 'You have ' + s.glimmers + ' Glimmers. Glimmers come from wins: 3 a level, 6 on hard levels, 5 for Tonight\u2019s Sky, 10 from each lane chest.'));
    add(sheet, el('h3', 'sheet-sub', 'Boosters'));
    [['spare', 'Spare Jar', 'Adds one empty jar to this shelf'], ['lantern', 'Lantern', 'Wakes every sleeping firefly']].forEach(([type, name, what]) => {
      const price = M('boosterPrice', type);
      const row = el('div', 'shop-row');
      const txt = el('div', 'shop-text');
      add(txt, el('span', 'shop-name', name + ' (you have ' + (s.boosters[type] || 0) + ')'), el('span', 'shop-what', what), el('span', 'shop-price', priceText(price)));
      add(row, txt, btn('shop-' + type, 'Buy', () => {
        if (meta().glimmers < price) { toast('Not enough Glimmers'); return; }
        confirmDialog('Buy a ' + name + '?', priceText(price) + '. You have ' + meta().glimmers + ' Glimmers.', 'Buy for ' + price + ' Glimmers', 'Cancel', () => {
          if (M('buyBooster', type)) { toast(name + ' added'); showShop(); }
        });
      }, { cls: 'btn-buy', disabled: s.glimmers < price, sub: price + ' ' + GLIM }));
      add(sheet, row);
    });
    add(sheet, el('h3', 'sheet-sub', 'When Granny Moon dozes off'));
    const cp = E.continuePrices;
    add(sheet,
      el('p', 'sheet-text', '+5 moves, offered only when five more can finish the shelf: ' + cp.join(' / ') + ' Glimmers in one attempt (' + cp.map(dollars).join(' / ') + ').'),
      el('p', 'sheet-text', '+5 moves and a Spare Jar, when moves alone can\u2019t finish it: ' + priceText(E.continueWithSpare) + '.'),
      el('p', 'sheet-text', 'Undo is always free. Try again is always free.'));
    add(sheet, el('h3', 'sheet-sub', 'Glimmer packs'));
    const live = !!(JL.pay && JL.pay.available());
    for (const pk of (JL.meta && JL.meta.PACKS) || []) {
      const row = el('div', 'shop-row');
      const txt = el('div', 'shop-text');
      const price = live ? JL.pay.price(pk) : pk.price;
      add(txt, el('span', 'shop-name', pk.name + ': ' + pk.glimmers + ' Glimmers' + (pk.bonus ? ' (' + pk.bonus + ')' : '')), el('span', 'shop-price', price));
      const id = 'pack-' + pk.name.toLowerCase().replace(/\s+/g, '-');
      if (live) {
        // v0.6.0: real purchase, only when payments are switched on and the store answers. The store's own sheet confirms it.
        add(row, txt, btn(id, 'Buy', async () => {
          const r = await JL.pay.buy(pk);
          if (r.ok) { toast(pk.glimmers + ' Glimmers added'); showShop(); }
          else if (r.why !== 'cancelled') toast('The purchase didn\u2019t go through: ' + r.why);
        }, { cls: 'btn-buy', sub: price }));
      } else add(row, txt, btn(id, 'Preview', null, { cls: 'btn-buy', disabled: true, sub: 'No real payments' }));
      add(sheet, row);
    }
    add(sheet, el('p', 'sheet-text dim', 'Nothing in Jarlight is random for money. Prices show their value at the smallest pack ($1.99 for 50 Glimmers).'));
    const title = el('div', 'top-title'); add(title, el('span', 'app-name', 'Shop'));
    const stats = el('div', 'top-stats'); add(stats, ...countsStats());
    setBars([homeButton(), title, stats], [sheet], navBar('shop'));
    tipOnce('boosters');
  }

  // ------------------------------------------------------------------
  // Init
  // ------------------------------------------------------------------
  function onSettings(st) {
    if (!st) return;
    applyTheme();
    applyReduced(st.reducedMotion);
    if (screen === 'settings') showSettings();
  }

  function init() {
    doc = globalThis.document;
    root = doc.getElementById('ui');
    if (!root) { root = doc.createElement('div'); root.id = 'ui'; doc.body.appendChild(root); }
    clear(root);
    topEl = el('header', 'bar top-bar'); topEl.id = 'top-bar';
    midEl = el('main', 'mid'); midEl.id = 'mid';
    bottomEl = el('nav', 'bar bottom-bar'); bottomEl.id = 'bottom-bar';
    bottomEl.setAttribute('aria-label', 'Controls');
    dlgLayer = el('div', 'dialog-layer'); dlgLayer.id = 'dialogs';
    toastEl = el('div', 'toast'); toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite');
    add(root, topEl, midEl, bottomEl, toastEl, dlgLayer);

    const st = call('settings', 'all') || { reducedMotion: false };
    try { applyTheme(); applyReduced(st.reducedMotion); } catch (e) { console.error('[ui] theme', e); }
    if (JL.bus) JL.bus.on('settings', onSettings);
    V('onJarTap', onJarTap);
    const p = phaseNow(); if (p) V('setMoon', p);
    if (globalThis.addEventListener) globalThis.addEventListener('resize', refit);
    if (doc.addEventListener) doc.addEventListener('visibilitychange', () => {
      timerAccrue();
      if (game && game.timer) game.timer.lastTs = nowMs();
    });
    try {
      if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(refit, () => {});
      if (doc.fonts && doc.fonts.addEventListener) doc.fonts.addEventListener('loadingdone', refit);
    } catch (e) { /* no font loading API */ }
    if (doc.addEventListener) doc.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dialogOpen) {
        const q = dlgLayer.querySelector('[data-id="confirm-no"],[data-id="buy-cancel"],[data-id="nobuy-ok"]');
        if (q) q.click();
      }
    });

    try {
      const s = meta();
      if (s.firstRun && s.level === 1) startLevel(1);
      else goHome();
    } catch (e) {
      console.error('[ui] start', e);
      try { goHome(); } catch (e2) { console.error(e2); }
    }
  }

  JL.ui = {
    ARM_MS: 450,
    init,
    // exposed for the overseer and tests
    goHome, startLevel, openDaily, showAlbum, showSettings, showShop, showEvents, showDailyResult,
    undo, restart, tapJar: onJarTap,
    get screen() { return screen; },
    get game() { return game; },
    get dialogOpen() { return dialogOpen; },
    refit, fmtTime
  };
})(globalThis.JL = globalThis.JL || {});
