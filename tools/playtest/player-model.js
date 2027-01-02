/* Jarlight player model shared by tools/playtest/sim-players.js and tools/tune-budgets.js.
   See sim-players.js for what the model assumes. timerFor is the game's own (meta.js). */
'use strict';
const path = require('path');
const root = path.resolve(__dirname, '..', '..');
for (const f of ['core.js', 'rules.js', 'levels.js', 'moon.js', 'daily.js', 'events.js', 'meta.js']) require(path.join(root, f));
const JL = globalThis.JL, R = JL.rules;
// Seeded RNG so a run can be repeated.
let seed = 20270102;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function gauss() { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

const PROFILES = [
  { id: 'new', skill: 0, temp: 1.2, secs: 4.5 },
  { id: 'casual', skill: 0.35, temp: 1, secs: 3.5 },
  { id: 'skilled', skill: 0.70, temp: 1, secs: 2.5 }
];

function timerFor(def) { return JL.meta.timerFor(def); }

function jarScore(items) {
  if (!items.length) return 0.5;
  let run = 1; while (run < items.length && items[run].c === items[0].c) run++;
  const uniform = run === items.length;
  return (uniform ? 1.5 : 0) + run * 0.6 - (items.length - run) * 0.25 - items.filter(x => x.s).length * 0.3;
}
function potential(st) {
  let p = 0;
  for (const j of st.jars) p += j.done ? 6 : jarScore(j.items);
  return p;
}
const solCache = new Map();
function solverMove(st) {
  const k = R._internal.encode(st).join('|');
  if (!solCache.has(k)) { const sol = R.solve(st, { maxNodes: 60000 }); solCache.set(k, Array.isArray(sol) && sol.length ? sol[0] : null); if (solCache.size > 200000) solCache.clear(); }
  return solCache.get(k);
}
function choose(st, temp, skill) {
  if (skill && rnd() < skill) { const m = solverMove(st); if (m) return m; }
  const moves = R.legalMoves(st);
  if (!moves.length) return null;
  const p0 = potential(st);
  const sc = moves.map(([f, t]) => {
    const r = R.pour(st, f, t);
    let s = potential(r.state) - p0;
    if (r.completed.length) s += 3;
    if (r.woke) s += 0.6;
    if (st.jars[t].items.length === 0) s -= 0.4; // spending an empty jar
    return s;
  });
  const mx = Math.max(...sc);
  const w = sc.map(s => Math.exp((s - mx) / temp));
  let x = rnd() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) { x -= w[i]; if (x <= 0) return moves[i]; }
  return moves[moves.length - 1];
}
const DEAD_K = 60;
function canFinish(st) { return R.isWon(st) || R.canWinWithin(st, DEAD_K) !== false; }

// One attempt. budgetBonus: extra moves already bought. Returns outcome details.
function attempt(def, prof, opts) {
  opts = opts || {};
  let st = R.create(def);
  if (opts.extra) st = Object.assign({}, st, { budget: st.budget + opts.extra });
  if (opts.free) st = Object.assign({}, st, { budget: null }); // no move limit and no clock: how many pours a win takes
  const hist = [];
  const tm = opts.free ? null : timerFor(def);
  let secs = 0, jams = 0, guard = 0;
  while (guard++ < 400) {
    if (R.isWon(st)) return { won: true, moves: st.moves, secs, jams, state: st };
    if (st.budget != null && st.moves >= st.budget) return { won: false, why: 'moves', moves: st.moves, secs, jams, state: st };
    if (tm && tm.limit != null && secs > tm.limit) return { won: false, why: 'dawn', moves: st.moves, secs, jams, state: st };
    const mv = choose(st, prof.temp, prof.skill);
    if (!mv) { jams++; if (!hist.length) return { won: false, why: 'stuck', moves: st.moves, secs, jams, state: st }; }
    secs += Math.max(0.8, prof.secs * (1 + 0.35 * gauss()));
    if (mv) { hist.push(st); st = R.pour(st, mv[0], mv[1]).state; }
    if (!R.isWon(st) && (R.isJammed(st) || !canFinish(st))) {
      jams++;
      // the game's "Undo N pours" back to the last finishable shelf; moves still count
      let back = 0;
      for (let i = hist.length - 1, n = 1; i >= 0 && n <= 40; i--, n++) if (canFinish(hist[i])) { back = n; break; }
      if (!back) return { won: false, why: 'dead', moves: st.moves, secs, jams, state: st };
      const target = hist[hist.length - back]; hist.length -= back;
      st = Object.assign({}, target, { moves: st.moves, budget: st.budget, spares: st.spares });
      secs += 2;
    }
  }
  return { won: false, why: 'guard', moves: st.moves, secs, jams, state: st };
}


function reseed(x) { seed = x >>> 0; }
module.exports = { JL, R, PROFILES, attempt, timerFor, rnd, gauss, reseed, canFinish };
