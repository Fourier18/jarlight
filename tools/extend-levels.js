#!/usr/bin/env node
/* Jarlight content extension (v0.6.0). Keeps levels 1-60 exactly as dealt and adds levels 61..TO with the
   generator's own dealing, solver check and bot-set move budget (tools/gen-levels.js), and extends Tonight's
   Sky to --days days (the first 400 days come out identical, since each day's seed depends only on its date).
   Usage (repo root): node tools/extend-levels.js [--to 300] [--days 2600]
   Progress is saved to tools/extend-progress.json after every level, so a stopped run picks up where it was.
   Writes levels.js and daily.js. Budgets are then tuned by node tools/tune-budgets.js. */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
function arg(n, d) { const i = process.argv.indexOf(n); return i >= 0 ? +process.argv[i + 1] : d; }
const TO = arg('--to', 300), DAYS = arg('--days', 2600);
const G = require('./gen-levels.js');
require(path.join(root, 'levels.js')); require(path.join(root, 'daily.js'));
const JL = globalThis.JL;
const prog = path.join(__dirname, 'extend-progress.json');
const saved = fs.existsSync(prog) ? JSON.parse(fs.readFileSync(prog, 'utf8')) : { levels: {} };
const defs = [];
for (let n = 1; n <= 60; n++) defs.push(JL.levels.pack[n - 1]);
const t0 = Date.now();
for (let n = 61; n <= TO; n++) {
  if (!saved.levels[n]) {
    const r = G.generateLevel(n, s => console.log(`L${s.id} ${s.band} C${s.colours} zz${s.sleeping} lid${s.lids} par ${s.par} budget ${s.budget} pass ${(s.passRate * 100).toFixed(0)}% deals ${s.attempts} (${((Date.now() - t0) / 1000).toFixed(0)} s)`));
    saved.levels[n] = r.def;
    fs.writeFileSync(prog, JSON.stringify(saved));
  }
  defs.push(saved.levels[n]);
}
const days = [];
for (let i = 0; i < DAYS; i++) days.push(G.generateDaily(i));
// the days already shipped must not change
let same = 0;
for (let i = 0; i < JL.daily.count; i++) {
  const d = JL.daily.get(days[i].key), x = days[i];
  if (d && JSON.stringify(d.jars.filter(j => j.length)) === JSON.stringify(x.jars.filter(j => j.length)) && d.par === x.par) same++;
}
if (same !== JL.daily.count) throw new Error('daily puzzles changed: only ' + same + ' of ' + JL.daily.count + ' match');
G.writeLevels(defs); G.writeDaily(days);
console.log(`wrote ${defs.length} levels and ${days.length} daily puzzles (the first ${same} unchanged) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
