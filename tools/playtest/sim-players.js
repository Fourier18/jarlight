#!/usr/bin/env node
/* Jarlight playtest suite 1: simulated players on every level, plus the economy over a whole run.
   Usage (from the repo root): node tools/playtest/sim-players.js [--players 300] [--out dir]

   Player model (stated so it can be argued with). Each player scores every legal pour by how much it
   sorts the shelf (finishing a jar, pouring onto the same colour, freeing a jar, waking a firefly) and
   picks one with a softmax whose temperature sets the skill. Pours that the player can see are pointless
   (moving a sorted stack into an empty jar) are already refused by the rules. When a pour leaves the
   shelf impossible to finish, the game says so at once; the player takes its free "Undo N pours" (the
   moves already made still count), exactly as the real game does. An attempt fails when the moves run
   out or, from level 25, when dawn comes. Thinking time per pour is drawn per profile.

   Skill is the chance that a pour is the one the solver would make from here (seeing the whole plan);
   otherwise the player picks by the sorting score with a softmax at temperature 1.
     new      no solver pours, temperature 1.2, 4.5 s a pour   (plays by what looks tidy, no planning)
     casual   35% solver pours, 3.5 s a pour
     skilled  70% solver pours, 2.5 s a pour   (knows sort puzzles)
   The two ends bracket real players: level 25 stopped Joshua in build 3, and the no-planning model
   also stalls there.

   Economy model: a player of each profile plays levels 1 to 60 in order, retrying until won (max 30
   tries a level), plays Tonight's Sky once a day (a day = 8 level attempts), spends stars on the hamlet
   at once, and buys the first +5 moves when it is offered and affordable (a "thrifty non-payer").
   Writes report.md and sim.json. */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
for (const f of ['core.js', 'rules.js', 'levels.js', 'moon.js', 'daily.js']) require(path.join(root, f));
const JL = globalThis.JL, R = JL.rules;

function arg(n, d) { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; }
const PLAYERS = +arg('--players', 300);
const OUT = path.resolve(arg('--out', path.join(root, 'tools', 'playtest', 'out')));
fs.mkdirSync(OUT, { recursive: true });

