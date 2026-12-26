/* Jarlight events (build 4): a rotating weekly event, moon nights and holiday nights.
   Everything is worked out on the device from the date: no server, no network, no clock but the device's.
   Pure: no window, document or localStorage (runs under Node). meta.js applies the rewards; ui.js shows them.

   Weekly events run Monday 00:00 to Sunday 23:59 in the player's local time and rotate in a fixed order of four,
   counted from Monday 21 Dec 2026. Each is small and economy-safe (one at a time, a few Glimmers or one booster):
     Firefly Festival  every 3rd level win in the week gives a free Lantern
     Glow Week         +2 Glimmers for a level won on the first try
     Swift Week        the Swift bonus is doubled (+4 Glimmers instead of +2; levels 11 and up)
     Starfall Week     Tonight's Sky pays 1 extra star
   Moon nights come from JL.moon at 9 pm local time on that date: a full moon night pays 2 stars for Tonight's Sky;
   a new moon night is the darkest sky with the most stars (no extra reward, as in the design plan).
   Holiday nights pay 2 stars for Tonight's Sky, like a full moon (they don't stack with it; Starfall's +1 does).
   Equinoxes and solstices are computed (Meeus, Astronomical Algorithms ch. 27, about a minute's accuracy for
   2000-3000) and placed on the local date of the instant. */
