// Build 4 (overseer): every level is winnable from its start within its move budget with no Spare Jar,
// and every daily puzzle in the shipped file is winnable. Also the level 25 regression: the shelf Joshua got
// stuck on is reported as a dead end one pour after it happens.
// Run: node tools/check-levels.js
const path = require('path'); const S = p => require(path.join(__dirname, '..', p));
S('core.js'); S('rules.js'); S('levels.js'); S('moon.js'); S('daily.js');
const R = JL.rules;
let fail = 0;
function ok(c, m) { if (!c) { fail++; console.log('  FAIL: ' + m); } }
let worst = { id: 0, slack: 1e9 };
for (let id = 1; id <= JL.levels.count; id++) {
  const d = JL.levels.get(id); const s = R.create(d);
  const sol = R.solve(s, { maxNodes: 400000 });
  ok(Array.isArray(sol), 'level ' + id + ' has a solution');
  if (!Array.isArray(sol)) continue;
  if (d.budget != null) {
    ok(sol.length <= d.budget, 'level ' + id + ' solution ' + sol.length + ' within budget ' + d.budget);
    ok(R.canWinWithin(s, d.budget), 'level ' + id + ' canWinWithin(budget)');
    if (d.budget - sol.length < worst.slack) worst = { id, slack: d.budget - sol.length, sol: sol.length, budget: d.budget };
  }
  // replay the solution through the rules: every pour legal, ends won
  let st = s, legal = true;
  for (const [f, t] of sol) { const r = R.pour(st, f, t); if (!r) { legal = false; break; } st = r.state; }
  ok(legal && R.isWon(st), 'level ' + id + ' solution replays to a win');
}
console.log('levels: ' + JL.levels.count + ' checked; tightest budget: level ' + worst.id + ' needs ' + worst.sol + ' of ' + worst.budget);
// daily puzzles: every day the file covers
let days = 0, dfail = 0; const t0 = new Date(2026, 0, 1);
for (let i = 0; i < 3000; i++) {
  const k = JL.util.dateKey(new Date(t0.getTime() + i * 864e5 + 12 * 36e5));
  const d = JL.daily.get(k); if (!d) continue; days++;
  const sol = R.solve(R.create(d), { maxNodes: 400000 });
  if (!Array.isArray(sol)) { dfail++; console.log('  FAIL: daily ' + k + ' has no solution'); }
}
fail += dfail;
console.log('daily puzzles: ' + days + ' checked');
// level 25 regression (Joshua, Dec 26): after these pours the shelf can't be finished; the solver must say so.
{
  let s = R.create(JL.levels.get(25));
  const line = [[1, 4], [2, 4], [2, 1], [2, 4]];
  line.forEach(([f, t], i) => { s = R.pour(s, f, t).state; ok(R.canWinWithin(s, 60) === (i < 3), 'level 25 line pour ' + (i + 1) + ' finishable=' + (i < 3)); });
  ok(R.legalMoves(s).length === 1, 'level 25 stuck shelf has exactly one pour left');
  const after = R.pour(s, 0, 2).state;
  ok(R.isJammed(after), 'that last pour leaves no pours (the "lock-up")');
  ok(R.canWinWithin(R.addSpareJar(s), 60), 'a Spare Jar rescues the stuck shelf');
}
console.log(fail ? fail + ' FAILED' : 'all passed');
process.exit(fail ? 1 : 0);
