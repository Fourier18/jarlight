/* Jarlight meta: save, economy, lanes, glow streak, daily results, lives (off by default). Agent C. */
(function (JL) {
  'use strict';

  const KEY = 'jarlight.save.v1';
  const VERSION = 1;

  // ---- Lanes, tasks and constellations (plan: Meta and progression) ----
  const TASKS = ['Light the first window', 'Light the second window', 'Hang a lantern',
    'Light the last windows', 'Switch off the glare lamp', 'Bring back the stars'];

  const LANES = [
    { name: 'Mill Lane', constellation: 'The Plough', costs: [1, 1, 1, 1, 1, 1],
      lore: 'Seven bright stars of the Great Bear; the two at the end of the bowl point to the Pole Star.' },
    { name: 'Chapel Row', constellation: 'Cassiopeia', costs: [1, 1, 2, 1, 2, 2],
      lore: 'A W of five bright stars that circles the Pole Star, across the sky from the Plough.' },
    { name: 'Brook Street', constellation: 'Orion', costs: [1, 2, 2, 2, 2, 2],
      lore: 'The Hunter: three stars in a row make his belt, with red Betelgeuse at one shoulder and blue-white Rigel at one foot.' },
    { name: 'Orchard End', constellation: 'Cygnus, the Swan', costs: [2, 2, 2, 2, 2, 3],
      lore: 'The Swan flies along the Milky Way; Deneb, the star in its tail, is one corner of the Summer Triangle.' },
    { name: 'Hilltop', constellation: 'Lyra', costs: [2, 2, 2, 3, 3, 3],
      lore: 'A small harp holding Vega, one of the brightest stars of the night and another corner of the Summer Triangle.' }
  ];

  // ---- Economy (plan: Economy; contract C. meta.js) ----
  const ECON = {
    startGlimmers: 50,
    winNormal: 3,          // tutorial, easy, normal
    winHard: 6,            // hard, tricky
    winDaily: 5,
    chest: { glimmers: 10, lantern: 1, spare: 1 },
    continuePrices: [45, 95, 145, 195],
    continueWithSpare: 105,
    spareJar: 60,
    lantern: 25,
    livesRefill: 25,
    glimmerDollar: 0.04,   // $ per Glimmer at the smallest pack ($1.99 for 50, shown as in the plan)
    streakFrom: 11,        // glow streak counts only from this level
    lives: { max: 5, regenMs: 30 * 60 * 1000 },
    swiftBonus: 2,         // build 2: finish within the Swift target time (levels 11+)
    timeContinue: 30       // build 2: seconds added by the Dawn continue (same price ladder as +5 moves)
  };

  // ---- Dawn timer (CONTRACT-v2 B). Levels 1-10, the daily and no-budget levels: no timer.
  // 11-24: Swift target only. 25+: Swift target and a Dawn limit. Hard and tricky: +15% on both.
  function timerFor(def) {
    if (!def || def.band === 'daily' || def.budget == null) return null;
    const n = numericId(def);
    if (!(n >= 11)) return null;
    const U = JL.util;
    const spm = U.lerp(6.0, 3.6, U.clamp((n - 11) / 49, 0, 1));
    let target = Math.round(def.budget * spm);
    // v0.6.0: the dawn limit is seconds per move of the budget, 6.0 s at level 25 down to 4.8 s from level 60
    // (was 1.6 to 1.25 times the Swift target, which the playtests showed never ended a try).
    let limit = n >= 25 ? Math.round(def.budget * U.lerp(6.0, 4.8, U.clamp((n - 25) / 35, 0, 1))) : null;
    if (isHardBand(def.band)) {
      target = Math.round(target * 1.15);
      if (limit != null) limit = Math.round(limit * 1.15);
    }
    if (limit != null) target = Math.min(target, Math.round(limit * 0.8)); // the Swift time stays inside the dawn limit
    return { kind: limit != null ? 'dawn' : 'swift', target, limit };
  }

  const PACKS = [
    { name: 'Pocketful', price: '$1.99', glimmers: 50, bonus: '' },
    { name: 'Jarful', price: '$4.99', glimmers: 138, bonus: '+10%' },
    { name: 'Basket', price: '$9.99', glimmers: 300, bonus: '+19%' },
    { name: 'Lantern box', price: '$19.99', glimmers: 650, bonus: '+29%' },
    { name: 'Night sky', price: '$49.99', glimmers: 1750, bonus: '+39%' },
    { name: 'Milky Way', price: '$99.99', glimmers: 3750, bonus: '+49%' }
  ];

  function defaults() {
    return {
      version: VERSION,
      level: 1,
      stars: 0,
      glimmers: ECON.startGlimmers,
      boosters: { spare: 0, lantern: 0 },
      lanes: [0, 0, 0, 0, 0],
      album: [],
      streak: 0,
      attempts: {},
      daily: { lastDate: null, streak: 0, results: {} },
      dailyRun: null,       // {date, state} an unfinished Tonight's Sky shelf, so the one play survives a reload
      lives: { on: false, count: ECON.lives.max, nextAt: null },
      firstRun: true,
      seenPieces: {},
      stats: { wins: 0, losses: 0, fails: [] }, // fails: last 50 {id, needed}, for the level-health table later
      events: { week: null, wins: 0, lanterns: 0 } // build 4: level wins in the current event week (Firefly Festival)
    };
  }

  function storage() {
    try { return globalThis.localStorage || null; } catch (e) { return null; }
  }

  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const nonNegInt = (v, d) => (typeof v === 'number' && isFinite(v) && v >= 0) ? Math.floor(v) : d;

  // Merge a parsed save into defaults, keeping only fields with sane types.
  function clean(raw) {
    const s = defaults();
    if (!isObj(raw)) return s;
    s.level = Math.max(1, nonNegInt(raw.level, 1));
    s.stars = nonNegInt(raw.stars, 0);
    s.glimmers = nonNegInt(raw.glimmers, ECON.startGlimmers);
    if (isObj(raw.boosters)) {
      s.boosters.spare = nonNegInt(raw.boosters.spare, 0);
      s.boosters.lantern = nonNegInt(raw.boosters.lantern, 0);
    }
    if (Array.isArray(raw.lanes)) {
      for (let i = 0; i < 5; i++) s.lanes[i] = Math.min(6, nonNegInt(raw.lanes[i], 0));
      // a lane can only progress once the lanes before it are complete
      for (let i = 1; i < 5; i++) if (s.lanes[i - 1] < 6) s.lanes[i] = 0;
    }
    s.album = [];
    for (let i = 0; i < 5; i++) if (s.lanes[i] >= 6) s.album.push(i);
    s.streak = nonNegInt(raw.streak, 0);
    if (isObj(raw.attempts)) for (const k in raw.attempts) { const n = nonNegInt(raw.attempts[k], 0); if (n) s.attempts[k] = n; }
    if (isObj(raw.daily)) {
      const d = raw.daily;
      s.daily.lastDate = typeof d.lastDate === 'string' ? d.lastDate : null;
      s.daily.streak = nonNegInt(d.streak, 0);
      if (isObj(d.results)) for (const k in d.results) {
        const r = d.results[k];
        if (isObj(r) && /^\d{4}-\d{2}-\d{2}$/.test(k)) s.daily.results[k] = { moves: nonNegInt(r.moves, 0), par: nonNegInt(r.par, 0), rating: Math.min(3, Math.max(1, nonNegInt(r.rating, 1))) };
      }
    }
    if (isObj(raw.dailyRun) && typeof raw.dailyRun.date === 'string' && isObj(raw.dailyRun.state) && Array.isArray(raw.dailyRun.state.jars)) s.dailyRun = raw.dailyRun;
    if (isObj(raw.lives)) {
      s.lives.on = raw.lives.on === true;
      s.lives.count = Math.min(ECON.lives.max, nonNegInt(raw.lives.count, ECON.lives.max));
      s.lives.nextAt = typeof raw.lives.nextAt === 'number' ? raw.lives.nextAt : null;
    }
    s.firstRun = raw.firstRun !== false;
    if (isObj(raw.seenPieces)) for (const k in raw.seenPieces) if (raw.seenPieces[k]) s.seenPieces[k] = true;
    if (isObj(raw.events)) {
      s.events.week = typeof raw.events.week === 'string' ? raw.events.week : null;
      s.events.wins = nonNegInt(raw.events.wins, 0);
      s.events.lanterns = nonNegInt(raw.events.lanterns, 0);
    }
    if (isObj(raw.stats)) {
      s.stats.wins = nonNegInt(raw.stats.wins, 0);
      s.stats.losses = nonNegInt(raw.stats.losses, 0);
      if (Array.isArray(raw.stats.fails)) s.stats.fails = raw.stats.fails.filter(isObj).slice(-50);
    }
    return s;
  }

  let s = defaults();
  let loaded = false;

  function ensure() { if (!loaded) load(); }

  function load() {
    let raw = null;
    const st = storage();
    if (st) {
      try { const txt = st.getItem(KEY); if (txt) raw = JSON.parse(txt); } catch (e) { raw = null; }
    }
    // future versions: migrate here; an unknown newer version is read field by field like v1
    s = clean(raw);
    loaded = true;
    return s;
  }

  function save() {
    ensure();
    const st = storage();
    if (!st) return false;
    try { st.setItem(KEY, JSON.stringify(s)); return true; } catch (e) { return false; }
  }

  function reset() {
    s = defaults();
    loaded = true;
    save();
    return s;
  }

  function isHardBand(band) { return band === 'hard' || band === 'tricky'; }
  function numericId(def) { return typeof def.id === 'number' ? def.id : parseInt(def.id, 10); }

  // Free level-only boosters the glow streak gives the next level (disclosed on screen).
  function streakBoosters(streak) {
    if (streak == null) { ensure(); streak = s.streak; }
    return { lantern: streak >= 3 ? 1 : 0, spare: streak >= 6 ? 1 : 0 };
  }

  // ---- Lives (built, off by default; when off nothing ever blocks play) ----
  function tickLives() {
    const L = s.lives;
    if (L.count >= ECON.lives.max) { L.nextAt = null; return; }
    const now = JL.util.now();
    if (L.nextAt == null) L.nextAt = now + ECON.lives.regenMs;
    while (L.count < ECON.lives.max && L.nextAt != null && now >= L.nextAt) {
      L.count++;
      L.nextAt = L.count < ECON.lives.max ? L.nextAt + ECON.lives.regenMs : null;
    }
  }
  function livesInfo() {
    ensure(); tickLives();
    return { on: s.lives.on, count: s.lives.count, max: ECON.lives.max, nextAt: s.lives.nextAt };
  }
  function canPlay() {
    ensure();
    if (!s.lives.on) return true;
    tickLives();
    return s.lives.count > 0;
  }
  function refillLives() {
    ensure();
    if (!spend(ECON.livesRefill)) return false;
    s.lives.count = ECON.lives.max; s.lives.nextAt = null; save();
    return true;
  }
  function setLivesOn(on) { ensure(); s.lives.on = !!on; save(); }

  // ---- Weekly events (build 4; events.js holds the calendar) ----
  // The event week now, with this week's Firefly Festival count. A new week starts the count again.
  function eventWeek(date) {
    ensure();
    const E = JL.events;
    if (!E || typeof E.weekOf !== 'function') return null;
    const wk = E.weekOf(date || (typeof E.now === 'function' ? E.now() : new Date()));
    if (s.events.week !== wk.start) { s.events.week = wk.start; s.events.wins = 0; s.events.lanterns = 0; }
    return wk;
  }
  function eventInfo(date) {
    const wk = eventWeek(date);
    if (!wk) return null;
    const every = (JL.events.RULES && JL.events.RULES.festivalEvery) || 3;
    return Object.assign({}, wk, { wins: s.events.wins, lanterns: s.events.lanterns, every,
      toNext: wk.id === 'festival' ? every - (s.events.wins % every) : null });
  }
  function dailyKeyOf(def) {
    const m = /(\d{4}-\d{2}-\d{2})$/.exec(String(def.id));
    return m ? m[1] : JL.util.dateKey(new Date());
  }

  // ---- Level results ----
  // opts: {firstTry, swift} for levels, {fullMoon} for the daily; opts.date (a Date) picks the event week
  // (default now). out.bonuses lists what the week's event or the night added: [{source, text}], once per win.
  function winLevel(def, opts) {
    ensure();
    opts = opts || {};
    const out = { stars: 0, glimmers: 0, streak: s.streak, freeBoosters: { lantern: 0, spare: 0 }, swift: false, swiftBonus: 0, bonuses: [], event: null, lantern: 0 };
    if (!def) return out;
    const E = JL.events, R = (E && E.RULES) || {};
    if (def.band === 'daily') {
      const ds = E && E.dailyStars ? E.dailyStars(dailyKeyOf(def), { fullMoon: !!opts.fullMoon }) : null;
      out.stars = ds ? ds.stars : (opts.fullMoon ? 2 : 1);
      if (ds) out.bonuses = ds.bonuses;
      out.glimmers = ECON.winDaily;
    } else {
      const wk = eventWeek(opts.date);
      out.event = wk ? { id: wk.id, name: wk.name } : null;
      out.stars = 1;
      out.glimmers = isHardBand(def.band) ? ECON.winHard : ECON.winNormal;
      if (opts.swift && timerFor(def)) {
        out.swift = true; out.swiftBonus = ECON.swiftBonus;
        if (wk && wk.id === 'swift') {
          out.swiftBonus = ECON.swiftBonus * (R.swiftMultiplier || 2);
          out.bonuses.push({ source: wk.name, text: '+' + (out.swiftBonus - ECON.swiftBonus) + ' Glimmers (Swift bonus doubled)' });
        }
        out.glimmers += out.swiftBonus;
      }
      if (wk && wk.id === 'glow' && opts.firstTry) {
        const g = R.glowGlimmers || 2;
        out.glimmers += g;
        out.bonuses.push({ source: wk.name, text: '+' + g + ' Glimmers for a win on the first try' });
      }
      if (wk && wk.id === 'festival') {
        s.events.wins++;
        const every = R.festivalEvery || 3;
        if (s.events.wins % every === 0) {
          s.boosters.lantern++; s.events.lanterns++; out.lantern = 1;
          out.bonuses.push({ source: wk.name, text: 'a free Lantern (win ' + s.events.wins + ' this week)' });
        }
      }
      const id = numericId(def);
      if (id >= ECON.streakFrom) {
        if (opts.firstTry) s.streak++; else s.streak = 0;
      }
      if (id >= s.level) s.level = id + 1;
      delete s.attempts[String(def.id)];
      s.firstRun = false;
      s.stats.wins++;
    }
    s.stars += out.stars;
    s.glimmers += out.glimmers;
    out.streak = s.streak;
    out.freeBoosters = streakBoosters(s.streak);
    save();
    return out;
  }

  // A loss: Try again or Home from the fail dialog, Restart after the first pour, or leaving mid-level.
  function loseLevel(def, info) {
    ensure();
    if (!def || def.band === 'daily') return;
    const k = String(def.id);
    s.attempts[k] = (s.attempts[k] || 0) + 1;
    s.streak = 0; // ends the glow streak, takes nothing earned
    s.stats.losses++;
    if (info && info.needed !== undefined) { s.stats.fails.push({ id: def.id, needed: info.needed }); if (s.stats.fails.length > 50) s.stats.fails.shift(); }
    if (s.lives.on) {
      tickLives();
      if (s.lives.count > 0) s.lives.count--;
      if (s.lives.count < ECON.lives.max && s.lives.nextAt == null) s.lives.nextAt = JL.util.now() + ECON.lives.regenMs;
    }
    save();
  }

  function attemptsFor(def) { ensure(); return def ? (s.attempts[String(def.id)] || 0) : 0; }

  // ---- Hamlet tasks ----
  function nextTask() {
    ensure();
    for (let lane = 0; lane < LANES.length; lane++) {
      const done = s.lanes[lane];
      if (done < 6) return { lane, task: done, cost: LANES[lane].costs[done], name: TASKS[done], laneName: LANES[lane].name };
    }
    return null;
  }

  function buyTask() {
    ensure();
    const t = nextTask();
    if (!t || s.stars < t.cost) return null;
    s.stars -= t.cost;
    s.lanes[t.lane]++;
    const res = Object.assign({}, t, { laneDone: false, chest: null });
    if (s.lanes[t.lane] >= 6) {
      res.laneDone = true;
      if (s.album.indexOf(t.lane) < 0) s.album.push(t.lane);
      const c = ECON.chest;
      s.glimmers += c.glimmers; s.boosters.lantern += c.lantern; s.boosters.spare += c.spare;
      res.chest = Object.assign({}, c);
      res.constellation = LANES[t.lane].constellation;
      res.lore = LANES[t.lane].lore;
    }
    save();
    return res;
  }

  // ---- Glimmers and boosters ----
  function continuePrice(nThisAttempt, withSpare) {
    if (withSpare) return ECON.continueWithSpare;
    const p = ECON.continuePrices;
    return p[Math.max(0, Math.min(p.length - 1, nThisAttempt | 0))];
  }
  function spend(n) {
    ensure();
    n = Math.max(0, Math.floor(n));
    if (s.glimmers < n) return false;
    s.glimmers -= n; save();
    return true;
  }
  function addGlimmers(n) { ensure(); s.glimmers += Math.max(0, Math.floor(n)); save(); }
  function addBooster(type, n) {
    ensure();
    if (!(type in s.boosters)) return false;
    s.boosters[type] += (n == null ? 1 : Math.max(0, Math.floor(n))); save();
    return true;
  }
  function useBooster(type) {
    ensure();
    if (!(type in s.boosters) || s.boosters[type] <= 0) return false;
    s.boosters[type]--; save();
    return true;
  }
  function boosterPrice(type) { return type === 'spare' ? ECON.spareJar : type === 'lantern' ? ECON.lantern : null; }
  // Buy one booster with Glimmers into the inventory (shop).
  function buyBooster(type) {
    const p = boosterPrice(type);
    if (p == null || !spend(p)) return false;
    return addBooster(type, 1);
  }
  function dollars(glimmers) { return '$' + (glimmers * ECON.glimmerDollar).toFixed(2); }

  // ---- Tonight's Sky ----
  function parseKey(k) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k));
    return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : null;
  }
  function prevKey(k) {
    const d = parseKey(k); if (!d) return null;
    d.setDate(d.getDate() - 1);
    return JL.util.dateKey(d);
  }
  function dailyRating(moves, par) {
    if (moves <= par + 2) return 3;
    if (moves <= Math.ceil(par * 1.5)) return 2;
    return 1;
  }
  function dailyResult(dateKey, r) {
    ensure();
    const moves = nonNegInt(r && r.moves, 0), par = nonNegInt(r && r.par, 0);
    const existing = s.daily.results[dateKey];
    if (existing) return { rating: existing.rating, streak: s.daily.streak, moves: existing.moves, par: existing.par, already: true };
    const rating = dailyRating(moves, par);
    s.daily.results[dateKey] = { moves, par, rating };
    const last = s.daily.lastDate;
    if (last && last === prevKey(dateKey)) s.daily.streak++;
    else if (last !== dateKey) s.daily.streak = 1;
    s.daily.lastDate = dateKey;
    if (s.dailyRun && s.dailyRun.date === dateKey) s.dailyRun = null;
    // keep the save small: drop results older than ~400 days
    const keys = Object.keys(s.daily.results).sort();
    while (keys.length > 400) delete s.daily.results[keys.shift()];
    save();
    return { rating, streak: s.daily.streak, moves, par, already: false };
  }
  function dailyPlayed(dateKey) { ensure(); const r = s.daily.results[dateKey]; return r ? Object.assign({}, r) : null; }
  // The streak as shown today: it lapses if neither today nor yesterday was played.
  function dailyStreak(todayKey) {
    ensure();
    const last = s.daily.lastDate;
    if (!last) return 0;
    if (last === todayKey || last === prevKey(todayKey)) return s.daily.streak;
    return 0;
  }
  function saveDailyRun(dateKey, state) { ensure(); s.dailyRun = state ? { date: dateKey, state } : null; save(); }
  function dailyRun(dateKey) { ensure(); return s.dailyRun && s.dailyRun.date === dateKey ? s.dailyRun.state : null; }

  function markSeen(piece) { ensure(); if (!s.seenPieces[piece]) { s.seenPieces[piece] = true; save(); } }
  function setFirstRun(v) { ensure(); s.firstRun = !!v; save(); }

  JL.meta = {
    KEY, VERSION, LANES, TASKS, ECON, PACKS,
    load, save, reset,
    get() { ensure(); return s; },
    winLevel, loseLevel, attemptsFor, streakBoosters, timerFor, eventInfo,
    nextTask, buyTask,
    continuePrice, spend, addGlimmers, addBooster, useBooster, boosterPrice, buyBooster, dollars,
    dailyRating, dailyResult, dailyPlayed, dailyStreak, saveDailyRun, dailyRun, prevKey,
    livesInfo, canPlay, refillLives, setLivesOn,
    markSeen, setFirstRun
  };
})(globalThis.JL = globalThis.JL || {});
