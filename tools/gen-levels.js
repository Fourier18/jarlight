#!/usr/bin/env node
/* Jarlight level generator (build agent A).
   Usage (from src/):  node tools/gen-levels.js            -> writes levels.js, daily.js, tools/a-level-stats.json
                       node tools/gen-levels.js --quick     -> fewer bot plays, for a fast check (does not write files)

   For every level: deal a shelf from a seed, add the level's pieces, solve it with the A* solver
   (par = true shortest solution), then let a bot play it 200 times the way a person would and set
   the move budget from the bot's move counts at the band's pass percentile (never below ceil(par x 1.3)).
   Deals that the solver can't finish within 2M nodes, whose par is outside the band's range,
   or that the bot almost never solves are re-dealt. Everything is seeded, so a run is reproducible. */
'use strict';
const fs = require('fs');
const path = require('path');
require('../core.js');
require('../rules.js');
const JL = globalThis.JL;
const R = JL.rules, I = R._internal;

const SRC = path.resolve(__dirname, '..');
const QUICK = process.argv.includes('--quick');
const PLAYS = QUICK ? 60 : 200;
const CAP = 4;

// ------------------------------------------------------------------ level specs
// band, C colours, E empty jars, S sleeping fireflies, L dew-stuck lids, par range [lo, hi]
// teach: 'sleep' | 'lid' marks the first level of a new piece (easy, with a hand hint).
const PCT = { easy: 0.95, normal: 0.85, hard: 0.55, tricky: 0.45 };
function spec(n) {
  const s = (band, C, E, S, L, lo, hi, extra) => Object.assign({ n, band, C, E, S, L, lo, hi }, extra || {});
  switch (n) {
    case 1: return s('tutorial', 2, 1, 0, 0, 3, 3, { fixed: [[0, 0, 0, 1], [1, 1, 1, 0], []], handLen: 99 });
    case 2: return s('tutorial', 2, 1, 0, 0, 4, 5, { handLen: 2 });
    case 3: return s('tutorial', 3, 2, 0, 0, 5, 7, { handLen: 1 });
    case 4: return s('easy', 3, 2, 0, 0, 5, 7);
    case 5: return s('easy', 3, 2, 0, 0, 6, 8);
    case 6: return s('easy', 4, 2, 0, 0, 7, 9);
    case 7: return s('easy', 4, 2, 0, 0, 8, 10);
    case 8: return s('easy', 4, 2, 0, 0, 9, 11);
    case 9: return s('easy', 5, 2, 0, 0, 11, 13);
    case 10: return s('easy', 5, 2, 0, 0, 12, 14);
    case 11: return s('easy', 4, 2, 2, 0, 7, 10, { teach: 'sleep' });
    case 12: return s('easy', 4, 2, 3, 0, 8, 11);
    case 13: return s('easy', 5, 2, 3, 0, 11, 14);
    case 14: return s('easy', 5, 2, 4, 0, 12, 15);
    case 15: return s('hard', 5, 2, 0, 0, 15, 17);          // hard by tangle; sleeping not in a hard level yet
    case 16: return s('easy', 4, 2, 3, 0, 8, 11);
    case 17: return s('normal', 5, 2, 3, 0, 13, 17);
    case 18: return s('normal', 5, 2, 4, 0, 13, 17);
    case 19: return s('normal', 6, 2, 3, 0, 16, 20);
    case 20: return s('normal', 6, 2, 4, 0, 16, 21);
    case 21: return s('easy', 4, 2, 0, 1, 8, 12, { teach: 'lid' });
    case 22: return s('normal', 5, 2, 2, 1, 13, 17);
    case 23: return s('normal', 5, 2, 3, 1, 13, 17);
    case 24: return s('normal', 6, 2, 2, 1, 16, 21);
    case 25: return s('hard', 4, 1, 2, 0, 10, 16);          // first one-spare-jar hard level
    case 26: return s('easy', 4, 2, 2, 0, 8, 11);
    case 27: return s('normal', 5, 2, 3, 1, 13, 18);
    case 28: return s('normal', 6, 2, 4, 1, 16, 21);
    case 29: return s('normal', 6, 2, 4, 0, 16, 21);
    case 30: return s('normal', 7, 2, 3, 0, 19, 24);
    case 31: return s('normal', 6, 2, 4, 1, 16, 21);
    case 32: return s('normal', 6, 2, 5, 0, 16, 21);
    case 33: return s('normal', 7, 2, 3, 1, 19, 24);
    case 34: return s('normal', 7, 2, 4, 0, 19, 24);
    case 35: return s('hard', 5, 1, 2, 1, 12, 20);
    case 36: return s('easy', 4, 2, 2, 0, 8, 11);
    case 37: return s('normal', 6, 2, 5, 1, 16, 22);
    case 38: return s('normal', 7, 2, 5, 0, 19, 25);
    case 39: return s('normal', 7, 2, 4, 1, 19, 25);
    case 40: return s('tricky', 5, 1, 3, 1, 13, 22);
    case 41: return s('easy', 5, 2, 2, 0, 11, 14);
    case 42: return s('normal', 6, 2, 5, 1, 16, 22);
    case 43: return s('normal', 7, 2, 5, 1, 19, 25);
    case 44: return s('normal', 7, 2, 6, 0, 19, 25);
    case 45: return s('hard', 5, 1, 3, 1, 12, 20);
    case 46: return s('easy', 5, 2, 2, 0, 11, 14);
    case 47: return s('normal', 6, 2, 5, 1, 16, 22);
    case 48: return s('normal', 7, 2, 5, 1, 19, 25);
    case 49: return s('normal', 6, 2, 6, 2, 16, 22);
    case 50: return s('normal', 7, 2, 6, 1, 19, 25);
    case 51: return s('normal', 7, 2, 5, 2, 19, 25);
    case 52: return s('normal', 6, 2, 6, 1, 16, 22);
    case 53: return s('normal', 7, 2, 6, 1, 19, 25);
    case 54: return s('normal', 7, 2, 6, 2, 19, 25);
    case 55: return s('hard', 6, 1, 3, 1, 15, 24);
    case 56: return s('easy', 5, 2, 2, 0, 11, 14);
    case 57: return s('normal', 7, 2, 6, 1, 19, 25);
    case 58: return s('normal', 7, 2, 6, 2, 19, 25);
    case 59: return s('normal', 7, 2, 7, 1, 19, 25);
    case 60: return s('tricky', 6, 1, 4, 1, 15, 26);
  }
  if (n > 60) return lateSpec(n, s);
  throw new Error('no spec ' + n);
}

