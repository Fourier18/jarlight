#!/usr/bin/env node
/* Tests for rules.js, moon.js, levels.js, daily.js and the generator (build agent A).
   Plain asserts, no framework. Run from src/:  node tools/test-rules.js */
'use strict';
const assert = require('assert');
require('../core.js'); require('../rules.js'); require('../moon.js'); require('../levels.js'); require('../daily.js');
const JL = globalThis.JL, R = JL.rules;
const G = require('./gen-levels.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}
const lvl = (jars, extra) => Object.assign({ id: 0, band: 'easy', cap: 4, jars, sleeping: [], lids: [], par: null, budget: null }, extra || {});
const colours = st => st.jars.map(j => j.items.map(i => i.c));

// Brute-force breadth-first search with only the public API: the true shortest solution length.
function bfsDist(st, limit) {
  let frontier = [st], seen = new Set([R.key(st)]);
  for (let d = 0; d <= (limit || 60); d++) {
    const next = [];
    for (const s of frontier) {
      if (R.isWon(s)) return d;
      for (const [f, t] of R.legalMoves(s)) {
        const r = R.pour(s, f, t).state, k = R.key(r);
        if (!seen.has(k)) { seen.add(k); next.push(r); }
      }
    }
    if (!next.length) return null;
    frontier = next;
  }
  return null;
}
function replay(st, path) { for (const [f, t] of path) { const r = R.pour(st, f, t); assert(r, 'illegal pour in path ' + f + '->' + t); st = r.state; } return st; }
function randomShelf(seed, C, E, S, L) {
  const sp = { n: 99, band: 'normal', C, E, S, L };
  return G.dealLevel(sp, seed);
}

console.log('rules');
test('create: totals, flags, sleeping, lids', () => {
  const st = R.create(lvl([[0, 1, 1, 0], [1, 0], []], { sleeping: [[0, 1], [1, 0]], lids: [0], budget: 9 }));
  assert.deepStrictEqual(st.totals, [3, 3]);
  assert.strictEqual(st.cap, 4); assert.strictEqual(st.moves, 0); assert.strictEqual(st.budget, 9); assert.strictEqual(st.spares, 0);
  assert.strictEqual(st.jars[0].locked, true); assert.strictEqual(st.jars[1].locked, false);
  assert.strictEqual(st.jars[0].items[1].s, true); assert.strictEqual(st.jars[1].items[0].s, true);
  assert.strictEqual(st.jars[0].items[3].s, false);
});
test('create: a sleeping top is woken; a dealt-complete jar is done', () => {
  const st = R.create(lvl([[0, 0, 0, 0], [1, 1, 1, 1], []], { sleeping: [[1, 3]] }));
  assert.strictEqual(st.jars[0].done, true);
  assert.strictEqual(st.jars[1].items[3].s, false);
  assert.strictEqual(R.isWon(st), true);
});
test('topRun counts awake same colour from the top, stops at a sleeper', () => {
  const st = R.create(lvl([[1, 0, 0, 0], [0, 0, 1, 1], [], [1, 0]], { sleeping: [[0, 1]] }));
  assert.deepStrictEqual(R.topRun(st, 0), { c: 0, n: 2 });
  assert.deepStrictEqual(R.topRun(st, 1), { c: 1, n: 2 });
  assert.strictEqual(R.topRun(st, 2), null);
  const locked = R.create(lvl([[1, 0, 0, 0], [0, 1, 1, 1], []], { lids: [0] }));
  assert.strictEqual(R.topRun(locked, 0), null);
});
test('canPour: empty target, matching top, room, same jar', () => {
  const st = R.create(lvl([[0, 1, 1, 0], [1, 0, 0, 1], [0], []]));
  assert.strictEqual(R.canPour(st, 0, 3), true);   // into empty
  assert.strictEqual(R.canPour(st, 0, 2), true);   // 0 onto 0
  assert.strictEqual(R.canPour(st, 1, 2), false);  // 1 onto 0
  assert.strictEqual(R.canPour(st, 0, 1), false);  // full target
  assert.strictEqual(R.canPour(st, 0, 0), false);
  assert.strictEqual(R.canPour(st, 3, 0), false);  // empty source
});
test('pour moves as many as fit, counts a move, is immutable', () => {
  const st = R.create(lvl([[0, 1, 1, 1], [2, 2, 0, 2], [0, 0, 1], [2]]));
  const before = JSON.stringify(st);
  const r = R.pour(st, 0, 2);                       // three 1s onto a 1 with room for one
  assert.strictEqual(r.n, 1); assert.strictEqual(r.colour, 1);
  assert.deepStrictEqual(colours(r.state), [[0, 1, 1], [2, 2, 0, 2], [0, 0, 1, 1], [2]]);
  assert.strictEqual(r.state.moves, 1);
  assert.deepStrictEqual(r.completed, []); assert.strictEqual(r.woke, 0); assert.deepStrictEqual(r.unlocked, []);
  assert.strictEqual(JSON.stringify(st), before, 'original state changed');
  assert.strictEqual(R.pour(st, 1, 0), null);       // illegal: target full
  const st2 = R.create(lvl([[0, 1, 1, 1], [0, 0, 0], [1]]));
  const r2 = R.pour(st2, 0, 2);                     // all three 1s fit onto the single 1
  assert.strictEqual(r2.n, 3); assert.deepStrictEqual(r2.completed, [2]);
  assert.strictEqual(r2.state.jars[2].done, true);
});
test('completion needs all fireflies of the colour, all awake', () => {
  // bottom 0 is asleep: four 0s in the jar but it must not complete
  const st = R.create(lvl([[0, 0, 0], [1, 1, 1, 0], [1], []], { sleeping: [[0, 0]] }));
  const r = R.pour(st, 1, 0);
  assert.strictEqual(r.state.jars[0].items.length, 4);
  assert.strictEqual(r.state.jars[0].done, false);
  assert.deepStrictEqual(r.completed, []);
  const w = R.wakeAllInfo(r.state);
  assert.strictEqual(w.woke, 1); assert.deepStrictEqual(w.completed, [0]);
  assert.strictEqual(R.wakeAll(r.state).jars[0].done, true);
});
test('pour wakes the new top of the source and reports it', () => {
  const st = R.create(lvl([[1, 0, 2, 2], [2, 1, 0, 0], [], [1, 0, 1, 2]], { sleeping: [[0, 1], [0, 0]] }));
  const r = R.pour(st, 0, 2);
  assert.strictEqual(r.woke, 1);
  assert.strictEqual(r.state.jars[0].items[1].s, false);
  assert.strictEqual(r.state.jars[0].items[0].s, true);
  assert.deepStrictEqual(R.topRun(r.state, 0), { c: 0, n: 1 });
});
test('dew-stuck lids: not source or target, all open when any jar completes', () => {
  const st = R.create(lvl([[1, 2, 1, 2], [0, 0, 0], [2, 1, 2, 1], [], [0]], { lids: [0, 2] }));
  assert.strictEqual(R.canPour(st, 0, 3), false);
  assert.strictEqual(R.canPour(st, 4, 0), false);
  assert.strictEqual(R.pour(st, 2, 3), null);
  assert(!R.legalMoves(st).some(([f, t]) => f === 0 || t === 0 || f === 2 || t === 2));
  const r = R.pour(st, 4, 1);                       // completes the colour-0 jar
  assert.deepStrictEqual(r.completed, [1]);
  assert.deepStrictEqual(r.unlocked, [0, 2]);
  assert.strictEqual(r.state.jars[0].locked, false); assert.strictEqual(r.state.jars[2].locked, false);
  assert(R.canPour(r.state, 0, 3));
});
test('done jars are closed', () => {
  const st = R.create(lvl([[0, 0, 0], [1, 1, 1, 0], [1], []]));
  const s = R.pour(st, 1, 0).state;
  assert.strictEqual(s.jars[0].done, true);
  assert.strictEqual(R.canPour(s, 0, 3), false);
  assert.strictEqual(R.topRun(s, 0), null);
});
test('legalMoves skips pointless pours and closed jars', () => {
  const st = R.create(lvl([[2, 2], [0, 1, 0, 1], [1, 0, 1, 0], [], [2, 2]]));
  const mv = R.legalMoves(st);
  assert(!mv.some(([f, t]) => f === 0 && t === 3), 'whole single-colour jar into empty must be skipped');
  assert(mv.some(([f, t]) => f === 0 && t === 4));
  assert(mv.some(([f, t]) => f === 1 && t === 3));
  for (const [f, t] of mv) assert(R.canPour(st, f, t));
});
test('isWon, isJammed, movesLeft, addSpareJar', () => {
  const jam = R.create(lvl([[0, 1, 0, 1], [1, 0, 1, 0]], { budget: 10 }));
  assert.strictEqual(R.isJammed(jam), true); assert.strictEqual(R.isWon(jam), false);
  assert.strictEqual(R.movesLeft(jam), 10);
  assert.strictEqual(R.movesLeft(R.create(lvl([[0, 1, 0, 1], [1, 0, 1, 0], []]))), Infinity);
  const sp = R.addSpareJar(jam);
  assert.strictEqual(sp.jars.length, 3); assert.strictEqual(sp.spares, 1); assert.strictEqual(jam.jars.length, 2);
  assert.strictEqual(R.isJammed(sp), false);
  assert.strictEqual(R.solve(jam), null);
  const p = R.solve(sp);
  assert(p && R.isWon(replay(sp, p)));
});
test('key ignores jar order', () => {
  const a = R.create(lvl([[0, 1, 0, 1], [1, 0, 1, 0], [], [0]].map(x => x)));
  const b = R.create(lvl([[], [0], [1, 0, 1, 0], [0, 1, 0, 1]]));
  assert.strictEqual(R.key(a), R.key(b));
  const c = R.create(lvl([[0, 1, 0, 1], [1, 0, 1, 0], [], [0]], { sleeping: [[0, 0]] }));
  assert.notStrictEqual(R.key(a), R.key(c));
});

console.log('solver');
test('solve on a won shelf returns []', () => {
  assert.deepStrictEqual(R.solve(R.create(lvl([[0, 0, 0, 0], []]))), []);
});
test('solve: level 1 hand-made shelf is 3 pours', () => {
  const st = R.create(lvl([[0, 0, 0, 1], [1, 1, 1, 0], []]));
  const p = R.solve(st);
  assert.strictEqual(p.length, 3); assert(R.isWon(replay(st, p)));
});
test('solve is shortest: matches brute-force BFS on 40 small shelves (sleepers and lids included)', () => {
  for (let i = 0; i < 40; i++) {
    const C = 2 + (i % 3), E = i % 4 === 0 ? 1 : 2, S = i % 5, L = i % 3 === 0 ? 1 : 0;
    const def = randomShelf(1000 + i, C, E, S, L);
    const st = R.create(def);
    const p = R.solve(st, { maxNodes: 2e5 });
    const d = bfsDist(st);
    if (d === null) { assert.strictEqual(p, null, 'solver found a path BFS did not'); continue; }
    assert(p, 'solver missed a solution (BFS ' + d + ')');
    assert.strictEqual(p.length, d, 'not shortest on shelf ' + i);
    assert(R.isWon(replay(st, p)));
  }
});
test('canWinWithin agrees with BFS distance for k = 0..6', () => {
  for (let i = 0; i < 30; i++) {
    const def = randomShelf(5000 + i, 3, i % 2 ? 1 : 2, i % 3, i % 4 === 0 ? 1 : 0);
    let st = R.create(def);
    // walk a few legal pours in so the shelves are mid-game
    const rnd = JL.util.rng(i);
    for (let k = 0; k < 3; k++) { const mv = R.legalMoves(st); if (!mv.length) break; const m = mv[Math.floor(rnd() * mv.length)]; st = R.pour(st, m[0], m[1]).state; }
    const d = bfsDist(st);
    for (let k = 0; k <= 6; k++) assert.strictEqual(R.canWinWithin(st, k), d !== null && d <= k, 'shelf ' + i + ' k ' + k + ' dist ' + d);
  }
});
test('solve respects maxNodes and reports stats', () => {
  const st = R.create(JL.levels.get(60));
  R.solve(st, { maxNodes: 5 });
  assert.strictEqual(R.lastSolve.capped, true);
  const p = R.solve(st, { maxNodes: 2e5 });
  assert.strictEqual(p.length, JL.levels.get(60).par);
});
test('timing: canWinWithin(k=5) and solve(maxNodes 2e5) on every level start and mid-game shelf', () => {
  let maxCw = 0, maxSolve = 0;
  for (let n = 1; n <= 60; n++) {
    let st = R.create(JL.levels.get(n));
    const rnd = JL.util.rng(n);
    for (let step = 0; step < 12; step++) {
      let t = process.hrtime.bigint(); R.canWinWithin(st, 5); maxCw = Math.max(maxCw, Number(process.hrtime.bigint() - t) / 1e6);
      t = process.hrtime.bigint(); R.solve(st, { maxNodes: 2e5 }); maxSolve = Math.max(maxSolve, Number(process.hrtime.bigint() - t) / 1e6);
      const mv = R.legalMoves(st); if (!mv.length) break;
      const m = mv[Math.floor(rnd() * mv.length)]; st = R.pour(st, m[0], m[1]).state;
    }
  }
  console.log('       max canWinWithin(5) ' + maxCw.toFixed(2) + ' ms, max solve(2e5) ' + maxSolve.toFixed(1) + ' ms (desktop Node)');
  assert(maxCw < 10, 'canWinWithin too slow');
  assert(maxSolve < 1000, 'solve too slow');
});

console.log('levels and daily');
test('generation is deterministic: same seed, same level', () => {
  for (const n of [5, 11, 21, 35, 60]) {
    const sp = G.spec(n);
    assert.deepStrictEqual(G.dealLevel(sp, 12345 + n), G.dealLevel(sp, 12345 + n));
    const d = JL.levels.get(n);
    if (!sp.fixed) assert.deepStrictEqual(G.dealLevel(sp, d.seed).jars, d.jars, 'level ' + n + ' does not re-deal from its seed');
    assert.deepStrictEqual(G.dealLevel(sp, d.seed).sleeping, d.sleeping);
    assert.deepStrictEqual(G.dealLevel(sp, d.seed).lids, d.lids);
  }
  const a = G.generateDaily(3), b = G.generateDaily(3);
  assert.deepStrictEqual(a, Object.assign({}, b, { ms: a.ms }));
});
test('300 levels: shape, bands, pieces, par is the true shortest, budget floor, hands legal', () => {
  assert.strictEqual(JL.levels.count, 300); assert.strictEqual(JL.levels.pack.length, 300);
  const want = { 15: 'hard', 25: 'hard', 35: 'hard', 45: 'hard', 55: 'hard', 40: 'tricky', 60: 'tricky' };
  for (let n = 65; n <= 300; n += 10) want[n] = 'hard';
  for (let n = 80; n <= 300; n += 20) want[n] = 'tricky';
  for (let n = 1; n <= 300; n++) {
    const d = JL.levels.get(n);
    assert.strictEqual(d.id, n); assert.strictEqual(d.cap, 4);
    if (n <= 3) assert.strictEqual(d.band, 'tutorial');
    if (want[n]) assert.strictEqual(d.band, want[n]);
    if (want[n - 1]) assert.strictEqual(d.band, 'easy', 'level after a hard one must be easy');
    const counts = {};
    d.jars.forEach(j => j.forEach(c => { counts[c] = (counts[c] || 0) + 1; }));
    const cs = Object.keys(counts);
    assert(cs.length >= 2 && cs.length <= 7, 'colours');
    cs.forEach(c => assert.strictEqual(counts[c], 4, 'four of each colour'));
    d.jars.forEach(j => assert(j.length <= 4));
    d.sleeping.forEach(([i, p]) => assert(p < d.jars[i].length - 1, 'a sleeper on top'));
    if (n < 11) assert.strictEqual(d.sleeping.length, 0);
    if (n < 21) assert.strictEqual(d.lids.length, 0);
    d.lids.forEach(i => assert.strictEqual(d.jars[i].length, 4, 'lid jar starts full'));
    const empties = d.jars.filter(j => !j.length).length;
    if (n >= 25 && d.band === 'hard') assert.strictEqual(empties, 1);
    if (n <= 3) assert.strictEqual(d.budget, null);
    else assert(d.budget >= Math.ceil(d.par * 1.3), 'budget below par x 1.3 on level ' + n);
    const st = R.create(d);
    assert(!st.jars.some(j => j.done), 'dealt complete');
    const p = R.solve(st);
    assert.strictEqual(p.length, d.par, 'par of level ' + n);
    if (d.hand) replay(st, d.hand);
    if ([1, 2, 3, 11, 21].includes(n)) assert(d.hand && d.hand.length, 'level ' + n + ' needs a hand');
  }
});
test('daily: 2600 days from 2026-12-26, 4-6 colours, no budget, par checked', () => {
  assert.strictEqual(JL.daily.start, '2026-12-26');
  assert.strictEqual(JL.daily.get('2026-12-25'), null);
  assert.strictEqual(JL.daily.get('nonsense'), null);
  const first = JL.daily.get('2026-12-26');
  assert.strictEqual(first.id, 'daily-2026-12-26'); assert.strictEqual(first.band, 'daily'); assert.strictEqual(first.budget, null);
  const last = new Date(Date.UTC(2026, 11, 26) + 2599 * 86400000).toISOString().slice(0, 10);
  assert(JL.daily.get(last), 'day 2600 missing');
  const after = new Date(Date.UTC(2026, 11, 26) + 2600 * 86400000).toISOString().slice(0, 10);
  assert.strictEqual(JL.daily.get(after), null);
  for (let i = 0; i < 2600; i += 7) {
    const key = new Date(Date.UTC(2026, 11, 26) + i * 86400000).toISOString().slice(0, 10);
    const d = JL.daily.get(key);
    const C = d.jars.filter(j => j.length).length;
    assert(C >= 4 && C <= 6);
    assert.strictEqual(d.jars.filter(j => !j.length).length, 2);
    assert.strictEqual(R.solve(R.create(d)).length, d.par, 'daily par ' + key);
  }
});

console.log('moon');
test('moon: known new and full moons (2017-2027) within 1 hour, isFull/isNew', () => {
  const ev = [['new', '2024-04-08T18:21Z'], ['full', '2024-04-23T23:49Z'], ['full', '2024-09-18T02:34Z'], ['new', '2024-10-02T18:49Z'],
    ['full', '2025-03-14T06:55Z'], ['new', '2017-08-21T18:30Z'], ['full', '2022-11-08T11:02Z'], ['new', '2027-08-02T10:05Z']];
  for (const [kind, t] of ev) {
    const d = new Date(t), p = JL.moon.phase(d);
    const errDays = kind === 'new' ? Math.min(p.age, JL.moon.SYNODIC - p.age) : Math.abs(p.age - JL.moon.SYNODIC / 2);
    assert(errDays < 1 / 24, kind + ' ' + t + ' off by ' + (errDays * 24).toFixed(2) + ' h');
    assert.strictEqual(p.name, kind === 'new' ? 'New moon' : 'Full moon');
    assert.strictEqual(p.emoji, kind === 'new' ? '\u{1F311}' : '\u{1F315}');
    assert.strictEqual(JL.moon.isNew(d), kind === 'new'); assert.strictEqual(JL.moon.isFull(d), kind === 'full');
    if (kind === 'full') assert(p.illumination > 0.99); else assert(p.illumination < 0.01);
  }
});
test('moon: quarters, waxing flag and names through a month', () => {
  const fq = JL.moon.phase(new Date('2024-04-15T19:13Z'));   // first quarter 15 Apr 2024
  assert.strictEqual(fq.name, 'First quarter'); assert.strictEqual(fq.waxing, true); assert(Math.abs(fq.illumination - 0.5) < 0.03);
  const lq = JL.moon.phase(new Date('2024-05-01T11:27Z'));   // last quarter 1 May 2024
  assert.strictEqual(lq.name, 'Last quarter'); assert.strictEqual(lq.waxing, false);
  const seen = new Set();
  for (let h = 0; h < 30 * 24; h += 6) seen.add(JL.moon.phase(new Date(Date.UTC(2024, 3, 8, 18) + h * 3600000)).name);
  assert.strictEqual(seen.size, 8);
  assert(JL.moon.isFull(new Date('2024-04-24T20:00Z')));      // ~20 h after full
  assert(!JL.moon.isFull(new Date('2024-04-26T00:00Z')));     // ~2 days after
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
