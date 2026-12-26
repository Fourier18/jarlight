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

  // ---- Colour scheme (build 3): Joshua asked for no theme picker; Jarlight has one scheme of its own,
  // a bright jewel-toned night: sapphire and violet sky, turquoise glass, bright gold trim, magenta sparkle.
  // Kept as a one-entry list so older code that looks themes up still works. Never brown: gold stays bright yellow-gold.
  // Paid cosmetic themes may come back later as an add-on (see the design plan).
  JL.THEMES = [
    { id: 'jarlight', name: 'Jarlight', dark: true,
      tokens: {
        '--bg': '#0b1033', '--panel-bg': '#1a2470', '--border': '#3fd8d0', '--control-border': '#5ee6dc',
        '--text': '#fdfbff', '--text-dim': '#c3ccff', '--accent': '#19d3c5', '--on-accent': '#06112e', '--error': '#ff4d6d',
        '--gold': '#ffd54a', '--gold-hi': '#fff3a8', '--magenta': '#ff4fd8', '--violet': '#8b5cff', '--teal-hi': '#7ff7ee'
      },
      sky: { top: '#070a2a', mid: '#1c1666', horizon: '#0f6f8a' } }
  ];
  JL.themeById = function () { return JL.THEMES[0]; };
  JL.VERSION = '0.3.0';

  // ---- Firefly colours: Okabe-Ito colour-blind-safe set, each with its own glyph ----
  JL.COLORS = [
    { id: 0, name: 'Amber', hex: '#E69F00', glyph: 'circle' },
    { id: 1, name: 'Sky', hex: '#56B4E9', glyph: 'drop' },
    { id: 2, name: 'Meadow', hex: '#009E73', glyph: 'leaf' },
    { id: 3, name: 'Lemon', hex: '#F0E442', glyph: 'star' },
    { id: 4, name: 'Ember', hex: '#D55E00', glyph: 'triangle' },
    { id: 5, name: 'Orchid', hex: '#CC79A7', glyph: 'heart' },
    { id: 6, name: 'Pearl', hex: '#F2F2F2', glyph: 'crescent' }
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