// Levels 61 and up (v0.6.0): the same ten-level rhythm as 41-60 (a breather at x1 and x6, a hard level at x5,
// a tricky level every twentieth), with a sleeping firefly or a lid more every 60 levels.
function lateSpec(n, s) {
  const k = n % 10, t = Math.min(3, Math.floor((n - 61) / 60));
  const S = x => Math.min(8, x + t), Lx = x => Math.min(3, x + (t >= 2 ? 1 : 0));
  switch (k) {
    case 1: return s('easy', 5, 2, 2, 0, 11, 14);
    case 6: return s('easy', n % 20 === 6 ? 4 : 5, 2, 2, t >= 1 ? 1 : 0, n % 20 === 6 ? 8 : 11, n % 20 === 6 ? 12 : 14);
    case 2: return s('normal', 6, 2, S(5), Lx(1), 16, 22);
    case 3: return s('normal', 7, 2, S(5), Lx(1), 19, 25);
    case 4: return s('normal', 7, 2, S(6), Lx(0), 19, 25);
    case 5: return n % 20 === 5 ? s('hard', 6, 1, 3, 1, 15, 24) : s('hard', 5, 1, 3, 1, 12, 20);
    case 7: return s('normal', 6, 2, S(5), Lx(1), 16, 22);
    case 8: return s('normal', 7, 2, S(6), Lx(1), 19, 25);
    case 9: return s('normal', 7, 2, S(6), Lx(1), 19, 25);
    default: return n % 20 === 0 ? s('tricky', 6, 1, 4, 1, 15, 26) : s('normal', 7, 2, S(6), Lx(1), 19, 25);
  }
}

// ------------------------------------------------------------------ dealing

// Deal C colours x 4 into C full jars, then E empty jars. Shuffled by the seeded RNG.
// Rejects deals with a jar already complete (all four the same colour).
function dealJars(C, E, rnd) {
  for (;;) {
    const all = [];
    for (let c = 0; c < C; c++) for (let k = 0; k < CAP; k++) all.push(c);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = all[i]; all[i] = all[j]; all[j] = t; }
    const jars = [];
    let ok = true;
    for (let i = 0; i < C; i++) {
      const jar = all.slice(i * CAP, i * CAP + CAP);
      if (jar.every(x => x === jar[0])) ok = false;
      jars.push(jar);
    }
    if (!ok) continue;
    for (let e = 0; e < E; e++) jars.push([]);
    return jars;
  }
}

// Build a level definition (without par/budget) from a spec and a seed. Deterministic.
function dealLevel(sp, seed) {
  const rnd = JL.util.rng(seed);
  const jars = sp.fixed ? sp.fixed.map(j => j.slice()) : dealJars(sp.C, sp.E, rnd);
  const filled = [];
  jars.forEach((j, i) => { if (j.length) filled.push(i); });
  // dew-stuck lids on full jars that aren't a single colour
  const lids = [];
  const pool = filled.filter(i => !jars[i].every(x => x === jars[i][0]));
  for (let k = 0; k < sp.L && pool.length; k++) lids.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  lids.sort((a, b) => a - b);
  // sleeping fireflies: never the top one; spread over jars (at most 2 per jar)
  const sleeping = [];
  const spots = [];
  filled.forEach(i => { for (let p = 0; p < jars[i].length - 1; p++) spots.push([i, p]); });
  const perJar = {};
  while (sleeping.length < sp.S && spots.length) {
    const sp1 = spots.splice(Math.floor(rnd() * spots.length), 1)[0];
    if ((perJar[sp1[0]] || 0) >= 2) continue;
    perJar[sp1[0]] = (perJar[sp1[0]] || 0) + 1;
    sleeping.push(sp1);
  }
  sleeping.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { id: sp.n, band: sp.band, cap: CAP, jars, sleeping, lids, par: null, budget: null, seed };
}