// Seeded RNG so a run can be repeated.
let seed = 20270102;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function gauss() { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

const PROFILES = [
  { id: 'new', skill: 0, temp: 1.2, secs: 4.5 },
  { id: 'casual', skill: 0.35, temp: 1, secs: 3.5 },
  { id: 'skilled', skill: 0.70, temp: 1, secs: 2.5 }
];

// Timer as in meta.js timerFor (kept in step by hand; tools/playtest/browser-suite.mjs reads the real one).
const U = JL.util;
function timerFor(def) {
  if (!def || def.budget == null) return null;
  const n = def.id; if (!(n >= 11)) return null;
  const spm = U.lerp(6.0, 3.6, U.clamp((n - 11) / 49, 0, 1));
  let target = Math.round(def.budget * spm);
  let limit = n >= 25 ? Math.round(target * U.lerp(1.6, 1.25, U.clamp((n - 25) / 35, 0, 1))) : null;
  if (def.band === 'hard' || def.band === 'tricky') { target = Math.round(target * 1.15); if (limit != null) limit = Math.round(limit * 1.15); }
  return { target, limit };
}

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
  const hist = [];
  const tm = timerFor(def);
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

// ---------------------------------------------------------------- per-level difficulty
const levels = [];
for (let id = 1; id <= JL.levels.count; id++) levels.push(JL.levels.get(id));
const perLevel = [];
const t0 = Date.now();
for (const def of levels) {
  const row = { id: def.id, band: def.band, par: def.par, budget: def.budget, timer: timerFor(def), prof: {} };
  for (const prof of PROFILES) {
    let wins = 0, dawn = 0, moves = 0, jams = 0, nearMiss = 0, secs = 0;
    for (let p = 0; p < PLAYERS; p++) {
      const r = attempt(def, prof);
      if (r.won) { wins++; moves += r.moves; secs += r.secs; }
      else {
        if (r.why === 'dawn') dawn++;
        if (r.why === 'moves' && R.canWinWithin(r.state, 5)) nearMiss++;
      }
      jams += r.jams;
    }
    row.prof[prof.id] = { win: wins / PLAYERS, dawn: dawn / PLAYERS, nearMiss: nearMiss / PLAYERS, jamsPerTry: jams / PLAYERS,
      avgMovesWon: wins ? moves / wins : null, avgSecsWon: wins ? secs / wins : null };
  }
  perLevel.push(row);
}
const simMs = Date.now() - t0;

// Flags: spikes (a level much harder than the 3 before it), walls (casual win under 20%), dawn heavy, too easy late.
const flags = [];
for (let i = 0; i < perLevel.length; i++) {
  const L = perLevel[i], c = L.prof.casual;
  if (L.budget == null) continue;
  const prev = perLevel.slice(Math.max(0, i - 3), i).filter(x => x.budget != null).map(x => x.prof.casual.win);
  const avgPrev = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : null;
  if (avgPrev != null && c.win < avgPrev - 0.35) flags.push({ id: L.id, kind: 'spike', text: `casual win ${pct(c.win)} after ${pct(avgPrev)} on the levels before` });
  if (c.win < 0.2) flags.push({ id: L.id, kind: 'wall', text: `casual players win only ${pct(c.win)} of first tries` });
  if (c.dawn > 0.15) flags.push({ id: L.id, kind: 'dawn', text: `dawn ends ${pct(c.dawn)} of casual tries` });
  if (L.prof.new.win < 0.05 && L.id <= 20) flags.push({ id: L.id, kind: 'early-wall', text: `new players win ${pct(L.prof.new.win)} this early` });
  if (L.id >= 30 && L.prof.skilled.win > 0.98 && c.win > 0.9) flags.push({ id: L.id, kind: 'flat', text: `late level almost everyone wins (casual ${pct(c.win)})` });
}
function pct(x) { return Math.round(x * 100) + '%'; }

// ---------------------------------------------------------------- economy over a whole run
const ECON = { start: 50, winNormal: 3, winHard: 6, winDaily: 5, cont: 45, laneCosts: [[1, 1, 1, 1, 1, 1], [1, 1, 2, 1, 2, 2], [1, 2, 2, 2, 2, 2], [2, 2, 2, 2, 2, 3], [2, 2, 2, 3, 3, 3]], chest: 10 };
const laneTotal = ECON.laneCosts.flat().reduce((a, b) => a + b, 0);
function econRun(prof) {
  let glim = ECON.start, stars = 0, spentStars = 0, tries = 0, contBought = 0, days = 0, dayTries = 0, chests = 0, gaveUp = 0;
  const flat = ECON.laneCosts.map((l, li) => l.map(c => ({ c, li }))).flat();
  let task = 0;
  const glimAt = {};
  function spendStars() {
    while (task < flat.length && stars >= flat[task].c) {
      stars -= flat[task].c; spentStars += flat[task].c; task++;
      if (task === flat.length || flat[task].li !== flat[task - 1].li) { glim += ECON.chest; chests++; }
    }
  }
  function tick() { dayTries++; if (dayTries >= 8) { dayTries = 0; days++; glim += ECON.winDaily; stars += 1; spendStars(); } }
  for (const def of levels) {
    glimAt[def.id] = glim;
    let won = false, n = 0;
    while (!won && n < 30) {
      n++; tries++; tick();
      const r = attempt(def, prof);
      if (r.won) won = true;
      else if (r.why === 'moves' && glim >= ECON.cont && R.canWinWithin(r.state, 5)) {
        glim -= ECON.cont; contBought++; won = true; // a continue that is offered can win; the player finishes
      }
    }
    if (!won) { gaveUp++; }
    glim += (def.band === 'hard' || def.band === 'tricky') ? ECON.winHard : ECON.winNormal;
    stars += 1; spendStars();
  }
  return { tries, days, glimEnd: glim, contBought, tasksDone: task, tasksTotal: flat.length, chests, starsLeft: stars, gaveUp, glimAt };
}
const econ = {};
for (const prof of PROFILES) {
  const runs = []; for (let i = 0; i < 40; i++) runs.push(econRun(prof));
  const avg = k => runs.reduce((a, r) => a + r[k], 0) / runs.length;
  econ[prof.id] = { tries: avg('tries'), days: avg('days'), glimEnd: avg('glimEnd'), contBought: avg('contBought'), tasksDone: avg('tasksDone'),
    tasksTotal: runs[0].tasksTotal, starsLeft: avg('starsLeft'), gaveUp: avg('gaveUp'),
    glimAt: Object.fromEntries([10, 20, 30, 40, 50, 60].map(l => [l, Math.round(runs.reduce((a, r) => a + r.glimAt[l], 0) / runs.length)])) };
}

// ---------------------------------------------------------------- content horizon
const dStart = Date.parse(JL.daily.start + 'T00:00:00Z');
const dEnd = new Date(dStart + (JL.daily.count - 1) * 864e5).toISOString().slice(0, 10);
const daysLeft = Math.round((dStart + (JL.daily.count - 1) * 864e5 - Date.now()) / 864e5);

// ---------------------------------------------------------------- report
const out = { at: new Date().toISOString(), version: JL.VERSION, players: PLAYERS, simMs, perLevel, flags, econ, daily: { start: JL.daily.start, last: dEnd, daysLeft }, laneStars: laneTotal };
fs.writeFileSync(path.join(OUT, 'sim.json'), JSON.stringify(out, null, 1));
const L = [];
L.push(`# Jarlight simulated players (v${JL.VERSION}, ${out.at.slice(0, 10)})`, '');
L.push(`${PLAYERS} players per profile per level; ${(simMs / 1000).toFixed(0)} s.`, '');
L.push('## First-try win rate by level', '', '| Level | Band | Par / moves | New | Casual | Skilled | Casual dawn | Casual near miss |', '|---|---|---|---|---|---|---|---|');
for (const r of perLevel) L.push(`| ${r.id} | ${r.band} | ${r.par} / ${r.budget == null ? 'free' : r.budget} | ${pct(r.prof.new.win)} | ${pct(r.prof.casual.win)} | ${pct(r.prof.skilled.win)} | ${pct(r.prof.casual.dawn)} | ${pct(r.prof.casual.nearMiss)} |`);
L.push('', '## Flags', '');
if (!flags.length) L.push('None.'); else for (const f of flags) L.push(`- Level ${f.id} (${f.kind}): ${f.text}`);
L.push('', '## Economy over levels 1-60 (40 runs each, thrifty non-payer)', '', '| Profile | Tries | Days | +5 moves bought | Hamlet tasks | Glimmers at 10/20/30/40/50/60 | Glimmers at end | Levels given up |', '|---|---|---|---|---|---|---|---|');
for (const [k, e] of Object.entries(econ)) L.push(`| ${k} | ${e.tries.toFixed(0)} | ${e.days.toFixed(1)} | ${e.contBought.toFixed(1)} | ${e.tasksDone.toFixed(0)} of ${e.tasksTotal} | ${Object.values(e.glimAt).join(' / ')} | ${e.glimEnd.toFixed(0)} | ${e.gaveUp.toFixed(1)} |`);
L.push('', `Hamlet needs ${laneTotal} stars; a run of 60 levels earns 60 plus one a day from Tonight's Sky.`);
L.push('', '## Content horizon', '', `Tonight's Sky puzzles run from ${JL.daily.start} to ${dEnd} (${daysLeft} days from today). After that the game shows "not ready yet".`);
fs.writeFileSync(path.join(OUT, 'sim-report.md'), L.join('\n') + '\n');
console.log(L.join('\n'));
