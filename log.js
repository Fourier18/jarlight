/* Jarlight play log (build 2, overseer). Joshua asked for it so Claude can read how he plays.
   Saves one record per finished attempt (win, out of moves, dawn, left or restarted) to the artifact's own
   database collection "plays" (owner-only rules), with a localStorage queue as fallback. Nothing else is sent. */
(function (JL) {
  'use strict';
  const QKEY = 'jarlight.playlog.queue.v1';
  let db = null, last = null, logged = new WeakSet();

  function readQ() { try { return JSON.parse(localStorage.getItem(QKEY) || '[]') || []; } catch (e) { return []; } }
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
    _queue: readQ
  };
  function checkReplacedOnExit() { const g = JL.ui && JL.ui.game; if (g && g.poured && !g.over && !logged.has(g)) record(g, 'left'); }
})(globalThis.JL = globalThis.JL || {});