// ------------------------------------------------------------------ the bot

/* The bot plays like a person:
   - It sees only what the player sees: sleeping fireflies are '?' to it. When a pour would
     uncover one, it guesses the odds from the colours still unaccounted for.
   - It scores every legal pour: completing a jar >> pouring onto a matching colour (more is better)
     > uncovering a sleeper / freeing a jar > pouring into an empty jar; splitting a run, undoing
     the last pour, or returning to a shelf it has already seen are penalised.
   - One move of lookahead: 0.2 x the best follow-up score is added (follow-ups never use hidden colours).
   - Attention: on each look it notices each source jar with chance 0.35 (at least one pour is always seen).
   - It picks with randomness: 30% of the time a random pour among those it noticed (never straight back
     or to a shelf already seen), otherwise softmax(score / 5). These four numbers were tuned so the bot
     wins in about 1.2 x par moves at its median; with less noise it played at par, which no person does.
   - Jams: when no pour is left (or every pour looks terrible) it presses Undo. Undo is free but the
     pours already made still count, exactly as in the game. It gives up after a move cap.
   Moves of a successful play = all pours made, including ones later undone. */
function argNum(name, dflt) { const i = process.argv.indexOf(name); return i >= 0 ? +process.argv[i + 1] : dflt; }
const EPS = argNum('--eps', 0.3), TEMP = argNum('--temp', 5), ATT = argNum('--att', 0.35), LOOK = argNum('--look', 0.2);

function mask(J) { return J.map(s => s.replace(/[A-Z]/g, '?')); }

function viewInfo(V, ctx) {
  const n = V.length, tops = new Array(n), room = new Array(n), open = new Array(n);
  const seen = new Array(ctx.totals.length).fill(0);
  let U = 0;
  for (let i = 0; i < n; i++) {
    const s = V[i];
    open[i] = s[0] === '.';
    tops[i] = s.length > 1 ? s[s.length - 1] : '';
    room[i] = ctx.cap - (s.length - 1);
    for (let k = 1; k < s.length; k++) { const ch = s[k]; if (ch === '?') U++; else seen[ch.charCodeAt(0) - 97]++; }
  }
  const unacc = ctx.totals.map((t, c) => t - seen[c]);
  return { tops, room, open, unacc, U };
}

// Pour on the player's view: no hidden colour is revealed (an uncovered sleeper stays '?').
function viewPour(V, f, t, ctx) {
  const a = V[f], b = V[t];
  const ch = a[a.length - 1];
  let n = 0;
  for (let k = a.length - 1; k >= 1 && a[k] === ch; k--) n++;
  const m = Math.min(n, ctx.cap - (b.length - 1));
  const out = V.slice();
  out[f] = a.slice(0, a.length - m);
  let nb = b + ch.repeat(m);
  if (I.sComplete(nb, ctx.totals)) {
    nb = '!' + nb.slice(1);
    for (let i = 0; i < out.length; i++) if (out[i][0] === '#') out[i] = '.' + out[i].slice(1);
  }
  out[t] = nb;
  return { V: out, m, n };
}

// Moves visible on a view: sources/targets whose top is known.
function viewMoves(V, ctx) {
  const out = [];
  let firstEmpty = -1;
  for (let i = 0; i < V.length; i++) if (V[i] === '.') { firstEmpty = i; break; }
  for (let f = 0; f < V.length; f++) {
    const a = V[f];
    if (a[0] !== '.' || a.length < 2) continue;
    const ch = a[a.length - 1];
    if (ch === '?') continue;
    let run = 0;
    for (let k = a.length - 1; k >= 1 && a[k] === ch; k--) run++;
    const single = run === a.length - 1;
    for (let t = 0; t < V.length; t++) {
      if (t === f) continue;
      const b = V[t];
      if (b[0] !== '.') continue;
      if (b.length === 1) { if (!single && t === firstEmpty) out.push(f * 64 + t); }
      else if (b.length - 1 < ctx.cap && b[b.length - 1] === ch) out.push(f * 64 + t);
    }
  }
  return out;
}

