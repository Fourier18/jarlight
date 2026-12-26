/* Jarlight moon: tonight's real lunar phase, computed on the device from the date.
   Written by build agent A. Pure: no DOM, runs under Node.

   Method: low-precision ecliptic longitudes of the Sun and Moon (the main periodic terms
   from Meeus, "Astronomical Algorithms", ch. 47 and the Astronomical Almanac's low-precision
   formulae). The Moon-Sun elongation gives the phase angle; age = elongation / 360 x synodic month.
   This is accurate to well under an hour for the phase events, much better than the
   mean-month method (which can be off by more than 12 hours). */
(function (JL) {
  'use strict';

  const SYNODIC = 29.530588853;              // mean synodic month, days
  const J2000 = Date.UTC(2000, 0, 1, 12, 0, 0); // epoch J2000.0 (TT ~ UT here; the 1-minute difference doesn't matter)
  const DAY = 86400000;
  const RAD = Math.PI / 180;
  const NAMES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  const EMOJI = ['\u{1F311}', '\u{1F312}', '\u{1F313}', '\u{1F314}', '\u{1F315}', '\u{1F316}', '\u{1F317}', '\u{1F318}'];

  function norm360(x) { x %= 360; return x < 0 ? x + 360 : x; }

  // Moon-Sun elongation in degrees (0 = new, 180 = full), for a time in ms.
  function elongation(ms) {
    const d = (ms - J2000) / DAY;                // days from J2000
    // Sun
    const g = norm360(357.52911 + 0.98560028 * d);      // Sun mean anomaly
    const q = norm360(280.46646 + 0.98564736 * d);      // Sun mean longitude
    const lSun = q + 1.914602 * Math.sin(g * RAD) + 0.019993 * Math.sin(2 * g * RAD);
    // Moon (mean elements)
    const L = norm360(218.3164477 + 13.17639648 * d);   // mean longitude
    const M = norm360(134.9633964 + 13.06499295 * d);   // mean anomaly
    const D = norm360(297.8501921 + 12.19074912 * d);   // mean elongation
    const F = norm360(93.2720950 + 13.22935024 * d);    // argument of latitude
    const lMoon = L
      + 6.288774 * Math.sin(M * RAD)
      + 1.274027 * Math.sin((2 * D - M) * RAD)          // evection
      + 0.658314 * Math.sin(2 * D * RAD)                // variation
      + 0.213618 * Math.sin(2 * M * RAD)
      - 0.185116 * Math.sin(g * RAD)                    // annual equation
      - 0.114332 * Math.sin(2 * F * RAD)
      + 0.058793 * Math.sin((2 * D - 2 * M) * RAD)
      + 0.057066 * Math.sin((2 * D - g - M) * RAD)
      + 0.053322 * Math.sin((2 * D + M) * RAD)
      + 0.045758 * Math.sin((2 * D - g) * RAD)
      - 0.040923 * Math.sin((g - M) * RAD)
      - 0.034720 * Math.sin(D * RAD)
      - 0.030383 * Math.sin((g + M) * RAD);
    return norm360(lMoon - lSun);
  }

  function phase(date) {
    const ms = (date instanceof Date ? date : new Date(date == null ? Date.now() : date)).getTime();
    const e = elongation(ms);
    const fraction = e / 360;
    const age = fraction * SYNODIC;
    const illumination = (1 - Math.cos(e * RAD)) / 2;
    // 8 named phases; the four principal ones span about +/-1.85 days around their instant
    const idx = Math.floor(fraction * 8 + 0.5) % 8;
    return { age: age, fraction: fraction, illumination: illumination, waxing: e < 180, name: NAMES[idx], emoji: EMOJI[idx] };
  }

  // Within about one day of the event (the elongation changes ~12.2 degrees a day).
  function isFull(date) { const p = phase(date); return Math.abs(p.fraction - 0.5) * SYNODIC <= 1; }
  function isNew(date) { const p = phase(date); const a = p.age; return a <= 1 || SYNODIC - a <= 1; }

  JL.moon = { SYNODIC, phase, isFull, isNew, NAMES, EMOJI, _elongation: elongation };
})(globalThis.JL = globalThis.JL || {});
