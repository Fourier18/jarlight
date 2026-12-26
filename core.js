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

  // ---- Themes: tokens copied from Joshua's tu-torus repo (frontend/src/theme.css, theme-dark.css, themes.css).
  // Desert Sunset's brown text/dim/border tones were replaced with charcoal and warm greys so the app never reads brown.
  // sky = canvas sky gradient (night for dark themes, dusk for light ones).
  JL.THEMES = [
    { id: 'light', name: 'Light', dark: false,
      tokens: { '--bg': '#ffffff', '--panel-bg': '#f7f7f8', '--border': '#e2e2e5', '--control-border': '#8c8c93', '--text': '#1c1c1f', '--text-dim': '#6b6b73', '--accent': '#2563eb', '--on-accent': '#ffffff', '--error': '#b3261e' },
      sky: { top: '#2b3f6e', mid: '#5f7fb3', horizon: '#9fd3d6' } },
    { id: 'dark', name: 'Dark', dark: true,
      tokens: { '--bg': '#1a1a1e', '--panel-bg': '#212126', '--border': '#33333a', '--control-border': '#6d6d75', '--text': '#e8e8ea', '--text-dim': '#97979f', '--accent': '#5b8dee', '--on-accent': '#0f1a2e', '--error': '#ff6b64' },
      sky: { top: '#070b18', mid: '#111a33', horizon: '#1f3a52' } },
    { id: 'forest', name: 'Forest Green', dark: true,
      tokens: { '--bg': '#13201a', '--panel-bg': '#182a21', '--border': '#2a4033', '--control-border': '#5d7867', '--text': '#dfeee4', '--text-dim': '#8fb09b', '--accent': '#4caf7a', '--on-accent': '#0e1a13', '--error': '#ff7a6e' },
      sky: { top: '#06131a', mid: '#0c2630', horizon: '#1d5a5e' } },
    { id: 'azure-night', name: 'Azure Night', dark: true,
      tokens: { '--bg': '#0d1b2e', '--panel-bg': '#12233a', '--border': '#1f3656', '--control-border': '#576f8e', '--text': '#e3ecf7', '--text-dim': '#8aa3c2', '--accent': '#3d9bff', '--on-accent': '#06121f', '--error': '#ff6b6b' },
      sky: { top: '#050c1c', mid: '#0d1f3d', horizon: '#1d4f78' } },
    { id: 'desert-sunset', name: 'Desert Sunset', dark: false,
      tokens: { '--bg': '#fdf6ec', '--panel-bg': '#f6e7d3', '--border': '#e3d3c0', '--control-border': '#8a8580', '--text': '#2b2a2e', '--text-dim': '#5e5a5c', '--accent': '#ab4a1d', '--on-accent': '#ffffff', '--error': '#b3261e' },
      sky: { top: '#2a2a5c', mid: '#7a4d8c', horizon: '#f0a06a' } },
    { id: 'arctic-dawn', name: 'Arctic Dawn', dark: false,
      tokens: { '--bg': '#f5f9fc', '--panel-bg': '#e9f1f7', '--border': '#d3e1ec', '--control-border': '#778999', '--text': '#1b2a36', '--text-dim': '#4f6475', '--accent': '#16768b', '--on-accent': '#ffffff', '--error': '#b3261e' },
      sky: { top: '#1d3557', mid: '#457b9d', horizon: '#a8dadc' } },
    { id: 'plum-midnight', name: 'Plum Midnight', dark: true,
      tokens: { '--bg': '#1c1524', '--panel-bg': '#231a2e', '--border': '#3a2c4a', '--control-border': '#746385', '--text': '#eee6f5', '--text-dim': '#a592b8', '--accent': '#b77ce8', '--on-accent': '#1c1524', '--error': '#ff7a8a' },
      sky: { top: '#0d0814', mid: '#21143a', horizon: '#4a2f6b' } }
  ];
  JL.themeById = function (id) { return JL.THEMES.find(t => t.id === id) || JL.THEMES[2]; };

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
  JL.VERSION = '0.2.0';
})(globalThis.JL = globalThis.JL || {});