function scoreMove(V, info, f, t, ctx, lastMv) {
  const a = V[f], b = V[t];
  const ch = a[a.length - 1];
  const r = viewPour(V, f, t, ctx);
  const nb = r.V[t], na = r.V[f];
  let sc = 0;
  if (nb[0] === '!') sc += 100;
  else if (b.length > 1) {
    sc += 10 + 3 * r.m;
    if (/^\.([a-z])\1*$/.test(nb)) sc += 5;          // target now one pure colour
  } else sc -= 3;                                     // uses up an empty jar
  if (r.m < r.n) sc -= 8;                             // splits a run
  if (na.length === 1) sc += 6;                       // frees a jar
  else {
    const nt = na[na.length - 1];
    if (nt === '?') {
      // uncovering a sleeper: guess the odds it matches a top with room (from unaccounted colours)
      let p = 0;
      if (info.U > 0) {
        const tried = {};
        for (let i = 0; i < V.length; i++) {
          if (i === f || !info.open[i] || info.room[i] <= 0) continue;
          const tc = i === t ? ch : info.tops[i];
          if (!tc || tc === '?' || tried[tc]) continue;
          tried[tc] = 1;
          p += info.unacc[tc.charCodeAt(0) - 97] / info.U;
        }
      }
      sc += 5 + 6 * Math.min(1, p);
    } else {
      for (let i = 0; i < V.length; i++) {
        if (i === f || !info.open[i]) continue;
        const tc = i === t ? ch : info.tops[i];
        const rm = i === t ? ctx.cap - (nb.length - 1) : info.room[i];
        if (tc === nt && rm > 0) { sc += 3; break; }
      }
      if (/^\.([a-z])\1*$/.test(na)) sc += 4;          // source left one pure colour
    }
  }
  if (lastMv >= 0 && f === (lastMv % 64) && t === Math.floor(lastMv / 64)) sc -= 40; // undo-back
  return { sc, V2: r.V };
}

function botPlay(J0, ctx, rnd, moveCap) {
  let J = J0, moves = 0, last = -1, cur = 0;
  const hist = [], states = [J0];
  const parent = [-1];        // parent[m] = index in states of the shelf the m-th pour was made from (the Undo chain)
  const visited = new Set([I.canonKey(J0)]);
  while (moves < moveCap) {
    if (I.sWon(J)) return { won: true, moves, states, parent };
    const mv = I.sMoves(J, ctx);
    if (!mv.length) {                                   // jammed: Undo (free, pours still count)
      if (!hist.length) return { won: false, moves, states, parent };
      J = hist.pop(); cur = parent[cur]; last = -1; continue;
    }
    const V = mask(J), info = viewInfo(V, ctx);
    const scores = new Array(mv.length);
    const nexts = new Array(mv.length);
    let best = -Infinity;
    for (let i = 0; i < mv.length; i++) {
      const f = Math.floor(mv[i] / 64), t = mv[i] % 64;
      const nj = I.sPour(J, f, t, ctx);
      nexts[i] = nj;
      const s1 = scoreMove(V, info, f, t, ctx, last);
      let sc = s1.sc;
      if (visited.has(I.canonKey(nj))) sc -= 25;
      // one move of lookahead on the view (hidden colours stay hidden)
      if (s1.V2.every(s => s.length === 1 || s[0] === '!')) sc += 50;
      else {
        const V2 = s1.V2, info2 = viewInfo(V2, ctx), mv2 = viewMoves(V2, ctx);
        let b2 = -Infinity;
        for (let k = 0; k < mv2.length; k++) {
          const s2 = scoreMove(V2, info2, Math.floor(mv2[k] / 64), mv2[k] % 64, ctx, mv[i]).sc;
          if (s2 > b2) b2 = s2;
        }
        if (b2 === -Infinity) { if (!V2.some(s => s[s.length - 1] === '?')) sc -= 30; }
        else sc += LOOK * b2;
      }
      scores[i] = sc;
      if (sc > best) best = sc;
    }
    if (best < -20 && hist.length) { J = hist.pop(); cur = parent[cur]; last = -1; continue; } // everything looks bad: Undo
    // attention: a person doesn't take in every jar on every look; each source jar is noticed with chance ATT
    if (ATT < 1) {
      const noticed = {};
      let anyNoticed = false;
      for (let i = 0; i < mv.length; i++) {
        const f = Math.floor(mv[i] / 64);
        if (noticed[f] === undefined) noticed[f] = rnd() < ATT;
        if (noticed[f] && scores[i] > -20) anyNoticed = true;
      }
      if (anyNoticed) {
        best = -Infinity;
        for (let i = 0; i < mv.length; i++) { if (!noticed[Math.floor(mv[i] / 64)]) scores[i] = -1e9; else if (scores[i] > best) best = scores[i]; }
      }
    }
    let pick;
    const okIdx = [];
    for (let i = 0; i < mv.length; i++) if (scores[i] > best - 30) okIdx.push(i);
    if (rnd() < EPS) {
      // a person's unplanned pour: any legal pour except straight back where it came from
      const any = [];
      for (let i = 0; i < mv.length; i++) if (scores[i] > -20) any.push(i);
      pick = any.length ? any[Math.floor(rnd() * any.length)] : okIdx[0];
    }
    else {
      let tot = 0;
      const w = scores.map(s => { const x = Math.exp((s - best) / TEMP); tot += x; return x; });
      let u = rnd() * tot;
      pick = 0;
      for (let i = 0; i < w.length; i++) { u -= w[i]; if (u <= 0) { pick = i; break; } }
    }
    hist.push(J);
    J = nexts[pick];
    moves++;
    last = mv[pick];
    states.push(J);
    parent.push(cur);
    cur = states.length - 1;
    visited.add(I.canonKey(J));
  }
  return { won: I.sWon(J), moves, states, parent };
}

