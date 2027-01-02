#!/usr/bin/env node
/* Jarlight move-budget tuning (v0.6.0), from the playtest findings of Jan 2, 2027.
   - Normal levels from 26 on: the budget becomes the number of pours that 80% of "casual" players
     (tools/playtest/player-model.js) need to win, so about one first try in five runs short and the +5 moves
     offer starts to matter. Never below ceil(par x 1.3) (the design floor), never above the old budget, and levels that
     players who don't plan already mostly lose (under 10% first-try wins) are left as they are.
   - Hard and tricky levels: two more moves, so they're steep instead of walls.
   Usage (repo root): node tools/tune-budgets.js [--players 300]   Writes levels.js and tools/playtest/out/tune.json.
   Run after tools/extend-levels.js or tools/gen-levels.js. */
'use strict';
const fs = require('fs'), path = require('path');
function arg(n, d) { const i = process.argv.indexOf(n); return i >= 0 ? +process.argv[i + 1] : d; }
const N = arg('--players', 300);
const M = require('./playtest/player-model.js');
const G = require('./gen-levels.js');
const { JL, R, PROFILES, attempt } = M;
const casual = PROFILES.find(p => p.id === 'casual'), fresh = PROFILES.find(p => p.id === 'new');
M.reseed(20270103);
const pack = JL.levels.pack.map(d => JSON.parse(JSON.stringify(d)));
// Tuning always starts from the generator's budgets, kept in tools/budgets-generated.json, so a second run
// gives the same result instead of adding two moves again. Delete that file after regenerating levels.
const baseFile = path.join(__dirname, 'budgets-generated.json');
if (!fs.existsSync(baseFile)) fs.writeFileSync(baseFile, JSON.stringify(Object.fromEntries(pack.map(d => [d.id, d.budget]))) + '\n');
const base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
for (const d of pack) if (base[d.id] !== undefined) d.budget = base[d.id];
const out = [];
for (const d of pack) {
  if (d.budget == null) continue;
  const row = { id: d.id, band: d.band, par: d.par, old: d.budget, budget: d.budget, why: 'kept' };
  if (d.band === 'hard' || d.band === 'tricky') { d.budget += 2; row.budget = d.budget; row.why = 'hard +2'; }
  else if (d.band === 'normal' && d.id >= 26) {
    let newWins = 0; for (let i = 0; i < 200; i++) if (attempt(d, fresh).won) newWins++;
    row.newWin = newWins / 200;
    if (row.newWin >= 0.10) {
      const mv = []; for (let i = 0; i < N; i++) { const r = attempt(d, casual, { free: true }); mv.push(r.won ? r.moves : Infinity); }
      mv.sort((a, b) => a - b);
      const q80 = mv[Math.ceil(0.8 * mv.length) - 1];
      const b = Math.min(d.budget, Math.max(Math.ceil(d.par * 1.3), isFinite(q80) ? q80 : d.budget));
      if (b < d.budget) { d.budget = b; row.budget = b; row.why = 'casual 80%'; }
      row.q80 = q80;
    } else row.why = 'kept: players who do not plan win under 10%';
  }
  // every budget must still be winnable
  if (!R.canWinWithin(R.create(d), d.budget)) throw new Error('level ' + d.id + ' not winnable in ' + d.budget);
  out.push(row);
  if (row.budget !== row.old) console.log(`L${d.id} ${d.band} par ${d.par}: ${row.old} -> ${row.budget} (${row.why})`);
}
G.writeLevels(pack);
const dir = path.join(__dirname, 'playtest', 'out'); fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'tune.json'), JSON.stringify(out, null, 1));
console.log(`tuned ${out.filter(r => r.budget !== r.old).length} of ${out.length} budgets`);
