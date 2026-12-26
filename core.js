/* Jarlight core: event bus, themes, firefly colours, small helpers. Written by the overseer. */
(function (JL) {
  'use strict';

  // ---- Event bus ----
  const handlers = {};
  JL.bus = {
    on(evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); },
    off(evt, fn) { const h = handlers[evt]; if (h) { const i = h.indexOf(fn); if (i >= 0) h.splice(i, 1); } },
    emit(evt, data) {
      const h = handlers[evt]; if (!h) return;
      for (const fn of h.slice()) { try { fn(data); } catch (e) { if (typeof console !== 'undefined') console.error('[bus:' + evt + ']', e); } }
    }
  };

  // ---- Colour scheme (build 4, art direction): one scheme of Jarlight's own, no theme picker.
  // Palette rationale (from how Royal Match, Candy Crush and Monopoly GO get vivid colour without clashing):
  // 1. A deep, near-black navy base (ink #03061a, night #050a1e, panels #0b1640) carries everything, so light reads as light.
  // 2. ONE cool hue family for structure: electric cyan (#1ee8ff, hi #9ff8ff) for glass, outlines, rims and glow,
  //    with deep royal blue (#1a4ee6 -> #0a237a) as the face of every ordinary button. No pastel fills anywhere.
  // 3. ONE warm accent: rich gold (#ffc21a, hi #ffe066) to orange (#ff9d00/#ff7a00) for primary actions, trims and wins.
  //    Blue and gold are complementary, so the pair glows without clashing; gold stays yellow-gold, never brown or bronze.
  // 4. Hot red (#ff2e55) only for danger and the last moves; magenta (#ff2fd0) only as a rare spark.
  // 5. Strong value contrast: white or navy text on deep faces and gold (WCAG AA 4.5:1+), neon text on dark glass plates.
  // 6. The fireflies are the most saturated things on screen (below), against dark glass, so the puzzle always pops.
  // Paid cosmetic themes may come back later as an add-on (see the design plan). Kept as a one-entry list for old code.
  JL.THEMES = [
    { id: 'jarlight', name: 'Jarlight', dark: true,
      tokens: {
        '--bg': '#050a1e', '--panel-bg': '#0b1640', '--border': '#1ee8ff', '--control-border': '#5ff0ff',
        '--text': '#ffffff', '--text-dim': '#b6c8f0', '--accent': '#1ee8ff', '--on-accent': '#03061a', '--error': '#ff2e55',
        '--gold': '#ffc21a', '--gold-hi': '#ffe066', '--magenta': '#ff2fd0', '--violet': '#2f66ff', '--teal-hi': '#9ff8ff'
      },
      sky: { top: '#020615', mid: '#0a1d5e', horizon: '#0d48a0' } }
  ];
  JL.themeById = function () { return JL.THEMES[0]; };
  JL.VERSION = '0.4.0';

  // ---- Firefly colours (build 4): fully saturated versions of the Okabe-Ito colour-blind-safe set, same hue
  // families and glyphs. Found by search (tools/b4-cvd.js): under normal vision and simulated deuteranopia,
  // protanopia and tritanopia (Machado 2009, CIEDE2000) the closest pair is at least 1.5 dE00 further apart than
  // the closest pair of the original Okabe-Ito set (#E69F00 #56B4E9 #009E73 #F0E442 #D55E00 #CC79A7 #F2F2F2).
  JL.COLORS = [
    { id: 0, name: 'Amber', hex: '#FF9800', glyph: 'circle' },
    { id: 1, name: 'Sky', hex: '#00CEFF', glyph: 'drop' },
    { id: 2, name: 'Meadow', hex: '#00B280', glyph: 'leaf' },
    { id: 3, name: 'Lemon', hex: '#FFF500', glyph: 'star' },
    { id: 4, name: 'Ember', hex: '#EE4100', glyph: 'triangle' },
    { id: 5, name: 'Orchid', hex: '#FF00B8', glyph: 'heart' },
    { id: 6, name: 'Pearl', hex: '#FFFFFF', glyph: 'crescent' }
  ];

  // ---- Helpers ----
  JL.util = {
    // mulberry32 seeded RNG -> function returning [0,1)
    rng(seed) {
      let a = seed >>> 0;
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
    lerp(a, b, t) { return a + (b - a) * t; },
    // local date key 'YYYY-MM-DD'
    dateKey(d) {
      d = d || new Date();
      const m = d.getMonth() + 1, day = d.getDate();
      return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
    },
    now() { return Date.now(); }
  };
  JL.FONT = '"Fredoka", "Nunito", system-ui, sans-serif';
})(globalThis.JL = globalThis.JL || {});