// Run the bot PLAYS times; returns sorted outcomes (Infinity = failed) and the per-play records.
function botStats(def, par, seed) {
  const st = R.create(def);
  const J0 = I.encode(st), ctx = I.ctxOf(st);
  const rnd = JL.util.rng(seed ^ 0x5bd1e995);
  const cap = Math.max(40, 3 * par + 30);
  const plays = [];
  for (let p = 0; p < PLAYS; p++) plays.push(botPlay(J0, ctx, rnd, cap));
  const outcomes = plays.map(p => p.won ? p.moves : Infinity).sort((a, b) => a - b);
  return { plays, outcomes, ctx };
}

function percentile(sorted, p) { return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]; }

// ------------------------------------------------------------------ one level

function firstIndex(def, path, what) {
  let st = R.create(def);
  for (let i = 0; i < path.length; i++) {
    const r = R.pour(st, path[i][0], path[i][1]);
    if (what === 'wake' && r.woke > 0) return i;
    if (what === 'complete' && r.completed.length) return i;
    st = r.state;
  }
  return -1;
}

// How many valid candidate deals to compare per band; the one whose bot pass rate within the budget
// is closest to the band's target is kept (ties: longer par); for hard and tricky see the near-miss rule below. Hard and tricky levels need this most,
// because many one-spare-jar deals are nearly forced and the bot sails through them.
const CANDIDATES = { tutorial: 1, easy: 1, normal: 3, hard: 24, tricky: 24 };

function generateLevel(n, log) {
  const sp = spec(n);
  const want = CANDIDATES[sp.band];
  const target = PCT[sp.band] || 1;
  const found = [];
  let tried = 0;
  for (;;) {
    const r = tryLevel(sp, tried);
    tried = r.next;
    if (!r.level) break;
    found.push(r.level);
    if (found.length >= want) break;
  }
  if (!found.length) throw new Error('could not generate level ' + n);
  found.sort((a, b) => Math.abs(a.stats.passRate - target) - Math.abs(b.stats.passRate - target) || b.def.par - a.def.par);
  let best = found[0];
  if (sp.band === 'hard' || sp.band === 'tricky') {
    // among deals that hit the pass target (within 8 points), keep the one whose fails are most often near
    // misses (could still win within 2, else 5, pours from the shelf or its Undo chain): losing should feel close
    const ok = found.filter(x => Math.abs(x.stats.passRate - target) <= 0.08);
    ok.sort((a, b) => (b.stats.near2u || 0) - (a.stats.near2u || 0) || (b.stats.near5u || 0) - (a.stats.near5u || 0) || b.def.par - a.def.par);
    if (ok.length) best = ok[0];
  }
  best.stats.attempts = tried;
  best.stats.candidates = found.length;
  if (log) log(best.stats);
  return best;
}