(function (JL) {
  'use strict';

  const DAY = 86400000;
  const RAD = Math.PI / 180;
  const EPOCH = Date.UTC(2026, 11, 21) / DAY;   // Monday 21 Dec 2026 = week 0 (day number of local dates)

  // Rotation order (week 0 is the Firefly Festival, Christmas week 2026).
  const WEEKLY = [
    { id: 'festival', name: 'Firefly Festival', icon: '\u{1F3EE}', short: 'every 3rd win: free Lantern',
      gives: 'Every 3rd level you win this week gives a free Lantern.' },
    { id: 'glow', name: 'Glow Week', icon: '\u2726', short: '+2 Glimmers on first-try wins',
      gives: '+2 Glimmers for every level you win on the first try.' },
    { id: 'swift', name: 'Swift Week', icon: '\u23F1\uFE0F', short: 'Swift bonus doubled',
      gives: 'The Swift bonus is doubled: +4 Glimmers instead of +2 (levels 11 and up).' },
    { id: 'starfall', name: 'Starfall Week', icon: '\u2605', short: 'Tonight\u2019s Sky +1 star',
      gives: 'Tonight\u2019s Sky pays 1 extra star.' }
  ];
  const RULES = { festivalEvery: 3, glowGlimmers: 2, swiftMultiplier: 2, starfallStars: 1, specialNightStars: 2 };

  const FIXED = [
    [1, 1, 'new-year', 'New Year\u2019s Day'],
    [2, 14, 'valentine', 'Valentine\u2019s Day'],
    [3, 17, 'st-patrick', 'St Patrick\u2019s Day'],
    [10, 31, 'halloween', 'Halloween'],
    [12, 24, 'christmas-eve', 'Christmas Eve'],
    [12, 25, 'christmas', 'Christmas Day'],
    [12, 31, 'new-years-eve', 'New Year\u2019s Eve']
  ];
  const GIVES = {
    full: 'Tonight\u2019s Sky pays 2 stars.',
    new: 'The darkest sky, with the most stars to see.',
    holiday: 'Tonight\u2019s Sky pays 2 stars.'
  };

  // ---- Dates as local day numbers (immune to daylight-saving shifts) ----
  function ymd(d) {
    if (typeof d === 'string') {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
      if (m) return [+m[1], +m[2], +m[3]];
      d = new Date(d);
    }
    if (!(d instanceof Date)) d = new Date(d == null ? Date.now() : d);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  }
  function dayNum(d) { const a = ymd(d); return Math.round(Date.UTC(a[0], a[1] - 1, a[2]) / DAY); }
  function keyOf(n) {
    const d = new Date(n * DAY);
    const m = d.getUTCMonth() + 1, day = d.getUTCDate();
    return d.getUTCFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function weekdayOf(n) { return (new Date(n * DAY).getUTCDay() + 6) % 7; } // 0 = Monday
  function mod(a, b) { return ((a % b) + b) % b; }

  // ---- Weekly events ----
  function weekAt(mondayNum, todayNum) {
    const index = Math.round((mondayNum - EPOCH) / 7);
    const ev = WEEKLY[mod(index, WEEKLY.length)];
    const out = Object.assign({}, ev, { index, start: keyOf(mondayNum), end: keyOf(mondayNum + 6) });
    if (todayNum != null) out.daysLeft = Math.max(0, mondayNum + 6 - todayNum); // 0 = ends tonight
    return out;
  }
  function weekOf(date) {
    const n = dayNum(date);
    return weekAt(n - weekdayOf(n), n);
  }
  // This week and the next count-1 weeks.
  function weeks(date, count) {
    const n = dayNum(date), mon = n - weekdayOf(n), out = [];
    for (let i = 0; i < (count || 4); i++) out.push(weekAt(mon + 7 * i, i ? null : n));
    return out;
  }

  // ---- Equinoxes and solstices (Meeus ch. 27) ----
  const MEAN = [
    [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057],
    [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.00030],
    [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078],
    [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032]
  ];
  const TERMS = [
    [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112],
    [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906],
    [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
    [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328],
    [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848],
    [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074]
  ];
  const SEASONS = [['march-equinox', 'March equinox'], ['june-solstice', 'June solstice'],
    ['september-equinox', 'September equinox'], ['december-solstice', 'December solstice']];
  // UTC milliseconds of the event (k: 0 March, 1 June, 2 September, 3 December).
  function seasonMs(year, k) {
    const Y = (year - 2000) / 1000, c = MEAN[k];
    const jde0 = c[0] + c[1] * Y + c[2] * Y * Y + c[3] * Y * Y * Y + c[4] * Y * Y * Y * Y;
    const T = (jde0 - 2451545.0) / 36525;
    const W = (35999.373 * T - 2.47) * RAD;
    const dl = 1 + 0.0334 * Math.cos(W) + 0.0007 * Math.cos(2 * W);
    let S = 0;
    for (const t of TERMS) S += t[0] * Math.cos((t[1] + t[2] * T) * RAD);
    const jde = jde0 + 0.00001 * S / dl;
    return (jde - 2440587.5) * DAY - 69000; // TT -> UT (delta T is about 69 s in the 2020s)
  }

  // All holiday nights of a year, sorted: {key, id, name, kind:'holiday'}.
  const yearCache = {};
  function holidays(year) {
    if (yearCache[year]) return yearCache[year];
    const out = FIXED.map(f => ({ key: keyOf(Math.round(Date.UTC(year, f[0] - 1, f[1]) / DAY)), id: f[2], name: f[3], kind: 'holiday' }));
    for (let k = 0; k < 4; k++) {
      const ms = seasonMs(year, k);
      out.push({ key: keyOf(dayNum(new Date(ms))), id: SEASONS[k][0], name: SEASONS[k][1], kind: 'holiday', at: ms });
    }
    out.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    return (yearCache[year] = out);
  }
  function holidayOn(date) {
    const key = keyOf(dayNum(date));
    for (const h of holidays(+key.slice(0, 4))) if (h.key === key) return h;
    return null;
  }

  // ---- Moon nights: the moon at 9 pm local time on that date ----
  function moonNight(date) {
    if (!JL.moon || typeof JL.moon.isFull !== 'function') return null;
    const a = ymd(date), t = new Date(a[0], a[1] - 1, a[2], 21, 0, 0);
    if (JL.moon.isFull(t)) return 'full';
    if (JL.moon.isNew(t)) return 'new';
    return null;
  }

  // Moon and holiday nights from today for `days` days (today included), consecutive moon nights merged:
  // [{start, end, kind:'full'|'new'|'holiday', name, gives}] sorted by start.
  function nights(date, days) {
    days = days || 30;
    const n0 = dayNum(date), out = [];
    let run = null;
    for (let i = 0; i < days; i++) {
      const n = n0 + i, key = keyOf(n);
      const m = moonNight(key);
      if (run && (m !== run.kind || n !== run.last + 1)) { out.push(run); run = null; }
      if (m) {
        if (run) { run.end = key; run.last = n; }
        else run = { start: key, end: key, last: n, kind: m, name: m === 'full' ? 'Full moon night' : 'New moon night', gives: GIVES[m] };
      }
      const h = holidayOn(key);
      if (h) out.push({ start: key, end: key, last: n, kind: 'holiday', id: h.id, name: h.name, gives: GIVES.holiday });
    }
    if (run) out.push(run);
    out.sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : (a.kind === 'holiday' ? 1 : -1));
    for (const r of out) delete r.last;
    return out;
  }

  // What tonight is, for one date: {holiday, moon, special} (special = pays 2 stars).
  function night(date) {
    const h = holidayOn(date), m = moonNight(date);
    return { holiday: h, moon: m, special: !!h || m === 'full' };
  }

  // Stars for Tonight's Sky on that date. opts.fullMoon lets the caller add the moon as seen at play time.
  // -> {stars, bonuses:[{source, text}]}
  function dailyStars(date, opts) {
    opts = opts || {};
    const nt = night(date), wk = weekOf(date), bonuses = [];
    let stars = 1;
    if (nt.holiday || nt.moon === 'full' || opts.fullMoon) {
      stars = RULES.specialNightStars;
      bonuses.push({ source: nt.holiday ? nt.holiday.name : 'Full moon night', text: RULES.specialNightStars + ' stars' });
    }
    if (wk.id === 'starfall') { stars += RULES.starfallStars; bonuses.push({ source: wk.name, text: '+' + RULES.starfallStars + ' star' }); }
    return { stars, bonuses };
  }

  // now(): the clock the weekly event follows (a function so tests can pin a week).
  JL.events = { WEEKLY, RULES, GIVES, weekOf, weeks, holidays, holidayOn, moonNight, nights, night, dailyStars,
    seasonMs, dayNum, keyOf, now: function () { return new Date(); } };
})(globalThis.JL = globalThis.JL || {});
