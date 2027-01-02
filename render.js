/* Jarlight render: the canvas scene (sky, real moon, hamlet, Granny Moon, shelf, jars, fireflies,
   pours, particles, hand pointer, taps). Build agent B. Canvas only; no other DOM.
   Build 3: one colour scheme of its own (bright jewel-toned night), ornate gilded glass jars and shelf,
   luminous fireflies, aurora sky, flashier pours, jar completion and an instant win burst. */
(function (JL) {
  'use strict';

  const TAU = Math.PI * 2;
  const MAXJ = 32, MAXCAP = 8;

  // ---------------------------------------------------------------- helpers
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function hexRgb(h) {
    h = String(h || '#000').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbStr(c, a) {
    const r = c[0] | 0, g = c[1] | 0, b = c[2] | 0;
    return (a === undefined || a >= 1) ? 'rgb(' + r + ',' + g + ',' + b + ')' : 'rgba(' + r + ',' + g + ',' + b + ',' + (a < 0 ? 0 : a).toFixed(3) + ')';
  }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function lighten(c, t) { return mix(c, [255, 255, 255], t); }
  function darken(c, t) { return mix(c, [0, 0, 0], t); }
  function easeOut(t) { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t) * (1 - t); }
  function easeInOut(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOutBack(t) { t = clamp(t, 0, 1); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  function nowS() {
    const p = globalThis.performance;
    return (p && p.now ? p.now() : Date.now()) / 1000;
  }
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }
  function rng(seed) {
    if (JL.util && JL.util.rng) return JL.util.rng(seed);
    let a = seed >>> 0;
    return function () { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  }

  // ---------------------------------------------------------------- module state
  let canvas = null, ctx = null, W = 360, H = 640, DPR = 1;
  const insets = { top: 64, bottom: 96 };
  let theme = null, reduced = false;
  let moon = { illumination: 0.62, waxing: true, fraction: 0.3 };
  let scene = 'home';
  let hamlet = { lanes: [0, 0, 0, 0, 0], focus: 0 };
  let shelf = null;
  let selected = null, gauge = null, doze = false;
  let hand = null, handT0 = 0;
  let tapFn = null;
  let bg = null, bgDirty = true, spritesDirty = true, layoutDirty = true, dirty = true;
  let L = null, SPR = null, PAL = null;
  let lastDraw = -1e9, lastT = 0, started = false, frameErr = 0, emaMs = 0, slowIdle = false;
  let dozeAmt = 0, lidAmt = 0, nextBlink = 4, blinkT = -1;
  let animUntil = 0;
  let pending = null, pendingTimer = null;
  let levelWindows = [], winCursor = 0, focusPos = null;
  let homeLit = null, litCelebrate = false; // build 5: windows lit on Home last time, and whether a new light should be celebrated
  let tw = null;                // twinkle stars {x,y,s,p,n}
  let bgFront = null, frontY = 0; // level scene: hamlet strip layer drawn in front of the dawn glow
  // dawn (time pressure) and the Granny Moon move gauge
  let dawn = null, dawnAmt = 0, dawnBuiltF = -1, dawnDirty = true, dawnSkyG = null, dawnBandG = null;
  const GZ = {
    n: 0, per: 1, lit: 0, ml: 0,
    popT: new Float64Array(64).fill(-1), growT: new Float64Array(64).fill(-1),
    bubble: null, bubbleT0: -1, bubbleLow: false,
    yawnT0: -1, nextYawn: 0, animUntil: 0,
    dim: 0, drowsy: 0, lowZ: 0, flPhase: 0, brPhase: 0
  };
  const textW = {};                // measured text widths, keyed by font + text
  const stats = { frames: 0, drawn: 0, msTotal: 0, bgBuilds: 0, spriteBuilds: 0 };

  const fx = {
    hidden: new Int16Array(MAXJ),
    cStart: new Float64Array(MAXJ).fill(-1),
    released: new Uint8Array(MAXJ),
    uStart: new Float64Array(MAXJ).fill(-1),
    flashT: new Float64Array(MAXJ).fill(-1),
    spawnT: new Float64Array(MAXJ).fill(-1),
    lift: new Float32Array(MAXJ),
    wake: new Float64Array(MAXJ * MAXCAP).fill(-1)
  };
  const FL = []; for (let i = 0; i < 48; i++) FL.push({ ls: 0, on: false, x0: 0, y0: 0, x1: 0, y1: 0, cx: 0, cy: 0, t0: 0, dur: 0, c: 0, to: 0 });
  const PT = []; for (let i = 0; i < 560; i++) PT.push({ on: false, kind: 0, x0: 0, y0: 0, cx: 0, cy: 0, tx: 0, ty: 0, t0: 0, dur: 1, c: 0, size: 1, ph: 0, vx: 0, vy: 0 });
  // ambient drifting sparkles over the night sky (positions in 0..1 of the screen; drawn additively)
  const MOTES = []; { const r0 = rng(4242); for (let i = 0; i < 20; i++) MOTES.push({ x: r0(), y: r0(), v: 0.012 + r0() * 0.02, sw: r0() * TAU, ph: r0() * TAU, c: [7, 8, 10, 11][i % 4], s: 0.18 + r0() * 0.26 }); }
  let winT0 = -1, winX = 0, winY = 0;   // win flash (from the shelf) start time and centre

  function D() { return reduced ? { pour: 0, stag: 0, wake: 0.12, complete: 0.28, unlock: 0.16, flash: 0.3, spawn: 0.12 }
    : { pour: 0.25, stag: 0.07, wake: 0.45, complete: 0.95, unlock: 0.55, flash: 0.36, spawn: 0.3 }; }

  function mk(w, h) {
    const c = (globalThis.document && document.createElement) ? document.createElement('canvas') : null;
    if (!c) return null;
    c.width = Math.max(1, Math.ceil(w * DPR)); c.height = Math.max(1, Math.ceil(h * DPR));
    const x = c.getContext('2d');
    x.setTransform(DPR, 0, 0, DPR, 0, 0);
    return { c: c, x: x, w: w, h: h };
  }
  function blit(c, s, x, y, w, h) { if (s) c.drawImage(s.c, x, y, w === undefined ? s.w : w, h === undefined ? s.h : h); }
  function blitC(c, s, cx, cy, scale) { if (!s) return; const w = s.w * scale, h = s.h * scale; c.drawImage(s.c, cx - w / 2, cy - h / 2, w, h); }

  // ---------------------------------------------------------------- the one Jarlight colour scheme
  // Build 4: deep navy night, electric cyan glass and glow, gold for trims and wins (see core.js for the rationale).
  // Firefly colours come straight from JL.COLORS (now fully saturated and colour-blind checked; no draw-time map).
  function fcol(i) {
    const c = (JL.COLORS || [])[i];
    return hexRgb(c ? String(c.hex) : '#ffffff');
  }
  // extra sparkle colours after the seven firefly colours: 7 gold, 8 cyan, 9 magenta (rare), 10 white, 11 electric blue
  const NSP = 12;
  function spcol(i) { return i < 7 ? fcol(i) : [PAL.gold, PAL.tealHi, PAL.magenta, [255, 255, 255], PAL.violet][i - 7] || [255, 255, 255]; }
  function buildPalette() {
    const t = theme || (JL.themeById ? JL.themeById() : null) || (JL.THEMES && JL.THEMES[0]) || { sky: { top: '#020615', mid: '#0a1d5e', horizon: '#0d48a0' }, tokens: {} };
    const tk = t.tokens || {}, sky = t.sky || { top: '#020615', mid: '#0a1d5e', horizon: '#0d48a0' };
    const top = hexRgb(sky.top), mid = hexRgb(sky.mid), hor = hexRgb(sky.horizon);
    const sil = mix(darken(top, 0.25), [3, 8, 30], 0.4);   // deep navy-black silhouettes
    PAL = {
      dark: true, top: top, mid: mid, hor: hor, sil: sil,
      far: mix(mid, sil, 0.42), midHill: mix(mid, sil, 0.66), front: sil,
      unlitWin: mix(sil, mid, 0.4),
      error: hexRgb(tk['--error'] || '#ff2e55'),
      accent: hexRgb(tk['--accent'] || '#1ee8ff'),
      gold: hexRgb(tk['--gold'] || '#ffc21a'), goldHi: hexRgb(tk['--gold-hi'] || '#ffe066'),
      magenta: hexRgb(tk['--magenta'] || '#ff2fd0'), violet: hexRgb(tk['--violet'] || '#2f66ff'),
      tealHi: hexRgb(tk['--teal-hi'] || '#9ff8ff'),
      cyan: [30, 232, 255], royal: [26, 78, 230],
      lantern: [255, 244, 196], glare: [255, 190, 80], starA: 1
    };
    PAL.panel = hexRgb(tk['--panel-bg'] || '#0b1640');
    PAL.text = hexRgb(tk['--text'] || '#ffffff');
    PAL.bgTok = hexRgb(tk['--bg'] || '#050a1e');
    PAL.border = hexRgb(tk['--border'] || '#1ee8ff');
    // dawn colours: light added with 'screen', so the warm band glows and never muddies toward brown
    PAL.dawnSky = [20, 70, 215];           // saturated sapphire morning (screen-blended, so it stays vivid)
    PAL.dawnHor = [30, 175, 235];
    dawnDirty = true;
  }
  // bright gold gradient stops (never brown, ochre or bronze)
  function goldGrad(c, x0, y0, x1, y1) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, '#fff6c0'); g.addColorStop(0.25, '#ffe066'); g.addColorStop(0.55, '#ffc21a'); g.addColorStop(0.8, '#ffb000'); g.addColorStop(1, '#ffe680');
    return g;
  }
  function gem(c, x, y, r, rgb) {
    const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, rgbStr(lighten(rgb, 0.45))); g.addColorStop(0.75, rgbStr(rgb)); g.addColorStop(1, rgbStr(darken(rgb, 0.2)));
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    c.strokeStyle = '#ffe066'; c.lineWidth = Math.max(0.6, r * 0.28); c.stroke();
  }

  // ---------------------------------------------------------------- geometry
  // Granny Moon sits above the shelf: face radius r, a ring of move beads at ringR, the moves badge on the ring's bottom gap.
  function topGeom(scale) {
    const top = insets.top, bottom = H - insets.bottom;
    const availH = Math.max(220, bottom - top);
    const r = clamp(Math.min(availH * 0.074, W * 0.135) * (scale || 1), 20, 56);
    const ringR = r * 1.36, beadR = clamp(r * 0.085, 2.4, 4.4);
    const fs = Math.round(clamp(r * 0.44, 13, 21)), bh = Math.round(fs * 1.55);
    const cy = top + 4 + ringR + beadR * 1.6;
    const gh = (cy - top) + ringR + bh * 0.5 + 6;
    const mr = clamp(r * 0.36, 9, 18);
    return {
      gh: gh,
      granny: { cx: W / 2, cy: cy, r: r, ringR: ringR, beadR: beadR, fs: fs, bh: bh, gapHalf: 0.7 },
      moon: { cx: Math.min(W - mr - 14, W / 2 + Math.max(110, ringR + mr + 40)), cy: top + 6 + mr * 1.6, r: mr }
    };
  }
  function gfont(weight, px) { return weight + ' ' + Math.round(px) + 'px ' + (JL.FONT || 'system-ui, sans-serif'); }
  function measure(c, font, txt) {
    const k = font + '|' + txt;
    let w = textW[k];
    if (w === undefined) { c.font = font; w = c.measureText(txt).width || txt.length * parseFloat(font.split(' ')[1]) * 0.55; textW[k] = w; }
    return w;
  }

  // Granny Moon is as big as the screen allows while a full two-row shelf (12 jars) keeps fireflies >= ~28 px.
  // Her size depends only on the screen, never on the level, so she does not jump between levels.
  function pickTop(cap) {
    const per = cap * 1.04 + 0.68, rowF = per + 0.92;
    const colLim = (Math.min(W - 12, 840) / 6) * 0.6;
    const want = Math.min(colLim, 28);
    let tg = null;
    for (let sc = 1; sc >= 0.7; sc -= 0.03) {
      tg = topGeom(sc);
      const zone = (H - insets.bottom - 6) - (insets.top + tg.gh + 2);
      if (zone / 2 / rowF >= want) break;
    }
    return tg;
  }
  function layout() {
    layoutDirty = false;
    const n = shelf ? shelf.jars.length : 0;
    const cap = shelf ? (shelf.cap || 4) : 4;
    const tg = pickTop(4);
    const sTop = insets.top + tg.gh + 2, sBot = H - insets.bottom - 6;
    const zoneH = Math.max(120, sBot - sTop);
    const maxW = Math.min(W - 12, 840);
    const per = cap * 1.04 + 0.68;          // jar height in firefly diameters
    const rowF = per + 0.5 + 0.42;          // + lift room + shelf/gap
    const dFor = r => Math.min((maxW / Math.max(1, Math.ceil(n / r))) * 0.9 / 1.5, zoneH / r / rowF, 56);
    let rows = n <= 5 ? 1 : (n <= 12 ? 2 : 3);
    // Playtest fix (v0.5.2): on short, wide screens (a phone held sideways, a laptop) the usual rows didn't fit
    // the height and the lower shelf slid under the buttons. Then take the row count that fits the biggest jars.
    if (n && dFor(rows) * rows * rowF > zoneH + 1 || dFor(rows) < 16) {
      let best = rows;
      for (let r = 1; r <= 3; r++) if (dFor(r) > dFor(best) + 0.5) best = r;
      rows = best;
    }
    const perRow = Math.max(1, Math.ceil(n / rows));
    let colW = maxW / perRow;
    const d = Math.max(16, dFor(rows));
    colW = Math.min(colW, Math.max(d * 2, 58));   // keep jars grouped on wide screens
    const jw = Math.min(colW * 0.94, Math.max(52, d * 1.5)), jh = d * per, rowH = d * rowF;
    const y0 = sTop + (zoneH - rowH * rows) / 2;
    const jars = [], shelves = [];
    let k = 0;
    for (let r = 0; r < rows; r++) {
      const count = r < rows - 1 ? perRow : n - perRow * (rows - 1);
      const rowW = count * colW, x0 = (W - rowW) / 2;
      const top = y0 + r * rowH + 0.5 * d, bottom = top + jh;
      shelves.push({ x0: x0 + colW / 2 - jw / 2 - d * 0.3, x1: x0 + rowW - colW / 2 + jw / 2 + d * 0.3, y: bottom });
      for (let i = 0; i < count; i++, k++) {
        const cx = x0 + colW * (i + 0.5);
        jars.push({ cx: cx, x: cx - jw / 2, y: top, bottom: bottom, row: r,
          hx0: cx - colW / 2, hx1: cx + colW / 2, hy0: top - 0.5 * d - 10, hy1: bottom + d * 0.38 });
      }
    }
    L = { d: d, jw: jw, jh: jh, cap: cap, colW: colW, rows: rows, jars: jars, shelves: shelves, tg: tg, lift: d * 0.5 };
    // the bead ring leaves a gap at the bottom where the moves badge sits
    const G = tg.granny;
    G.bw = (ctx ? measure(ctx, gfont(700, G.fs), '88') + measure(ctx, gfont(500, G.fs * 0.78), ' moves') : G.fs * 4.2) + G.bh * 0.9;
    const pad = G.beadR * 1.8;
    const a1 = Math.asin(clamp((G.bw / 2 + pad) / G.ringR, 0, 1));
    const a2 = Math.acos(clamp((G.ringR - G.bh / 2 - pad) / G.ringR, -1, 1));
    G.gapHalf = clamp(Math.min(a1, a2), 0.35, 1.1);
    spritesDirty = true; dawnDirty = true;
  }

  function slotY(J, i) { return J.bottom - 0.16 * L.d - L.d / 2 - i * 1.04 * L.d; }

  // ---------------------------------------------------------------- sprites
  function makeGlow(rgb, size, a) {
    const s = mk(size, size); if (!s) return null;
    const c = s.x, r = size / 2;
    const g = c.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, rgbStr(rgb, a));
    g.addColorStop(0.25, rgbStr(rgb, a * 0.62));
    g.addColorStop(0.55, rgbStr(rgb, a * 0.22));
    g.addColorStop(0.8, rgbStr(rgb, a * 0.06));
    g.addColorStop(1, rgbStr(rgb, 0));
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    return s;
  }
  // bloom: white-hot centre melting into the colour (drawn with 'lighter')
  function makeBloom(rgb, size, a) {
    const s = mk(size, size); if (!s) return null;
    const c = s.x, r = size / 2;
    const g = c.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, rgbStr(lighten(rgb, 0.7), a));
    g.addColorStop(0.12, rgbStr(lighten(rgb, 0.3), a * 0.9));
    g.addColorStop(0.3, rgbStr(rgb, a * 0.5));
    g.addColorStop(0.6, rgbStr(rgb, a * 0.14));
    g.addColorStop(1, rgbStr(rgb, 0));
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    return s;
  }
  // four-point sparkle star with a soft halo
  function makeSpark(rgb, size) {
    const s = mk(size, size); if (!s) return null;
    const c = s.x, m = size / 2;
    const g = c.createRadialGradient(m, m, 0, m, m, m * 0.55);
    g.addColorStop(0, rgbStr(lighten(rgb, 0.5), 0.75)); g.addColorStop(0.4, rgbStr(rgb, 0.25)); g.addColorStop(1, rgbStr(rgb, 0));
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    const ray = (len, wid, a) => {
      c.fillStyle = rgbStr(lighten(rgb, 0.65), a);
      c.beginPath();
      c.moveTo(m, m - len); c.quadraticCurveTo(m + wid * 0.25, m - wid * 0.25, m + len, m);
      c.quadraticCurveTo(m + wid * 0.25, m + wid * 0.25, m, m + len);
      c.quadraticCurveTo(m - wid * 0.25, m + wid * 0.25, m - len, m);
      c.quadraticCurveTo(m - wid * 0.25, m - wid * 0.25, m, m - len); c.fill();
    };
    ray(m * 0.98, m * 0.4, 0.95);
    c.save(); c.translate(m, m); c.rotate(Math.PI / 4); c.translate(-m, -m); ray(m * 0.5, m * 0.3, 0.6); c.restore();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(m, m, m * 0.1, 0, TAU); c.fill();
    return s;
  }
  // sunburst rays (for jar completion and the win)
  function makeRays(size, n, rgbA, rgbB) {
    const s = mk(size, size); if (!s) return null;
    const c = s.x, m = size / 2;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * TAU, w = TAU / n * 0.32;
      const g = c.createRadialGradient(m, m, 0, m, m, m);
      const col = i % 2 ? rgbB : rgbA;
      g.addColorStop(0, rgbStr(col, 0.75)); g.addColorStop(0.45, rgbStr(col, 0.28)); g.addColorStop(1, rgbStr(col, 0));
      c.fillStyle = g; c.beginPath(); c.moveTo(m, m); c.arc(m, m, m, a0 - w, a0 + w); c.closePath(); c.fill();
    }
    return s;
  }

  function glyphPath(c, glyph) {
    c.beginPath();
    switch (glyph) {
      case 'circle': c.arc(0, 0, 0.6, 0, TAU); break;
      case 'drop':
        c.moveTo(0, -1.05);
        c.bezierCurveTo(0.3, -0.55, 0.72, -0.15, 0.72, 0.3);
        c.arc(0, 0.3, 0.72, 0, Math.PI, false);
        c.bezierCurveTo(-0.72, -0.15, -0.3, -0.55, 0, -1.05);
        break;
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
      case 'triangle':
        c.moveTo(0, -0.92); c.lineTo(0.92, 0.68); c.lineTo(-0.92, 0.68); c.closePath(); break;
      case 'heart':
        c.moveTo(0, 0.92);
        c.bezierCurveTo(-1.25, 0.05, -0.8, -1.0, 0, -0.38);
        c.bezierCurveTo(0.8, -1.0, 1.25, 0.05, 0, 0.92);
        break;
      default: c.arc(0, 0, 0.6, 0, TAU);
    }
  }

  function glyphMask(glyph, C, gs) {
    const m = mk(C, C); if (!m) return null;
    const c = m.x;
    c.save(); c.translate(C / 2, C / 2); c.scale(gs, gs);
    c.fillStyle = '#fff';
    if (glyph === 'crescent') {
      c.beginPath(); c.arc(-0.1, 0, 0.88, 0, TAU); c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.beginPath(); c.arc(0.3, -0.2, 0.74, 0, TAU); c.fill();
      c.globalCompositeOperation = 'source-over';
    } else { glyphPath(c, glyph); c.fill(); }
    c.restore();
    return m;
  }

  // a firefly: luminous glassy orb (bright core, saturated body, rim light, specular glint) with the glyph cut out
  function makeCore(rgb, glyph, d) {
    const C = d + 4, s = mk(C, C); if (!s) return null;
    const c = s.x, r = d / 2, cx = C / 2;
    const g = c.createRadialGradient(cx - r * 0.3, cx - r * 0.34, r * 0.04, cx, cx, r);
    g.addColorStop(0, rgbStr(lighten(rgb, 0.72)));
    g.addColorStop(0.32, rgbStr(lighten(rgb, 0.22)));
    g.addColorStop(0.72, rgbStr(rgb));
    g.addColorStop(1, rgbStr(darken(rgb, 0.18)));
    c.fillStyle = g; c.beginPath(); c.arc(cx, cx, r, 0, TAU); c.fill();
    // rim light: bounce light along the lower right edge
    c.save(); c.beginPath(); c.arc(cx, cx, r, 0, TAU); c.clip();
    const rim = c.createRadialGradient(cx - r * 0.35, cx - r * 0.35, r * 1.05, cx - r * 0.35, cx - r * 0.35, r * 1.75);
    rim.addColorStop(0, rgbStr(lighten(rgb, 0.6), 0)); rim.addColorStop(0.6, rgbStr(lighten(rgb, 0.75), 0.75)); rim.addColorStop(1, rgbStr([255, 255, 255], 0.9));
    c.fillStyle = rim; c.fillRect(0, 0, C, C);
    c.restore();
    c.strokeStyle = rgbStr(lighten(rgb, 0.75), 0.85); c.lineWidth = Math.max(1, d * 0.035); c.beginPath(); c.arc(cx, cx, r - d * 0.02, 0, TAU); c.stroke();
    const gs = r * 0.6;
    const m = glyphMask(glyph, C, gs);
    if (m) {
      // cut the glyph out of the core, then shade the hole deep night-blue so it reads on any background
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'destination-out'; c.drawImage(m.c, 0, 0);
      c.globalCompositeOperation = 'source-over';
      const tint = mk(C, C);
      if (tint) {
        tint.x.setTransform(1, 0, 0, 1, 0, 0); tint.x.drawImage(m.c, 0, 0);
        tint.x.globalCompositeOperation = 'source-in'; tint.x.fillStyle = '#060b26'; tint.x.fillRect(0, 0, tint.c.width, tint.c.height);
        c.globalAlpha = 0.92; c.drawImage(tint.c, 0, 0); c.globalAlpha = 1;
      }
      c.restore();
      if (glyph === 'leaf') {   // vein in the core colour so the leaf never reads as a drop
        c.save(); c.translate(cx, cx); c.scale(gs, gs); c.rotate(-Math.PI / 4);
        c.strokeStyle = rgbStr(lighten(rgb, 0.1)); c.lineWidth = 0.13; c.beginPath(); c.moveTo(0, -0.72); c.lineTo(0, 0.78); c.stroke();
        c.restore();
      }
    }
    // specular glint: a glossy crescent top-left and a tiny hot dot
    c.save(); c.beginPath(); c.arc(cx, cx, r * 0.97, 0, TAU); c.clip();
    const sp = c.createLinearGradient(0, cx - r, 0, cx - r * 0.2);
    sp.addColorStop(0, 'rgba(255,255,255,0.85)'); sp.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sp; c.beginPath(); c.ellipse(cx - r * 0.28, cx - r * 0.5, r * 0.46, r * 0.26, -0.5, 0, TAU); c.fill();
    c.restore();
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(cx - r * 0.42, cx - r * 0.5, Math.max(1, r * 0.09), 0, TAU); c.fill();
    return s;
  }

  function zPath(c, x, y, s) { c.moveTo(x, y); c.lineTo(x + s, y); c.lineTo(x, y + s); c.lineTo(x + s, y + s); }

  function makeSleep(d) {
    const C = d + 4, s = mk(C, C); if (!s) return null;
    const c = s.x, r = d / 2, cx = C / 2;
    const g = c.createRadialGradient(cx - r * 0.3, cx - r * 0.3, 0, cx, cx, r);
    g.addColorStop(0, 'rgba(30,60,160,0.94)'); g.addColorStop(1, 'rgba(4,10,40,0.94)');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cx, r - 1, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(30,232,255,0.9)'; c.lineWidth = Math.max(1.4, d * 0.05);
    c.setLineDash([d * 0.1, d * 0.075]); c.beginPath(); c.arc(cx, cx, r - 1.4, 0, TAU); c.stroke(); c.setLineDash([]);
    c.strokeStyle = 'rgba(240,246,255,0.95)'; c.lineWidth = Math.max(1.4, d * 0.06); c.lineJoin = 'round'; c.lineCap = 'round';
    c.beginPath(); zPath(c, cx - r * 0.5, cx - r * 0.02, r * 0.4); zPath(c, cx + r * 0.02, cx - r * 0.4, r * 0.3); c.stroke();
    return s;
  }

  function jarPath(c, x, y, jw, jh, d) {
    const nw = jw * 0.74, nx = x + (jw - nw) / 2, neckH = d * 0.42, sh = d * 0.24, r = jw * 0.2;
    c.beginPath();
    c.moveTo(nx, y);
    c.lineTo(nx, y + neckH);
    c.quadraticCurveTo(x, y + neckH, x, y + neckH + sh);
    c.lineTo(x, y + jh - r);
    c.quadraticCurveTo(x, y + jh, x + r, y + jh);
    c.lineTo(x + jw - r, y + jh);
    c.quadraticCurveTo(x + jw, y + jh, x + jw, y + jh - r);
    c.lineTo(x + jw, y + neckH + sh);
    c.quadraticCurveTo(x + jw, y + neckH, nx + nw, y + neckH);
    c.lineTo(nx + nw, y);
  }

  // a gilded band with a royal-blue enamel inlay, cyan dots and a centre gem
  function goldBand(c, x, y, w, h, gemRgb) {
    c.fillStyle = goldGrad(c, 0, y, 0, y + h); c.beginPath(); rr(c, x, y, w, h, h * 0.35); c.fill();
    c.strokeStyle = 'rgba(255,255,240,0.95)'; c.lineWidth = Math.max(0.8, h * 0.1);
    c.beginPath(); c.moveTo(x + h * 0.3, y + h * 0.16); c.lineTo(x + w - h * 0.3, y + h * 0.16); c.stroke();
    const ih = h * 0.36, iy = y + (h - ih) / 2;
    const eg = c.createLinearGradient(0, iy, 0, iy + ih); eg.addColorStop(0, '#2f8cff'); eg.addColorStop(1, '#0a237a');
    c.fillStyle = eg; c.beginPath(); rr(c, x + h * 0.35, iy, w - h * 0.7, ih, ih / 2); c.fill();
    c.fillStyle = '#9ff8ff';
    const n = Math.max(2, Math.floor((w - h) / (h * 0.9)));
    for (let i = 0; i <= n; i++) { const px = x + h * 0.5 + (w - h) * i / n; c.beginPath(); c.arc(px, iy + ih / 2, ih * 0.32, 0, TAU); c.fill(); }
    if (gemRgb) gem(c, x + w / 2, y + h / 2, h * 0.42, gemRgb);
  }

  // the jar's halo: its outline stroked wide and faint several times (a cheap blur), in one colour
  function makeJarAura(jw, jh, d, pad, rgb) {
    const s = mk(jw + pad * 2, jh + pad * 2); if (!s) return null;
    const c = s.x; c.lineJoin = 'round';
    for (const [w, a] of [[pad * 1.9, 0.08], [pad * 1.3, 0.12], [pad * 0.8, 0.2], [pad * 0.4, 0.35]]) {
      jarPath(c, pad, pad, jw, jh, d); c.closePath(); c.strokeStyle = rgbStr(rgb, a); c.lineWidth = w; c.stroke();
    }
    return s;
  }

  function buildSprites() {
    spritesDirty = false; stats.spriteBuilds++;
    if (!PAL) buildPalette();
    const d = L ? L.d : 34, jw = L ? L.jw : 51, jh = L ? L.jh : 164;
    const S = { d: d, glow: [], core: [], pad: Math.ceil(Math.max(8, d * 0.3)), spark: [], bloom: [] };
    const cols = JL.COLORS || [];
    for (let i = 0; i < cols.length; i++) {
      const rgb = fcol(i);
      S.glow[i] = makeGlow(rgb, d * 2.3, i === 6 ? 0.62 : 0.8);
      S.core[i] = makeCore(rgb, cols[i].glyph, d);
    }
    S.halo = [];
    for (let i = 0; i < NSP; i++) { const rgb = spcol(i); S.spark[i] = makeSpark(rgb, 40); S.bloom[i] = makeBloom(rgb, 48, 0.95); S.halo[i] = makeGlow(i === 10 ? [255, 250, 225] : lighten(rgb, 0.25), 64, 0.8); }
    S.sleep = makeSleep(d);
    S.soft = makeGlow([255, 248, 226], 96, 0.9);
    S.gold = makeGlow(PAL.gold, 64, 0.9);
    S.warm = makeGlow(PAL.lantern, 64, 0.9);
    S.teal = makeGlow(PAL.tealHi, 64, 0.85);
    S.rays = makeRays(256, 16, PAL.goldHi, PAL.tealHi);
    S.raysW = makeRays(256, 22, [255, 255, 255], PAL.goldHi);
    const pad = S.pad, sw = jw + pad * 2, shh = jh + pad * 2;
    const nw = jw * 0.74, nx = pad + (jw - nw) / 2;
    // jar back: dark navy glass interior with a cyan glow pooled at the base
    S.jarBack = mk(sw, shh);
    if (S.jarBack) {
      const c = S.jarBack.x;
      jarPath(c, pad, pad, jw, jh, d); c.closePath();
      const g = c.createLinearGradient(pad, 0, pad + jw, 0);
      g.addColorStop(0, 'rgba(30,200,255,0.32)'); g.addColorStop(0.2, 'rgba(4,12,48,0.62)'); g.addColorStop(0.8, 'rgba(4,12,48,0.62)'); g.addColorStop(1, 'rgba(30,200,255,0.32)');
      c.fillStyle = g; c.fill();
      c.save(); jarPath(c, pad, pad, jw, jh, d); c.closePath(); c.clip();
      const bg2 = c.createRadialGradient(pad + jw / 2, pad + jh, 0, pad + jw / 2, pad + jh, jh * 0.6);
      bg2.addColorStop(0, 'rgba(30,232,255,0.34)'); bg2.addColorStop(1, 'rgba(30,232,255,0)');
      c.fillStyle = bg2; c.fillRect(0, 0, sw, shh);
      c.restore();
    }
    // jar front: bright rim light, specular streaks, gilded collar and foot
    S.jarFront = mk(sw, shh);
    if (S.jarFront) {
      const c = S.jarFront.x;
      c.lineJoin = 'round';
      jarPath(c, pad, pad, jw, jh, d); c.strokeStyle = 'rgba(30,232,255,0.42)'; c.lineWidth = Math.max(3, d * 0.13); c.stroke();
      jarPath(c, pad, pad, jw, jh, d); c.strokeStyle = 'rgba(190,250,255,0.98)'; c.lineWidth = Math.max(1.5, d * 0.05); c.stroke();
      c.save(); jarPath(c, pad, pad, jw, jh, d); c.closePath(); c.clip();
      // rim light down both walls
      const rl = c.createLinearGradient(pad, 0, pad + jw, 0);
      rl.addColorStop(0, 'rgba(120,240,255,0.55)'); rl.addColorStop(0.1, 'rgba(120,240,255,0)'); rl.addColorStop(0.9, 'rgba(47,102,255,0)'); rl.addColorStop(1, 'rgba(80,150,255,0.5)');
      c.fillStyle = rl; c.fillRect(0, 0, sw, shh);
      // gold foot band
      c.fillStyle = goldGrad(c, 0, pad + jh - d * 0.14, 0, pad + jh); c.fillRect(pad, pad + jh - d * 0.13, jw, d * 0.13);
      c.fillStyle = 'rgba(255,255,240,0.9)'; c.fillRect(pad, pad + jh - d * 0.13, jw, Math.max(0.8, d * 0.025));
      c.restore();
      const hx = pad + jw * 0.1, hy0 = pad + d * 0.78, hy1 = pad + jh - jw * 0.26;
      const g = c.createLinearGradient(0, hy0, 0, hy1);
      g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.45, 'rgba(255,255,255,0.32)'); g.addColorStop(1, 'rgba(255,255,255,0.06)');
      c.fillStyle = g; c.beginPath(); rr(c, hx, hy0, jw * 0.1, hy1 - hy0, jw * 0.05); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.32)'; c.beginPath(); rr(c, hx + jw * 0.15, hy0 + d * 0.1, jw * 0.035, (hy1 - hy0) * 0.45, jw * 0.02); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.22)'; c.beginPath(); rr(c, pad + jw * 0.83, pad + d * 0.95, jw * 0.055, jh * 0.38, jw * 0.03); c.fill();
      // shoulder glint star
      c.drawImage(makeSpark([255, 255, 255], 40).c, pad + jw * 0.2 - d * 0.17, pad + d * 0.62 - d * 0.17, d * 0.34, d * 0.34);
      // gilded collar round the neck
      goldBand(c, nx - d * 0.07, pad + d * 0.03, nw + d * 0.14, Math.max(5, d * 0.2), PAL.cyan);
    }
    S.jarAura = makeJarAura(jw, jh, d, pad, PAL.tealHi);
    S.jarAuraGold = makeJarAura(jw, jh, d, pad, PAL.goldHi);
    S.innerGlow = makeGlow(PAL.tealHi, Math.max(jw, jh * 0.6), 0.55);
    // jar silhouette (white) for flashes
    S.jarFlash = mk(sw, shh);
    if (S.jarFlash) { const c = S.jarFlash.x; jarPath(c, pad, pad, jw, jh, d); c.closePath(); c.fillStyle = '#ffffff'; c.fill(); }
    S.sheen = mk(Math.ceil(jw * 0.6), Math.ceil(jh * 1.3));
    if (S.sheen) {
      const c = S.sheen.x, w = S.sheen.w, h = S.sheen.h;
      const g = c.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.45, 'rgba(255,255,255,0.5)'); g.addColorStop(0.55, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    }
    // gilded dome lid for a finished jar (the knob shows the jar's colour, drawn per frame)
    const lw = nw * 1.16, lh = d * 0.56;
    S.cork = mk(lw + 6, lh + 6);
    if (S.cork) {
      const c = S.cork.x, x0 = 3, y0 = 3, bandH = lh * 0.42, domeH = lh - bandH;
      c.fillStyle = goldGrad(c, x0, 0, x0 + lw, 0);
      c.beginPath(); c.moveTo(x0 + lw * 0.1, y0 + domeH); c.bezierCurveTo(x0 + lw * 0.12, y0 + domeH * 0.1, x0 + lw * 0.88, y0 + domeH * 0.1, x0 + lw * 0.9, y0 + domeH); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(255,255,240,0.95)'; c.lineWidth = Math.max(1, d * 0.03);
      c.beginPath(); c.moveTo(x0 + lw * 0.22, y0 + domeH * 0.78); c.quadraticCurveTo(x0 + lw * 0.3, y0 + domeH * 0.3, x0 + lw * 0.46, y0 + domeH * 0.24); c.stroke();
      // filigree scrolls on the dome
      c.strokeStyle = 'rgba(255,150,0,0.9)'; c.lineWidth = Math.max(0.8, d * 0.022);
      for (const sx of [-1, 1]) { c.beginPath(); c.arc(x0 + lw / 2 + sx * lw * 0.2, y0 + domeH * 0.7, domeH * 0.18, sx > 0 ? Math.PI : 0, sx > 0 ? TAU : Math.PI, sx < 0); c.stroke(); }
      goldBand(c, x0, y0 + domeH - 1, lw, bandH, null);
    }
    // dew-stuck lid: frosted glass dome with droplets and a gold rim
    const lw2 = nw * 1.16, lh2 = d * 0.38;
    S.lid = mk(lw2 + 6, lh2 + 6);
    if (S.lid) {
      const c = S.lid.x;
      const g = c.createLinearGradient(0, 3, 0, 3 + lh2);
      g.addColorStop(0, 'rgba(240,252,255,0.97)'); g.addColorStop(1, 'rgba(150,220,245,0.92)');
      c.fillStyle = g; c.beginPath();
      c.moveTo(3, 3 + lh2); c.lineTo(3, 3 + lh2 * 0.55); c.quadraticCurveTo(3, 3, 3 + lw2 * 0.5, 3); c.quadraticCurveTo(3 + lw2, 3, 3 + lw2, 3 + lh2 * 0.55); c.lineTo(3 + lw2, 3 + lh2); c.closePath(); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = goldGrad(c, 0, 3 + lh2 * 0.78, 0, 3 + lh2); c.fillRect(3, 3 + lh2 * 0.78, lw2, lh2 * 0.22);
      c.fillStyle = 'rgba(255,255,255,0.98)';
      const drops = [[0.22, 0.45, 0.07], [0.5, 0.3, 0.055], [0.74, 0.5, 0.075], [0.38, 0.66, 0.045], [0.88, 0.62, 0.04]];
      for (const p of drops) { c.beginPath(); c.arc(3 + lw2 * p[0], 3 + lh2 * p[1], d * p[2], 0, TAU); c.fill(); }
      c.fillStyle = 'rgba(60,150,220,0.55)';
      for (const p of drops) { c.beginPath(); c.arc(3 + lw2 * p[0] + d * p[2] * 0.3, 3 + lh2 * p[1] + d * p[2] * 0.35, d * p[2] * 0.45, 0, TAU); c.fill(); }
    }
    // frost overlay on a locked jar's glass
    S.frost = mk(sw, shh);
    if (S.frost) {
      const c = S.frost.x;
      jarPath(c, pad, pad, jw, jh, d); c.closePath();
      const g = c.createLinearGradient(0, pad, 0, pad + jh);
      g.addColorStop(0, 'rgba(226,248,255,0.5)'); g.addColorStop(0.45, 'rgba(200,240,255,0.16)'); g.addColorStop(1, 'rgba(200,240,255,0.05)');
      c.fillStyle = g; c.fill();
      const rnd = rng(99);
      c.fillStyle = 'rgba(240,252,255,0.85)';
      for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(pad + jw * (0.12 + rnd() * 0.76), pad + d * 0.7 + rnd() * jh * 0.45, d * (0.025 + rnd() * 0.03), 0, TAU); c.fill(); }
    }
    // ornate shelves, one sprite per shelf width in this layout
    S.shelf = {};
    if (L) for (const sh of L.shelves) { const k = Math.round(sh.x1 - sh.x0); if (!S.shelf[k]) S.shelf[k] = makeShelf(sh.x1 - sh.x0, d); }
    buildGrannySprites(S);
    SPR = S;
  }

  // shelf: deep royal-blue enamel board between bright gold trims, cyan and blue jewel studs, gold scallops, gem finials
  function makeShelf(w, d) {
    const bh = Math.max(7, d * 0.26), cap = bh * 0.7, padX = cap + 4, padT = Math.ceil(bh * 0.9), sc = d * 0.12;
    const s = mk(w + padX * 2, padT + bh + sc + bh * 1.6); if (!s) return null;
    s.ox = padX; s.oy = padT;
    const c = s.x, x0 = padX, y0 = padT;
    // cyan under-glow
    const ug = c.createRadialGradient(x0 + w / 2, y0 + bh, 0, x0 + w / 2, y0 + bh, w * 0.55);
    ug.addColorStop(0, 'rgba(30,232,255,0.4)'); ug.addColorStop(1, 'rgba(30,232,255,0)');
    c.save(); c.translate(0, y0 + bh); c.scale(1, 0.22); c.translate(0, -(y0 + bh)); c.fillStyle = ug; c.fillRect(0, y0 - w * 0.6, s.w, w * 1.6); c.restore();
    // enamel board
    const eg = c.createLinearGradient(0, y0, 0, y0 + bh);
    eg.addColorStop(0, '#7ff4ff'); eg.addColorStop(0.18, '#2f66ff'); eg.addColorStop(0.62, '#1238b0'); eg.addColorStop(1, '#06144a');
    c.fillStyle = eg; c.beginPath(); rr(c, x0, y0, w, bh, bh * 0.3); c.fill();
    // gold trims
    const tH = Math.max(1.8, bh * 0.22);
    c.fillStyle = goldGrad(c, 0, y0 - tH * 0.3, 0, y0 + tH); c.beginPath(); rr(c, x0 - 1, y0 - tH * 0.3, w + 2, tH, tH / 2); c.fill();
    c.fillStyle = goldGrad(c, 0, y0 + bh - tH * 0.7, 0, y0 + bh + tH * 0.3); c.beginPath(); rr(c, x0 - 1, y0 + bh - tH * 0.7, w + 2, tH, tH / 2); c.fill();
    c.fillStyle = 'rgba(255,255,245,0.95)'; c.fillRect(x0 + 2, y0 - tH * 0.3 + 0.5, w - 4, Math.max(0.7, tH * 0.25));
    // engraved studs: gold diamonds alternating with cyan and electric-blue gems
    const midY = y0 + bh * 0.52, step = Math.max(10, d * 0.5), n = Math.max(2, Math.round((w - cap * 2) / step));
    for (let i = 0; i <= n; i++) {
      const px = x0 + cap + (w - cap * 2) * i / n;
      if (i % 2) gem(c, px, midY, bh * 0.17, (i % 4 === 1) ? PAL.cyan : [120, 170, 255]);
      else {
        c.fillStyle = goldGrad(c, 0, midY - bh * 0.2, 0, midY + bh * 0.2);
        c.beginPath(); c.moveTo(px, midY - bh * 0.22); c.lineTo(px + bh * 0.16, midY); c.lineTo(px, midY + bh * 0.22); c.lineTo(px - bh * 0.16, midY); c.closePath(); c.fill();
      }
    }
    // hanging scallops
    c.strokeStyle = '#ffc21a'; c.lineWidth = Math.max(1, d * 0.03);
    const sN = Math.max(3, Math.round(w / (d * 0.42))), sw2 = w / sN;
    for (let i = 0; i < sN; i++) {
      const cx2 = x0 + sw2 * (i + 0.5);
      c.beginPath(); c.arc(cx2, y0 + bh + tH * 0.2, sw2 * 0.42, 0.15, Math.PI - 0.15); c.stroke();
      c.fillStyle = (i % 2) ? '#9ff8ff' : '#ffe066'; c.beginPath(); c.arc(cx2, y0 + bh + tH * 0.2 + sw2 * 0.42 + 1.4, Math.max(1, d * 0.03), 0, TAU); c.fill();
    }
    // gem finials at both ends
    for (const ex of [x0, x0 + w]) {
      c.fillStyle = goldGrad(c, 0, y0 - cap * 0.3, 0, y0 + bh + cap * 0.3); c.beginPath(); c.arc(ex, y0 + bh / 2, cap, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,255,240,0.9)'; c.lineWidth = 1; c.stroke();
      gem(c, ex, y0 + bh / 2, cap * 0.55, PAL.cyan);
    }
    return s;
  }

  function buildGrannySprites(S) {
    // Granny Moon's face
    const G0 = L ? L.tg.granny : pickTop(4).granny;
    const gr = G0.r;
    S.gr = gr;
    S.face = mk(gr * 4, gr * 4);
    if (S.face) {
      const c = S.face.x, cx = gr * 2, cy = gr * 2;
      const gg = c.createRadialGradient(cx, cy, gr * 0.85, cx, cy, gr * 2);
      gg.addColorStop(0, 'rgba(255,224,102,0.85)'); gg.addColorStop(0.3, 'rgba(255,170,0,0.32)'); gg.addColorStop(0.65, 'rgba(255,150,0,0.08)'); gg.addColorStop(1, 'rgba(255,150,0,0)');
      c.fillStyle = gg; c.fillRect(0, 0, gr * 4, gr * 4);
      // hair bun with a cyan jewelled pin
      c.fillStyle = '#ffe680'; c.beginPath(); c.arc(cx + gr * 0.05, cy - gr * 0.95, gr * 0.27, 0, TAU); c.fill();
      c.strokeStyle = '#1ee8ff'; c.lineWidth = gr * 0.07; c.lineCap = 'round';
      c.beginPath(); c.moveTo(cx - gr * 0.24, cy - gr * 1.14); c.lineTo(cx + gr * 0.32, cy - gr * 0.84); c.stroke();
      gem(c, cx + gr * 0.36, cy - gr * 0.82, gr * 0.09, PAL.cyan);
      const fg = c.createRadialGradient(cx - gr * 0.3, cy - gr * 0.35, gr * 0.1, cx, cy, gr);
      fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.45, '#fff4c2'); fg.addColorStop(0.85, '#ffdb5c'); fg.addColorStop(1, '#ffc21a');
      c.fillStyle = fg; c.beginPath(); c.arc(cx, cy, gr, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,240,170,0.98)'; c.lineWidth = Math.max(1.2, gr * 0.05); c.beginPath(); c.arc(cx, cy, gr - gr * 0.025, 0, TAU); c.stroke();
      c.fillStyle = 'rgba(255,170,0,0.2)';
      c.beginPath(); c.arc(cx + gr * 0.52, cy - gr * 0.48, gr * 0.14, 0, TAU); c.fill();
      c.beginPath(); c.arc(cx - gr * 0.6, cy + gr * 0.55, gr * 0.1, 0, TAU); c.fill();
      c.beginPath(); c.arc(cx + gr * 0.22, cy + gr * 0.72, gr * 0.07, 0, TAU); c.fill();
      c.beginPath(); c.arc(cx - gr * 0.2, cy - gr * 0.7, gr * 0.06, 0, TAU); c.fill();
      for (const sx of [-1, 1]) {
        const ch = c.createRadialGradient(cx + sx * gr * 0.52, cy + gr * 0.26, 0, cx + sx * gr * 0.52, cy + gr * 0.26, gr * 0.25);
        ch.addColorStop(0, 'rgba(255,120,30,0.22)'); ch.addColorStop(1, 'rgba(255,120,30,0)');
        c.fillStyle = ch; c.beginPath(); c.arc(cx + sx * gr * 0.52, cy + gr * 0.26, gr * 0.25, 0, TAU); c.fill();
      }
    }
    S.lidCol = '#ffab14';          // rich orange-gold eyelids with a navy edge: they read clearly on the white-gold face
    // gilded ring that carries the move beads, open at the bottom for the badge, with scroll ends
    const br = G0.beadR, R0 = G0.ringR, gap = G0.gapHalf, z = Math.ceil((R0 + br * 4) * 2);
    S.ring = mk(z, z);
    if (S.ring) {
      const c = S.ring.x, m = z / 2, a0 = Math.PI / 2 + gap, a1 = Math.PI / 2 - gap + TAU;
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(255,194,26,0.38)'; c.lineWidth = br * 2.6; c.beginPath(); c.arc(m, m, R0, a0, a1); c.stroke();
      c.strokeStyle = goldGrad(c, 0, m - R0, 0, m + R0); c.lineWidth = Math.max(1.6, br * 0.9); c.beginPath(); c.arc(m, m, R0, a0, a1); c.stroke();
      c.strokeStyle = 'rgba(255,255,240,0.85)'; c.lineWidth = Math.max(0.6, br * 0.25); c.beginPath(); c.arc(m, m, R0 - br * 0.6, a0, a1); c.stroke();
      c.strokeStyle = 'rgba(30,232,255,0.85)'; c.beginPath(); c.arc(m, m, R0 + br * 0.7, a0, a1); c.stroke();
      // scroll ends beside the badge
      c.strokeStyle = '#ffc21a'; c.lineWidth = Math.max(1.2, br * 0.55);
      for (const a of [a0, a1]) {
        const ex = m + Math.cos(a) * R0, ey = m + Math.sin(a) * R0, sx = Math.cos(a) > 0 ? 1 : -1;
        c.beginPath(); c.arc(ex - sx * br * 1.1, ey + br * 0.9, br * 1.2, -Math.PI / 2, sx > 0 ? Math.PI * 0.9 : Math.PI * 0.1, sx < 0); c.stroke();
      }
    }
    S.gRays = makeRays(Math.ceil(R0 * 3.4), 24, PAL.goldHi, PAL.tealHi);
    // move beads: jewels set in gold. lit (gold), low (ruby, last two moves) and spent (empty socket)
    const bead = (rgb, glowA) => {
      const zz = Math.ceil(br * 7), b = mk(zz, zz); if (!b) return null;
      const c = b.x, m = zz / 2;
      const g = c.createRadialGradient(m, m, 0, m, m, m);
      g.addColorStop(0, rgbStr(lighten(rgb, 0.4), glowA)); g.addColorStop(0.3, rgbStr(rgb, glowA * 0.5)); g.addColorStop(0.65, rgbStr(rgb, glowA * 0.12)); g.addColorStop(1, rgbStr(rgb, 0));
      c.fillStyle = g; c.fillRect(0, 0, zz, zz);
      gem(c, m, m, br, rgb);
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(m - br * 0.35, m - br * 0.38, br * 0.28, 0, TAU); c.fill();
      return b;
    };
    S.bead = bead([255, 194, 26], 0.95);
    S.beadLow = bead(PAL.error, 0.95);
    S.beadDim = mk(Math.ceil(br * 7), Math.ceil(br * 7));
    if (S.beadDim) {
      const c = S.beadDim.x, m = S.beadDim.w / 2;
      c.fillStyle = 'rgba(3,8,32,0.9)'; c.beginPath(); c.arc(m, m, br * 0.85, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(30,232,255,0.6)'; c.lineWidth = Math.max(1, br * 0.3); c.beginPath(); c.arc(m, m, br * 0.85, 0, TAU); c.stroke();
    }
  }

  // ---------------------------------------------------------------- background (sky, stars, moon, constellations, hamlet)
  const CONST = [
    { box: [0.03, 0.08, 0.34, 0.34], st: [[0, 0.3], [0.18, 0.16], [0.34, 0.18], [0.5, 0.3], [0.52, 0.66], [0.86, 0.74], [0.9, 0.36]], ln: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
    { box: [0.36, 0.02, 0.3, 0.26], st: [[0, 0.2], [0.25, 0.8], [0.5, 0.42], [0.75, 0.95], [1, 0.12]], ln: [[0, 1], [1, 2], [2, 3], [3, 4]] },
    { box: [0.1, 0.5, 0.24, 0.48], st: [[0.12, 0.08], [0.82, 0.14], [0.38, 0.52], [0.5, 0.49], [0.62, 0.46], [0.2, 0.98], [0.9, 0.92], [0.47, -0.1]], ln: [[0, 7], [7, 1], [0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6]] },
    { box: [0.42, 0.42, 0.24, 0.5], st: [[0.5, 0], [0.5, 0.36], [0.5, 0.66], [0.53, 1], [0.04, 0.26], [0.96, 0.5]], ln: [[0, 1], [1, 2], [2, 3], [4, 1], [1, 5]] },
    { box: [0.74, 0.5, 0.18, 0.42], st: [[0.3, 0], [0.04, 0.2], [0.46, 0.36], [0.82, 0.34], [0.92, 0.92], [0.56, 0.95]], ln: [[0, 1], [0, 2], [2, 3], [3, 4], [4, 5], [5, 2]] }
  ];
  // lane placement on the home hamlet: [x (0..1 of stage), ground y (0..1 of hamlet area), scale]
  const LANE_HOME = [[0.27, 0.8, 1.06], [0.75, 0.82, 1.06], [0.79, 0.5, 0.8], [0.21, 0.48, 0.8], [0.5, 0.17, 0.64]];

  function hamletArea() {
    // Overseer fix: on home, fit the hamlet between the DOM bars so the bottom bar never covers lane 1.
    const yBot = scene === 'home' ? Math.max(H * 0.55, H - insets.bottom + 6) : H;
    const top = scene === 'home' ? insets.top + (yBot - insets.top) * 0.3 : H * 0.4;
    const hh = yBot - top;
    const u = Math.min(W / 360, hh / 384) || 1;
    const sw = Math.min(W, 620 * u), sx = (W - sw) / 2;
    return { top: top, hh: hh, u: u, sw: sw, sx: sx };
  }

  function ensureBg() {
    const cw = Math.ceil(W * DPR), ch = Math.ceil(H * DPR);
    if (!bg || bg.c.width !== cw || bg.c.height !== ch) bg = mk(W, H);
    else { bg.x.setTransform(DPR, 0, 0, DPR, 0, 0); bg.w = W; bg.h = H; }
  }

  function glareOffCount() { let n = 0; for (let i = 0; i < 5; i++) if ((hamlet.lanes[i] | 0) >= 5) n++; return n; }

  function buildBg() {
    bgDirty = false; stats.bgBuilds++;
    if (!PAL) buildPalette();
    if (!SPR) buildSprites();
    ensureBg(); if (!bg) return;
    const c = bg.x;
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, W, H);
    const home = scene === 'home';
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgbStr(PAL.top));
    g.addColorStop(home ? 0.38 : 0.45, rgbStr(PAL.mid));
    g.addColorStop(home ? 0.62 : 0.74, rgbStr(mix(PAL.mid, PAL.violet, 0.2)));
    g.addColorStop(1, rgbStr(PAL.hor));
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // restrained glow in electric blue and cyan (added light, never muddy)
    c.globalCompositeOperation = 'screen';
    const neb = (x, y, r, rgb, a) => {
      const ng = c.createRadialGradient(x, y, 0, x, y, r);
      ng.addColorStop(0, rgbStr(rgb, a)); ng.addColorStop(0.5, rgbStr(rgb, a * 0.35)); ng.addColorStop(1, rgbStr(rgb, 0));
      c.fillStyle = ng; c.fillRect(x - r, y - r, r * 2, r * 2);
    };
    const R = Math.max(W, H);
    neb(W * 0.12, H * 0.2, R * 0.42, PAL.violet, 0.2);
    neb(W * 0.95, H * 0.38, R * 0.34, PAL.cyan, 0.08);
    neb(W * 0.5, H * 0.98, R * 0.55, PAL.cyan, 0.16);
    neb(W * 0.32, H * 0.62, R * 0.3, [30, 70, 255], 0.2);
    c.globalCompositeOperation = 'source-over';

    // static stars: a dense field, tinted, with brighter glowing ones; more with each lamp switched off
    const ha = hamletArea();
    const skyBottom = home ? ha.top + ha.hh * 0.2 : H * 0.86;
    const area = Math.max(1, W * H / (360 * 640));
    const nStars = Math.min(520, Math.round((90 + glareOffCount() * 22) * area));
    const rnd = rng(1234);
    const tints = [[255, 255, 255], [190, 250, 255], [255, 236, 160], [200, 225, 255], [170, 200, 255]];
    for (let i = 0; i < nStars; i++) {
      const x = rnd() * W, y = rnd() * skyBottom, s = 0.5 + rnd() * 1.2, a = (0.35 + rnd() * 0.6) * (1 - y / skyBottom * 0.45);
      c.fillStyle = rgbStr(tints[i % 5], a); c.fillRect(x, y, s, s);
      if (i % 9 === 0) { c.globalAlpha = a * 0.8; blitC(c, SPR.soft, x, y, 0.1 + rnd() * 0.1); c.globalAlpha = 1; }
    }
    // twinkle set: sparkle stars that pulse with a cross flare
    const tr = rng(77), TN = 44;
    tw = { n: TN, x: new Float32Array(TN), y: new Float32Array(TN), s: new Float32Array(TN), p: new Float32Array(TN), c: new Uint8Array(TN) };
    for (let i = 0; i < TN; i++) {
      tw.x[i] = tr() * W; tw.y[i] = (home ? insets.top * 0.4 : insets.top * 0.6) + tr() * (skyBottom * (home ? 0.85 : 0.8));
      tw.s[i] = 0.22 + tr() * 0.36; tw.p[i] = tr() * TAU; tw.c[i] = [10, 8, 7, 8, 10, 11][i % 6];
    }
    tw.count = Math.min(TN, 22 + glareOffCount() * 4);

    if (home) {
      // constellations restored
      const sy0 = insets.top + 6, sh = Math.max(80, ha.top + ha.hh * 0.12 - sy0), sw = Math.min(W, 640), sx0 = (W - sw) / 2;
      for (let k = 0; k < 5; k++) if ((hamlet.lanes[k] | 0) >= 6) drawConstellation(c, k, sx0, sy0, sw, sh);
      const mr = clamp(W * 0.075, 20, 44);
      drawMoonDisc(c, sx0 + sw * 0.86, sy0 + sh * 0.2 + mr * 0.4, mr);
      drawHamletHome(c, ha);
    } else {
      const tg = L ? L.tg : pickTop(4);
      drawMoonDisc(c, tg.moon.cx, tg.moon.cy, tg.moon.r);
      // the hamlet strip goes on its own layer so the dawn glow can rise behind the silhouettes
      const ss = clamp(W / 360, 0.8, 1.7) * 0.6;
      frontY = Math.max(0, Math.floor(H - insets.bottom * 0.45 - 140 * ss));
      const fh = Math.max(1, H - frontY);
      if (!bgFront || bgFront.w !== W || bgFront.h !== fh || bgFront.c.width !== Math.ceil(W * DPR)) bgFront = mk(W, fh);
      if (bgFront) {
        const f = bgFront.x;
        f.setTransform(DPR, 0, 0, DPR, 0, 0); f.globalAlpha = 1; f.globalCompositeOperation = 'source-over';
        f.clearRect(0, 0, W, fh);
        f.translate(0, -frontY);
        f.globalAlpha = 0.8; drawHamletStrip(f); f.globalAlpha = 1;
        f.setTransform(DPR, 0, 0, DPR, 0, 0);
      } else { c.globalAlpha = 0.8; drawHamletStrip(c); c.globalAlpha = 1; }
    }
    // vignette that frames the play area
    const vg = c.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.45, W / 2, H * 0.5, Math.hypot(W, H) * 0.62);
    vg.addColorStop(0, 'rgba(1,3,14,0)'); vg.addColorStop(1, 'rgba(1,3,14,0.66)');
    c.fillStyle = vg; c.fillRect(0, 0, W, H);
    if (!home) drawFrame(c);
    buildAurora();
    dawnDirty = true;
    dirty = true;
  }

  // gilded frame down both sides of the play area (behind everything, in the thin margin outside the jars)
  function drawFrame(c) {
    const y0 = insets.top + 10, y1 = H - insets.bottom - 10;
    if (y1 - y0 < 80) return;
    for (const side of [-1, 1]) {
      const x = side < 0 ? 3.5 : W - 3.5;
      c.strokeStyle = goldGrad(c, 0, y0, 0, y1); c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(x, y0 + 14); c.lineTo(x, y1 - 14); c.stroke();
      c.strokeStyle = 'rgba(30,232,255,0.6)'; c.lineWidth = 0.8;
      c.beginPath(); c.moveTo(x - side * 2.6, y0 + 22); c.lineTo(x - side * 2.6, y1 - 22); c.stroke();
      // scroll curls at both ends and small jewels along the rail
      c.strokeStyle = '#ffc21a'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(x + side * -6, y0 + 14, 6, side < 0 ? Math.PI : 0, side < 0 ? Math.PI * 1.9 : -Math.PI * 0.9, side > 0); c.stroke();
      c.beginPath(); c.arc(x + side * -6, y1 - 14, 6, side < 0 ? Math.PI : 0, side < 0 ? Math.PI * 0.1 : Math.PI * 0.9, side < 0); c.stroke();
      const n = Math.max(2, Math.floor((y1 - y0) / 70));
      for (let i = 1; i < n; i++) {
        const yy = y0 + (y1 - y0) * i / n;
        c.fillStyle = goldGrad(c, 0, yy - 5, 0, yy + 5);
        c.beginPath(); c.moveTo(x, yy - 5); c.lineTo(x + 3, yy); c.lineTo(x, yy + 5); c.lineTo(x - 3, yy); c.closePath(); c.fill();
        c.fillStyle = i % 2 ? rgbStr(PAL.goldHi) : rgbStr(PAL.tealHi); c.beginPath(); c.arc(x, yy, 1.3, 0, TAU); c.fill();
      }
    }
  }

  // aurora: soft ribbons of cyan and electric-blue light across the upper sky, on their own layer so they
  // can breathe and drift each frame with one drawImage
  let aurora = null;
  function buildAurora() {
    const ah = Math.ceil(H * 0.62);
    aurora = mk(W, ah); if (!aurora) return;
    const c = aurora.x;
    c.globalCompositeOperation = 'lighter';
    if ('filter' in c) c.filter = 'blur(' + Math.max(2, Math.round(ah * 0.025)) + 'px)';
    const ribbon = (yb, amp, thick, waves, ph, rgbA, rgbB, a) => {
      const N = 48;
      const lg = c.createLinearGradient(0, 0, W, 0);
      lg.addColorStop(0, rgbStr(rgbA, 0)); lg.addColorStop(0.2, rgbStr(rgbA, a)); lg.addColorStop(0.55, rgbStr(mix(rgbA, rgbB, 0.5), a)); lg.addColorStop(0.85, rgbStr(rgbB, a)); lg.addColorStop(1, rgbStr(rgbB, 0));
      for (let layer = 0; layer < 3; layer++) {
        const tk = thick * (1 - layer * 0.3);
        c.globalAlpha = 0.45 + layer * 0.2;
        c.beginPath();
        for (let i = 0; i <= N; i++) { const x = i / N * W, y = yb + Math.sin(i / N * TAU * waves + ph) * amp + Math.sin(i / N * TAU * waves * 2.3 + ph * 1.7) * amp * 0.3; if (i) c.lineTo(x, y - tk * 0.2); else c.moveTo(x, y - tk * 0.2); }
        for (let i = N; i >= 0; i--) { const x = i / N * W, y = yb + Math.sin(i / N * TAU * waves + ph + 0.4) * amp * 1.1 + tk; c.lineTo(x, y); }
        c.closePath();
        c.fillStyle = lg; c.fill();
      }
      c.globalAlpha = 1;
    };
    const top = insets.top;
    ribbon(top + ah * 0.12, ah * 0.05, ah * 0.16, 1.2, 0.3, PAL.cyan, PAL.violet, 0.15);
    ribbon(top + ah * 0.26, ah * 0.07, ah * 0.12, 0.9, 2.1, PAL.violet, [0, 170, 255], 0.11);
    ribbon(top + ah * 0.05, ah * 0.04, ah * 0.1, 1.6, 4.0, PAL.tealHi, [40, 110, 255], 0.09);
    c.globalCompositeOperation = 'source-over';
    if ('filter' in c) c.filter = 'none';
  }
  function drawAurora(c, T) {
    if (!aurora) return;
    const fade = scene === 'home' ? 1 : 1 - 0.8 * dawnAmt;
    if (fade <= 0.02) return;
    c.globalCompositeOperation = 'lighter';
    if (reduced) { c.globalAlpha = 0.75 * fade; c.drawImage(aurora.c, 0, 0, aurora.w, aurora.h); }
    else {
      // one draw: the ribbons breathe, drift sideways and stretch a little
      c.globalAlpha = (0.78 + 0.22 * Math.sin(T * 0.45)) * fade;
      const st = 1.06 + 0.04 * Math.sin(T * 0.21);
      c.drawImage(aurora.c, -W * 0.03 + Math.sin(T * 0.13) * W * 0.05, Math.sin(T * 0.17) * 4, aurora.w * st, aurora.h);
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }

  function drawConstellation(c, k, sx0, sy0, sw, sh) {
    const C = CONST[k], bx = sx0 + C.box[0] * sw, by = sy0 + C.box[1] * sh, bw = C.box[2] * sw, bh = C.box[3] * sh;
    const P = C.st.map(p => [bx + p[0] * bw, by + p[1] * bh]);
    c.strokeStyle = 'rgba(30,232,255,0.6)'; c.lineWidth = 1.2;
    c.beginPath();
    for (const l of C.ln) { c.moveTo(P[l[0]][0], P[l[0]][1]); c.lineTo(P[l[1]][0], P[l[1]][1]); }
    c.stroke();
    for (let i = 0; i < P.length; i++) {
      blitC(c, SPR.soft, P[i][0], P[i][1], 0.22);
      c.fillStyle = '#fffbea'; c.beginPath(); c.arc(P[i][0], P[i][1], 1.6 + ((i * 7 + k) % 3) * 0.45, 0, TAU); c.fill();
    }
  }

  function drawMoonDisc(c, cx, cy, r) {
    const il = clamp(moon.illumination === undefined ? 0.5 : moon.illumination, 0, 1);
    c.globalAlpha = 0.5 + 0.5 * il; blitC(c, SPR.soft, cx, cy, r * 6.4 / 96); blitC(c, SPR.teal, cx, cy, r * 4 / 64); c.globalAlpha = 1;
    c.fillStyle = 'rgba(120,170,255,0.22)';
    c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
    if (il < 0.01) { c.strokeStyle = 'rgba(220,230,250,0.35)'; c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke(); return; }
    c.save();
    c.translate(cx, cy);
    if (!moon.waxing) c.scale(-1, 1);          // waxing: lit on the right (northern hemisphere view)
    const a = Math.max(0.01, r * Math.abs(2 * il - 1));
    c.beginPath();
    c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
    if (il < 0.5) c.ellipse(0, 0, a, r, 0, Math.PI / 2, -Math.PI / 2, true);
    else c.ellipse(0, 0, a, r, 0, Math.PI / 2, Math.PI * 1.5, false);
    c.closePath();
    const mg = c.createRadialGradient(-r * 0.2, -r * 0.3, r * 0.1, 0, 0, r);
    mg.addColorStop(0, '#ffffff'); mg.addColorStop(1, '#d6e4ff');
    c.fillStyle = mg; c.fill();
    c.clip();
    c.fillStyle = 'rgba(150,162,190,0.22)';
    c.beginPath(); c.arc(r * 0.3, -r * 0.25, r * 0.2, 0, TAU); c.fill();
    c.beginPath(); c.arc(-r * 0.35, r * 0.3, r * 0.16, 0, TAU); c.fill();
    c.beginPath(); c.arc(r * 0.15, r * 0.5, r * 0.1, 0, TAU); c.fill();
    c.restore();
  }

  function smoothHill(c, pts, bottom) {
    c.beginPath(); c.moveTo(pts[0][0], bottom); c.lineTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      c.quadraticCurveTo(p[0], p[1], mx, my);
    }
    const last = pts[pts.length - 1];
    c.lineTo(last[0], last[1]); c.lineTo(last[0], bottom); c.closePath(); c.fill();
  }

  function drawHamletHome(c, ha) {
    const t = ha.top, hh = ha.hh, sx = ha.sx, sw = ha.sw, u = ha.u;
    const P = LANE_HOME.map(p => [sx + p[0] * sw, t + p[1] * hh, p[2] * u]);
    const homeWin = [];
    // far hill with Hilltop on its crest
    c.fillStyle = rgbStr(PAL.far);
    smoothHill(c, [[-10, t + hh * 0.36], [sx + sw * 0.18, t + hh * 0.3], [P[4][0] - 70 * P[4][2], P[4][1]], [P[4][0] + 70 * P[4][2], P[4][1]], [sx + sw * 0.84, t + hh * 0.31], [W + 10, t + hh * 0.36]], H);
    // a winding footpath up the far hill and a few trees along its flanks
    c.strokeStyle = rgbStr(mix(PAL.far, PAL.hor, 0.22)); c.lineWidth = 2.2 * u; c.lineCap = 'round';
    c.beginPath(); c.moveTo(sx + sw * 0.5, t + hh * 0.62); c.bezierCurveTo(sx + sw * 0.36, t + hh * 0.5, sx + sw * 0.62, t + hh * 0.36, sx + sw * 0.46, P[4][1] + 2);
    c.stroke();
    c.fillStyle = rgbStr(PAL.far);
    const trees = [[0.08, 0.335, 9], [0.13, 0.32, 7], [0.3, 0.255, 8], [0.34, 0.235, 6], [0.66, 0.24, 7], [0.7, 0.255, 9], [0.9, 0.325, 8], [0.95, 0.335, 6]];
    for (const tr of trees) {
      const x = sx + sw * tr[0], y = t + hh * tr[1] + 2, r = tr[2] * u;
      c.fillRect(x - 0.8 * u, y - r * 1.2, 1.6 * u, r * 1.2);
      if (tr[2] % 2) { c.beginPath(); c.moveTo(x - r * 0.7, y - r * 0.6); c.lineTo(x, y - r * 2.6); c.lineTo(x + r * 0.7, y - r * 0.6); c.closePath(); c.fill(); }
      else { c.beginPath(); c.arc(x, y - r * 1.5, r * 0.85, 0, TAU); c.fill(); }
    }
    drawLane(c, 4, P[4][0], P[4][1], P[4][2], rgbStr(PAL.far), homeWin);
    c.fillStyle = rgbStr(PAL.midHill);
    smoothHill(c, [[-10, t + hh * 0.53], [P[3][0] - 85 * P[3][2], P[3][1]], [P[3][0] + 85 * P[3][2], P[3][1]], [sx + sw * 0.5, t + hh * 0.6], [P[2][0] - 85 * P[2][2], P[2][1]], [P[2][0] + 85 * P[2][2], P[2][1]], [W + 10, t + hh * 0.55]], H);
    drawLane(c, 3, P[3][0], P[3][1], P[3][2], rgbStr(PAL.midHill), homeWin);
    drawLane(c, 2, P[2][0], P[2][1], P[2][2], rgbStr(PAL.midHill), homeWin);
    c.fillStyle = rgbStr(PAL.front);
    smoothHill(c, [[-10, t + hh * 0.86], [P[0][0] - 95 * P[0][2], P[0][1]], [P[0][0] + 95 * P[0][2], P[0][1]], [sx + sw * 0.5, t + hh * 0.87], [P[1][0] - 95 * P[1][2], P[1][1]], [P[1][0] + 95 * P[1][2], P[1][1]], [W + 10, t + hh * 0.85]], H);
    drawLane(c, 0, P[0][0], P[0][1], P[0][2], rgbStr(PAL.front), homeWin);
    drawLane(c, 1, P[1][0], P[1][1], P[1][2], rgbStr(PAL.front), homeWin);
    // Build 5: a window that has just been lit gets its own moment of glory (glow, ring and sparks).
    {
      const now = {};
      homeWin.forEach((w, i) => { if (w.lit) now[w.lane + ':' + i] = w; });
      if (homeLit && litCelebrate) for (const k in now) if (!homeLit[k]) celebrateWindow(now[k].x, now[k].y, u);
      homeLit = now; litCelebrate = false;
    }
    // the night-keeper with a lantern on the path
    const kx = sx + sw * 0.5, ky = t + hh * 0.87, ks = u;
    blitC(c, SPR.warm, kx + 7 * ks, ky - 9 * ks, 0.5 * ks);
    c.fillStyle = rgbStr(PAL.front);
    c.beginPath(); c.arc(kx, ky - 15 * ks, 3 * ks, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(kx - 4.5 * ks, ky); c.lineTo(kx - 2.5 * ks, ky - 12 * ks); c.lineTo(kx + 2.5 * ks, ky - 12 * ks); c.lineTo(kx + 4.5 * ks, ky); c.closePath(); c.fill();
    c.strokeStyle = rgbStr(PAL.front); c.lineWidth = 1.4 * ks; c.beginPath(); c.moveTo(kx + 1, ky - 10 * ks); c.lineTo(kx + 7 * ks, ky - 12 * ks); c.stroke();
    c.fillStyle = '#fff2c8'; c.beginPath(); rr(c, kx + 5.5 * ks, ky - 11.5 * ks, 3 * ks, 4 * ks, 1); c.fill();
    // focus lane: soft ring of light on the ground
    const f = clamp(hamlet.focus | 0, 0, 4);
    const fp = P[f];
    focusPos = { x: fp[0], y: fp[1] - 82 * fp[2], s: fp[2] };
    c.save(); c.translate(fp[0], fp[1] + 4 * fp[2]); c.scale(1, 0.32);
    const fg = c.createRadialGradient(0, 0, 0, 0, 0, 92 * fp[2]);
    fg.addColorStop(0, rgbStr(lighten(PAL.accent, 0.3), 0.32)); fg.addColorStop(1, rgbStr(PAL.accent, 0));
    c.fillStyle = fg; c.beginPath(); c.arc(0, 0, 92 * fp[2], 0, TAU); c.fill();
    c.restore();
  }

  function drawHamletStrip(c) {
    const s = clamp(W / 360, 0.8, 1.7) * 0.6;
    const gy = H - insets.bottom * 0.45;
    c.fillStyle = rgbStr(PAL.midHill);
    smoothHill(c, [[-10, gy - 4 * s], [W * 0.25, gy - 12 * s], [W * 0.5, gy - 2 * s], [W * 0.75, gy - 10 * s], [W + 10, gy - 3 * s]], H);
    levelWindows = [];
    const sw = Math.min(W, 700), sx = (W - sw) / 2;
    const order = [3, 0, 4, 1, 2];
    for (let i = 0; i < 5; i++) {
      const k = order[i];
      drawLane(c, k, sx + sw * (0.1 + i * 0.2), gy - (i % 2 ? 8 : 4) * s, s * (k === 4 ? 0.85 : 1), rgbStr(PAL.midHill), levelWindows);
    }
    c.fillStyle = rgbStr(PAL.front);
    c.fillRect(0, gy + 6 * s, W, H);
  }

  function windowAt(c, x, y, w, h, lit, resident, col, list, k) {
    if (lit) {
      blitC(c, SPR.gold, x + w / 2, y + h / 2, (w * 4.2) / 64);
      c.fillStyle = rgbStr(PAL.gold); c.fillRect(x, y, w, h);
      c.fillStyle = 'rgba(255,248,220,0.6)'; c.fillRect(x + 1, y + 1, w * 0.4, h * 0.35);
      if (resident) {
        c.fillStyle = col;
        c.beginPath(); c.arc(x + w * 0.62, y + h * 0.5, w * 0.17, 0, TAU); c.fill();
        c.fillRect(x + w * 0.36, y + h * 0.7, w * 0.52, h * 0.3);
      }
      c.fillStyle = col; c.fillRect(x + w / 2 - 0.5, y, 1, h); c.fillRect(x, y + h * 0.45, w, 1);
    } else {
      c.fillStyle = rgbStr(PAL.unlitWin); c.fillRect(x, y, w, h);
    }
    if (list) list.push({ x: x + w / 2, y: y + h / 2, lit: lit, lane: k });
  }

  function house(c, x0, w, h, roof, gy) {
    c.fillRect(x0, gy - h, w, h + 1);
    c.beginPath(); c.moveTo(x0 - 2, gy - h + 0.5); c.lineTo(x0 + w / 2, gy - h - roof); c.lineTo(x0 + w + 2, gy - h + 0.5); c.closePath(); c.fill();
  }

  function drawLane(c, k, gx, gy, s, col, list) {
    const t = clamp(hamlet.lanes[k] | 0, 0, 6);
    const X = v => gx + v * s, Y = v => gy - v * s;
    const lampSide = (k === 1 || k === 2) ? 1 : -1;
    // glare lamp behind the houses (its haze is drawn first so houses sit in front of it)
    const px = X(lampSide * 74), headX = px - lampSide * 9 * s, headY = Y(64);
    if (t < 5) {
      const hz = c.createRadialGradient(headX, headY, 0, headX, headY, 62 * s);
      hz.addColorStop(0, 'rgba(255,196,96,0.55)'); hz.addColorStop(0.25, 'rgba(255,170,70,0.2)'); hz.addColorStop(1, 'rgba(255,160,70,0)');
      c.fillStyle = hz; c.beginPath(); c.arc(headX, headY, 62 * s, 0, TAU); c.fill();
      const cone = c.createLinearGradient(0, headY, 0, gy);
      cone.addColorStop(0, 'rgba(255,200,110,0.26)'); cone.addColorStop(1, 'rgba(255,200,110,0)');
      c.fillStyle = cone; c.beginPath(); c.moveTo(headX - 3 * s, headY); c.lineTo(headX + 3 * s, headY); c.lineTo(headX + 26 * s, gy); c.lineTo(headX - 26 * s, gy); c.closePath(); c.fill();
    }
    c.fillStyle = col; c.strokeStyle = col;
    c.fillRect(px - 1.3 * s, Y(64), 2.6 * s, 64 * s + 1);
    c.lineWidth = 2 * s; c.beginPath(); c.moveTo(px, Y(63)); c.quadraticCurveTo(px, Y(67), headX, Y(66)); c.stroke();
    c.beginPath(); c.moveTo(headX - 6 * s, Y(66)); c.lineTo(headX + 6 * s, Y(66)); c.lineTo(headX + 3.5 * s, Y(62.5)); c.lineTo(headX - 3.5 * s, Y(62.5)); c.closePath(); c.fill();
    if (t < 5) { c.fillStyle = 'rgb(255,214,140)'; c.fillRect(headX - 3.5 * s, Y(63), 7 * s, 1.6 * s); }

    c.fillStyle = col;
    // landmarks
    if (k === 0) {            // Mill Lane: windmill
      const mx = X(-60), my = Y(56);
      c.beginPath(); c.moveTo(X(-68), gy + 1); c.lineTo(X(-64), Y(52)); c.lineTo(X(-56), Y(52)); c.lineTo(X(-52), gy + 1); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(X(-66), Y(52)); c.lineTo(mx, Y(60)); c.lineTo(X(-54), Y(52)); c.closePath(); c.fill();
      c.save(); c.translate(mx, my); c.rotate(0.35);
      for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); c.fillRect(-1.2 * s, 0, 2.4 * s, 26 * s); c.fillRect(1.2 * s, 7 * s, 5 * s, 18 * s); }
      c.restore();
      windowAt(c, X(-62), Y(36), 4 * s, 6 * s, t >= 4, false, col, list, k);
    } else if (k === 1) {     // Chapel Row: steeple
      c.fillRect(X(-66), Y(40), 18 * s, 40 * s + 1);
      c.beginPath(); c.moveTo(X(-68), Y(40)); c.lineTo(X(-57), Y(72)); c.lineTo(X(-46), Y(40)); c.closePath(); c.fill();
      c.fillRect(X(-57.6), Y(80), 1.2 * s, 9 * s); c.fillRect(X(-60), Y(77), 6 * s, 1.2 * s);
      if (t >= 4) { blitC(c, SPR.gold, X(-57), Y(28), (16 * s) / 64); c.fillStyle = rgbStr(PAL.gold); } else c.fillStyle = rgbStr(PAL.unlitWin);
      c.beginPath(); c.arc(X(-57), Y(28), 3.4 * s, 0, TAU); c.fill(); c.fillStyle = col;
      if (list) list.push({ x: X(-57), y: Y(28), lit: t >= 4, lane: k });
    } else if (k === 2) {     // Brook Street: footbridge over a brook
      c.fillStyle = rgbStr(mix(PAL.mid, PAL.hor, 0.5), 0.55); c.fillRect(X(52), gy - 1.5 * s, 34 * s, 2.5 * s);
      c.fillStyle = col; c.beginPath(); c.moveTo(X(48), gy + 1); c.quadraticCurveTo(X(69), Y(22), X(90), gy + 1); c.lineTo(X(86), gy + 1); c.quadraticCurveTo(X(69), Y(15), X(52), gy + 1); c.closePath(); c.fill();
      c.lineWidth = 1.2 * s; c.beginPath(); c.moveTo(X(52), Y(14)); c.quadraticCurveTo(X(69), Y(26), X(86), Y(14)); c.stroke();
    } else if (k === 3) {     // Orchard End: round trees
      const tree = (x, h, r) => { c.fillRect(X(x) - 1.2 * s, Y(h), 2.4 * s, h * s + 1); c.beginPath(); c.arc(X(x), Y(h + r * 0.6), r * s, 0, TAU); c.fill(); };
      tree(-66, 14, 11); tree(-80, 10, 8); tree(62, 12, 10);
    } else if (k === 4) {     // Hilltop: little observatory dome
      c.fillRect(X(52), Y(18), 22 * s, 18 * s + 1);
      c.beginPath(); c.arc(X(63), Y(18), 11 * s, Math.PI, 0); c.fill();
      c.fillStyle = rgbStr(PAL.unlitWin); c.fillRect(X(62), Y(28), 2 * s, 9 * s); c.fillStyle = col;
      windowAt(c, X(60), Y(13), 5 * s, 6 * s, t >= 4, false, col, list, k);
    }
    // three cottages
    c.fillStyle = col;
    house(c, X(-48), 30 * s, 26 * s, 14 * s, gy);
    house(c, X(-14), 36 * s, 34 * s, 16 * s, gy);
    c.fillRect(X(8), Y(52), 5 * s, 10 * s);                     // chimney
    house(c, X(26), 26 * s, 22 * s, 12 * s, gy);
    const ww = 7 * s, wh = 8.5 * s;
    windowAt(c, X(-37), Y(17), ww, wh, t >= 1, k % 2 === 0, col, list, k);   // first window
    windowAt(c, X(-9), Y(25), ww, wh, t >= 2, k % 2 === 1, col, list, k);    // second window
    windowAt(c, X(8), Y(25), ww, wh, t >= 4, false, col, list, k);           // last windows
    windowAt(c, X(35.5), Y(14), ww, wh, t >= 4, k === 2, col, list, k);
    // door
    c.fillStyle = rgbStr(PAL.unlitWin, 0.7); c.fillRect(X(-1.5), Y(11), 6 * s, 11 * s);
    // hanging lantern on the middle cottage
    c.fillStyle = col; c.strokeStyle = col; c.lineWidth = 1.2 * s;
    c.beginPath(); c.moveTo(X(22), Y(26)); c.lineTo(X(29), Y(26)); c.lineTo(X(29), Y(23)); c.stroke();
    if (t >= 3) { blitC(c, SPR.warm, X(29), Y(18.5), (26 * s) / 64); c.fillStyle = rgbStr(PAL.lantern); }
    else c.fillStyle = rgbStr(PAL.unlitWin);
    c.beginPath(); rr(c, X(26.6), Y(23), 4.8 * s, 6.5 * s, 1.2 * s); c.fill();
    c.fillStyle = col; c.fillRect(X(26), Y(23.4), 6 * s, 1.2 * s);
  }

  // ---------------------------------------------------------------- frame loop
  function checkSize() {
    const w = Math.max(1, Math.round((globalThis.innerWidth || (canvas && canvas.clientWidth) || 360)));
    const h = Math.max(1, Math.round((globalThis.innerHeight || (canvas && canvas.clientHeight) || 640)));
    const dpr = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
    if (w !== W || h !== H || dpr !== DPR || !canvas || canvas.width !== Math.round(w * dpr)) {
      W = w; H = h; DPR = dpr;
      if (canvas) {
        canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
        if (canvas.style) { canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; }
      }
      bgDirty = true; layoutDirty = true; spritesDirty = true; dirty = true; bg = null;
    }
  }

  function isBusy(T) {
    if (hand) return true;
    if (T < animUntil) return true;
    if (pending) return true;
    for (let i = 0; i < PT.length; i++) if (PT[i].on) return true;
    const n = shelf ? shelf.jars.length : 0;
    for (let j = 0; j < n; j++) { const tgt = selected === j ? 1 : 0; if (Math.abs(fx.lift[j] - tgt) > 0.004) return true; }
    if (Math.abs(dozeAmt - (doze ? 1 : 0)) > 0.004) return true;
    if (winT0 >= 0 && T < winT0 + 2.7) return true;
    if (scene !== 'home') {
      if (Math.abs(lidAmt - lidTarget()) > 0.004) return true;
      if (T < GZ.animUntil) return true;
      if (Math.abs(GZ.dim - dimTarget()) > 0.003 || Math.abs(GZ.lowZ - lowZTarget()) > 0.004) return true;
      if (!reduced && gauge && GZ.ml <= 5 && !doze && (T >= GZ.nextYawn || (GZ.yawnT0 >= 0 && T < GZ.yawnT0 + YAWN))) return true;
      if (dawn !== null && Math.abs(dawnAmt - dawn) > 0.002) return true;
    }
    return false;
  }

  function frame(ts) {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(frame);
    tick(ts === undefined ? nowS() : ts / 1000, false);
  }

  function tick(T, force) {
    stats.frames++;
    if (!canvas) return;
    try {
      checkSize();
      const busy = isBusy(T);
      if (!force && !busy && !dirty && !bgDirty && !layoutDirty && !spritesDirty) {
        if (reduced || slowIdle) return;       // nothing moving that matters: draw nothing
        if (T - lastDraw < 0.032) return;      // idle: about 30 fps for the gentle bob and twinkle
      }
      const t0 = nowS();
      draw(T);
      const ms = (nowS() - t0) * 1000;
      stats.drawn++; stats.msTotal += ms;
      // low-end guard: if frames are slow, stop the idle bob/twinkle (animations still play)
      if (ms >= 0 && ms < 500) { emaMs = emaMs ? emaMs * 0.95 + ms * 0.05 : ms; if (stats.drawn > 60) slowIdle = emaMs > 14; }
      stats.emaMs = emaMs; stats.slowIdle = slowIdle;
      lastDraw = T; dirty = false;
    } catch (e) {
      if (frameErr++ < 3 && typeof console !== 'undefined') console.error('[render]', e);
    }
  }

  const YAWN = 1.7;
  const LOW_LIDS = [0.9, 0.8, 0.68, 0.58, 0.5, 0.42];
  function lidTarget() {
    if (doze) return 1;
    if (!gauge || gauge.movesLeft == null || !isFinite(gauge.movesLeft)) return 0;
    const ml = Math.max(0, Math.round(gauge.movesLeft)), b = Math.max(1, gauge.budget || 1);
    if (ml <= 5) return LOW_LIDS[ml];
    // above five moves left the lids drift down steadily with the moves spent (0 when fresh, ~0.3 near six)
    return 0.34 * (1 - clamp((ml - 6) / Math.max(1, b - 6), 0, 1));
  }
  function lowLevel() { return (gauge && isFinite(gauge.movesLeft) && gauge.movesLeft <= 5) ? clamp((6 - Math.max(0, gauge.movesLeft)) / 6, 0, 1) : 0; }
  function dimTarget() { return (gauge && isFinite(gauge.movesLeft) && gauge.movesLeft <= 5) ? 0.04 + 0.21 * clamp((5 - Math.max(0, gauge.movesLeft)) / 5, 0, 1) : 0; }
  function lowZTarget() { return (gauge && isFinite(gauge.movesLeft) && gauge.movesLeft <= 2 && !doze) ? 0.8 : 0; }

  function advance(T) {
    const dt = clamp(T - (lastT || T), 0, 0.1); lastT = T;
    const k = reduced ? 1 : clamp(dt * 9, 0, 1);
    const n = shelf ? shelf.jars.length : 0;
    for (let j = 0; j < n; j++) { const tgt = selected === j ? 1 : 0; fx.lift[j] += (tgt - fx.lift[j]) * k; if (Math.abs(fx.lift[j] - tgt) < 0.004) fx.lift[j] = tgt; }
    const dk = reduced ? 1 : clamp(dt * 2.5, 0, 1);
    dozeAmt += ((doze ? 1 : 0) - dozeAmt) * dk; if (Math.abs(dozeAmt - (doze ? 1 : 0)) < 0.004) dozeAmt = doze ? 1 : 0;
    const lt = lidTarget();
    lidAmt += (lt - lidAmt) * (reduced ? 1 : clamp(dt * 4, 0, 1)); if (Math.abs(lidAmt - lt) < 0.004) lidAmt = lt;
    const gk = reduced ? 1 : clamp(dt * 2, 0, 1);
    const dmT = dimTarget(); GZ.dim += (dmT - GZ.dim) * gk; if (Math.abs(GZ.dim - dmT) < 0.003) GZ.dim = dmT;
    const lz = lowZTarget(); GZ.lowZ += (lz - GZ.lowZ) * gk; if (Math.abs(GZ.lowZ - lz) < 0.004) GZ.lowZ = lz;
    const dwT = lowLevel(); GZ.drowsy += (dwT - GZ.drowsy) * gk; if (Math.abs(GZ.drowsy - dwT) < 0.003) GZ.drowsy = dwT;
    GZ.flPhase = (GZ.flPhase + dt * 2.6 * (1 - 0.6 * GZ.drowsy)) % (TAU * 1000);
    GZ.brPhase = (GZ.brPhase + dt * 1.3 * (1 - 0.45 * GZ.drowsy)) % (TAU * 1000);
    if (dawn === null) dawnAmt = 0;
    else { dawnAmt += (dawn - dawnAmt) * (reduced ? 1 : clamp(dt * 3, 0, 1)); if (Math.abs(dawnAmt - dawn) < 0.002) dawnAmt = dawn; }
    // fliers landing
    for (let i = 0; i < FL.length; i++) {
      const f = FL[i];
      if (f.on && T >= f.t0 + f.dur) { f.on = false; if (fx.hidden[f.to] > 0) fx.hidden[f.to]--; }
    }
    // completed jars release their fireflies part-way through the lift
    for (let j = 0; j < n; j++) {
      if (fx.cStart[j] >= 0 && !fx.released[j] && T >= fx.cStart[j] + D().complete * 0.58) { fx.released[j] = 1; spawnRelease(j, T); }
    }
    // particles ending
    for (let i = 0; i < PT.length; i++) {
      const p = PT[i];
      if (p.on && T >= p.t0 + p.dur) {
        p.on = false;
        if (p.kind === 1) spawnPop(p.tx, p.ty, p.c, T);
      }
    }
    if (pending && T >= pending.end) finishAll();
  }

  // ---------------------------------------------------------------- drawing
  function draw(T) {
    if (!PAL) buildPalette();
    if (layoutDirty || !L) layout();
    if (spritesDirty || !SPR) { buildSprites(); bgDirty = true; }
    if (bgDirty || !bg) buildBg();
    advance(T);
    const c = ctx;
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    if (bg) c.drawImage(bg.c, 0, 0, W, H); else { c.fillStyle = '#02040c'; c.fillRect(0, 0, W, H); }
    const dawnOn = scene !== 'home' && dawn !== null;
    drawAurora(c, T);
    if (dawnOn) drawDawnSky(c, T);
    drawTwinkle(c, T);
    drawMotes(c, T);
    if (scene === 'home') {
      drawFocusMarker(c, T);
      if (dozeAmt > 0.001) { c.fillStyle = rgbStr(darken(PAL.sil, 0.3), 0.45 * dozeAmt); c.fillRect(0, 0, W, H); }
    } else {
      if (dawnOn) drawDawnBand(c, T);
      if (bgFront) c.drawImage(bgFront.c, 0, frontY, W, bgFront.h);
      // the night deepens as moves run low (and fully when Granny dozes off)
      const dimA = Math.max(0.48 * dozeAmt, GZ.dim);
      if (dimA > 0.001) { c.fillStyle = rgbStr(darken(PAL.sil, 0.3), dimA); c.fillRect(0, 0, W, H); }
      drawGranny(c, T);
      drawWinRays(c, T);
      drawShelf(c, T);
      drawFliers(c, T);
    }
    drawWinFlash(c, T);
    drawParticles(c, T);
    if (hand && scene !== 'home') drawHand(c, T);
  }

  // ---- the win: a flash of light from the shelf and a slow sunburst behind the jars
  const WINFLASH = 0.55;
  function drawWinFlash(c, T) {
    if (winT0 < 0 || reduced) return;
    const t = T - winT0; if (t < 0) return;
    if (t > 2.6) { winT0 = -1; return; }
    if (t < WINFLASH) {
      const p = t / WINFLASH, a = 0.62 * (p < 0.06 ? p / 0.06 : Math.pow(1 - (p - 0.06) / 0.94, 2));
      const r = Math.max(W, H) * (0.55 + 0.6 * easeOut(p));
      const g = c.createRadialGradient(winX, winY, 0, winX, winY, r);
      g.addColorStop(0, 'rgba(255,252,230,0.95)'); g.addColorStop(0.15, 'rgba(255,224,102,0.65)'); g.addColorStop(0.42, 'rgba(30,232,255,0.3)'); g.addColorStop(0.75, 'rgba(47,102,255,0.14)'); g.addColorStop(1, 'rgba(47,102,255,0)');
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = a; c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    }
  }
  function drawWinRays(c, T) {
    if (winT0 < 0 || reduced || !SPR.raysW) return;
    const t = T - winT0; if (t < 0 || t > 2.6) return;
    const a = t < 0.15 ? t / 0.15 : t > 1.8 ? Math.max(0, 1 - (t - 1.8) / 0.8) : 1;
    const sz = Math.max(W, H) * (0.75 + 0.3 * easeOut(t / 0.6));
    c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.55 * a;
    c.save(); c.translate(winX, winY); c.rotate(t * 0.5); c.drawImage(SPR.raysW.c, -sz / 2, -sz / 2, sz, sz); c.restore();
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }

  // ---- ambient sparkles drifting up through the night (behind the jars)
  let moteT = -1;
  function drawMotes(c, T) {
    if (reduced || !SPR || slowIdle) return;
    const dt = moteT < 0 ? 0 : clamp(T - moteT, 0, 0.1); moteT = T;
    const y0 = insets.top, hh = Math.max(1, H - insets.bottom - insets.top);
    const fade = scene === 'home' ? 1 : 1 - 0.7 * dawnAmt;
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < MOTES.length; i++) {
      const m = MOTES[i];
      m.y -= m.v * dt; if (m.y < -0.05) { m.y = 1.05; m.x = (m.x * 7.31 + 0.37) % 1; }
      const x = m.x * W + Math.sin(T * 0.6 + m.sw) * 14, y = y0 + m.y * hh;
      const tw2 = 0.5 + 0.5 * Math.sin(T * (1.3 + (i % 4) * 0.4) + m.ph);
      c.globalAlpha = (0.25 + 0.6 * tw2) * fade;
      blitC(c, SPR.spark[m.c], x, y, m.s * (0.55 + 0.45 * tw2));
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }

  // ---- dawn: the night ends at the level's time limit. Cached gradients, rebuilt only when f moves by > 0.01.
  function buildDawn(f) {
    dawnBuiltF = f; dawnDirty = false;
    const c = ctx, vis = H - insets.bottom, zone = Math.max(120, vis - insets.top);
    const sg = c.createLinearGradient(0, 0, 0, H);
    const sv = clamp(vis / H, 0.3, 1);
    const k = 1;
    sg.addColorStop(0, rgbStr(PAL.dawnSky, 0.45 * f * k));
    sg.addColorStop(sv * 0.6, rgbStr(mix(PAL.dawnSky, PAL.dawnHor, 0.5), 0.5 * f * k));
    sg.addColorStop(sv, rgbStr(PAL.dawnHor, 0.55 * f * k));
    sg.addColorStop(1, rgbStr(PAL.dawnHor, 0.55 * f * k));
    dawnSkyG = sg;
    const a = 0.22 + 0.78 * f;
    const y0 = Math.min(H, vis + insets.bottom * 0.35), y1 = vis - zone * (0.14 + 0.52 * f);
    const bg2 = c.createLinearGradient(0, y0, 0, Math.min(y1, y0 - 20));
    bg2.addColorStop(0, rgbStr([255, 210, 40], 0.95 * a));
    bg2.addColorStop(0.28, rgbStr([255, 130, 0], 0.8 * a));
    bg2.addColorStop(0.62, rgbStr([255, 50, 90], 0.34 * a));
    bg2.addColorStop(1, 'rgba(255,50,90,0)');
    dawnBandG = bg2; GZ.bandTop = Math.max(0, Math.min(y1, y0 - 20));
  }
  function drawDawnSky(c, T) {
    if (dawnDirty || !dawnSkyG || Math.abs(dawnAmt - dawnBuiltF) > 0.01) buildDawn(dawnAmt);
    if (dawnAmt < 0.003) return;
    c.globalCompositeOperation = 'screen';
    c.fillStyle = dawnSkyG; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
  }
  function drawDawnBand(c, T) {
    if (!dawnBandG) return;
    let ga = 0.86;
    if (dawnAmt > 0.85 && !reduced) ga += 0.14 * clamp((dawnAmt - 0.85) / 0.15, 0, 1) * Math.sin(T * 3.4);
    c.globalAlpha = ga; c.globalCompositeOperation = 'screen';
    c.fillStyle = dawnBandG; c.fillRect(0, GZ.bandTop || 0, W, H - (GZ.bandTop || 0));
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  }

  function drawTwinkle(c, T) {
    if (!tw || !SPR) return;
    const starFade = scene === 'home' ? 1 : 1 - 0.88 * dawnAmt;
    if (starFade <= 0.02) return;
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < tw.count; i++) {
      const a = reduced ? 0.6 : 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(T * (0.8 + (i % 5) * 0.27) + tw.p[i]), 3);
      c.globalAlpha = a * starFade;
      blitC(c, SPR.spark[tw.c[i]], tw.x[i], tw.y[i], tw.s[i] * (0.45 + 0.55 * a));
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }

  function drawFocusMarker(c, T) {
    if (!focusPos || !SPR) return;
    const nt = hamlet.lanes[clamp(hamlet.focus | 0, 0, 4)] | 0;
    if (nt >= 6) return;
    const bob = reduced ? 0 : Math.sin(T * 2.1) * 4 * focusPos.s;
    const sc = 0.5 * clamp(focusPos.s * 1.1, 0.6, 1.4) * (34 / SPR.d);
    c.globalAlpha = reduced ? 0.85 : 0.7 + 0.3 * Math.sin(T * 3.3);
    blitC(c, SPR.glow[3], focusPos.x, focusPos.y + bob, sc * 1.4);
    c.globalAlpha = 1;
    blitC(c, SPR.core[3], focusPos.x, focusPos.y + bob, sc);
  }

  // ---- Granny Moon: her eyelids, a ring of move beads and a badge make the move budget felt
  function beadAngle(i, n, gap) {
    const span = TAU - 2 * gap;
    return Math.PI / 2 + gap + (n <= 1 ? span / 2 : span * i / (n - 1));
  }
  function beadPos(i, out) {
    const G = L.tg.granny, a = beadAngle(i, GZ.n, G.gapHalf);
    out[0] = G.cx + Math.cos(a) * G.ringR; out[1] = G.cy + Math.sin(a) * G.ringR;
    return out;
  }
  function textOn(fill) {
    // pick whichever theme text colour (--text or --bg) has the higher WCAG contrast with a capsule's fill
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const lum = c3 => 0.2126 * lin(c3[0]) + 0.7152 * lin(c3[1]) + 0.0722 * lin(c3[2]);
    const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    return cr(PAL.text, fill) >= cr(PAL.bgTok, fill) ? PAL.text : PAL.bgTok;
  }
  function capsule(c, x, y, w, h, fill, fillA, stroke, lw) {
    c.beginPath(); rr(c, x, y, w, h, h / 2);
    c.fillStyle = rgbStr(fill, fillA); c.fill();
    if (stroke) { c.strokeStyle = rgbStr(stroke); c.lineWidth = lw; c.stroke(); }
  }

  function drawGranny(c, T) {
    const G = L.tg.granny, r = G.r;
    if (!SPR.face) return;
    const low = gauge && isFinite(gauge.movesLeft) ? Math.max(0, Math.round(gauge.movesLeft)) : null;
    // yawns every few seconds once five or fewer moves are left
    let yo = 0;
    if (!reduced && !doze && low !== null && low <= 5) {
      if (GZ.yawnT0 < 0 && T >= GZ.nextYawn) { GZ.yawnT0 = T; }
      if (GZ.yawnT0 >= 0) {
        const y = (T - GZ.yawnT0) / YAWN;
        if (y >= 1) { GZ.yawnT0 = -1; GZ.nextYawn = T + (low <= 2 ? 2.6 : 3.8) + ((T * 613) % 1.5); }
        else yo = y < 0.25 ? easeOut(y / 0.25) : y < 0.68 ? 1 : 1 - easeInOut((y - 0.68) / 0.32);
      }
    } else GZ.yawnT0 = -1;
    const breathe = reduced ? 0 : Math.sin(GZ.brPhase) * r * 0.025;
    const cx = G.cx, cy = G.cy + breathe;
    const sy = 1 + 0.05 * yo;
    // a slow golden sunburst and the gilded bead ring behind her face
    if (SPR.gRays) {
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.32 * (1 - 0.6 * dozeAmt);
      c.save(); c.translate(cx, G.cy); c.rotate(reduced ? 0 : T * 0.08); c.drawImage(SPR.gRays.c, -SPR.gRays.w / 2, -SPR.gRays.h / 2, SPR.gRays.w, SPR.gRays.h); c.restore();
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    }
    if (low !== null && GZ.n > 0 && SPR.ring) blitC(c, SPR.ring, cx, G.cy, 1);
    c.save(); c.translate(cx, cy); c.scale(1 - 0.015 * yo, sy); c.translate(-cx, -cy);
    blitC(c, SPR.face, cx, cy, 1);
    // blink now and then while awake
    let f = lidAmt;
    if (!reduced && !doze) {
      if (blinkT < 0 && T > nextBlink && yo === 0) { blinkT = T; }
      if (blinkT >= 0) { const p = (T - blinkT) / 0.16; if (p >= 1) { blinkT = -1; nextBlink = T + 3.5 + ((T * 997) % 3); } else f = Math.max(f, Math.sin(p * Math.PI)); }
    }
    if (yo > 0) f = Math.max(f, f + (0.97 - f) * yo);
    const eyeCol = '#0a1238';
    const ey = cy - r * 0.06, rx = r * 0.135, ry = r * 0.175;
    for (const sx of [-1, 1]) {
      const ex = cx + sx * r * 0.36;
      if (f >= 0.96) {
        c.strokeStyle = eyeCol; c.lineWidth = Math.max(1.6, r * 0.065); c.lineCap = 'round';
        c.beginPath(); c.arc(ex, ey - ry * 0.25, rx * 1.15, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
        // lashes on the closed eye
        c.lineWidth = Math.max(1.1, r * 0.04);
        for (const k of [-0.6, 0, 0.6]) { const a = Math.PI * (0.5 + k * 0.32); const bx = ex + Math.cos(a) * rx * 1.15, by = ey - ry * 0.25 + Math.sin(a) * rx * 1.15; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + Math.cos(a) * rx * 0.4, by + Math.sin(a) * rx * 0.4); c.stroke(); }
        continue;
      }
      c.fillStyle = eyeCol; c.beginPath(); c.ellipse(ex, ey, rx, ry, 0, 0, TAU); c.fill();
      if (f < 0.3) { c.fillStyle = 'rgba(255,255,255,0.92)'; c.beginPath(); c.arc(ex + rx * 0.3, ey - ry * 0.35, rx * 0.32, 0, TAU); c.fill(); }
      else if (f < 0.75) { c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(ex + rx * 0.32, ey + ry * 0.42, rx * 0.2, 0, TAU); c.fill(); }
      if (f > 0.02) {
        // sleepy lid: a nearly straight edge that droops toward the outer corner, kept inside the eye (no "wings"),
        // so a half-closed eye reads drowsy, never sly
        const ly = ey - ry + 2 * ry * f, bow = ry * 0.1, tilt = ry * 0.24 * Math.min(1, f * 1.8);
        const xOut = ex + sx * (rx + 2), xIn = ex - sx * (rx + 2);
        const lw = Math.max(1.4, r * 0.06);
        c.save(); c.beginPath(); c.ellipse(ex, ey, rx + lw * 0.45, ry + lw * 0.45, 0, 0, TAU); c.clip();
        c.fillStyle = SPR.lidCol; c.beginPath();
        c.moveTo(xIn, ey - ry - 3); c.lineTo(xOut, ey - ry - 3); c.lineTo(xOut, ly + tilt);
        c.quadraticCurveTo(ex, ly + bow * 2, xIn, ly - tilt); c.closePath(); c.fill();
        c.strokeStyle = eyeCol; c.lineWidth = lw; c.lineCap = 'round';
        c.beginPath(); c.moveTo(xOut, ly + tilt); c.quadraticCurveTo(ex, ly + bow * 2, xIn, ly - tilt); c.stroke();
        c.restore();
      }
    }
    // mouth: always kind; a round "o" when she yawns
    c.strokeStyle = '#d4301c'; c.lineCap = 'round'; c.lineWidth = Math.max(1.6, r * 0.065);
    if (doze) {
      c.fillStyle = 'rgba(200,40,30,0.7)'; c.beginPath(); c.ellipse(cx, cy + r * 0.36, r * 0.07, r * 0.055, 0, 0, TAU); c.fill();
    } else if (yo > 0.05) {
      const mx = cx, my = cy + r * 0.36, mrx = r * (0.08 + 0.07 * yo), mry = r * (0.05 + 0.15 * yo);
      c.fillStyle = '#8a0f1c'; c.beginPath(); c.ellipse(mx, my, mrx, mry, 0, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,96,80,0.85)'; c.beginPath(); c.ellipse(mx, my + mry * 0.5, mrx * 0.6, mry * 0.35, 0, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(mx, my, mrx, mry, 0, 0, TAU); c.stroke();
    } else {
      const mr = !gauge ? r * 0.27 : r * (0.25 - lidAmt * 0.12);
      c.beginPath(); c.arc(cx, cy + r * 0.14 + lidAmt * r * 0.06, mr, Math.PI * 0.2, Math.PI * 0.8); c.stroke();
    }
    c.restore();

    if (low !== null && GZ.n > 0) drawGauge(c, T, low, cx, G.cy);

    // sleepy z's drifting up beside her (at two moves left, and when she dozes off)
    const zA = Math.max(dozeAmt, GZ.lowZ);
    if (zA > 0.05) {
      c.strokeStyle = '#eaf2ff'; c.lineJoin = 'round'; c.lineCap = 'round';
      const nz = dozeAmt > 0.5 ? 3 : 2;
      for (let i = 0; i < nz; i++) {
        const p = reduced ? 0.25 + i * 0.3 : ((T * 0.42 + i / nz) % 1);
        const s = r * (0.2 + p * 0.24), x = cx + G.ringR * 0.92 + p * r * 0.55 + i * 2, y = G.cy - r * (0.35 + p * 1.15);
        c.globalAlpha = zA * (reduced ? 0.9 : Math.sin(p * Math.PI));
        c.lineWidth = Math.max(1.5, s * 0.2);
        c.beginPath(); zPath(c, x, y, s); c.stroke();
      }
      c.globalAlpha = 1;
    }
    if (GZ.bubble && GZ.bubbleT0 >= 0) drawBubble(c, T, G);
  }

  const _bp = [0, 0];
  function drawGauge(c, T, low, cx, cy) {
    const G = L.tg.granny, n = GZ.n, gap = G.gapHalf;
    const urgent = low <= 2;
    const litSpr = urgent ? SPR.beadLow : SPR.bead;
    const pulse = (!reduced && low <= 5) ? 0.78 + 0.22 * Math.sin(T * (urgent ? 5.2 : 3.4)) : 1;
    for (let i = 0; i < n; i++) {
      beadPos(i, _bp);
      const x = _bp[0], y = _bp[1];
      const lit = i < GZ.lit;
      const gt = GZ.growT[i], pt = GZ.popT[i];
      if (lit) {
        let sc = 1, a = pulse;
        if (gt >= 0) { const p = (T - gt) / 0.4; if (p >= 1) GZ.growT[i] = -1; else if (p < 0) { blitC(c, SPR.beadDim, x, y, 1); continue; } else { sc = Math.max(0.01, easeOutBack(p)); a = 1; } }
        c.globalAlpha = a; blitC(c, litSpr, x, y, sc); c.globalAlpha = 1;
      } else {
        blitC(c, SPR.beadDim, x, y, 1);
        if (pt >= 0) {           // the bead just spent: swells and fades away
          const p = (T - pt) / 0.6;
          if (p >= 1) GZ.popT[i] = -1;
          else if (p >= 0) { c.globalAlpha = 1 - p; blitC(c, litSpr, x, y, 1 + 1.6 * easeOut(p)); c.globalAlpha = 1; }
        }
      }
    }
    // moves badge on the ring's bottom gap
    const nf = gfont(700, G.fs), lf = gfont(500, G.fs * 0.78);
    const num = String(low), lab = low === 1 ? ' move' : ' moves';
    const wn = measure(c, nf, num), wl = measure(c, lf, lab);
    const bh = G.bh, bw = Math.max(bh * 1.6, wn + wl + bh * 0.9);
    const bp = (urgent && !reduced) ? 0.5 + 0.5 * Math.sin(T * 5.2) : (urgent ? 1 : 0);
    const sc = 1 + 0.08 * bp;
    const by = cy + G.ringR;
    c.save(); c.translate(cx, by); c.scale(sc, sc);
    let fill = PAL.panel, stroke = PAL.gold;
    if (urgent) { fill = PAL.error; stroke = lighten(PAL.error, 0.35); }     // solid theme --error (never a muddy mix)
    if (urgent && bp > 0.05) { c.globalAlpha = 0.45 * bp; blitC(c, SPR.beadLow, 0, 0, (bw * 1.25) / SPR.beadLow.w); c.globalAlpha = 1; }
    capsule(c, -bw / 2, -bh / 2, bw, bh, fill, urgent ? 1 : 0.95, stroke, Math.max(1.5, G.fs * 0.11));
    const tc = textOn(fill);
    c.fillStyle = rgbStr(tc); c.textBaseline = 'middle'; c.textAlign = 'left';
    const x0 = -(wn + wl) / 2;
    c.font = nf; c.fillText(num, x0, bh * 0.04);
    c.font = lf; c.fillText(lab, x0 + wn, bh * 0.06);
    c.restore();
  }

  // Granny's speech bubble: beside her, never over a jar or the shelf. Shrinks (and moves up) to fit.
  function bubbleBox(c, G, text) {
    const top = insets.top + 2;
    let limit = H;          // the bubble stays above every jar, including a finished jar's lift and lid
    if (L && L.jars.length) for (const J of L.jars) limit = Math.min(limit, J.y - L.lift - L.d * 0.75);
    if (L && L.shelves.length) for (const s2 of L.shelves) limit = Math.min(limit, s2.y - L.jh - L.lift - L.d * 0.75);
    let fs = clamp(G.r * 0.42, 13, 19), font, tw2, h, w, tail, x, right, y;
    for (;;) {
      font = gfont(600, fs); tw2 = measure(c, font, text);
      h = Math.round(fs * 2.05); w = tw2 + fs * 1.15; tail = fs * 0.6;
      const roomL = G.cx - G.ringR - G.beadR - 6 - tail - 4, roomR = W - (G.cx + G.ringR + G.beadR + 6 + tail) - 4;
      right = true; x = G.cx - G.ringR - G.beadR - tail - 6 - w;
      if (w > roomL) { if (w <= roomR) { right = false; x = G.cx + G.ringR + G.beadR + tail + 6; } }
      y = Math.min(G.cy - G.r * 0.35 - h / 2, limit - h);
      const fits = w <= Math.max(roomL, roomR) && y >= top;
      if (fits || fs <= 10) break;
      fs -= 0.5;
    }
    x = clamp(x, 4, W - w - 4); y = Math.max(top, y);
    return { x: x, y: y, w: w, h: h, fs: fs, font: font, tail: tail, right: right, limit: limit };
  }
  function drawBubble(c, T, G) {
    const t = T - GZ.bubbleT0, DUR = 2.3;
    if (t >= DUR) { GZ.bubble = null; return; }
    if (t < 0) return;
    const B = bubbleBox(c, G, GZ.bubble);
    if (B.y + B.h > B.limit + 0.5) return;       // no room above the shelf at all: skip rather than cover a jar
    const x = B.x, y = B.y, w = B.w, h = B.h, fs = B.fs, tail = B.tail, right = B.right;
    GZ.lastBubble = { x: x - (right ? 0 : tail), y: y, w: w + tail, h: h };
    const ap = reduced ? 1 : clamp(t / 0.28, 0, 1);
    const sc = reduced ? 1 : 0.55 + 0.45 * easeOutBack(ap);
    const a = t > DUR - 0.45 ? (DUR - t) / 0.45 : (reduced ? 1 : clamp(t / 0.12, 0, 1));
    const ox = right ? x + w + tail : x - tail, oy = clamp(G.cy, y + h * 0.3, y + h * 0.7);
    const stroke = GZ.bubbleLow ? PAL.error : PAL.gold;
    c.save(); c.globalAlpha = a; c.translate(ox, oy); c.scale(sc, sc); c.translate(-ox, -oy);
    // one path: rounded box with the tail on the side that faces Granny
    const rad = h * 0.42, th = fs * 0.36, x1 = x + w, y1 = y + h;
    c.beginPath();
    c.moveTo(x + rad, y); c.lineTo(x1 - rad, y); c.quadraticCurveTo(x1, y, x1, y + rad);
    if (right) { c.lineTo(x1, oy - th); c.lineTo(x1 + tail, oy + th * 0.15); c.lineTo(x1, oy + th); }
    c.lineTo(x1, y1 - rad); c.quadraticCurveTo(x1, y1, x1 - rad, y1);
    c.lineTo(x + rad, y1); c.quadraticCurveTo(x, y1, x, y1 - rad);
    if (!right) { c.lineTo(x, oy + th); c.lineTo(x - tail, oy + th * 0.15); c.lineTo(x, oy - th); }
    c.lineTo(x, y + rad); c.quadraticCurveTo(x, y, x + rad, y); c.closePath();
    const bg2 = c.createLinearGradient(0, y, 0, y1);
    bg2.addColorStop(0, rgbStr(lighten(PAL.panel, 0.12), 0.98)); bg2.addColorStop(1, rgbStr(darken(PAL.panel, 0.25), 0.98));
    c.fillStyle = bg2; c.fill();
    c.strokeStyle = rgbStr(stroke); c.lineWidth = Math.max(1.5, fs * 0.12); c.lineJoin = 'round'; c.stroke();
    c.fillStyle = rgbStr(PAL.text); c.textBaseline = 'middle'; c.textAlign = 'center';
    c.font = B.font; c.fillText(GZ.bubble, x + w / 2, y + h / 2 + fs * 0.04);
    c.restore();
  }

  function topRunLen(st) {
    const it = st.items; if (!it.length || st.done || st.locked) return 0;
    const top = it[it.length - 1]; if (top.s) return 0;
    let n = 0; for (let i = it.length - 1; i >= 0; i--) { if (it[i].s || it[i].c !== top.c) break; n++; }
    return n;
  }

  function drawShelf(c, T) {
    if (!shelf || !L) return;
    const d = L.d, jw = L.jw, jh = L.jh, pad = SPR.pad, DUR = D();
    // ornate shelves (cached sprites)
    for (const s of L.shelves) {
      const sp = SPR.shelf && SPR.shelf[Math.round(s.x1 - s.x0)];
      if (sp) c.drawImage(sp.c, s.x0 - sp.ox, s.y - 1 - sp.oy, sp.w, sp.h);
      else { c.fillStyle = '#1238b0'; c.beginPath(); rr(c, s.x0, s.y - 1, s.x1 - s.x0, d * 0.22, d * 0.06); c.fill(); }
    }
    const n = Math.min(shelf.jars.length, L.jars.length, MAXJ);
    for (let j = 0; j < n; j++) {
      const st = shelf.jars[j], J = L.jars[j];
      let ox = 0, oy = -fx.lift[j] * L.lift, alpha = 1, sc = 1;
      // flash shake
      let flashP = -1;
      if (fx.flashT[j] >= 0) { flashP = (T - fx.flashT[j]) / DUR.flash; if (flashP >= 1) { fx.flashT[j] = -1; flashP = -1; } else if (!reduced) ox = Math.sin(flashP * 34) * 4 * (1 - flashP); }
      if (fx.spawnT[j] >= 0) { const p = (T - fx.spawnT[j]) / DUR.spawn; if (p >= 1) fx.spawnT[j] = -1; else { alpha = clamp(p, 0, 1); sc = 0.8 + 0.2 * easeOut(p); } }
      // completion: a flash of white light, the gold lid drops on, the jar lifts and glows hard, then settles
      let done = st.done, glowBoost = 0, corkDrop = 0, cflash = 0;
      if (fx.cStart[j] >= 0) {
        const tt = T - fx.cStart[j];
        if (tt < 0) done = false;
        else {
          const p = tt / DUR.complete;
          if (p >= 1) fx.cStart[j] = -1;
          else if (reduced) glowBoost = 1 - p;
          else {
            cflash = Math.max(0, 1 - tt / 0.35);
            corkDrop = 1 - easeOutBack(clamp(p / 0.2, 0, 1));
            glowBoost = Math.sin(clamp(p / 0.7, 0, 1) * Math.PI);
            const lp = p < 0.6 ? easeInOut(clamp((p - 0.12) / 0.46, 0, 1)) : 1 - easeInOut((p - 0.6) / 0.4);
            oy -= lp * d * 0.65;
          }
        }
      }
      const x = J.x + ox, y = J.y + oy;
      if (alpha < 1 || sc !== 1) { c.save(); c.globalAlpha = alpha; c.translate(J.cx, J.bottom); c.scale(sc, sc); c.translate(-J.cx, -J.bottom); }
      const items = st.items, cnt = Math.max(0, items.length - fx.hidden[j]);
      const isSel = selected === j;
      // halos behind the glass: the finished jar's colour + gold, or cyan for the lifted jar
      if (done && items.length) {
        const gcol = items[0].c | 0;
        const pulse = reduced ? 1 : 0.85 + 0.15 * Math.sin(T * 2.2 + j);
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = alpha * (0.6 + 0.4 * glowBoost) * pulse;
        if (SPR.glow[gcol]) c.drawImage(SPR.glow[gcol].c, J.cx + ox - jw * 1.25, y + jh * 0.5 - jh * 0.8, jw * 2.5, jh * 1.6);
        c.globalAlpha = alpha * (0.55 + 0.45 * glowBoost);
        if (SPR.jarAuraGold) c.drawImage(SPR.jarAuraGold.c, x - pad, y - pad, SPR.jarAuraGold.w, SPR.jarAuraGold.h);
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = alpha;
      } else if (isSel && SPR.jarAura) {
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = alpha * (reduced ? 0.8 : 0.65 + 0.3 * Math.sin(T * 5));
        c.drawImage(SPR.jarAura.c, x - pad, y - pad, SPR.jarAura.w, SPR.jarAura.h);
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = alpha;
      }
      c.drawImage(SPR.jarBack.c, x - pad, y - pad, SPR.jarBack.w, SPR.jarBack.h);
      // light inside the glass: cyan when it holds fireflies, the firefly colour when finished
      if (cnt > 0 && SPR.innerGlow) {
        const ig = SPR.innerGlow, topY = slotY(J, cnt - 1) + oy, midY = (topY + J.bottom + oy) / 2;
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = alpha * (done ? 0.5 : (isSel ? 0.55 : 0.32));
        c.drawImage(ig.c, J.cx + ox - jw * 0.62, midY - (J.bottom + oy - topY) * 0.75, jw * 1.24, (J.bottom + oy - topY) * 1.5);
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = alpha;
      }
      // fireflies: all glows first (added light), then all cores, so no glow ever sits over a glyph
      const run = isSel ? topRunLen(st) : 0;
      for (let pass = 0; pass < 2; pass++) {
        if (pass === 0) c.globalCompositeOperation = 'lighter';
        for (let i = 0; i < cnt && i < MAXCAP; i++) {
          const it = items[i];
          const bob = reduced || done ? 0 : Math.sin(T * 1.7 + j * 1.9 + i * 1.1) * d * 0.035;
          const fy = slotY(J, i) + oy + bob, fxp = J.cx + ox;
          const ws = fx.wake[j * MAXCAP + i];
          let wp = 1;
          if (ws >= 0) { wp = (T - ws) / DUR.wake; if (wp >= 1) { fx.wake[j * MAXCAP + i] = -1; wp = 1; } else if (wp < 0) wp = 0; }
          const asleep = it.s;
          const hot = i >= cnt - run;
          if (pass === 0) {
            if (asleep || wp <= 0) continue;
            const fl = reduced ? 0.85 : (0.7 - 0.16 * GZ.drowsy) + (0.3 + 0.16 * GZ.drowsy) * Math.sin(GZ.flPhase + i * 2.3 + j * 0.7);
            c.globalAlpha = alpha * wp * (done ? 0.75 + 0.25 * glowBoost : fl) * (hot ? 1 : 0.85);
            blitC(c, SPR.glow[it.c], fxp, fy, hot ? 1.4 : (done ? 1.05 : 0.95));
          } else {
            if (asleep) { blitC(c, SPR.sleep, fxp, fy, 1); continue; }
            if (wp < 1) {
              c.globalAlpha = alpha * (1 - wp); blitC(c, SPR.sleep, fxp, fy, 1);
              c.globalAlpha = alpha * wp; blitC(c, SPR.core[it.c], fxp, fy, 1 + 0.18 * Math.sin(wp * Math.PI));
              c.globalAlpha = alpha;
            } else blitC(c, SPR.core[it.c], fxp, fy - (hot ? d * 0.06 : 0), 1);
          }
        }
        if (pass === 0) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = alpha; }
      }
      // a tiny twinkle that wanders over the fireflies (one per jar at a time)
      if (!reduced && cnt > 0 && !slowIdle) {
        const ph = (T * 0.55 + j * 0.37) % 1, i = Math.floor(((T * 0.55 + j * 0.37) | 0) * 7.3 + j * 3) % cnt;
        if (ph < 0.3 && !items[i].s) {
          const k = Math.sin(ph / 0.3 * Math.PI);
          c.globalCompositeOperation = 'lighter'; c.globalAlpha = alpha * k;
          blitC(c, SPR.spark[10], J.cx + ox + d * 0.22, slotY(J, i) + oy - d * 0.24, d * 0.011 * (0.6 + 0.4 * k));
          c.globalCompositeOperation = 'source-over'; c.globalAlpha = alpha;
        }
      }
      c.drawImage(SPR.jarFront.c, x - pad, y - pad, SPR.jarFront.w, SPR.jarFront.h);
      // a sweep of light across the glass now and then (more often on finished jars)
      if (!reduced && SPR.sheen && !slowIdle) {
        const per = done ? 3.4 : 7.5, sp = ((T + j * 1.37) % per) / 0.9;
        const sweep = cflash > 0 ? 1 - cflash : sp;
        if (sweep >= 0 && sweep < 1) {
          c.save(); jarPath(c, x, y, jw, jh, d); c.closePath(); c.clip();
          c.globalCompositeOperation = 'lighter'; c.globalAlpha = alpha * (done ? 0.75 : 0.45) * Math.sin(sweep * Math.PI);
          const sx = x - SPR.sheen.w + (jw + SPR.sheen.w) * easeInOut(sweep);
          c.translate(sx + SPR.sheen.w / 2, y + jh / 2); c.rotate(0.35); c.drawImage(SPR.sheen.c, -SPR.sheen.w / 2, -SPR.sheen.h / 2, SPR.sheen.w, SPR.sheen.h);
          c.restore();
        }
      }
      // frosted lid while locked, popping off when unlocked
      let lidP = -1;
      if (fx.uStart[j] >= 0) { lidP = (T - fx.uStart[j]) / DUR.unlock; if (lidP >= 1) { fx.uStart[j] = -1; lidP = -1; } }
      if (st.locked || lidP >= 0) {
        if (st.locked || lidP < 0.0001) c.drawImage(SPR.frost.c, x - pad, y - pad, SPR.frost.w, SPR.frost.h);
        let lx = J.cx + ox, ly = y - d * 0.06, rot = 0, la = 1;
        if (lidP >= 0 && !st.locked) {
          if (reduced) la = 1 - lidP;
          else { const p = easeOut(lidP); ly -= p * d * 0.9; lx += p * d * 0.45; rot = p * 0.7; la = 1 - lidP; c.globalAlpha = alpha * (1 - lidP); c.drawImage(SPR.frost.c, x - pad, y - pad, SPR.frost.w, SPR.frost.h); }
        }
        c.globalAlpha = alpha * la;
        c.save(); c.translate(lx, ly); c.rotate(rot); c.drawImage(SPR.lid.c, -SPR.lid.w / 2, -SPR.lid.h * 0.62, SPR.lid.w, SPR.lid.h); c.restore();
        c.globalAlpha = alpha;
      }
      if (done) {
        const lidY = y - d * 0.3 - corkDrop * d * 0.9;
        c.drawImage(SPR.cork.c, J.cx + ox - SPR.cork.w / 2, lidY, SPR.cork.w, SPR.cork.h);
        // the knob is a little firefly of the jar's colour
        if (items.length && SPR.core[items[0].c | 0]) {
          const kc = items[0].c | 0;
          c.globalCompositeOperation = 'lighter'; c.globalAlpha = alpha * 0.8; blitC(c, SPR.glow[kc], J.cx + ox, lidY + 3, 0.42); c.globalCompositeOperation = 'source-over'; c.globalAlpha = alpha;
          blitC(c, SPR.core[kc], J.cx + ox, lidY + 3, 0.3);
        }
        // sparkles that twinkle around a finished jar
        if (!reduced) {
          c.globalCompositeOperation = 'lighter';
          for (let k = 0; k < 3; k++) {
            const ph = (T * 0.8 + k / 3 + j * 0.21) % 1, a2 = Math.sin(ph * Math.PI);
            const ang = (j * 2.1 + k * 2.4 + Math.floor(T * 0.8 + k / 3 + j * 0.21) * 1.7) % TAU;
            c.globalAlpha = alpha * a2;
            blitC(c, SPR.spark[k === 1 ? 7 : 10], J.cx + ox + Math.cos(ang) * jw * 0.62, y + jh * 0.5 + Math.sin(ang) * jh * 0.42, d * 0.013 * (0.5 + a2));
          }
          c.globalCompositeOperation = 'source-over'; c.globalAlpha = alpha;
        }
      }
      if (cflash > 0 && SPR.jarFlash) {
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = alpha * cflash * 0.75;
        c.drawImage(SPR.jarFlash.c, x - pad, y - pad, SPR.jarFlash.w, SPR.jarFlash.h);
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = alpha;
      }
      if (flashP >= 0) {
        c.globalAlpha = alpha * 0.45 * (1 - flashP);
        c.fillStyle = rgbStr(PAL.error);
        jarPath(c, x, y, jw, jh, d); c.closePath(); c.fill();
        c.globalAlpha = alpha;
      }
      if (alpha < 1 || sc !== 1) c.restore();
    }
  }

  function flierPos(f, p, out) {
    const q = easeInOut(p), a = 1 - q;
    out[0] = a * a * f.x0 + 2 * a * q * f.cx + q * q * f.x1;
    out[1] = a * a * f.y0 + 2 * a * q * f.cy + q * q * f.y1;
  }
  const _pt = [0, 0];

  function drawFliers(c, T) {
    for (let i = 0; i < FL.length; i++) {
      const f = FL[i]; if (!f.on) continue;
      const p = clamp((T - f.t0) / f.dur, 0, 1);
      c.globalCompositeOperation = 'lighter';
      if (p > 0) {
        for (let k = 4; k >= 1; k--) {
          const tp = p - k * 0.08; if (tp <= 0) continue;
          flierPos(f, tp, _pt);
          c.globalAlpha = 0.6 - k * 0.12; blitC(c, SPR.glow[f.c], _pt[0], _pt[1], 0.6 - k * 0.09);
        }
      }
      flierPos(f, p, _pt);
      c.globalAlpha = 1; blitC(c, SPR.glow[f.c], _pt[0], _pt[1], 1.25);
      c.globalCompositeOperation = 'source-over';
      blitC(c, SPR.core[f.c], _pt[0], _pt[1], 1);
      // sparkle trail
      if (!reduced && p > 0 && p < 1 && T - (f.ls || 0) > 0.035) {
        f.ls = T;
        const q = allocP();
        if (q) { q.on = true; q.kind = 4; q.c = (i % 3) ? f.c : 10; q.t0 = T; q.dur = 0.45; q.x0 = _pt[0] + (Math.sin(T * 91 + i) * 0.5) * L.d * 0.4; q.y0 = _pt[1]; q.vx = Math.sin(T * 37 + i) * L.d * 0.3; q.vy = L.d * 0.5; q.size = 0.32; }
      }
    }
    c.globalAlpha = 1;
  }

  function drawParticles(c, T) {
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < PT.length; i++) {
      const p = PT[i]; if (!p.on) continue;
      if (T < p.t0) continue;
      const q = clamp((T - p.t0) / p.dur, 0, 1);
      let x, y, a, s;
      if (p.kind === 1) {          // released firefly drifting to a window
        const e = easeInOut(q), b = 1 - e;
        x = b * b * p.x0 + 2 * b * e * p.cx + e * e * p.tx + Math.sin(q * 9 + p.ph) * 6 * (1 - q);
        y = b * b * p.y0 + 2 * b * e * p.cy + e * e * p.ty;
        a = q > 0.85 ? (1 - q) / 0.15 : 1; s = p.size * (1 - q * 0.4);
        c.globalAlpha = a; blitC(c, SPR.glow[p.c], x, y, s * 1.3);
        c.globalCompositeOperation = 'source-over'; blitC(c, SPR.core[p.c], x, y, s * 0.55); c.globalCompositeOperation = 'lighter';
      } else if (p.kind === 2) {   // celebration: fireflies rising from the shelf
        const e = easeOut(q);
        x = p.x0 + p.vx * e + Math.sin(q * 7 + p.ph) * 10; y = p.y0 - p.vy * e;
        a = Math.sin(q * Math.PI); s = p.size;
        c.globalAlpha = a; blitC(c, SPR.glow[p.c], x, y, s);
        c.globalCompositeOperation = 'source-over'; blitC(c, SPR.core[p.c], x, y, s * 0.42); c.globalCompositeOperation = 'lighter';
      } else if (p.kind === 3) {   // window pop
        c.globalAlpha = (1 - q) * 0.9; blitC(c, SPR.gold, p.x0, p.y0, (0.4 + q * 0.8) * p.size);
      } else if (p.kind === 4) {   // sparkle burst
        const e = easeOut(q);
        x = p.x0 + p.vx * e; y = p.y0 + p.vy * e;
        c.globalAlpha = 1 - q * q; blitC(c, SPR.spark[p.c | 0] || SPR.spark[10], x, y, (p.size || 0.3) * (1 - 0.5 * q));
      } else if (p.kind === 5) {   // shockwave ring
        const e = easeOut(q), r = p.size * (0.15 + 0.85 * e);
        c.globalAlpha = (1 - q) * 0.8; c.strokeStyle = rgbStr(spcol(p.c | 0)); c.lineWidth = Math.min(5, Math.max(1, p.size * 0.05 * (1 - q) + 1));
        c.beginPath(); c.arc(p.x0, p.y0, r, 0, TAU); c.stroke();
        c.globalAlpha = (1 - q) * 0.5; c.strokeStyle = '#ffffff'; c.lineWidth = 1; c.beginPath(); c.arc(p.x0, p.y0, r * 0.92, 0, TAU); c.stroke();
      } else if (p.kind === 6) {   // firework spark with gravity and a short tail
        const tt = q * p.dur, g = H * 0.16;
        x = p.x0 + p.vx * (1 - Math.exp(-2.2 * tt)) / 2.2; y = p.y0 + p.vy * (1 - Math.exp(-2.2 * tt)) / 2.2 + 0.5 * g * tt * tt;
        a = q < 0.7 ? 1 : (1 - q) / 0.3;
        const tw2 = q > 0.45 ? 0.6 + 0.4 * Math.sin(tt * 40 + p.ph) : 1;
        const t2 = Math.max(0, tt - 0.06), x2 = p.x0 + p.vx * (1 - Math.exp(-2.2 * t2)) / 2.2, y2 = p.y0 + p.vy * (1 - Math.exp(-2.2 * t2)) / 2.2 + 0.5 * g * t2 * t2;
        if (q < 0.5) { c.globalAlpha = a * 0.5; blitC(c, SPR.bloom[p.c | 0], x2, y2, p.size * 0.6); }
        c.globalAlpha = a * tw2; blitC(c, SPR.bloom[p.c | 0], x, y, p.size);
      } else if (p.kind === 7) {   // sparkle rain
        x = p.x0 + Math.sin(q * 6 + p.ph) * 12; y = p.y0 + p.vy * q;
        a = (q < 0.15 ? q / 0.15 : 1) * (q > 0.75 ? (1 - q) / 0.25 : 1) * (0.6 + 0.4 * Math.sin(q * 30 + p.ph));
        c.globalAlpha = a; blitC(c, SPR.spark[p.c | 0], x, y, p.size);
      } else if (p.kind === 8) {   // sunburst
        const e = easeOut(q);
        c.globalAlpha = (q < 0.2 ? q / 0.2 : 1 - (q - 0.2) / 0.8) * 0.8;
        c.save(); c.translate(p.x0, p.y0); c.rotate(p.ph + q * 0.8); const z = p.size * (0.4 + 0.6 * e); c.drawImage(SPR.rays.c, -z / 2, -z / 2, z, z); c.restore();
      } else if (p.kind === 10) {  // flash of soft light (size = diameter in px)
        c.globalAlpha = (q < 0.12 ? q / 0.12 : 1) * (1 - q) * (1 - q); blitC(c, SPR.halo[p.c | 0], p.x0, p.y0, p.size / 64 * (0.6 + 0.6 * easeOut(q)));
      }
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }

  function drawHand(c, T) {
    const from = hand[0], to = hand[1];
    if (!L || !L.jars[from] || !L.jars[to]) return;
    const pt = j => { const J = L.jars[j]; return [J.cx + L.jw * 0.08, J.y + L.jh * 0.34 - fx.lift[j] * L.lift]; };
    const A = pt(from), B = pt(to);
    const P = 2.6, t = ((T - handT0) % P + P) % P;
    let x, y, press = 0, alpha = 1, ripple = -1, rx = 0, ry = 0;
    if (reduced) {
      const atA = t < P / 2; x = atA ? A[0] : B[0]; y = atA ? A[1] : B[1]; ripple = 0.5; rx = x; ry = y;
    } else if (t < 0.45) { const p = easeOut(t / 0.45); x = A[0] + 24 * (1 - p); y = A[1] + 46 * (1 - p); alpha = p; }
    else if (t < 0.7) { x = A[0]; y = A[1]; press = Math.sin((t - 0.45) / 0.25 * Math.PI); ripple = (t - 0.45) / 0.6; rx = A[0]; ry = A[1]; }
    else if (t < 1.35) {
      const p = easeInOut((t - 0.7) / 0.65); x = A[0] + (B[0] - A[0]) * p; y = A[1] + (B[1] - A[1]) * p - Math.sin(p * Math.PI) * 40;
      if (t < 1.05) { ripple = (t - 0.45) / 0.6; rx = A[0]; ry = A[1]; }
    } else if (t < 1.6) { x = B[0]; y = B[1]; press = Math.sin((t - 1.35) / 0.25 * Math.PI); ripple = (t - 1.35) / 0.6; rx = B[0]; ry = B[1]; }
    else if (t < 2.2) { x = B[0]; y = B[1]; alpha = 1 - (t - 1.6) / 0.6; if (t < 1.95) { ripple = (t - 1.35) / 0.6; rx = B[0]; ry = B[1]; } }
    else return;
    const k = clamp(L.d / 34, 0.85, 1.6);
    if (ripple >= 0 && ripple <= 1) {
      c.globalAlpha = (1 - ripple) * 0.85; c.strokeStyle = '#fffbe8'; c.lineWidth = 2.5;
      c.beginPath(); c.arc(rx, ry, (8 + ripple * 22) * k, 0, TAU); c.stroke();
    }
    c.globalAlpha = alpha * 0.9; blitC(c, SPR.soft, x + 6 * k, y + 26 * k, 1.05 * k);
    c.globalAlpha = alpha;
    c.save(); c.translate(x, y); c.scale(k * (1 - press * 0.08), k * (1 - press * 0.08)); c.rotate(-0.18);
    c.beginPath();
    rr(c, -5, 0, 10, 28, 5);
    rr(c, 3, 15, 9, 15, 4.5);
    rr(c, 10, 18, 8.5, 14, 4.2);
    rr(c, 16, 21, 7.5, 12, 3.8);
    rr(c, -6, 19, 30, 26, 10);
    c.fillStyle = 'rgba(255,250,236,0.97)'; c.fill();
    c.beginPath(); c.ellipse(-8, 33, 5, 10, -0.6, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(16,32,44,0.55)'; c.lineWidth = 1.3 / k;
    c.beginPath(); rr(c, -5, 0, 10, 28, 5); c.stroke();
    c.fillStyle = 'rgba(255,214,140,0.9)'; c.beginPath(); c.arc(0, 4, 3, 0, TAU); c.fill();
    c.restore();
    c.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- spawning
  function allocP() { for (let i = 0; i < PT.length; i++) if (!PT[i].on) return PT[i]; return null; }

  function pickWindow() {
    if (!levelWindows.length) return null;
    const f = clamp(hamlet.focus | 0, 0, 4);
    const cands = levelWindows.filter(w => w.lane === f && !w.lit);
    const list = cands.length ? cands : levelWindows;
    return list[(winCursor++) % list.length];
  }

  function spawnRelease(j, T) {
    if (reduced || !shelf || !L || !L.jars[j]) return;
    const st = shelf.jars[j], J = L.jars[j];
    if (!st.items.length) return;
    const col = st.items[0].c | 0, w = pickWindow();
    const tx = w ? w.x : J.cx, ty = w ? w.y : insets.top;
    const r = rng((j + 1) * 7919 + (T * 1000 | 0));
    for (let k = 0; k < Math.max(4, st.items.length); k++) {
      const p = allocP(); if (!p) return;
      p.on = true; p.kind = 1; p.c = col; p.t0 = T + k * 0.06; p.dur = 1.25 + r() * 0.35;
      p.x0 = J.cx + (r() - 0.5) * L.jw * 0.5; p.y0 = J.y + L.d * 0.2;
      p.tx = tx + (r() - 0.5) * 6; p.ty = ty + (r() - 0.5) * 4;
      p.cx = (p.x0 + p.tx) / 2 + (r() - 0.5) * W * 0.5; p.cy = Math.min(p.y0, p.ty) - 60 - r() * 80;
      p.size = 0.62; p.ph = r() * TAU;
    }
    for (let k = 0; k < 10; k++) {
      const p = allocP(); if (!p) return;
      const a = r() * TAU, v = L.d * (0.6 + r() * 0.8);
      p.on = true; p.kind = 4; p.c = k % 2 ? col : 7; p.size = 0.35; p.t0 = T; p.dur = 0.5 + r() * 0.3; p.x0 = J.cx; p.y0 = J.y + L.d * 0.4; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
    }
  }

  function addP(kind, t0, dur, x0, y0, c, size) {
    const p = allocP(); if (!p) return null;
    p.on = true; p.kind = kind; p.t0 = t0; p.dur = dur; p.x0 = x0; p.y0 = y0; p.c = c; p.size = size; p.vx = 0; p.vy = 0; p.ph = 0;
    return p;
  }
  // a firefly landing in a jar: a small flash and a few sparks at its slot
  function spawnLand(x, y, col, T) {
    if (reduced) return;
    addP(10, T, 0.32, x, y, col, L.d * 2.2);
    for (let q = 0; q < 4; q++) {
      const a = -Math.PI / 2 + (q - 1.5) * 0.7, v = L.d * (0.7 + 0.2 * q);
      const p = addP(4, T, 0.4, x, y - L.d * 0.2, q % 2 ? col : 10, 0.3); if (p) { p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v; }
    }
  }
  // a jar finished: white flash (drawn on the jar), shockwave, sunburst and a spray of sparkles in its colour
  function spawnComplete(j, T) {
    if (reduced || !L || !L.jars[j] || !shelf) return;
    const J = L.jars[j], st = shelf.jars[j], col = st && st.items.length ? st.items[0].c | 0 : 7;
    const cx = J.cx, cy = J.y + L.jh * 0.45;
    addP(10, T, 0.55, cx, cy, col, L.jh * 1.5);
    addP(10, T, 0.3, cx, cy, 10, L.jw * 1.6);
    let p = addP(8, T, 0.9, cx, cy, 7, L.jh * 2.4); if (p) p.ph = j;
    addP(5, T, 0.55, cx, cy, 7, L.jh * 0.85);
    addP(5, T + 0.08, 0.6, cx, cy, col, L.jh * 1.1);
    const r = rng((j + 3) * 131 + (T * 1000 | 0));
    for (let k = 0; k < 22; k++) {
      const a = r() * TAU, v = L.d * (1.6 + r() * 2.2);
      p = addP(k % 3 ? 4 : 6, T + r() * 0.06, 0.55 + r() * 0.35, cx + (r() - 0.5) * L.jw * 0.6, cy + (r() - 0.5) * L.jh * 0.6, k % 4 === 0 ? 7 : (k % 4 === 1 ? 10 : col), k % 3 ? 0.42 + r() * 0.3 : 0.45);
      if (p) { p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v - L.d * 0.8; p.ph = r() * TAU; }
    }
  }

  function celebrateWindow(x, y, u) {
    if (reduced) return;
    const T = nowS();
    let p = allocP();
    if (p) { p.on = true; p.kind = 3; p.x0 = x; p.y0 = y; p.t0 = T; p.dur = 1.6; p.c = 10; p.size = 2.4 * Math.max(0.6, u); }
    for (let r = 0; r < 2; r++) { p = allocP(); if (p) { p.on = true; p.kind = 5; p.x0 = x; p.y0 = y; p.t0 = T + r * 0.18; p.dur = 0.9; p.c = r ? 8 : 10; p.size = 46 * Math.max(0.6, u); } }
    for (let q = 0; q < 16; q++) {
      p = allocP(); if (!p) break;
      const ang = q / 16 * TAU, v = (26 + (q % 3) * 10) * Math.max(0.6, u);
      p.on = true; p.kind = 4; p.t0 = T + (q % 4) * 0.04; p.dur = 0.9; p.x0 = x; p.y0 = y; p.vx = Math.cos(ang) * v; p.vy = Math.sin(ang) * v; p.c = q % 2 ? 10 : 8; p.size = 0.35;
    }
    animUntil = Math.max(animUntil, T + 1.8); dirty = true;
  }

  function spawnPop(x, y, c, T) {
    if (reduced) return;
    const p = allocP(); if (!p) return;
    p.on = true; p.kind = 3; p.x0 = x; p.y0 = y; p.t0 = T; p.dur = 0.6; p.c = c; p.size = 0.7;
  }

  function finishAll() {
    for (let i = 0; i < FL.length; i++) FL[i].on = false;
    const T = nowS();
    const n = shelf ? Math.min(shelf.jars.length, MAXJ) : 0;
    for (let j = 0; j < n; j++) {
      if (fx.cStart[j] >= 0 && !fx.released[j]) { fx.released[j] = 1; spawnRelease(j, T); }
    }
    fx.hidden.fill(0); fx.cStart.fill(-1); fx.uStart.fill(-1); fx.wake.fill(-1); fx.spawnT.fill(-1);
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    if (pending) { const p = pending; pending = null; p.res(); }
    dirty = true;
  }

  // ---------------------------------------------------------------- input
  function jarAt(x, y) {
    if (scene === 'home' || !shelf) return -1;
    if (layoutDirty || !L) layout();
    const n = Math.min(shelf.jars.length, L.jars.length);
    for (let j = 0; j < n; j++) {
      const J = L.jars[j], lift = fx.lift[j] * L.lift;
      if (x >= J.hx0 && x < J.hx1 && y >= J.hy0 - lift && y <= J.hy1) return j;
    }
    return -1;
  }
  function onPointer(e) {
    if (e.button !== undefined && e.button > 0) return;
    const r = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
    const j = jarAt(e.clientX - r.left, e.clientY - r.top);
    if (j >= 0 && tapFn) { try { tapFn(j); } catch (err) { if (typeof console !== 'undefined') console.error('[render tap]', err); } }
  }

  // ---------------------------------------------------------------- public API
  JL.render = {
    init(cv) {
      canvas = cv; ctx = cv.getContext('2d');
      if (cv.style) {
        const s = cv.style;
        if (!s.position) s.position = 'fixed';
        s.left = s.left || '0'; s.top = s.top || '0'; s.display = 'block'; s.touchAction = 'none';
        if (!s.zIndex) s.zIndex = '0';
      }
      if (!theme && JL.themeById) theme = JL.themeById('forest');
      if (JL.moon && JL.moon.phase) { try { JL.render.setMoon(JL.moon.phase(new Date())); } catch (e) { /* keep default */ } }
      buildPalette();
      if (cv.addEventListener) {
        if (typeof globalThis.PointerEvent !== 'undefined' || 'onpointerdown' in cv) cv.addEventListener('pointerdown', onPointer);
        else { cv.addEventListener('mousedown', onPointer); cv.addEventListener('touchstart', e => { const t = e.changedTouches && e.changedTouches[0]; if (t) onPointer({ clientX: t.clientX, clientY: t.clientY }); }, { passive: true }); }
      }
      if (globalThis.addEventListener) {
        const onR = () => { dirty = true; checkSize(); tick(nowS(), true); };
        globalThis.addEventListener('resize', onR);
        globalThis.addEventListener('orientationchange', onR);
      }
      checkSize();
      // v0.6.0: the built-in font loads a moment after start; measure and draw text again once it's ready.
      try {
        const F = globalThis.document && document.fonts;
        if (F && F.load) Promise.all([F.load("600 16px 'Fredoka'"), F.load("700 16px 'Fredoka'")]).then(() => {
          for (const k in textW) delete textW[k];
          layoutDirty = true; bgDirty = true; spritesDirty = true; dirty = true;
          if (JL.ui && JL.ui.refit) JL.ui.refit();
        }).catch(() => {});
      } catch (e) { /* no font loading API */ }
      if (!started && typeof requestAnimationFrame === 'function') { started = true; requestAnimationFrame(frame); }
    },
    setInsets(o) {
      if (!o) return;
      if (typeof o.top === 'number') insets.top = Math.max(0, o.top);
      if (typeof o.bottom === 'number') insets.bottom = Math.max(0, o.bottom);
      layoutDirty = true; bgDirty = true; dirty = true;
    },
    setTheme(t) { if (!t) return; theme = t; buildPalette(); spritesDirty = true; bgDirty = true; dirty = true; },
    setReducedMotion(b) { reduced = !!b; bgDirty = true; dirty = true; if (reduced) { for (let i = 0; i < PT.length; i++) PT[i].on = false; } },
    setMoon(ph) {
      if (!ph) return;
      let il = ph.illumination, wx = ph.waxing;
      if (il === undefined && typeof ph.fraction === 'number') il = (1 - Math.cos(TAU * ph.fraction)) / 2;
      if (wx === undefined && typeof ph.fraction === 'number') wx = ph.fraction < 0.5;
      moon = { illumination: clamp(+il || 0, 0, 1), waxing: wx !== false, fraction: ph.fraction, name: ph.name };
      bgDirty = true; dirty = true;
    },
    setScene(name) {
      const s = name === 'home' ? 'home' : 'level';
      if (s !== scene) { scene = s; bgDirty = true; dirty = true; if (s === 'home') { hand = null; for (let i = 0; i < PT.length; i++) if (PT[i].kind !== 2) PT[i].on = false; } }
    },
    setHamlet(h) {
      if (!h) return;
      const lanes = [0, 0, 0, 0, 0];
      if (Array.isArray(h.lanes)) for (let i = 0; i < 5; i++) lanes[i] = clamp(h.lanes[i] | 0, 0, 6);
      let focus = h.focus;
      if (typeof focus !== 'number') { focus = lanes.findIndex(v => v < 6); if (focus < 0) focus = 4; }
      const more = hamlet && hamlet.lanes && lanes.some((v, i) => v > (hamlet.lanes[i] | 0));
      hamlet = { lanes: lanes, focus: clamp(focus | 0, 0, 4) };
      if (more) litCelebrate = true; // the next Home draw celebrates the newly lit windows
      bgDirty = true; dirty = true;
    },
    setLevel(state) {
      finishAll();
      for (let i = 0; i < PT.length; i++) if (PT[i].kind !== 2) PT[i].on = false;
      shelf = state || null; selected = null; fx.lift.fill(0); fx.flashT.fill(-1); fx.released.fill(0);
      layoutDirty = true; dirty = true;
    },
    update(next, info) {
      info = info || {};
      if (!next) return Promise.resolve();
      if (!shelf || !L) { JL.render.setLevel(next); return Promise.resolve(); }
      if (layoutDirty) layout();
      finishAll();
      const prev = shelf, T = nowS(), DUR = D();
      shelf = next;
      if (next.jars.length !== prev.jars.length) {
        layout();
        for (let j = prev.jars.length; j < next.jars.length && j < MAXJ; j++) fx.spawnT[j] = T;
      }
      fx.released.fill(0);
      let end = T, pourEnd = T;
      const p = info.pour;
      if (p && DUR.pour > 0 && prev.jars[p.from] && next.jars[p.to] && L.jars[p.from] && L.jars[p.to]) {
        const srcLen = prev.jars[p.from].items.length, dstLen = next.jars[p.to].items.length;
        const n = Math.min(p.n || (dstLen - prev.jars[p.to].items.length), dstLen, srcLen, MAXCAP);
        const colour = p.colour !== undefined ? p.colour : (next.jars[p.to].items[dstLen - 1] || {}).c | 0;
        if (n > 0) {
          const A = L.jars[p.from], B = L.jars[p.to];
          const liftA = fx.lift[p.from] * L.lift;
          fx.hidden[p.to] = n;
          for (let k = 0; k < n; k++) {
            let f = null; for (let i = 0; i < FL.length; i++) if (!FL[i].on) { f = FL[i]; break; }
            if (!f) { fx.hidden[p.to]--; continue; }
            f.on = true; f.c = colour; f.to = p.to;
            f.x0 = A.cx; f.y0 = slotY(A, srcLen - 1 - k) - liftA - L.d * 0.06;
            f.x1 = B.cx; f.y1 = slotY(B, dstLen - n + k);
            f.cx = (f.x0 + f.x1) / 2; f.cy = Math.min(f.y0, f.y1, A.y - liftA, B.y) - Math.max(L.d * 1.1, Math.abs(f.x1 - f.x0) * 0.3);
            f.t0 = T + k * DUR.stag; f.dur = DUR.pour; f.ls = 0;
            spawnLand(f.x1, f.y1, colour, f.t0 + f.dur);
          }
          // lift-off puff of sparkles at the source jar's mouth
          if (!reduced) for (let q = 0; q < 5; q++) { const pp = addP(4, T, 0.4, A.cx, A.y - liftA, q % 2 ? colour : 8, 0.3); if (pp) { const a = -Math.PI / 2 + (q - 2) * 0.5; pp.vx = Math.cos(a) * L.d * 0.9; pp.vy = Math.sin(a) * L.d * 0.9; } }
          pourEnd = T + (n - 1) * DUR.stag + DUR.pour; end = Math.max(end, pourEnd);
        }
      }
      const m = Math.min(prev.jars.length, next.jars.length, MAXJ);
      for (let j = 0; j < m; j++) {
        const a = prev.jars[j].items, b = next.jars[j].items;
        for (let i = 0; i < b.length && i < MAXCAP; i++) {
          if (!b[i].s && a[i] && a[i].s && a[i].c === b[i].c) {
            const st = T + (reduced ? 0 : 0.08);
            fx.wake[j * MAXCAP + i] = st; end = Math.max(end, st + DUR.wake);
            if (!reduced) {
              for (let q = 0; q < 6; q++) { const pp = allocP(); if (!pp) break; const ang = q / 6 * TAU, v = L.d * 0.55; pp.on = true; pp.kind = 4; pp.c = q % 2 ? 8 : 10; pp.size = 0.3; pp.t0 = st; pp.dur = 0.45; pp.x0 = L.jars[j].cx; pp.y0 = slotY(L.jars[j], i); pp.vx = Math.cos(ang) * v; pp.vy = Math.sin(ang) * v; }
            }
          }
        }
        if (next.jars[j].done && !prev.jars[j].done) { fx.cStart[j] = pourEnd; end = Math.max(end, pourEnd + DUR.complete); spawnComplete(j, pourEnd); }
        if (prev.jars[j].locked && !next.jars[j].locked) { fx.uStart[j] = pourEnd + (reduced ? 0 : 0.12); end = Math.max(end, fx.uStart[j] + DUR.unlock); }
      }
      animUntil = Math.max(animUntil, end + 0.05);
      dirty = true;
      // Build 3: .landed resolves the moment the poured fireflies land (the last jar is full),
      // so the win celebration can start then instead of after the jar-complete animation.
      const landedMs = Math.max(0, (pourEnd - T) * 1000);
      const landed = landedMs < 1 ? Promise.resolve() : new Promise(res => setTimeout(res, landedMs));
      if (end <= T + 0.001) { const done = Promise.resolve(); done.landed = landed; return done; }
      const all = new Promise(res => {
        pending = { end: end, res: res };
        pendingTimer = setTimeout(() => { if (pending) finishAll(); }, (end - T) * 1000 + 700);
      });
      all.landed = landed;
      return all;
    },
    setSelected(j) { selected = (j === null || j === undefined || j < 0) ? null : j; dirty = true; },
    // setGauge({movesLeft, budget, pulse}) : beads = moves left out of the budget (one bead per move up to 40, then
    // each bead stands for budget/40 moves); pulse:true (after a pour) pops the spent bead and, at five or fewer
    // moves left, shows a short speech bubble. null = no gauge (tutorial / daily): Granny awake and smiling.
    setGauge(g) {
      const T = nowS();
      dirty = true;
      if (!g || g.budget == null || !isFinite(g.budget) || g.budget <= 0) {
        gauge = null; GZ.n = 0; GZ.lit = 0; GZ.bubble = null; GZ.popT.fill(-1); GZ.growT.fill(-1); return;
      }
      const budget = Math.max(1, Math.round(g.budget));
      const ml = clamp(Math.round(+g.movesLeft || 0), 0, 9999);
      const n = Math.min(budget, 40), per = budget / n;
      const lit = clamp(Math.ceil(ml / per - 1e-9), 0, n);
      const had = !!gauge, prevN = GZ.n, prevLit = GZ.lit;
      gauge = { movesLeft: ml, budget: budget };
      GZ.n = n; GZ.per = per; GZ.lit = lit; GZ.ml = ml;
      if (layoutDirty || !L) layout();
      if (!had || n !== prevN) {
        GZ.popT.fill(-1); GZ.growT.fill(-1); GZ.bubble = null;
        if (!reduced) for (let i = 0; i < lit; i++) GZ.growT[i] = T + i * Math.min(0.03, 0.9 / n);   // beads light up one by one
        GZ.animUntil = Math.max(GZ.animUntil, T + 1.4);
      } else if (lit < prevLit) {
        for (let i = lit; i < prevLit; i++) {
          GZ.growT[i] = -1;
          if (g.pulse && !reduced) {
            GZ.popT[i] = T;
            beadPos(i, _bp);
            for (let q = 0; q < 6; q++) { const pp = allocP(); if (!pp) break; const ang = q / 6 * TAU + 0.3, v = L.tg.granny.beadR * 4.5; pp.on = true; pp.kind = 4; pp.c = q % 2 ? 7 : 10; pp.size = 0.26; pp.t0 = T; pp.dur = 0.5; pp.x0 = _bp[0]; pp.y0 = _bp[1]; pp.vx = Math.cos(ang) * v; pp.vy = Math.sin(ang) * v - v * 0.4; }
            const pg = allocP(); if (pg) { pg.on = true; pg.kind = 3; pg.x0 = _bp[0]; pg.y0 = _bp[1]; pg.t0 = T; pg.dur = 0.55; pg.c = 0; pg.size = L.tg.granny.beadR * 0.16; }
          }
        }
        GZ.animUntil = Math.max(GZ.animUntil, T + 0.7);
      } else if (lit > prevLit) {
        for (let i = prevLit; i < lit; i++) { GZ.popT[i] = -1; GZ.growT[i] = reduced ? -1 : T + (i - prevLit) * 0.05; }
        GZ.animUntil = Math.max(GZ.animUntil, T + 0.8);
      }
      if (g.pulse && ml <= 5 && ml >= 1) {
        GZ.bubble = ml === 1 ? 'Last move!' : ml + ' moves left';
        GZ.bubbleT0 = T; GZ.bubbleLow = ml <= 2;
        GZ.animUntil = Math.max(GZ.animUntil, T + 2.4);
        if (ml === 5 && !reduced && !doze) { GZ.yawnT0 = T + 0.15; GZ.nextYawn = T + 99; }   // a yawn with the first warning
      }
      if (ml > 5) { GZ.bubble = null; GZ.yawnT0 = -1; GZ.nextYawn = T + 1.5; }
    },
    // setDawn(f | null): f = elapsed / limit on Dawn levels. The horizon warms and the stars fade as f rises.
    setDawn(f) {
      const v = (f === null || f === undefined || !isFinite(+f)) ? null : clamp(+f, 0, 1);
      if (v === null) { if (dawn !== null) { dawn = null; dawnAmt = 0; dirty = true; } return; }
      if (dawn === null) { dawnAmt = v; dawnDirty = true; dirty = true; }
      if (dawn === null || Math.abs(v - dawn) > 0.002) dirty = true;
      dawn = v;
    },
    setDoze(b) { doze = !!b; dirty = true; },
    showHand(pair) { hand = (pair && pair.length === 2) ? [pair[0] | 0, pair[1] | 0] : null; handT0 = nowS(); dirty = true; },
    onJarTap(fn) { tapFn = typeof fn === 'function' ? fn : null; },
    jarAt: jarAt,
    flash(j) { if (typeof j === 'number' && j >= 0 && j < MAXJ) { fx.flashT[j] = nowS(); animUntil = Math.max(animUntil, fx.flashT[j] + D().flash); dirty = true; } },
    // celebrateWin(): starts the instant it is called (ui calls it as the last firefly lands): a flash of light from
    // the shelf, a sunburst, shockwaves, firework bursts in the level's firefly colours, rising fireflies and a
    // sparkle rain. The promise resolves after about 1.25 s; the sparkles finish behind the win dialog.
    celebrateWin() {
      const T = nowS();
      if (layoutDirty || !L) layout();
      const sh = L && L.shelves.length ? L.shelves[L.shelves.length - 1] : null;
      winX = W / 2;
      winY = (scene !== 'home' && L && L.jars.length) ? (Math.min(...L.jars.map(J => J.y)) + (sh ? sh.y : H * 0.6)) / 2 : H * 0.6;
      if (reduced) {
        // no flashing or big motion: a gentle gold glow on the shelf fades in and out
        animUntil = T + 0.3; dirty = true; return new Promise(res => setTimeout(res, 300));
      }
      winT0 = T;
      const cols = [];
      if (shelf && shelf.totals) shelf.totals.forEach((v, i) => { if (v > 0) cols.push(i); });
      if (!cols.length) for (let i = 0; i < 7; i++) cols.push(i);
      const r = rng((T * 1000) | 0);
      const big = Math.max(W, H);
      addP(10, T, 0.45, winX, winY, 7, Math.min(W, H) * 0.8);
      addP(5, T, 0.7, winX, winY, 7, big * 0.55);
      addP(5, T + 0.1, 0.8, winX, winY, 8, big * 0.75);
      addP(5, T + 0.2, 0.9, winX, winY, 8, big * 0.95);
      // fireworks: the first bursts right away, the rest follow quickly
      const top = insets.top + 20, bot = Math.max(top + 60, winY);
      const lite = emaMs > 6;          // a slow device gets a lighter (still immediate) show
      const bursts = [[0, 0.5, 0.42], [0.08, 0.2, 0.3], [0.16, 0.8, 0.28], [0.32, 0.32, 0.55], [0.44, 0.7, 0.5], [0.62, 0.5, 0.18], [0.82, 0.18, 0.6]].slice(0, lite ? 4 : 7);
      bursts.forEach((bz, bi) => {
        const bx = W * bz[1] + (r() - 0.5) * W * 0.08, by = top + (bot - top) * bz[2];
        const col = cols[bi % cols.length], col2 = cols[(bi + 2) % cols.length];
        addP(10, T + bz[0], 0.4, bx, by, col, Math.min(W, H) * 0.5);
        addP(5, T + bz[0], 0.5, bx, by, col, Math.min(W, H) * 0.2);
        const N = lite ? 14 : 22, v0 = Math.min(W, H) * (0.55 + r() * 0.25);
        for (let k = 0; k < N; k++) {
          const a = k / N * TAU + r() * 0.2, v = v0 * (0.75 + r() * 0.35);
          const p = addP(6, T + bz[0], 1.0 + r() * 0.5, bx, by, k % 5 === 0 ? 10 : (k % 2 ? col : col2), 0.42 + r() * 0.25);
          if (p) { p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v; p.ph = r() * TAU; }
        }
      });
      // fireflies rising from the shelf
      for (let k = 0; k < (lite ? 10 : 20); k++) {
        const p = addP(2, T + r() * 0.1, 1.2 + r() * 0.7, W * (0.08 + r() * 0.84), winY + (r() - 0.2) * 60, cols[k % cols.length], 0.45 + r() * 0.35);
        if (p) { p.vx = (r() - 0.5) * 70; p.vy = H * (0.3 + r() * 0.35); p.ph = r() * TAU; }
      }
      // sparkle rain from the top
      for (let k = 0; k < (lite ? 20 : 42); k++) {
        const p = addP(7, T + r() * 1.0, 1.1 + r() * 0.8, r() * W, insets.top - 10 + r() * 40, [7, 8, 9, 10, 11][k % 5], 0.3 + r() * 0.35);
        if (p) { p.vy = H * (0.45 + r() * 0.35); p.ph = r() * TAU; }
      }
      let end = T;
      for (let i = 0; i < PT.length; i++) if (PT[i].on) end = Math.max(end, PT[i].t0 + PT[i].dur);
      animUntil = Math.max(animUntil, end, T + 2.7); dirty = true;
      return new Promise(res => setTimeout(res, 1250));
    },
    // ---- for tests and the overseer's tools (not part of the contract)
    _raf(ms) { tick(ms / 1000, false); },
    _tick(tSeconds) { tick(tSeconds === undefined ? nowS() : tSeconds, true); },
    _layout() { if (layoutDirty || !L) layout(); return L; },
    _stats() { return stats; },
    _winT0() { return winT0; },
    _bubbleBox() { return GZ.bubble ? (GZ.lastBubble || null) : null; },
    _gauge() { return { n: GZ.n, lit: GZ.lit, per: GZ.per, bubble: GZ.bubble, dim: GZ.dim, lid: lidAmt, dawn: dawn, dawnAmt: dawnAmt }; }
  };
})(globalThis.JL = globalThis.JL || {});