// Deal from attempt number `from` on until one valid level is found; returns {level, next}.
function tryLevel(sp, from) {
  const n = sp.n;
  const base = 1000003 * n + 77;
  for (let attempt = from; attempt < 20000; attempt++) {
    const seed = (base + attempt * 7919) >>> 0;
    const def = dealLevel(sp, seed);
    const st = R.create(def);
    const t0 = Date.now();
    const sol = R.solve(st, { maxNodes: 2e6 });
    const solveMs = Date.now() - t0;
    const solveNodes = R.lastSolve.nodes;
    if (!sol) continue;                                   // unsolvable or cap hit: re-deal
    if (sol.length < sp.lo || sol.length > sp.hi) continue; // par outside the band's range: re-deal
    def.par = sol.length;
    // tutorial hand pointers and new-piece teaching levels
    if (sp.handLen) def.hand = sol.slice(0, Math.min(sp.handLen, sol.length));
    if (sp.teach === 'sleep') {
      const k = firstIndex(def, sol, 'wake');
      if (k < 0 || k > 1) continue;
      def.hand = sol.slice(0, k + 1);
    }
    if (sp.teach === 'lid') {
      const k = firstIndex(def, sol, 'complete');
      if (k < 0 || k > 4) continue;
      def.hand = sol.slice(0, k + 1);
    }
    const bs = botStats(def, def.par, seed);
    const winRate = bs.outcomes.filter(isFinite).length / bs.outcomes.length;
    let budget = null, passRate = winRate, near2 = null, near5 = null, near2u = null, near5u = null, fails = 0;
    if (sp.band !== 'tutorial') {
      const pct = PCT[sp.band];
      const b = percentile(bs.outcomes, pct);
      if (!isFinite(b)) continue;                         // bot almost never solves it: re-deal
      budget = Math.max(b, Math.ceil(def.par * 1.3));
      passRate = bs.outcomes.filter(x => x <= budget).length / bs.outcomes.length;
      // near-miss check: of plays that failed within the budget, how many could still win in 2 (or 5) pours
      // near2/near5: from the shelf on screen when moves ran out; near2u/near5u: from that shelf or any
      // earlier shelf on its Undo chain (Undo is free in the game, so those are equally reachable).
      let n2 = 0, n5 = 0, n2u = 0, n5u = 0;
      for (const p of bs.plays) {
        if (p.won && p.moves <= budget) continue;
        fails++;
        const b = Math.min(budget, p.states.length - 1);
        if (I.sCanWin(p.states[b], 2, bs.ctx)) n2++;
        if (I.sCanWin(p.states[b], 5, bs.ctx)) n5++;
        const chain = [];
        for (let x = b; x >= 0; x = p.parent[x]) chain.push(p.states[x]);
        if (chain.some(J => I.sCanWin(J, 2, bs.ctx))) n2u++;
        if (chain.some(J => I.sCanWin(J, 5, bs.ctx))) n5u++;
      }
      near2 = fails ? n2 / fails : null;
      near5 = fails ? n5 / fails : null;
      near2u = fails ? n2u / fails : null;
      near5u = fails ? n5u / fails : null;
    }
    def.budget = budget;
    const wins = bs.outcomes.filter(isFinite);
    const stats = {
      id: n, band: sp.band, colours: sp.C, jars: def.jars.length, sleeping: def.sleeping.length, lids: def.lids.length,
      par: def.par, budget, passRate, winRate, attemptsPerPass: passRate > 0 ? 1 / passRate : null,
      near2, near5, near2u, near5u, fails, botMedian: wins.length ? wins[Math.floor(wins.length / 2)] : null,
      botMin: wins.length ? wins[0] : null, solveMs, solveNodes, attempts: attempt + 1
    };
    return { level: { def, stats }, next: attempt + 1 };
  }
  return { level: null, next: 20000 };
}

// ------------------------------------------------------------------ daily

const DAILY_START = '2026-12-26';
const DAILY_DAYS = argNum('--days', 400);
function dayColours(dateUTC) {
  // Mon/Tue 4, Wed-Fri 5, Sat/Sun 6 colours (getUTCDay: 0 = Sunday)
  return [6, 4, 4, 5, 5, 5, 6][dateUTC.getUTCDay()];
}
function dailyKey(i) {
  const d = new Date(Date.UTC(2026, 11, 26) + i * 86400000);
  return { d, key: d.toISOString().slice(0, 10) };
}
// The daily seed for a day and attempt: yyyymmdd * 16 + attempt.
function dailySeed(key, attempt) { return (parseInt(key.replace(/-/g, ''), 10) * 16 + attempt) >>> 0; }
function generateDaily(i) {
  const { d, key } = dailyKey(i);
  const C = dayColours(d);
  const lo = { 4: 9, 5: 12, 6: 15 }[C], hi = { 4: 13, 5: 17, 6: 21 }[C];
  for (let attempt = 0; attempt < 16; attempt++) {
    const seed = dailySeed(key, attempt);
    const jars = dealJars(C, 2, JL.util.rng(seed));
    const sol = R.solve(R.create({ jars, cap: CAP, budget: null }), { maxNodes: 2e6 });
    if (!sol || sol.length < lo || sol.length > hi) continue;
    return { key, C, jars, par: sol.length, attempt, ms: R.lastSolve.ms };
  }
  throw new Error('daily ' + key);
}

// ------------------------------------------------------------------ writers

function writeLevels(defs) {
  const lines = defs.map(d => {
    const o = { id: d.id, band: d.band, cap: d.cap, jars: d.jars, sleeping: d.sleeping, lids: d.lids, par: d.par, budget: d.budget, seed: d.seed };
    if (d.hand) o.hand = d.hand;
    return '    ' + JSON.stringify(o);
  });
  const js = `/* Jarlight levels 1-${defs.length}. GENERATED by tools/gen-levels.js (build agent A); do not edit by hand.
   Each level is solver-checked (par = shortest solution) and bot-tuned (budget); see tools/level-report.md. */
(function (JL) {
  'use strict';
  const pack = [
${lines.join(',\n')}
  ];
  function clone(d) { return JSON.parse(JSON.stringify(d)); }
  JL.levels = {
    pack: pack,
    count: pack.length,
    // 1-based; returns a fresh copy so callers can't change the pack
    get(n) { const d = pack[n - 1]; return d ? clone(d) : null; }
  };
})(globalThis.JL = globalThis.JL || {});
`;
  fs.writeFileSync(path.join(SRC, 'levels.js'), js);
  return js.length;
}

