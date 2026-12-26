/* Jarlight share: Tonight's Sky result card text + share sheet / copy fallback (agent D), and (build 4)
   the picture card drawn on an offscreen canvas with Share image / download. */
(function (JL) {
  'use strict';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const JAR = '\u{1FAD9}';      // 🫙
  const EMPTY = '\u25AB\uFE0F'; // ▫️
  const DOT = ' \u00B7 ';       // ' · '
  const FINAL_LINE = 'Tonight\u2019s Sky: one calm puzzle a night';

  // 'YYYY-MM-DD' -> '26 Dec' (no leading zero). Falls back to the raw key if it doesn't parse.
  function dateLabel(dateKey) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (!m) return String(dateKey || '');
    const mon = parseInt(m[2], 10), day = parseInt(m[3], 10);
    if (mon < 1 || mon > 12 || day < 1 || day > 31) return String(dateKey);
    return day + ' ' + MONTHS[mon - 1];
  }

  function phaseEmoji(phase, dateKey) {
    if (typeof phase === 'string') return phase;
    if (phase && typeof phase.emoji === 'string') return phase.emoji;
    // No phase given: work it out for the evening of that date if the moon module is loaded.
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (m && JL.moon && typeof JL.moon.phase === 'function') {
      try {
        const p = JL.moon.phase(new Date(+m[1], +m[2] - 1, +m[3], 21, 0, 0));
        if (p && p.emoji) return p.emoji;
      } catch (e) { /* ignore */ }
    }
    return '';
  }

  function jars(rating) {
    let r = Math.round(Number(rating) || 0);
    r = r < 0 ? 0 : r > 3 ? 3 : r;
    return JAR.repeat(r) + EMPTY.repeat(3 - r);
  }

  // First line only: 'Jarlight · 26 Dec 🌖 · 🫙🫙🫙 · 18 moves (par 15)'
  function dailyLine(o) {
    o = o || {};
    const emoji = phaseEmoji(o.phase, o.dateKey);
    const date = dateLabel(o.dateKey) + (emoji ? ' ' + emoji : '');
    const n = Math.max(0, Math.round(Number(o.moves) || 0));
    let movesTxt = n + (n === 1 ? ' move' : ' moves');
    if (o.par != null && isFinite(o.par)) movesTxt += ' (par ' + Math.round(o.par) + ')';
    return 'Jarlight' + DOT + date + DOT + jars(o.rating) + DOT + movesTxt;
  }

  // Card text: the result line plus a final line with no URL (the URL is added later).
  function dailyText(o) {
    return dailyLine(o) + '\n' + FINAL_LINE;
  }

  function copyFallback(text) {
    const doc = globalThis.document;
    if (!doc || !doc.body || typeof doc.execCommand !== 'function') return false;
    const prevFocus = doc.activeElement;
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.style.cssText = 'position:fixed;top:0;left:-9999px;width:1px;height:1px;opacity:0;font-size:16px;';
    doc.body.appendChild(ta);
    let ok = false;
    try {
      ta.focus();
      ta.select();
      try { ta.setSelectionRange(0, text.length); } catch (e) { /* iOS needs this; others may not */ }
      ok = !!doc.execCommand('copy');
    } catch (e) { ok = false; }
    doc.body.removeChild(ta);
    try { if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus(); } catch (e) { /* ignore */ }
    return ok;
  }

  // Share sheet first; then the async clipboard; then a hidden textarea + execCommand('copy').
  async function share(text) {
    text = String(text == null ? '' : text);
    const nav = globalThis.navigator;
    if (nav && typeof nav.share === 'function') {
      const data = { text };
      let allowed = true;
      try { if (typeof nav.canShare === 'function') allowed = nav.canShare(data); } catch (e) { allowed = true; }
      if (allowed) {
        try { await nav.share(data); return 'shared'; }
        catch (e) {
          if (e && e.name === 'AbortError') return 'failed'; // the player closed the share sheet
          // any other error (no user gesture, not allowed): fall through to copying
        }
      }
    }
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      try { await nav.clipboard.writeText(text); return 'copied'; } catch (e) { /* fall through */ }
    }
    try { return copyFallback(text) ? 'copied' : 'failed'; } catch (e) { return 'failed'; }
  }

  // ------------------------------------------------------------------
  // Build 4: the picture card (1080 x 1350, 4:5 for clips, posts and screenshots), drawn on an offscreen canvas
  // in the game's own colours. Nothing is fetched: shapes, the moon and the fireflies are all drawn in code.
  // o: {dateKey, phase, rating, moves, par, dailyStreak, glowStreak, colours:[colour ids], night:{holiday, moon}}
  // ------------------------------------------------------------------
  const CARD_W = 1080, CARD_H = 1350, TAU = Math.PI * 2;
  const DOWS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function hexRgb(h) { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgba(c, a) { return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + (a == null ? 1 : a) + ')'; }
  function mix(c, t, k) { return [c[0] + (t[0] - c[0]) * k, c[1] + (t[1] - c[1]) * k, c[2] + (t[2] - c[2]) * k]; }
  function tok(name, d) { const t = JL.THEMES && JL.THEMES[0] && JL.THEMES[0].tokens; return (t && t[name]) || d; }
  function sky(name, d) { const t = JL.THEMES && JL.THEMES[0] && JL.THEMES[0].sky; return (t && t[name]) || d; }
  function font(px, w) { return (w || 700) + ' ' + px + 'px ' + (JL.FONT || '"Fredoka", system-ui, sans-serif'); }
  function seeded(seed) {
    if (JL.util && JL.util.rng) return JL.util.rng(seed);
    let a = seed >>> 0; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  }
  function longDate(dateKey) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (!m) return String(dateKey || '');
    const d = new Date(+m[1], +m[2] - 1, +m[3], 12);
    return DOWS[d.getDay()] + ' ' + dateLabel(dateKey) + ' ' + m[1];
  }
  function phaseFor(o) {
    if (o.phase && typeof o.phase === 'object' && o.phase.illumination != null) return o.phase;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(o.dateKey || ''));
    if (JL.moon && JL.moon.phase) { try { return JL.moon.phase(m ? new Date(+m[1], +m[2] - 1, +m[3], 21) : new Date()); } catch (e) { /* fall through */ } }
    return { illumination: 1, waxing: true, name: 'Full moon', fraction: 0.5 };
  }
  function rrect(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
  }
  // Outlined game text: a thick navy rim, then the fill (a colour or a gradient), with an optional glow.
  function gameText(c, txt, x, y, px, fill, o) {
    o = o || {};
    c.save();
    c.font = font(px, o.weight); c.textAlign = o.align || 'center'; c.textBaseline = 'alphabetic';
    c.lineJoin = 'round'; c.miterLimit = 2;
    if (o.maxW) { let p = px; while (p > 12 && c.measureText(txt).width > o.maxW) { p -= 2; c.font = font(p, o.weight); } }
    c.lineWidth = o.rim == null ? px * 0.16 : o.rim; c.strokeStyle = '#03061a';
    c.strokeText(txt, x, y + px * 0.05);
    c.strokeText(txt, x, y);
    if (o.glow) { c.shadowColor = o.glow; c.shadowBlur = px * 0.35; }
    c.fillStyle = fill; c.fillText(txt, x, y);
    c.restore();
  }
  function starPath(c, x, y, R, r) {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r : R;
      if (i) c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); else c.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    c.closePath();
  }
  // The same glyph shapes as the shelf (render.js), in a unit box.
  function glyphPath(c, glyph) {
    c.beginPath();
    switch (glyph) {
      case 'drop':
        c.moveTo(0, -1.05); c.bezierCurveTo(0.3, -0.55, 0.72, -0.15, 0.72, 0.3);
        c.arc(0, 0.3, 0.72, 0, Math.PI, false); c.bezierCurveTo(-0.72, -0.15, -0.3, -0.55, 0, -1.05); break;
      case 'leaf':
        c.save(); c.rotate(-Math.PI / 4);
        c.moveTo(0, -1.08); c.quadraticCurveTo(1.0, 0, 0, 1.08); c.quadraticCurveTo(-1.0, 0, 0, -1.08);
        c.restore(); break;
      case 'star':
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + i * Math.PI / 5, rad = (i % 2) ? 0.44 : 1.05;
          if (i) c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad + 0.06); else c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad + 0.06);
        }
        c.closePath(); break;
      case 'triangle': c.moveTo(0, -0.92); c.lineTo(0.92, 0.68); c.lineTo(-0.92, 0.68); c.closePath(); break;
      case 'heart':
        c.moveTo(0, 0.92); c.bezierCurveTo(-1.25, 0.05, -0.8, -1.0, 0, -0.38); c.bezierCurveTo(0.8, -1.0, 1.25, 0.05, 0, 0.92); break;
      default: c.arc(0, 0, 0.6, 0, TAU);
    }
  }
  // A glowing firefly: halo, glassy orb, the glyph in deep navy, a glint.
  function firefly(c, x, y, r, colour) {
    const col = hexRgb(colour.hex), white = [255, 255, 255], dark = [3, 6, 26];
    c.save();
    const halo = c.createRadialGradient(x, y, r * 0.4, x, y, r * 2.3);
    halo.addColorStop(0, rgba(col, 0.75)); halo.addColorStop(0.45, rgba(col, 0.25)); halo.addColorStop(1, rgba(col, 0));
    c.fillStyle = halo; c.beginPath(); c.arc(x, y, r * 2.3, 0, TAU); c.fill();
    const g = c.createRadialGradient(x - r * 0.3, y - r * 0.34, r * 0.05, x, y, r);
    g.addColorStop(0, rgba(mix(col, white, 0.72))); g.addColorStop(0.35, rgba(mix(col, white, 0.2)));
    g.addColorStop(0.75, rgba(col)); g.addColorStop(1, rgba(mix(col, dark, 0.2)));
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    c.lineWidth = r * 0.07; c.strokeStyle = rgba(mix(col, white, 0.75), 0.9); c.beginPath(); c.arc(x, y, r * 0.97, 0, TAU); c.stroke();
    c.translate(x, y); c.scale(r * 0.6, r * 0.6);
    c.fillStyle = 'rgba(6,11,38,0.93)';
    if (colour.glyph === 'crescent') {
      // a dark disc, then the bite painted back in the orb's own gradient (in this unit space) = a dark crescent
      c.beginPath(); c.arc(-0.1, 0, 0.88, 0, TAU); c.fill();
      const gu = c.createRadialGradient(-0.5, -0.567, 0.083, 0, 0, 1.667);
      gu.addColorStop(0, rgba(mix(col, white, 0.72))); gu.addColorStop(0.35, rgba(mix(col, white, 0.2)));
      gu.addColorStop(0.75, rgba(col)); gu.addColorStop(1, rgba(mix(col, dark, 0.2)));
      c.save(); c.beginPath(); c.arc(-0.1, 0, 0.9, 0, TAU); c.clip();
      c.fillStyle = gu; c.beginPath(); c.arc(0.3, -0.2, 0.74, 0, TAU); c.fill();
      c.restore();
    } else {
      glyphPath(c, colour.glyph); c.fill();
      if (colour.glyph === 'leaf') {
        c.rotate(-Math.PI / 4); c.strokeStyle = rgba(mix(col, white, 0.1)); c.lineWidth = 0.13;
        c.beginPath(); c.moveTo(0, -0.72); c.lineTo(0, 0.78); c.stroke();
      }
    }
    c.restore();
    c.save();
    c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.ellipse(x - r * 0.3, y - r * 0.52, r * 0.36, r * 0.18, -0.5, 0, TAU); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(x - r * 0.45, y - r * 0.5, r * 0.08, 0, TAU); c.fill();
    c.restore();
  }
  // A glass jar with a cork holding one firefly of its colour, glowing.
  function jarIcon(c, cx, top, w, h, colour) {
    const col = hexRgb(colour.hex);
    const neck = w * 0.62, neckH = h * 0.1, bodyTop = top + neckH + h * 0.02;
    c.save();
    // inner glow
    const ig = c.createRadialGradient(cx, top + h * 0.6, 4, cx, top + h * 0.6, w * 0.9);
    ig.addColorStop(0, rgba(col, 0.55)); ig.addColorStop(1, rgba(col, 0));
    c.fillStyle = ig; c.fillRect(cx - w, top - 10, w * 2, h + 30);
    // body: dark glass
    rrect(c, cx - w / 2, bodyTop, w, top + h - bodyTop, w * 0.2);
    const gb = c.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
    gb.addColorStop(0, 'rgba(159,248,255,0.22)'); gb.addColorStop(0.25, 'rgba(10,30,90,0.35)'); gb.addColorStop(0.8, 'rgba(10,30,90,0.25)'); gb.addColorStop(1, 'rgba(159,248,255,0.18)');
    c.fillStyle = gb; c.fill();
    c.lineWidth = 4; c.strokeStyle = 'rgba(159,248,255,0.85)'; c.shadowColor = '#1ee8ff'; c.shadowBlur = 14; c.stroke();
    c.shadowBlur = 0;
    // neck and cork (gold-orange, never brown)
    rrect(c, cx - neck / 2, top, neck, neckH + h * 0.06, 8);
    const ck = c.createLinearGradient(0, top, 0, top + neckH + h * 0.06);
    ck.addColorStop(0, '#ffe866'); ck.addColorStop(0.5, '#ffc21a'); ck.addColorStop(1, '#ff9100');
    c.fillStyle = ck; c.fill(); c.lineWidth = 3; c.strokeStyle = '#03061a'; c.stroke();
    // glint
    c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 5; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx - w * 0.32, bodyTop + h * 0.12); c.lineTo(cx - w * 0.32, top + h * 0.55); c.stroke();
    c.restore();
    firefly(c, cx, bodyTop + (top + h - bodyTop) * 0.52, w * 0.3, colour);
  }
  // The moon as it is tonight: lit limb and terminator, a soft halo, faint maria, earthshine on the dark side.
  function moonDisc(c, cx, cy, R, ph) {
    const il = Math.max(0, Math.min(1, ph.illumination == null ? 1 : ph.illumination));
    const wax = ph.waxing !== false, sg = wax ? 1 : -1, k = 1 - 2 * il;
    c.save();
    const halo = c.createRadialGradient(cx, cy, R * 0.8, cx, cy, R * 2.3);
    halo.addColorStop(0, 'rgba(255,240,190,' + (0.18 + 0.4 * il) + ')'); halo.addColorStop(0.4, 'rgba(30,232,255,' + (0.08 + 0.14 * il) + ')'); halo.addColorStop(1, 'rgba(30,232,255,0)');
    c.fillStyle = halo; c.beginPath(); c.arc(cx, cy, R * 2.3, 0, TAU); c.fill();
    // dark side with earthshine and a cyan rim
    const dk = c.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R);
    dk.addColorStop(0, '#1b2f78'); dk.addColorStop(1, '#070f38');
    c.fillStyle = dk; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();
    c.lineWidth = 3; c.strokeStyle = 'rgba(159,248,255,0.55)'; c.stroke();
    // lit part
    c.beginPath();
    const N = 48;
    for (let i = 0; i <= N; i++) { const t = -Math.PI / 2 + Math.PI * i / N; const x = cx + sg * R * Math.cos(t), y = cy + R * Math.sin(t); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
    for (let i = N; i >= 0; i--) { const t = -Math.PI / 2 + Math.PI * i / N; c.lineTo(cx + sg * k * R * Math.cos(t), cy + R * Math.sin(t)); }
    c.closePath();
    c.save();
    c.shadowColor = 'rgba(255,236,170,0.95)'; c.shadowBlur = R * 0.35;
    const lg = c.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
    lg.addColorStop(0, '#fffdf0'); lg.addColorStop(0.55, '#fff2c4'); lg.addColorStop(1, '#ffd98a');
    c.fillStyle = lg; c.fill();
    c.restore();
    c.clip();
    // maria and craters (only on the lit part)
    c.fillStyle = 'rgba(190,176,150,0.22)';
    for (const m of [[-0.32, -0.28, 0.26], [0.22, -0.18, 0.2], [0.05, 0.3, 0.24], [-0.4, 0.22, 0.14], [0.45, 0.35, 0.12]]) {
      c.beginPath(); c.ellipse(cx + m[0] * R, cy + m[1] * R, m[2] * R, m[2] * R * 0.82, 0.4, 0, TAU); c.fill();
    }
    c.fillStyle = 'rgba(255,255,255,0.4)';
    for (const m of [[0.32, -0.5, 0.05], [-0.1, 0.62, 0.06], [-0.6, -0.05, 0.04]]) { c.beginPath(); c.arc(cx + m[0] * R, cy + m[1] * R, m[2] * R, 0, TAU); c.fill(); }
    c.restore();
  }
  function frameCorner(c, x, y, sx, sy) {
    c.save(); c.translate(x, y); c.scale(sx, sy);
    c.lineCap = 'round'; c.strokeStyle = '#ffc21a'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(0, 110); c.lineTo(0, 30); c.quadraticCurveTo(0, 0, 30, 0); c.lineTo(110, 0); c.stroke();
    c.strokeStyle = '#ffe066'; c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(16, 92); c.lineTo(16, 40); c.quadraticCurveTo(16, 16, 40, 16); c.lineTo(92, 16); c.stroke();
    c.strokeStyle = '#ffc21a'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(32, 74); c.quadraticCurveTo(32, 32, 74, 32); c.stroke();
    c.fillStyle = '#1ee8ff'; c.strokeStyle = '#ffe066'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(30, 0); c.lineTo(44, 14); c.lineTo(30, 28); c.lineTo(16, 14); c.closePath();
    c.save(); c.translate(-16, -14); c.fill(); c.stroke(); c.restore();
    c.fillStyle = '#9ff8ff';
    c.beginPath(); c.arc(110, 0, 5, 0, TAU); c.fill(); c.beginPath(); c.arc(0, 110, 5, 0, TAU); c.fill();
    c.restore();
  }
  // A dark glass plate with a coloured rim: label above, value below.
  function plate(c, x, y, w, h, label, value, edge, icon) {
    c.save();
    rrect(c, x, y, w, h, h / 2);
    const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, 'rgba(14,30,86,0.96)'); g.addColorStop(1, 'rgba(4,9,32,0.96)');
    c.fillStyle = g; c.fill();
    c.lineWidth = 5; c.strokeStyle = edge; c.shadowColor = edge; c.shadowBlur = 18; c.stroke();
    c.restore();
    const ix = x + h * 0.55, iy = y + h / 2;
    c.save();
    if (icon === 'moon') {
      c.fillStyle = '#ffe066'; c.shadowColor = '#ffc21a'; c.shadowBlur = 12;
      c.beginPath(); c.arc(ix, iy, h * 0.26, 0, TAU); c.fill();
      c.shadowBlur = 0; c.beginPath(); c.arc(ix, iy, h * 0.27, 0, TAU); c.clip();
      c.fillStyle = '#0a1748'; c.beginPath(); c.arc(ix + h * 0.13, iy - h * 0.09, h * 0.21, 0, TAU); c.fill();
    } else {
      c.fillStyle = '#1ee8ff'; c.shadowColor = '#1ee8ff'; c.shadowBlur = 14;
      starPath(c, ix, iy, h * 0.27, h * 0.1); c.fill();
    }
    c.restore();
    const tx = x + h * 1.0, maxW = w - h * 1.0 - 24;
    c.save(); c.textAlign = 'left'; c.fillStyle = '#9ff8ff'; c.font = font(34, 600);
    let p = 34; while (p > 16 && c.measureText(label).width > maxW) { p -= 2; c.font = font(p, 600); }
    c.fillText(label, tx, y + h * 0.4);
    c.restore();
    gameText(c, value, tx, y + h * 0.83, 46, '#ffe066', { align: 'left', maxW, glow: 'rgba(255,194,26,0.8)' });
  }

  // Draw the card onto a 2D context of a CARD_W x CARD_H canvas.
  function drawCard(c, o) {
    o = o || {};
    const W = CARD_W, H = CARD_H;
    const ph = phaseFor(o);
    const seed = parseInt(String(o.dateKey || '').replace(/-/g, ''), 10) || 7;
    const rnd = seeded(seed);
    c.save();
    // sky
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, sky('top', '#020615')); bg.addColorStop(0.55, sky('mid', '#0a1d5e')); bg.addColorStop(1, sky('horizon', '#0d48a0'));
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    // stars (more on a new moon night)
    const nStars = (o.night && o.night.moon === 'new') ? 230 : 150;
    for (let i = 0; i < nStars; i++) {
      const x = rnd() * W, y = rnd() * H * 0.9, r = 0.8 + rnd() * 2.6, a = 0.35 + rnd() * 0.65;
      c.fillStyle = rnd() < 0.18 ? 'rgba(159,248,255,' + a + ')' : rnd() < 0.3 ? 'rgba(255,224,102,' + a + ')' : 'rgba(255,255,255,' + a + ')';
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    }
    for (let i = 0; i < 9; i++) { // a few four-point sparkles
      const x = 80 + rnd() * (W - 160), y = 280 + rnd() * 700, s = 10 + rnd() * 14;
      c.save(); c.translate(x, y); c.fillStyle = 'rgba(200,250,255,0.85)'; c.shadowColor = '#1ee8ff'; c.shadowBlur = 10;
      c.beginPath(); c.moveTo(0, -s); c.quadraticCurveTo(0, 0, s, 0); c.quadraticCurveTo(0, 0, 0, s); c.quadraticCurveTo(0, 0, -s, 0); c.quadraticCurveTo(0, 0, 0, -s); c.fill();
      c.restore();
    }
    // a dark band of hills along the bottom, behind the plates
    c.fillStyle = 'rgba(3,6,26,0.75)';
    c.beginPath(); c.moveTo(0, H); c.lineTo(0, 1180);
    c.bezierCurveTo(200, 1120, 380, 1170, 540, 1140); c.bezierCurveTo(720, 1110, 880, 1170, W, 1130); c.lineTo(W, H); c.closePath(); c.fill();
    // frame: gold, a navy gap, a cyan inner line, gilded corners
    c.save();
    c.shadowColor = 'rgba(255,194,26,0.8)'; c.shadowBlur = 24;
    rrect(c, 28, 28, W - 56, H - 56, 46); c.lineWidth = 9; c.strokeStyle = '#ffc21a'; c.stroke();
    c.restore();
    rrect(c, 44, 44, W - 88, H - 88, 36); c.lineWidth = 3; c.strokeStyle = '#1ee8ff'; c.shadowColor = '#1ee8ff'; c.shadowBlur = 12; c.stroke(); c.shadowBlur = 0;
    frameCorner(c, 54, 54, 1, 1); frameCorner(c, W - 54, 54, -1, 1); frameCorner(c, 54, H - 54, 1, -1); frameCorner(c, W - 54, H - 54, -1, -1);
    // title and date
    const tg = c.createLinearGradient(0, 80, 0, 175);
    tg.addColorStop(0, '#fff6b8'); tg.addColorStop(0.45, '#ffe066'); tg.addColorStop(1, '#ffa600');
    gameText(c, 'Jarlight', W / 2, 178, 124, tg, { glow: 'rgba(255,194,26,0.9)', rim: 20 });
    gameText(c, 'Tonight\u2019s Sky \u00b7 ' + longDate(o.dateKey), W / 2, 250, 46, '#9ff8ff', { maxW: W - 240, glow: 'rgba(30,232,255,0.8)', rim: 9, weight: 600 });
    // the moon
    moonDisc(c, W / 2, 432, 126, ph);
    gameText(c, ph.name || '', W / 2, 618, 44, '#ffffff', { rim: 9, weight: 600 });
    // the night's capsule: a holiday or moon night, else how much of the moon is lit
    let cap = Math.round((ph.illumination || 0) * 100) + '% of the moon lit';
    let capEdge = '#1ee8ff';
    if (o.night && o.night.holiday) { cap = o.night.holiday.name; capEdge = '#ffc21a'; }
    else if (o.night && o.night.moon === 'full') { cap = 'Full moon night'; capEdge = '#ffc21a'; }
    else if (o.night && o.night.moon === 'new') { cap = 'New moon night'; capEdge = '#ff2fd0'; }
    c.save(); c.font = font(34, 600);
    const cw = Math.min(W - 240, c.measureText(cap).width + 70);
    rrect(c, W / 2 - cw / 2, 642, cw, 56, 28);
    c.fillStyle = 'rgba(4,9,32,0.9)'; c.fill(); c.lineWidth = 4; c.strokeStyle = capEdge; c.shadowColor = capEdge; c.shadowBlur = 14; c.stroke();
    c.restore();
    gameText(c, cap, W / 2, 682, 34, capEdge === '#1ee8ff' ? '#9ff8ff' : capEdge === '#ffc21a' ? '#ffe066' : '#ffb8f2', { maxW: cw - 40, rim: 7, weight: 600 });
    // star rating
    const rating = Math.max(0, Math.min(3, Math.round(Number(o.rating) || 0)));
    for (let i = 0; i < 3; i++) {
      const x = W / 2 + (i - 1) * 120, y = 770, on = i < rating;
      c.save();
      starPath(c, x, y, 50, 22);
      c.lineJoin = 'round'; c.lineWidth = 9; c.strokeStyle = '#03061a'; c.stroke();
      if (on) {
        const sg = c.createLinearGradient(0, y - 50, 0, y + 45); sg.addColorStop(0, '#fff6b8'); sg.addColorStop(0.5, '#ffc21a'); sg.addColorStop(1, '#ff9100');
        c.shadowColor = 'rgba(255,194,26,1)'; c.shadowBlur = 26; c.fillStyle = sg; c.fill();
      } else { c.fillStyle = 'rgba(14,30,86,0.95)'; c.fill(); c.lineWidth = 3; c.strokeStyle = 'rgba(159,248,255,0.6)'; c.stroke(); }
      c.restore();
    }
    // moves against par
    const n = Math.max(0, Math.round(Number(o.moves) || 0));
    gameText(c, n + (n === 1 ? ' move' : ' moves'), W / 2, 896, 92, '#ffffff', { glow: 'rgba(30,232,255,0.7)', rim: 16 });
    if (o.par != null && isFinite(o.par)) {
      const d = n - Math.round(o.par);
      const parTxt = 'par ' + Math.round(o.par) + (d <= 0 ? (d === 0 ? ' \u00b7 right on par' : ' \u00b7 under par') : ' \u00b7 ' + d + ' over');
      gameText(c, parTxt, W / 2, 954, 44, '#ffe066', { rim: 9, weight: 600, glow: 'rgba(255,194,26,0.6)' });
    }
    // a row of jars in tonight's firefly colours
    const cols = (Array.isArray(o.colours) && o.colours.length ? o.colours : [0, 1, 2, 3, 4]).slice(0, 7)
      .map(i => (JL.COLORS && JL.COLORS[i]) || { hex: '#ffffff', glyph: 'circle' });
    const jw = Math.min(112, (W - 240) / cols.length - 18), jh = jw * 1.38, gap = 18;
    const total = cols.length * jw + (cols.length - 1) * gap;
    cols.forEach((col, i) => jarIcon(c, W / 2 - total / 2 + jw / 2 + i * (jw + gap), 1146 - jh, jw, jh, col));
    // streak plates
    const ds = Math.max(0, Math.round(Number(o.dailyStreak) || 0)), gs = Math.max(0, Math.round(Number(o.glowStreak) || 0));
    plate(c, 150, 1172, 370, 108, 'Daily streak', ds + (ds === 1 ? ' night' : ' nights'), '#ffc21a', 'moon');
    plate(c, W - 150 - 370, 1172, 370, 108, 'Glow streak', String(gs), '#1ee8ff', 'star');
    c.restore();
    return c;
  }

  // Make the card on a new offscreen canvas (or the one given) and return the canvas.
  function makeCard(o, canvas) {
    let cv = canvas || null;
    if (!cv) {
      const doc = globalThis.document;
      if (doc && doc.createElement) cv = doc.createElement('canvas');
      else if (typeof globalThis.OffscreenCanvas === 'function') cv = new globalThis.OffscreenCanvas(CARD_W, CARD_H);
    }
    if (!cv) return null;
    cv.width = CARD_W; cv.height = CARD_H;
    const c = cv.getContext('2d');
    if (!c) return null;
    drawCard(c, o);
    return cv;
  }

  function cardBlob(cv) {
    return new Promise(resolve => {
      try {
        if (cv && typeof cv.toBlob === 'function') { cv.toBlob(b => resolve(b || null), 'image/png'); return; }
        if (cv && typeof cv.convertToBlob === 'function') { cv.convertToBlob({ type: 'image/png' }).then(resolve, () => resolve(null)); return; }
        if (cv && typeof cv.toDataURL === 'function' && typeof Blob === 'function') {
          const url = cv.toDataURL('image/png'), bin = atob(url.split(',')[1]), u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          resolve(new Blob([u8], { type: 'image/png' })); return;
        }
      } catch (e) { /* fall through */ }
      resolve(null);
    });
  }

  // Share the picture: the share sheet with a PNG file where the browser can share files,
  // otherwise download the PNG. -> 'shared' | 'downloaded' | 'cancelled' | 'failed'
  // The artifact viewer's downloads capability, resolved in the background (null outside the viewer).
  let dlNs = null;
  try {
    const c = globalThis.claude;
    if (c && typeof c.use === 'function') Promise.resolve(c.use('downloads')).then(n => { dlNs = n || null; }).catch(() => {});
  } catch (e) { /* not in the viewer */ }

  async function shareImage(cv, o) {
    o = o || {};
    if (!cv) cv = makeCard(o);
    const blob = await cardBlob(cv);
    if (!blob) return 'failed';
    const name = 'jarlight-' + (o.dateKey || 'tonights-sky') + '.png';
    const nav = globalThis.navigator;
    let file = null;
    try { if (typeof File === 'function') file = new File([blob], name, { type: 'image/png' }); } catch (e) { file = null; }
    if (file && nav && typeof nav.share === 'function' && typeof nav.canShare === 'function') {
      let can = false;
      try { can = nav.canShare({ files: [file] }); } catch (e) { can = false; }
      if (can) {
        try { await nav.share({ files: [file], title: 'Jarlight \u00b7 Tonight\u2019s Sky' }); return 'shared'; }
        catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; /* else download below */ }
      }
    }
    // Build 4: in the Claude artifact viewer a plain download link does nothing; the downloads capability saves it.
    if (dlNs && typeof dlNs.save === 'function') {
      try { await dlNs.save({ filename: name, data: blob }); return 'downloaded'; }
      catch (e) {
        const code = e && e.code;
        if (code === 'declined') return 'cancelled';
        if (code === 'host_unavailable' || code === 'rate_limited') return 'failed';
        /* otherwise try the plain download below */
      }
    }
    const doc = globalThis.document, U = globalThis.URL;
    if (!doc || !doc.body || !U || typeof U.createObjectURL !== 'function') return 'failed';
    try {
      const url = U.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url; a.download = name; a.rel = 'noopener'; a.style.display = 'none';
      doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
      setTimeout(() => { try { U.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 10000);
      return 'downloaded';
    } catch (e) { return 'failed'; }
  }

  JL.share = { dailyText, dailyLine, dateLabel, share, copy: copyFallback,
    CARD_W, CARD_H, drawCard, makeCard, cardBlob, shareImage };
})(globalThis.JL = globalThis.JL || {});
