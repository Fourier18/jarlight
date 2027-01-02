/* Jarlight play log (build 2, overseer). Joshua asked for it so Claude can read how he plays.
   Saves one record per finished attempt (win, out of moves, dawn, left or restarted) to the artifact's own
   database collection "plays" (owner-only rules), with a localStorage queue as fallback. Nothing else is sent.
   Build 5: every record is also kept on the device in its own history (all versions: Pages, installed app,
   Claude page), so Settings > Send play log can hand the whole log to Joshua's share sheet. */
(function (JL) {
  'use strict';
  const QKEY = 'jarlight.playlog.queue.v1';
  const HKEY = 'jarlight.playlog.all.v1';      // every record kept on this device
  const SKEY = 'jarlight.playlog.sent.v1';     // time of the last send
  const HMAX = 4000;
  // Build 5: each record is also posted to Joshua's Google Form "Game play logs" (shared by his games).
  const FORM = { url: 'https://docs.google.com/forms/d/e/1FAIpQLScaUR_ki4sBqw53oiicYDeNYYXtuatYTSIbqQOokoAD3YgjWg/formResponse',
    game: 'entry.1989775646', version: 'entry.1667316869', record: 'entry.959500977' };
  const FKEY = 'jarlight.playlog.form.v1';      // records waiting to post to the form
  // v0.6.0: posting to the form and the Play log part of Settings are for Joshua's own devices only.
  // A device that already kept plays before v0.6.0, and the private Claude page, start with it on; every new device starts off.
  // Tapping the version line in Settings five times turns it on or off. Plays are still kept on every device.
  const DKEY = 'jarlight.dev.v1';
  function devOn() {
    try {
      let v = localStorage.getItem(DKEY);
      if (v === null) { v = (readH().length || readQ().length || (typeof window !== 'undefined' && window.claude)) ? '1' : '0'; localStorage.setItem(DKEY, v); }
      return v === '1';
    } catch (e) { return false; }
  }
  function setDev(on) { try { localStorage.setItem(DKEY, on ? '1' : '0'); } catch (e) { /* ignore */ } if (on) postForm(); }
  function formOn() { return !!(FORM.url && FORM.game && FORM.version && FORM.record) && devOn(); }
  function readF() { try { return JSON.parse(localStorage.getItem(FKEY) || '[]') || []; } catch (e) { return []; } }
  function writeF(q) { try { localStorage.setItem(FKEY, JSON.stringify(q.slice(-1000))); } catch (e) { /* ignore */ } }
  let posting = false;
  function postForm() {
    if (!formOn() || posting || typeof fetch !== 'function') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const q = readF(); if (!q.length) return;
    posting = true;
    const it = q[0];
    const body = new URLSearchParams();
    body.set(FORM.game, 'Jarlight'); body.set(FORM.version, String(it.v || JL.VERSION || ''));
    body.set(FORM.record, JSON.stringify(it));
    // The form answers without CORS headers, so the reply can't be read; a fetch that resolves means it arrived.
    fetch(FORM.url, { method: 'POST', mode: 'no-cors', body, keepalive: true })
      .then(() => { const now = readF(); if (now.length && now[0].id === it.id) now.shift(); writeF(now); posting = false; setTimeout(postForm, 400); })
      .catch(() => { posting = false; });
  }
  let db = null, last = null, logged = new WeakSet();

  function readQ() { try { return JSON.parse(localStorage.getItem(QKEY) || '[]') || []; } catch (e) { return []; } }
  function readH() { try { return JSON.parse(localStorage.getItem(HKEY) || '[]') || []; } catch (e) { return []; } }
  function writeH(h) {
    let list = h.slice(-HMAX);
    for (let i = 0; i < 4; i++) {
      try { localStorage.setItem(HKEY, JSON.stringify(list)); return; } catch (e) { list = list.slice(Math.floor(list.length / 2)); }
    }
  }
  function keep(id, rec) {
    const r = Object.assign({ id }, rec);
    const h = readH(); h.push(r); writeH(h);
    if (formOn()) { const f = readF(); f.push(r); writeF(f); postForm(); }
  }
  // Older builds left records only in the send queue: copy those into the history once.
  function adoptQueue() {
    const h = readH(); if (h.length) return;
    const q = readQ(); if (q.length) writeH(q.map(it => Object.assign({ id: it.id }, it.rec)));
  }
  function writeQ(q) { try { localStorage.setItem(QKEY, JSON.stringify(q.slice(-500))); } catch (e) { /* storage full or blocked */ } }

  function record(g, result, extra) {
    if (!g || logged.has(g)) return;
    logged.add(g);
    const st = g.state || {}, def = g.def || {}, t = g.timer;
    const rec = Object.assign({
      at: new Date().toISOString(),
      v: JL.VERSION,
      mode: g.mode,
      level: def.id,
      band: def.band,
      result: result,
      moves: st.moves | 0,
      budget: st.budget == null ? null : st.budget,
      par: def.par == null ? null : def.par,
      secs: t && t.started ? Math.round((t.ms || 0) / 1000) : null,
      timerKind: t ? t.kind : null,
      target: t ? t.target : null,
      limit: t ? (t.limit || null) : null,
      continues: g.contIdx | 0,
      spares: st.spares | 0,
      undos: (g.undos | 0),
      swift: !!g.swift
    }, extra || {});
    const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    keep(id, rec);
    if (db) { save(id, rec); } else { const q = readQ(); q.push({ id, rec }); writeQ(q); }
  }

  function save(id, rec) {
    try {
      Promise.resolve(db.doc('plays/' + id).set(rec)).catch(() => { const q = readQ(); q.push({ id, rec }); writeQ(q); });
    } catch (e) { const q = readQ(); q.push({ id, rec }); writeQ(q); }
  }

  function flush() {
    const q = readQ(); if (!q.length || !db) return;
    writeQ([]);
    q.forEach(it => save(it.id, it.rec));
  }

  // An attempt that was replaced (restart, another level) or left without an ending.
  function checkReplaced() {
    const g = JL.ui && JL.ui.game;
    if (last && last !== g && !logged.has(last) && last.poured && !last.over) record(last, 'left');
    last = g || last;
  }

  JL.playlog = {
    init() {
      adoptQueue();
      if (formOn()) {
        // First run with the form: send the plays already kept on this device too, once.
        try {
          if (!localStorage.getItem('jarlight.playlog.formbackfill.v1')) {
            const ids = new Set(readF().map(r => r.id));
            writeF(readH().filter(r => !ids.has(r.id)).concat(readF()));
            localStorage.setItem('jarlight.playlog.formbackfill.v1', '1');
          }
        } catch (e) { /* ignore */ }
        postForm();
        if (typeof window !== 'undefined') window.addEventListener('online', postForm);
        setInterval(postForm, 60000);
      }
      const bus = JL.bus; if (!bus) return;
      bus.on('pour', () => { checkReplaced(); last = JL.ui.game; });
      bus.on('scene', () => checkReplaced());
      bus.on('win', () => record(JL.ui.game, 'win'));
      bus.on('fail', (d) => record(JL.ui.game, 'out-of-moves', { needed: d && d.needed != null ? d.needed : null }));
      bus.on('dawn', () => record(JL.ui.game, 'dawn'));
      bus.on('button', (d) => { const g = JL.ui && JL.ui.game; if (g && d && d.id === 'undo') g.undos = (g.undos | 0) + 1; });
      // A continue after a fail reopens the same attempt: let it be logged again when it ends.
      bus.on('button', (d) => { const g = JL.ui && JL.ui.game; if (g && d && /cont|plus|more|time/i.test(String(d.id || ''))) logged.delete(g); });
      if (typeof window !== 'undefined') window.addEventListener('pagehide', () => checkReplacedOnExit());
      const c = (typeof window !== 'undefined') && window.claude;
      if (c && typeof c.use === 'function') {
        Promise.resolve(c.use('db')).then(d => { if (d) { db = d; flush(); } }).catch(() => {});
      }
    },
    _queue: readQ,
    formOn,
    devOn,
    setDev,
    formWaiting() { return readF().length; },
    all: readH,
    sentAt() { try { return localStorage.getItem(SKEY) || null; } catch (e) { return null; } },
    markSent() { try { localStorage.setItem(SKEY, new Date().toISOString()); } catch (e) { /* ignore */ } },
    newSinceSent() { const t = this.sentAt(); const h = readH(); return t ? h.filter(r => r.at > t).length : h.length; }
  };
  function checkReplacedOnExit() { const g = JL.ui && JL.ui.game; if (g && g.poured && !g.over && !logged.has(g)) record(g, 'left'); }
})(globalThis.JL = globalThis.JL || {});