function writeDaily(days) {
  // one string per day: the dealt jars as digits (4 per full jar; two empty jars follow), ':' par, ':' seed attempt
  const enc = days.map(x => x.jars.filter(j => j.length).map(j => j.join('')).join('') + ':' + x.par + (x.attempt ? ':' + x.attempt : ''));
  const rows = [];
  for (let i = 0; i < enc.length; i += 8) rows.push('    ' + enc.slice(i, i + 8).map(s => JSON.stringify(s)).join(','));
  const js = `/* Jarlight "Tonight's Sky": one puzzle a day for ${days.length} days from ${DAILY_START}.
   GENERATED by tools/gen-levels.js (build agent A); do not edit by hand.
   Encoding per day: digits = colour ids of the full jars, 4 per jar, bottom -> top; two empty jars follow;
   ':' par (shortest solution); optional ':' n = the n-th re-deal (seed = yyyymmdd * 16 + n). */
(function (JL) {
  'use strict';
  const START = '${DAILY_START}';
  const D = [
${rows.join(',\n')}
  ];
  const DAY = 86400000;
  function utc(key) {
    const m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(key || '');
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  }
  function get(dateKey) {
    const i = Math.round((utc(dateKey) - utc(START)) / DAY);
    if (!(i >= 0 && i < D.length)) return null;
    const parts = D[i].split(':');
    const digits = parts[0], jars = [];
    for (let k = 0; k < digits.length; k += 4) jars.push(digits.slice(k, k + 4).split('').map(Number));
    jars.push([], []);
    return {
      id: 'daily-' + dateKey, band: 'daily', cap: 4, jars: jars, sleeping: [], lids: [],
      par: +parts[1], budget: null,
      seed: (parseInt(dateKey.replace(/-/g, ''), 10) * 16 + (+parts[2] || 0)) >>> 0
    };
  }
  JL.daily = { start: START, count: D.length, get: get };
})(globalThis.JL = globalThis.JL || {});
`;
  fs.writeFileSync(path.join(SRC, 'daily.js'), js);
  return js.length;
}

// ------------------------------------------------------------------ main

