/* Jarlight rules: shelf state, pours, completion, sleeping fireflies, dew-stuck lids,
   A* solver and the bounded "can still win" check. Written by build agent A.
   Pure and deterministic: no DOM, no storage, runs under Node 22.

   Public state shape (see CONTRACT.md) is treated as immutable: every change returns new objects.
   Internally the solver works on a compact string form of the shelf:
     one string per jar, first char = flag ('.' open, '#' locked lid, '!' done),
     then one char per firefly bottom -> top: 'a'+colour when awake, 'A'+colour when asleep. */
(function (JL) {
  'use strict';

  // ------------------------------------------------------------------ public state helpers

  function mkJar(items, locked, done) { return { items: items, locked: !!locked, done: !!done }; }

  // A jar is complete when it holds all totals[c] fireflies of one colour c, all awake.
  function jarComplete(items, totals) {
    if (!items.length) return false;
    const c = items[0].c;
    if (items.length !== totals[c]) return false;
    for (let i = 0; i < items.length; i++) if (items[i].c !== c || items[i].s) return false;
    return true;
  }

  // Make the top firefly of each jar awake (a top firefly is never asleep).
  function wakeTops(jars) {
    let woke = 0;
    const out = jars.map(j => {
      const n = j.items.length;
      if (n && j.items[n - 1].s) {
        woke++;
        const items = j.items.slice();
        items[n - 1] = { c: items[n - 1].c, s: false };
        return mkJar(items, j.locked, j.done);
      }
      return j;
    });
    return { jars: out, woke };
  }

  // Mark newly complete jars done; if any jar completed, open every dew-stuck lid.
  function settle(jars, totals) {
    const completed = [], unlocked = [];
    let out = jars.map((j, i) => {
      if (!j.done && !j.locked && jarComplete(j.items, totals)) { completed.push(i); return mkJar(j.items, false, true); }
      return j;
    });
    if (completed.length) {
      out = out.map((j, i) => { if (j.locked) { unlocked.push(i); return mkJar(j.items, false, false); } return j; });
      // an opened lid jar might itself already be complete
      out = out.map((j, i) => {
        if (!j.done && jarComplete(j.items, totals)) { completed.push(i); return mkJar(j.items, false, true); }
        return j;
      });
    }
    return { jars: out, completed, unlocked };
  }

  function create(def) {
    const cap = def.cap || 4;
    const sleepSet = {};
    (def.sleeping || []).forEach(p => { sleepSet[p[0] + ':' + p[1]] = true; });
    const lidSet = {};
    (def.lids || []).forEach(i => { lidSet[i] = true; });
    let jars = def.jars.map((arr, i) => mkJar(arr.map((c, k) => ({ c: c, s: !!sleepSet[i + ':' + k] })), !!lidSet[i], false));
    const totals = [];
    def.jars.forEach(arr => arr.forEach(c => { while (totals.length <= c) totals.push(0); totals[c]++; }));
    jars = wakeTops(jars).jars;          // safety: a top firefly is always awake
    jars = settle(jars, totals).jars;    // safety: a jar dealt complete is done (generator avoids this)
    return { cap: cap, jars: jars, totals: totals, moves: 0, budget: def.budget == null ? null : def.budget, spares: 0 };
  }

  function topRun(state, i) {
    const j = state.jars[i];
    if (!j || j.done || j.locked || !j.items.length) return null;
    const it = j.items, c = it[it.length - 1].c;
    let n = 0;
    for (let k = it.length - 1; k >= 0 && it[k].c === c && !it[k].s; k--) n++;
    return { c: c, n: n };
  }

  function canPour(state, from, to) {
    if (from === to) return false;
    const a = state.jars[from], b = state.jars[to];
    if (!a || !b || a.done || a.locked || b.done || b.locked) return false;
    if (!a.items.length || b.items.length >= state.cap) return false;
    if (!b.items.length) return true;
    return b.items[b.items.length - 1].c === a.items[a.items.length - 1].c;
  }

  function pour(state, from, to) {
    if (!canPour(state, from, to)) return null;
    const run = topRun(state, from);
    const a = state.jars[from], b = state.jars[to];
    const n = Math.min(run.n, state.cap - b.items.length);
    const moved = a.items.slice(a.items.length - n);
    let jars = state.jars.slice();
    jars[from] = mkJar(a.items.slice(0, a.items.length - n), false, false);
    jars[to] = mkJar(b.items.concat(moved), false, false);
    const w = wakeTops(jars);
    const s = settle(w.jars, state.totals);
    const next = { cap: state.cap, jars: s.jars, totals: state.totals, moves: state.moves + 1, budget: state.budget, spares: state.spares };
    return { state: next, n: n, colour: run.c, completed: s.completed, woke: w.woke, unlocked: s.unlocked };
  }

  // True when the jar is a whole single-colour, all-awake stack (pouring it all into an empty jar changes nothing).
  function wholeSingle(state, i) {
    const r = topRun(state, i);
    return !!r && r.n === state.jars[i].items.length;
  }

  function legalMoves(state) {
    const out = [], n = state.jars.length;
    for (let f = 0; f < n; f++) {
      if (!topRun(state, f)) continue;
      const single = wholeSingle(state, f);
      for (let t = 0; t < n; t++) {
        if (!canPour(state, f, t)) continue;
        if (single && state.jars[t].items.length === 0) continue; // pointless pour
        out.push([f, t]);
      }
    }
    return out;
  }

  function isWon(state) {
    for (const j of state.jars) if (j.items.length && !j.done) return false;
    return true;
  }
  function isJammed(state) { return !isWon(state) && legalMoves(state).length === 0; }
  function movesLeft(state) { return state.budget == null ? Infinity : state.budget - state.moves; }

  function addSpareJar(state) {
    return { cap: state.cap, jars: state.jars.concat([mkJar([], false, false)]), totals: state.totals, moves: state.moves, budget: state.budget, spares: state.spares + 1 };
  }

  // Lantern: wake every sleeping firefly. Waking can complete jars (and so open lids);
  // wakeAllInfo returns what happened, wakeAll returns only the state (contract).
  function wakeAllInfo(state) {
    let woke = 0;
    let jars = state.jars.map(j => {
      if (!j.items.some(it => it.s)) return j;
      return mkJar(j.items.map(it => { if (it.s) { woke++; return { c: it.c, s: false }; } return it; }), j.locked, j.done);
    });
    const s = settle(jars, state.totals);
    return { state: { cap: state.cap, jars: s.jars, totals: state.totals, moves: state.moves, budget: state.budget, spares: state.spares }, woke, completed: s.completed, unlocked: s.unlocked };
  }
  function wakeAll(state) { return wakeAllInfo(state).state; }

  // ------------------------------------------------------------------ compact string form

  function encodeJar(j) {
    let s = j.done ? '!' : j.locked ? '#' : '.';
    for (const it of j.items) s += String.fromCharCode((it.s ? 65 : 97) + it.c);
    return s;
  }
  function encode(state) { return state.jars.map(encodeJar); }
  function canonKey(J) { return J.slice().sort().join(','); }
  function key(state) { return canonKey(encode(state)); }

  // Pour on the string form. Returns the new array or null. Mirrors pour() exactly.
  // ctx = {cap, totals}
  function sPour(J, f, t, ctx) {
    const a = J[f], b = J[t];
    if (f === t || a[0] !== '.' || b[0] !== '.' || a.length < 2) return null;
    const bl = b.length - 1;
    if (bl >= ctx.cap) return null;
    const ch = a[a.length - 1];
    if (bl > 0 && b[b.length - 1] !== ch) return null;
    let n = 0;
    for (let k = a.length - 1; k >= 1 && a[k] === ch; k--) n++;
    const m = Math.min(n, ctx.cap - bl);
    let na = a.slice(0, a.length - m);
    const last = na.charCodeAt(na.length - 1);
    if (na.length > 1 && last < 97) na = na.slice(0, -1) + String.fromCharCode(last + 32); // wake new top
    let nb = b + ch.repeat(m);
    const out = J.slice();
    let any = false;
    if (sComplete(nb, ctx.totals)) { nb = '!' + nb.slice(1); any = true; }
    if (sComplete(na, ctx.totals)) { na = '!' + na.slice(1); any = true; }
    out[f] = na; out[t] = nb;
    if (any) {
      for (let i = 0; i < out.length; i++) {
        if (out[i][0] === '#') {
          out[i] = '.' + out[i].slice(1);
          if (sComplete(out[i], ctx.totals)) out[i] = '!' + out[i].slice(1);
        }
      }
    }
    return out;
  }
  function sComplete(s, totals) {
    if (s.length < 2 || s[0] === '!') return false;
    const ch = s[1], code = ch.charCodeAt(0);
    if (code < 97) return false;
    if (s.length - 1 !== totals[code - 97]) return false;
    for (let k = 2; k < s.length; k++) if (s[k] !== ch) return false;
    return true;
  }
  function sWon(J) {
    for (let i = 0; i < J.length; i++) if (J[i].length > 1 && J[i][0] !== '!') return false;
    return true;
  }

  // Successor moves on the string form, with symmetry pruning:
  // no pours into done/locked jars, no whole single-colour jar into an empty jar,
  // and only the first empty jar is tried as a target (empty jars are interchangeable).
  function sMoves(J, ctx) {
    const out = [];
    const n = J.length;
    let firstEmpty = -1;
    for (let i = 0; i < n; i++) if (J[i] === '.') { firstEmpty = i; break; }
    for (let f = 0; f < n; f++) {
      const a = J[f];
      if (a[0] !== '.' || a.length < 2) continue;
      const ch = a[a.length - 1];
      let run = 0;
      for (let k = a.length - 1; k >= 1 && a[k] === ch; k--) run++;
      const single = run === a.length - 1;
      for (let t = 0; t < n; t++) {
        if (t === f) continue;
        const b = J[t];
        if (b[0] !== '.') continue;
        if (b.length === 1) {
          if (single || t !== firstEmpty) continue;
          out.push(f * 64 + t);
        } else if (b.length - 1 < ctx.cap && b[b.length - 1] === ch) {
          out.push(f * 64 + t);
        }
      }
    }
    return out;
  }

  // Admissible heuristic: (true-colour runs over all non-empty jars) - (number of colours).
  // A pour removes at most one run boundary, the solved shelf has exactly one run per colour,
  // so this never overestimates; it is also consistent (drops by at most 1 per move).
  // Sleeping fireflies are counted by their true colour (full information), which keeps it a lower bound.
  function sH(J, K) {
    let R = 0;
    for (let i = 0; i < J.length; i++) {
      const s = J[i];
      if (s.length < 2) continue;
      R++;
      let prev = s.charCodeAt(1) | 32;
      for (let k = 2; k < s.length; k++) { const c = s.charCodeAt(k) | 32; if (c !== prev) { R++; prev = c; } }
    }
    return R - K;
  }
  function ctxOf(state) {
    let K = 0;
    for (const t of state.totals) if (t > 0) K++;
    return { cap: state.cap, totals: state.totals, K: K };
  }

  // ------------------------------------------------------------------ A* solver

  /* Shortest solution (fewest pours) from `state`, or null when there is none or the node cap is hit.
     Uses a bucket queue on f = g + h (LIFO inside a bucket, so deeper nodes first on ties).
     Because h is consistent, the first time a node is expanded its g is optimal, so the
     returned path is a true shortest solution. Stats of the last call: JL.rules.lastSolve. */
  function solve(state, opts) {
    opts = opts || {};
    const maxNodes = opts.maxNodes || 2e6;
    const t0 = Date.now();
    const ctx = ctxOf(state);
    const J0 = encode(state);
    const stats = { nodes: 0, expanded: 0, capped: false, ms: 0, length: null };
    rules.lastSolve = stats;
    if (sWon(J0)) { stats.length = 0; stats.ms = Date.now() - t0; return []; }

    const index = new Map();   // canonical key -> node id
    const nodeJ = [], nodeG = [], nodeP = [], nodeMv = [], closed = [];
    const buckets = [];
    let minF = 0;
    function add(J, g, p, mv) {
      const k = canonKey(J);
      const id0 = index.get(k);
      if (id0 !== undefined) {
        if (closed[id0] || nodeG[id0] <= g) return;
        nodeG[id0] = g; nodeP[id0] = p; nodeMv[id0] = mv; nodeJ[id0] = J;
        push(id0, g + sH(J, ctx.K));
        return;
      }
      const id = nodeJ.length;
      index.set(k, id);
      nodeJ.push(J); nodeG.push(g); nodeP.push(p); nodeMv.push(mv); closed.push(false);
      push(id, g + sH(J, ctx.K));
    }
    function push(id, f) {
      while (buckets.length <= f) buckets.push([]);
      buckets[f].push(id * 256 + (nodeG[id] & 255));
      if (f < minF) minF = f;
    }
    add(J0, 0, -1, -1);
    while (true) {
      while (minF < buckets.length && buckets[minF].length === 0) minF++;
      if (minF >= buckets.length) break; // exhausted: no solution
      const e = buckets[minF].pop();
      const id = Math.floor(e / 256), gE = e & 255;
      if (closed[id] || (nodeG[id] & 255) !== gE) continue; // stale entry
      closed[id] = true;
      stats.expanded++;
      const J = nodeJ[id], g = nodeG[id];
      if (sWon(J)) {
        const path = [];
        for (let x = id; nodeP[x] >= 0; x = nodeP[x]) path.push([Math.floor(nodeMv[x] / 64), nodeMv[x] % 64]);
        path.reverse();
        stats.nodes = nodeJ.length; stats.ms = Date.now() - t0; stats.length = path.length;
        return path;
      }
      if (nodeJ.length >= maxNodes) { stats.capped = true; break; }
      const mv = sMoves(J, ctx);
      for (let i = 0; i < mv.length; i++) {
        const nj = sPour(J, Math.floor(mv[i] / 64), mv[i] % 64, ctx);
        if (nj) add(nj, g + 1, id, mv[i]);
      }
    }
    stats.nodes = nodeJ.length; stats.ms = Date.now() - t0;
    return null;
  }

  // ------------------------------------------------------------------ bounded check

  /* Can the shelf be won within k more pours (full information)?
     Depth-limited DFS, pruned by the admissible heuristic, with a transposition table
     that remembers the largest remaining depth already proven to fail from each state. */
  function sCanWin(J, k, ctx) {
    const seen = new Map();
    function dfs(J, d) {
      if (sWon(J)) return true;
      if (d <= 0 || sH(J, ctx.K) > d) return false;
      const kk = canonKey(J);
      const prev = seen.get(kk);
      if (prev !== undefined && prev >= d) return false;
      seen.set(kk, d);
      const mv = sMoves(J, ctx);
      for (let i = 0; i < mv.length; i++) {
        const nj = sPour(J, Math.floor(mv[i] / 64), mv[i] % 64, ctx);
        if (nj && dfs(nj, d - 1)) return true;
      }
      return false;
    }
    return dfs(J, k);
  }
  function canWinWithin(state, k) { return sCanWin(encode(state), k, ctxOf(state)); }

  // ------------------------------------------------------------------ export

  const rules = {
    create, topRun, canPour, pour, legalMoves, isWon, isJammed, movesLeft,
    addSpareJar, wakeAll, wakeAllInfo, solve, canWinWithin, key,
    lastSolve: null,
    // Internals for the Node tools (generator, bot, tests). Not part of the contract; the game need not use them.
    _internal: { encode, encodeJar, canonKey, sPour, sMoves, sH, sWon, sComplete, sCanWin, ctxOf }
  };
  JL.rules = rules;
})(globalThis.JL = globalThis.JL || {});