function main() {
  const t0 = Date.now();
  const defs = [], stats = [];
  for (let n = 1; n <= 60; n++) {
    const r = generateLevel(n, s => console.log(
      `L${s.id} ${s.band} C${s.colours} jars${s.jars} zz${s.sleeping} lid${s.lids} par ${s.par} budget ${s.budget} ` +
      `pass ${(s.passRate * 100).toFixed(0)}% win ${(s.winRate * 100).toFixed(0)}% med ${s.botMedian} near2 ${s.near2 == null ? '-' : (s.near2 * 100).toFixed(0) + '%'} near2u ${s.near2u == null ? '-' : (s.near2u * 100).toFixed(0) + '%'} near5u ${s.near5u == null ? '-' : (s.near5u * 100).toFixed(0) + '%'} ` +
      `solve ${s.solveMs}ms/${s.solveNodes} deals ${s.attempts}`));
    defs.push(r.def); stats.push(r.stats);
  }
  const days = [];
  for (let i = 0; i < DAILY_DAYS; i++) days.push(generateDaily(i));
  const dStats = {
    days: days.length, start: DAILY_START,
    byColours: [4, 5, 6].map(C => { const p = days.filter(x => x.C === C).map(x => x.par); return { C, n: p.length, parMin: Math.min(...p), parMax: Math.max(...p), parMean: p.reduce((a, b) => a + b, 0) / p.length }; }),
    maxSolveMs: Math.max(...days.map(x => x.ms))
  };
  console.log('daily', JSON.stringify(dStats));
  if (QUICK) { console.log('quick run: no files written', (Date.now() - t0) / 1000 + 's'); return; }
  const lb = writeLevels(defs), db = writeDaily(days);
  fs.writeFileSync(path.join(__dirname, 'a-level-stats.json'), JSON.stringify({ generated: new Date().toISOString(), plays: PLAYS, levels: stats, daily: dStats, bytes: { levels: lb, daily: db } }, null, 1));
  writeReport(stats, dStats, { lb, db, secs: (Date.now() - t0) / 1000 });
  console.log(`wrote levels.js ${lb} B, daily.js ${db} B, tools/level-report.md in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

function pct(x) { return x == null ? '–' : Math.round(x * 100) + '%'; }
function writeReport(stats, dStats, meta) {
  const L = [];
  L.push('# Jarlight level report', '');
  L.push(`Generated by \`tools/gen-levels.js\` (build agent A) on ${new Date().toISOString().slice(0, 10)}. ${PLAYS} bot plays per level. Run \`node tools/gen-levels.js\` then \`node tools/faucet-sim.js\` from \`src/\` to rebuild.`, '');
  L.push('**How to read it.** Par is the true shortest solution (A*, admissible and consistent heuristic, full information). ' +
    'Budget is the bot\'s move count at the band\'s pass percentile (easy 95th, normal 85th, hard 55th, tricky 45th), never below ceil(par × 1.3); levels 1–3 have no budget. ' +
    '"Pass" is the share of bot plays that won within the budget; "attempts/pass" is 1 / pass. "Win" is the share that won at all (no budget). ' +
    '"Near ≤2 / ≤5" is, of the plays that failed within the budget, the share that could still have won within 2 / 5 more pours from the shelf on screen when the moves ran out (canWinWithin, full information); "Undo ≤2" also counts any earlier shelf on the Undo chain, since Undo is free.', '');
  L.push('**The bot.** It sees only what the player sees (sleepers are unknown; it guesses their odds from the colours still unaccounted for), scores pours greedily with one move of lookahead, notices only some jars on each look, makes a random pour 30% of the time, and presses Undo when jammed (Undo is free but the pours already made still count, as in the game). ' +
    'It wins in about 1.2 × par moves at its median, so many budgets sit near the par × 1.3 floor. Real players are probably slower than the bot; refit the budgets from real attempts as the plan says.', '');
  L.push('| Level | Band | Colours | Jars | Pieces | Par | Budget | Pass | Attempts/pass | Win | Bot median | Near ≤2 | Near ≤5 | Undo ≤2 |');
  L.push('| ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const s of stats) {
    const empties = s.jars - s.colours;
    const pieces = [empties + ' empty'].concat(s.sleeping ? [s.sleeping + ' sleeping'] : [], s.lids ? [s.lids + ' lid' + (s.lids > 1 ? 's' : '')] : []).join(', ');
    L.push(`| ${s.id} | ${s.band} | ${s.colours} | ${s.jars} | ${pieces} | ${s.par} | ${s.budget == null ? 'none' : s.budget} | ${pct(s.passRate)} | ${s.attemptsPerPass ? s.attemptsPerPass.toFixed(2) : '–'} | ${pct(s.winRate)} | ${s.botMedian} | ${pct(s.near2)} | ${pct(s.near5)} | ${pct(s.near2u)} |`);
  }
  L.push('', '## By band', '');
  L.push('| Band | Levels | Par | Budget | Budget / par | Pass (mean) | Attempts/pass (mean) | Near ≤2 (mean) | Near ≤5 (mean) |');
  L.push('| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: |');
  for (const band of ['tutorial', 'easy', 'normal', 'hard', 'tricky']) {
    const b = stats.filter(s => s.band === band);
    if (!b.length) continue;
    const mm = a => a.length ? Math.min(...a) + '–' + Math.max(...a) : '–';
    const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const bud = b.filter(s => s.budget != null);
    const near2 = b.filter(s => s.near2 != null).map(s => s.near2), near5 = b.filter(s => s.near5 != null).map(s => s.near5);
    const ratio = bud.map(s => s.budget / s.par);
    L.push(`| ${band} | ${b.length} | ${mm(b.map(s => s.par))} | ${mm(bud.map(s => s.budget))} | ${ratio.length ? Math.min(...ratio).toFixed(2) + '–' + Math.max(...ratio).toFixed(2) : '–'} | ${pct(mean(b.map(s => s.passRate)))} | ${(mean(b.map(s => s.attemptsPerPass)) || 0).toFixed(2)} | ${pct(mean(near2))} | ${pct(mean(near5))} |`);
  }
  const solveMs = stats.map(s => s.solveMs), nodes = stats.map(s => s.solveNodes);
  L.push('', '## Solver', '');
  L.push(`A* on canonical shelves (jar order ignored), heuristic = colour runs − colours (a lower bound, so par is truly shortest; checked against brute-force BFS in the tests). ` +
    `Solving the final 60 levels from the start took at most ${Math.max(...solveMs)} ms and ${Math.max(...nodes)} nodes (desktop Node 22); every one of them solved far inside the 2,000,000-node cap (deals that are unsolvable or hit the cap are re-dealt). ` +
    `The daily file's 400 puzzles took at most ${dStats.maxSolveMs} ms each. On-device calls: see the timing line printed by \`node tools/test-rules.js\` and \`node tools/a-timing.js\`.`, '');
  L.push('## Tonight\'s Sky (daily.js)', '');
  L.push(`${dStats.days} puzzles from ${dStats.start}, no budget, two empty jars, no pieces. Colours by weekday: Mon–Tue 4, Wed–Fri 5, Sat–Sun 6.`, '');
  L.push('| Colours | Days | Par range | Par mean |', '| ---: | ---: | --- | ---: |');
  for (const c of dStats.byColours) L.push(`| ${c.C} | ${c.n} | ${c.parMin}–${c.parMax} | ${c.parMean.toFixed(1)} |`);
  L.push('', `File sizes: levels.js ${meta.lb} bytes, daily.js ${meta.db} bytes (together ${((meta.lb + meta.db) / 1024).toFixed(1)} KB before gzip). Generation took ${meta.secs.toFixed(0)} s.`, '');
  L.push('<!-- faucet-sim -->', '_Run `node tools/faucet-sim.js` to add the economy simulation here._', '');
  fs.writeFileSync(path.join(__dirname, 'level-report.md'), L.join('\n'));
}

module.exports = { spec, dealJars, dealLevel, generateLevel, generateDaily, botPlay, botStats, PCT, writeLevels, writeDaily };
if (require.main === module) main();
