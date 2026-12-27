/* Jarlight audio: every sound synthesised with the Web Audio API (no samples), plus vibration. Agent D (build 2).
   Graph:  sfx voices -> sfx bus ------------------------------------\
           voices -> reverb send -> convolver -> return ---------------> compressor -> master -> speakers
           music (generative groove + crickets) -> instance bus -> music bus -> duck --/
   All tuning is D major pentatonic (D E F# A B) so the music, chimes and kalimba agree.

   Music (build 2): a generative, gentle-but-upbeat groove driven by a lookahead scheduler on AudioContext time
   (a 25 ms timer schedules 16th-note steps up to 120 ms ahead). Marimba arpeggios, a counter-melody (flute or
   bell), a plucked bass on the beat, shaker on the off-beats, brushes on 2 and 4, a soft pad and very quiet
   crickets. Progressions are I-V-vi-IV style; the arrangement changes every 8 bars (density, register, rhythm,
   breaks) so it never sounds like one loop. Home is calmer (slower, sparser) than levels and the daily.
   Tension 0..1 (setTension, or derived from movesLow / timer / timeLow) speeds the tempo up to +12% and, above
   0.5, adds a ticking hi-hat and pulsing bass. */
(function (JL) {
  'use strict';

  // ---------- pitch helpers ----------
  const PENTA = [0, 2, 4, 7, 9];
  const ROOT = 62; // D4
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  // step 0 = D4, 5 = D5, 10 = D6 ...
  function penta(step) {
    step = Math.max(0, Math.floor(step));
    return ROOT + 12 * Math.floor(step / 5) + PENTA[step % 5];
  }
  function pf(step) { return mtof(penta(step)); }
  function clampN(v, lo, hi, dflt) { v = Number(v); if (!isFinite(v)) v = dflt; return v < lo ? lo : v > hi ? hi : v; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  const MAX_VOICES = 48;
  const MUSIC_VOICES = 32;   // music never takes the last 16 voices, so effects always sound
  const SILENT = 0.0001;
  const LOOKAHEAD = 0.12;    // seconds of music scheduled ahead of the audio clock
  const TICK_MS = 25;        // scheduler timer

  // ---------- state ----------
  let ctx = null, master = null, comp = null, sfx = null, musicBus = null, duckG = null, musicSend = null;
  let revIn = null, noiseBuf = null;
  let soundOn = true, musicOn = true, vibrateOn = true;
  let inited = false, gestured = false, resumePending = false, resumeAt = 0, hidden = false;
  let voices = 0;
  let amb = null;          // running music instance
  let scene = 'home';
  let suspendTimer = null;
  const tens = { manual: 0, moves: 0, time: 0 };
  let trace = null;        // test hook: array of scheduled steps

  function AC() { return globalThis.AudioContext || globalThis.webkitAudioContext || null; }
  // While a resume is pending (just asked for inside a gesture) sounds may be scheduled; they play as soon as
  // the context starts. The 400 ms window stops a never-settling resume (WebKit outside a gesture) from queueing
  // a pile of sounds that would all fire at the next tap.
  function running() {
    return !!ctx && (ctx.state === 'running' || (resumePending && Date.now() - resumeAt < 400));
  }
  function nyq() { return (ctx ? ctx.sampleRate : 44100) * 0.45; }
  function safeF(f) { return f < 20 ? 20 : f > nyq() ? nyq() : f; }
  function setP(param, v) { try { if (param) param.value = v; } catch (e) { /* ignore */ } }
  function disc(nodes) { for (const n of nodes) { if (n) { try { n.disconnect(); } catch (e) { /* ignore */ } } } }

  // ---------- graph ----------
  function makeImpulse(seconds) {
    const sr = ctx.sampleRate, len = Math.max(1, Math.floor(sr * seconds));
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let y = 0;
      for (let i = 0; i < len; i++) {
        const p = i / len;
        const a = 0.85 - 0.7 * p;                 // one-pole lowpass that darkens the tail
        y += a * ((Math.random() * 2 - 1) - y);
        const pre = i < sr * 0.012 ? i / (sr * 0.012) : 1; // soft 12 ms onset
        d[i] = y * Math.pow(1 - p, 3.2) * pre;
      }
    }
    return buf;
  }

  function makeNoise() {
    const sr = ctx.sampleRate, len = Math.floor(sr * 1.0);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function buildGraph() {
    // Build 5: the music goes around the effects compressor straight to the master, so effects never squeeze it.
    // Only a gentle safety limiter sits after everything is summed.
    master = ctx.createGain(); master.gain.value = 0.9;
    let lim = null;
    try {
      lim = ctx.createDynamicsCompressor();
      setP(lim.threshold, -3); setP(lim.knee, 0); setP(lim.ratio, 20); setP(lim.attack, 0.003); setP(lim.release, 0.1);
      master.connect(lim); lim.connect(ctx.destination);
    } catch (e) { master.connect(ctx.destination); }
    comp = ctx.createDynamicsCompressor();   // effects only
    setP(comp.threshold, -16); setP(comp.knee, 10); setP(comp.ratio, 4);
    setP(comp.attack, 0.004); setP(comp.release, 0.25);
    comp.connect(master);
    sfx = ctx.createGain(); sfx.gain.value = 1; sfx.connect(comp);
    duckG = ctx.createGain(); duckG.gain.value = 1; duckG.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = musicLevel(); musicBus.connect(duckG);
    try {
      const conv = ctx.createConvolver();
      conv.buffer = makeImpulse(1.6);
      revIn = ctx.createGain(); revIn.gain.value = 1;
      const ret = ctx.createGain(); ret.gain.value = 0.3;
      revIn.connect(conv); conv.connect(ret); ret.connect(comp);
      musicSend = ctx.createGain(); musicSend.gain.value = musicLevel(); musicSend.connect(revIn);
    } catch (e) { revIn = null; musicSend = null; }
    noiseBuf = makeNoise();
  }

  function createCtx() {
    if (ctx) return ctx;
    const C = AC();
    if (!C) return null;
    try { ctx = new C({ latencyHint: 'interactive' }); }
    catch (e) { try { ctx = new C(); } catch (e2) { ctx = null; return null; } }
    try { buildGraph(); }
    catch (e) { try { ctx.close(); } catch (e2) { /* ignore */ } ctx = null; return null; }
    try {
      // Old iOS: playing a tiny silent buffer inside the gesture unlocks output.
      const b = ctx.createBuffer(1, 1, ctx.sampleRate), s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.onended = () => disc([s]); s.start(0); s.stop(ctx.currentTime + 0.05);
    } catch (e) { /* ignore */ }
    return ctx;
  }

  function resume() {
    if (!ctx || typeof ctx.resume !== 'function' || ctx.state === 'running' || ctx.state === 'closed') return;
    resumePending = true; resumeAt = Date.now();
    let p;
    try { p = ctx.resume(); } catch (e) { resumePending = false; return; }
    if (p && typeof p.then === 'function') {
      p.then(() => { resumePending = false; if (musicOn && !hidden) startAmbient(); },
        () => { resumePending = false; });
    } else resumePending = false;
  }

  function suspend() {
    if (!ctx || typeof ctx.suspend !== 'function' || ctx.state !== 'running') return;
    try { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
  }

  // ---------- voice building blocks ----------
  function track(src, nodes, live) {
    voices++;
    if (live) live.add(src);
    src.onended = () => { voices = Math.max(0, voices - 1); disc(nodes); if (live) live.delete(src); };
  }
  function envelope(g, t, a, peak, d) {
    g.gain.setValueAtTime(SILENT, t);
    g.gain.linearRampToValueAtTime(Math.max(peak, SILENT * 2), t + a);
    g.gain.exponentialRampToValueAtTime(SILENT, t + a + d);
  }
  function sendTo(v, amount, list) {
    if (amount > 0 && revIn) { const s = ctx.createGain(); s.gain.value = amount; v.connect(s); s.connect(revIn); list.push(s); }
  }

  // One enveloped oscillator. o: {f, t, type, a, d, g, send, detune, f2, glide, dest}
  function tone(o) {
    if (voices >= MAX_VOICES) return;
    const t = o.t, a = o.a == null ? 0.004 : o.a, d = o.d == null ? 0.4 : o.d;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(safeF(o.f), t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(safeF(o.f2), t + (o.glide || d));
    if (o.detune) setP(osc.detune, o.detune);
    const v = ctx.createGain();
    envelope(v, t, a, o.g, d);
    osc.connect(v); v.connect(o.dest || sfx);
    const nodes = [osc, v];
    sendTo(v, o.send || 0, nodes);
    osc.start(t); osc.stop(t + a + d + 0.03);
    track(osc, nodes);
  }

  // One enveloped filtered-noise burst. o: {t, a, d, g, type, f, f2, glide, Q, send}
  function noise(o) {
    if (voices >= MAX_VOICES || !noiseBuf) return;
    const t = o.t, a = o.a == null ? 0.002 : o.a, d = o.d == null ? 0.05 : o.d;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(safeF(o.f || 1000), t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(safeF(o.f2), t + (o.glide || d));
    setP(f.Q, o.Q == null ? 1 : o.Q);
    const v = ctx.createGain();
    envelope(v, t, a, o.g, d);
    src.connect(f); f.connect(v); v.connect(sfx);
    const nodes = [src, f, v];
    sendTo(v, o.send || 0, nodes);
    src.start(t, Math.random() * 0.8); src.stop(t + a + d + 0.03);
    track(src, nodes);
  }

  // A kalimba tine: sine body, soft detuned octave, tiny inharmonic "tine" tick.
  function kalimbaF(f, t, g, d) {
    g = g == null ? 1 : g; d = d || 1.1;
    tone({ f, t, a: 0.003, d, g: 0.15 * g, send: 0.3 });
    tone({ f: f * 2, t, a: 0.002, d: d * 0.32, g: 0.045 * g, detune: 6, send: 0.2 });
    tone({ f: f * 6.1, t, a: 0.001, d: 0.03, g: 0.025 * g });
  }

  // ---------- sounds ----------
  function sTap(t) {
    tone({ f: 2100, t, a: 0.001, d: 0.03, g: 0.04 });
    tone({ f: 1400, t, a: 0.001, d: 0.02, g: 0.018 });
  }

  function sInvalid(t) {
    tone({ f: 150, f2: 85, glide: 0.09, t, a: 0.003, d: 0.12, g: 0.16 });
    noise({ t, d: 0.05, g: 0.05, type: 'lowpass', f: 500, Q: 0.7 });
  }

  // Glass clink: three inharmonic partials (free-bar mode ratios), one clink per firefly moved.
  const GLASS = [[1, 1, 0.32], [2.76, 0.35, 0.16], [5.4, 0.12, 0.07]];
  function sClink(t, o) {
    const c = Math.round(clampN(o && o.colour, 0, 6, 0));
    const base = pf(10 + c); // D6 .. E7 by colour
    const n = Math.round(clampN(o && o.n, 1, 4, 1));
    for (let i = 0; i < n; i++) {
      const tt = t + i * 0.055, amp = 0.085 * (1 - i * 0.16), j = 1 + (Math.random() - 0.5) * 0.012;
      const parts = i === 0 ? GLASS : GLASS.slice(0, 2);
      for (const p of parts) tone({ f: base * p[0] * j, t: tt, a: 0.001, d: p[2], g: amp * p[1], send: 0.25 });
    }
  }

  // Cork pop: bandpassed noise sweeping down + a short body "thoop" + a tiny crack.
  function sCork(t) {
    noise({ t, d: 0.07, g: 0.22, type: 'bandpass', f: 1600, f2: 350, glide: 0.07, Q: 3 });
    tone({ f: 700, f2: 180, glide: 0.06, t, a: 0.002, d: 0.08, g: 0.13 });
    noise({ t, a: 0.001, d: 0.015, g: 0.04, type: 'highpass', f: 4000, Q: 0.7 });
  }

  function sKalimba(t, o) {
    const order = Math.round(clampN(o && o.order, 0, 11, 0));
    kalimbaF(pf(order + 3), t, 1); // order 0 = A4, climbing D major pentatonic
  }

  function sJarDone(t, o) { sCork(t); sKalimba(t + 0.06, o); }

  function sWake(t, o) {
    const n = Math.round(clampN(3 + ((o && o.count) || 1), 3, 8, 4));
    for (let i = 0; i < n; i++) {
      const f = pf(12 + i + Math.floor(Math.random() * 2));
      const tt = t + i * 0.045 + Math.random() * 0.01;
      tone({ f, t: tt, a: 0.01, d: 0.5, g: 0.032, send: 0.5 });
      tone({ f: f * 2.01, t: tt, a: 0.005, d: 0.18, g: 0.008, send: 0.4 });
    }
  }

  // Wooden click: two knocks, triangle body + narrow noise.
  function sUnlock(t) {
    [[0, 820], [0.07, 690]].forEach(([dt, f]) => {
      tone({ f, t: t + dt, type: 'triangle', a: 0.001, d: 0.05, g: 0.12 });
      noise({ t: t + dt, a: 0.001, d: 0.02, g: 0.08, type: 'bandpass', f: 2500, Q: 6 });
      tone({ f: 2300, t: t + dt, a: 0.001, d: 0.015, g: 0.025 });
    });
  }

  function sWin(t) {
    t += 0.4; // let the last jar's note ring first
    const steps = [5, 7, 8, 9, 10]; // D5 F#5 A5 B5 D6
    steps.forEach((s, i) => kalimbaF(pf(s), t + i * 0.12, 0.9, i === steps.length - 1 ? 1.8 : 0.9));
    sWake(t + 0.62, { count: 2 });
  }

  // Breathy sigh: noise through a formant-ish bandpass that lifts then sinks.
  function sigh(t, gain, len) {
    if (voices >= MAX_VOICES || !noiseBuf) return;
    gain = gain || 0.06; len = len || 1.6;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; setP(bp.Q, 1.4);
    bp.frequency.setValueAtTime(650, t);
    bp.frequency.linearRampToValueAtTime(1000, t + len * 0.22);
    bp.frequency.exponentialRampToValueAtTime(320, t + len * 0.94);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; setP(lp.frequency, 1800); setP(lp.Q, 0.5);
    const v = ctx.createGain();
    v.gain.setValueAtTime(SILENT, t);
    v.gain.linearRampToValueAtTime(gain, t + len * 0.25);
    v.gain.exponentialRampToValueAtTime(SILENT, t + len);
    src.connect(bp); bp.connect(lp); lp.connect(v); v.connect(sfx);
    const nodes = [src, bp, lp, v];
    sendTo(v, 0.3, nodes);
    src.start(t, Math.random() * 0.5); src.stop(t + len + 0.05);
    track(src, nodes);
  }

  function sFail(t) {
    t += 0.2;
    [6, 5, 3].forEach((s, i) => { // E5 D5 A4, slow and soft
      const f = pf(s), tt = t + i * 0.34;
      tone({ f, t: tt, a: 0.008, d: 1.0, g: 0.1, send: 0.35 });
      tone({ f: f * 2, t: tt, a: 0.004, d: 0.3, g: 0.02, send: 0.2 });
    });
    sigh(t + 1.05);
  }

  // Soft low bell (A3) with church-bell partial ratios.
  const BELL = [[0.5, 0.5, 2.6], [1, 1, 1.8], [1.19, 0.3, 1.2], [1.5, 0.25, 1.0], [2.0, 0.3, 0.9], [2.74, 0.1, 0.5]];
  function sJam(t) {
    const f = mtof(57);
    for (const p of BELL) tone({ f: f * p[0], t, a: 0.004, d: p[2], g: 0.07 * p[1], send: 0.35 });
  }

  function sButton(t) {
    tone({ f: 1000, t, type: 'triangle', a: 0.001, d: 0.025, g: 0.055 });
    tone({ f: 2600, t, a: 0.001, d: 0.01, g: 0.018 });
  }

  function sTaskDone(t) {
    tone({ f: pf(0), t, a: 0.01, d: 1.4, g: 0.045, send: 0.3 }); // warm D4 underneath
    [5, 7, 8].forEach((s, i) => { // D5 F#5 A5 strummed
      const f = pf(s), tt = t + i * 0.035;
      tone({ f, t: tt, a: 0.004, d: 1.6, g: 0.065, send: 0.4 });
      tone({ f: f * 2, t: tt, a: 0.003, d: 0.6, g: 0.018, send: 0.3 });
      tone({ f: f * 3, t: tt, a: 0.002, d: 0.3, g: 0.007 });
    });
  }

  function sLaneDone(t) {
    const steps = [5, 7, 8, 10, 12, 13, 15]; // D5 .. D7, one star at a time
    steps.forEach((s, i) => {
      const f = pf(s), tt = t + i * 0.2;
      tone({ f, t: tt, a: 0.006, d: 1.4, g: 0.055, send: 0.6 });
      tone({ f: f * 2, t: tt, a: 0.004, d: 0.5, g: 0.014, detune: 4, send: 0.5 });
      tone({ f: f * 4, t: tt, a: 0.002, d: 0.12, g: 0.007, send: 0.4 });
    });
    const tc = t + steps.length * 0.2 + 0.1;
    [5, 8, 10].forEach(s => tone({ f: pf(s), t: tc, a: 0.03, d: 2.4, g: 0.042, send: 0.6 }));
  }

  // ---------- build 2 sounds: moves low, time low, dawn, swift ----------
  // Soft glassy chime used by the moves-left countdown. u = urgency 0..1 (shorter, brighter).
  function chime(f, t, g, u) {
    const d = lerp(1.1, 0.55, u);
    tone({ f, t, a: 0.002, d, g: 0.075 * g, send: 0.35 });
    tone({ f: f * 2.76, t, a: 0.001, d: d * 0.3, g: lerp(0.012, 0.022, u) * g, send: 0.25 });
    tone({ f: f * 5.4, t, a: 0.001, d: 0.06, g: 0.008 * g });
  }

  // Granny Moon's soft yawn: a hummed "haa-mm" (sawtooth through a moving formant) with a breath under it.
  function yawn(t) {
    if (voices >= MAX_VOICES) return;
    const osc = ctx.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(230, t);
    osc.frequency.linearRampToValueAtTime(330, t + 0.38);
    osc.frequency.exponentialRampToValueAtTime(170, t + 1.25);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; setP(bp.Q, 2.2);
    bp.frequency.setValueAtTime(600, t);
    bp.frequency.linearRampToValueAtTime(900, t + 0.4);      // jaw opens ("aa")
    bp.frequency.exponentialRampToValueAtTime(380, t + 1.2); // and closes ("mm")
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; setP(lp.frequency, 1400); setP(lp.Q, 0.4);
    const v = ctx.createGain();
    v.gain.setValueAtTime(SILENT, t);
    v.gain.linearRampToValueAtTime(0.05, t + 0.3);
    v.gain.linearRampToValueAtTime(0.035, t + 0.8);
    v.gain.exponentialRampToValueAtTime(SILENT, t + 1.35);
    osc.connect(bp); bp.connect(lp); lp.connect(v); v.connect(sfx);
    const nodes = [osc, bp, lp, v];
    sendTo(v, 0.25, nodes);
    osc.start(t); osc.stop(t + 1.4);
    track(osc, nodes);
    sigh(t + 0.05, 0.03, 1.3);
  }

  // movesLow {left}: 5 = a soft yawn (and a low chime), 4..2 = a chime a step higher and a little more urgent
  // each move, 1 = a tiny two-note "last move" motif (ding-dong, F#6 -> D6). 0 or more than 5: silent.
  function sMovesLow(t, o) {
    const left = Math.round(clampN(o && o.left, 0, 99, 5));
    if (left === 5) { yawn(t); chime(pf(7), t + 0.05, 0.55, 0); return; }
    if (left === 4) { chime(pf(8), t, 0.75, 0.25); return; }
    if (left === 3) { chime(pf(9), t, 0.85, 0.5); chime(pf(9), t + 0.14, 0.3, 0.5); return; }
    if (left === 2) { chime(pf(10), t, 0.95, 0.75); chime(pf(10), t + 0.1, 0.55, 0.75); return; }
    if (left === 1) {
      chime(pf(12), t, 1, 0.6);          // F#6
      chime(pf(10), t + 0.2, 1.05, 0.4); // D6
      tone({ f: pf(5), t: t + 0.2, a: 0.01, d: 0.8, g: 0.03, send: 0.3 }); // soft D5 under the second note
    }
  }

  // timeLow {left}: a soft wooden clock tick-tock each second, a touch louder in the last three seconds.
  function sTimeLow(t, o) {
    const left = Math.round(clampN(o && o.left, 0, 99, 10));
    const tick = left % 2 === 0, g = left <= 3 ? 1.35 : 1;
    const f = tick ? 1900 : 1500;
    tone({ f, t, type: 'triangle', a: 0.001, d: 0.035, g: 0.05 * g });
    tone({ f: f * 2.3, t, a: 0.001, d: 0.012, g: 0.012 * g });
    noise({ t, a: 0.001, d: 0.012, g: 0.025 * g, type: 'bandpass', f: f * 1.6, Q: 7 });
  }

  // dawn: a gentle sunrise swell (D major 6/9 chord opening through a filter) that settles back down.
  function sDawn(t) {
    const notes = [0, 3, 5, 7, 8, 11]; // D4 A4 D5 F#5 A5 E6
    if (voices + notes.length > MAX_VOICES) return;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; setP(lp.Q, 0.7);
    lp.frequency.setValueAtTime(350, t);
    lp.frequency.exponentialRampToValueAtTime(3200, t + 1.7);
    lp.frequency.exponentialRampToValueAtTime(700, t + 4.6);
    const out = ctx.createGain(); out.gain.value = 1;
    lp.connect(out); out.connect(sfx);
    const shared = [lp, out];
    if (revIn) { const s = ctx.createGain(); s.gain.value = 0.45; out.connect(s); s.connect(revIn); shared.push(s); }
    const end = t + 4.9;
    let left = notes.length;
    notes.forEach((s, i) => {
      const o = ctx.createOscillator(); o.type = i < 2 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(pf(s), t); setP(o.detune, (i % 2 ? 1 : -1) * 4);
      const v = ctx.createGain(), pk = i < 2 ? 0.045 : 0.03, up = t + 1.3 + i * 0.07;
      v.gain.setValueAtTime(SILENT, t);
      v.gain.exponentialRampToValueAtTime(pk, up);
      v.gain.exponentialRampToValueAtTime(pk * 0.5, up + 1.0);
      v.gain.exponentialRampToValueAtTime(SILENT, end - 0.05);
      o.connect(v); v.connect(lp);
      o.start(t); o.stop(end);
      voices++;
      o.onended = () => { voices = Math.max(0, voices - 1); disc([o, v]); if (--left <= 0) disc(shared); };
    });
    // a few soft high glints as the light comes up
    [12, 13, 15].forEach((s, i) => tone({ f: pf(s), t: t + 1.2 + i * 0.18, a: 0.01, d: 0.7, g: 0.018, send: 0.6 }));
  }

  // swift: a quick sparkly rising flourish ending on a little twinkle. Waits for the win phrase to finish.
  function sSwift(t) {
    t += 0.9;
    [10, 11, 12, 13, 14, 15].forEach((s, i) => {
      const f = pf(s), tt = t + i * 0.042;
      tone({ f, t: tt, a: 0.002, d: 0.32, g: 0.045, send: 0.5 });
      tone({ f: f * 2, t: tt, a: 0.001, d: 0.08, g: 0.01 });
    });
    const tw = t + 6 * 0.042 + 0.06;
    [12, 15].forEach(s => tone({ f: pf(s), t: tw, a: 0.004, d: 0.9, g: 0.035, send: 0.6 }));
    tone({ f: pf(15) * 2, t: tw + 0.09, a: 0.002, d: 0.25, g: 0.012, send: 0.5 });
  }

  const SOUNDS = {
    tap: sTap, invalid: sInvalid, pour: sClink, clink: sClink, cork: sCork, kalimba: sKalimba,
    jarDone: sJarDone, wake: sWake, unlock: sUnlock, win: sWin, fail: sFail, jam: sJam,
    button: sButton, taskDone: sTaskDone, laneDone: sLaneDone,
    movesLow: sMovesLow, timeLow: sTimeLow, dawn: sDawn, swift: sSwift, yawn: (t) => yawn(t)
  };

  function play(name, opts) {
    if (!soundOn || !running() || !sfx) return false;
    const fn = SOUNDS[name];
    if (!fn) return false;
    if (voices >= MAX_VOICES) return false;
    try { fn(ctx.currentTime + 0.01, opts || {}); return true; }
    catch (e) { if (typeof console !== 'undefined') console.error('[audio:' + name + ']', e); return false; }
  }

  // ================= music: generative groove =================
  function musicLevel() { return scene === 'home' ? 0.56 : 0.68; }

  // Chords as pitch classes above D (D=0 E=2 F#=4 A=7 B=9), only pentatonic notes so every melody note fits.
  // root = bass pitch class (G = 5 is the one non-pentatonic note, in the bass only).
  const CHORDS = {
    I: { root: 0, tones: [0, 4, 7, 2] },   // D (6/9 colour)
    V: { root: 7, tones: [7, 2, 9, 4] },   // A sus2 / 6
    vi: { root: 9, tones: [9, 0, 4, 7] },  // Bm7
    IV: { root: 5, tones: [9, 0, 2, 7] }   // G6/9 without its root (B D E A)
  };
  const PROGS = [
    ['I', 'V', 'vi', 'IV'], ['vi', 'IV', 'I', 'V'], ['I', 'vi', 'IV', 'V'],
    ['IV', 'I', 'V', 'vi'], ['I', 'IV', 'vi', 'V'], ['I', 'V', 'IV', 'V']
  ];
  // Arp rhythms: 16 sixteenth steps, number = index into the chord-tone ladder, null = rest.
  const ARPS = {
    sparse: [0, null, null, null, 1, null, null, 2, null, null, 1, null, 3, null, null, null],
    lilt: [0, null, null, 2, null, null, 1, null, 3, null, null, 2, null, null, 1, null],
    eighths: [0, null, 1, null, 2, null, 1, null, 3, null, 2, null, 1, null, 2, null],
    bounce: [0, null, 2, 4, null, 2, null, 1, 0, null, 3, null, 2, null, 4, null],
    broken: [0, 2, 1, 3, 2, 4, 3, 1, 0, 2, 1, 3, 4, 3, 2, 1],
    rolling: [0, 1, 2, null, 3, 2, 1, null, 0, 1, 2, 3, 4, null, 2, null]
  };
  // Bass: step -> 'r' root / 'f' fifth / 'p' soft pickup (fifth). Always on the beat; a pickup on some.
  const BASSES = {
    half: { 0: 'r', 8: 'r' },
    halfp: { 0: 'r', 8: 'f', 14: 'p' },
    beat: { 0: 'r', 4: 'r', 8: 'f', 12: 'r' },
    drive: { 0: 'r', 4: 'f', 8: 'r', 12: 'f', 15: 'p' }
  };
  // Counter-melody rhythms over two bars: [bar, step, length in steps].
  const MOTIFS = [
    [[0, 0, 6], [0, 6, 2], [0, 8, 8], [1, 2, 4], [1, 8, 6]],
    [[0, 4, 4], [0, 10, 6], [1, 0, 4], [1, 6, 2], [1, 8, 8]],
    [[0, 0, 3], [0, 3, 3], [0, 6, 10], [1, 4, 4], [1, 10, 4]],
    [[0, 2, 2], [0, 4, 4], [0, 12, 4], [1, 0, 8], [1, 12, 2], [1, 14, 2]],
    [[0, 0, 8], [0, 8, 4], [0, 12, 4], [1, 0, 12]]
  ];
  // Arrangements. arp: rhythm choices; reg: arp register (0 low, 1 high); shaker/ghost/brush/pad: levels 0..1;
  // counter: 'low' flute / 'high' bell / null; dens: chance an arp note plays; build: bars 0-3 thin, 4-7 full.
  const SECTIONS = {
    light: { arp: ['lilt', 'eighths'], reg: 0, bass: 'beat', shaker: 0.8, ghost: 0, brush: 0, counter: 'high', cDens: 0.6, pad: 0.6, dens: 0.9 },
    groove: { arp: ['eighths', 'bounce'], reg: 0, bass: 'beat', shaker: 1, ghost: 0.35, brush: 1, counter: 'low', cDens: 0.85, pad: 0.45, dens: 0.95 },
    lift: { arp: ['broken', 'rolling', 'bounce'], reg: 1, bass: 'drive', shaker: 1, ghost: 0.7, brush: 1, counter: 'low', cDens: 1, pad: 0.35, dens: 0.97 },
    breather: { arp: ['sparse', 'lilt'], reg: 1, bass: 'halfp', shaker: 0.6, ghost: 0, brush: 0.5, counter: 'low', cDens: 0.7, pad: 1, dens: 0.85, build: true },
    homeA: { arp: ['sparse', 'lilt'], reg: 0, bass: 'half', shaker: 0.5, ghost: 0, brush: 0, counter: null, cDens: 0, pad: 0.9, dens: 0.85 },
    homeB: { arp: ['lilt', 'eighths'], reg: 0, bass: 'halfp', shaker: 0.6, ghost: 0, brush: 0, counter: 'high', cDens: 0.45, pad: 0.8, dens: 0.8 },
    homeC: { arp: ['eighths', 'sparse'], reg: 1, bass: 'halfp', shaker: 0.6, ghost: 0.12, brush: 0.35, counter: 'low', cDens: 0.55, pad: 0.7, dens: 0.85 }
  };
  const VARIANTS = {
    home: { bpm: 100, swing: 0.14, pool: ['homeA', 'homeB', 'homeC'], breakEvery: 0, vel: 0.85 },
    level: { bpm: 108, swing: 0.1, pool: ['light', 'groove', 'lift', 'groove'], breakEvery: 4, vel: 1 }
  };
  // Pentatonic ladder between two MIDI notes, optionally only one chord's tones.
  function ladder(lo, hi, pcs) {
    const out = [];
    for (let m = lo; m <= hi; m++) {
      const pc = ((m - ROOT) % 12 + 12) % 12;
      if (pcs ? pcs.indexOf(pc) >= 0 : PENTA.indexOf(pc) >= 0) out.push(m);
    }
    return out;
  }
  // Bass note for a pitch class, kept in 36..49 (C2..C#3): a real bass register; phones hear its harmonics.
  function bassNote(pc) { let m = 38 + pc; while (m > 49) m -= 12; while (m < 36) m += 12; return m; }

  function variantFor(name) { return name === 'home' ? 'home' : 'level'; }

  function newSection(a) {
    const V = VARIANTS[a.variant];
    let name;
    if (V.breakEvery && a.count > 0 && a.count % V.breakEvery === V.breakEvery - 1) name = 'breather';
    else {
      let guard = 0;
      do { name = pick(V.pool); } while (name === a.secName && guard++ < 8);
    }
    const S = SECTIONS[name];
    a.secName = name; a.sec = S; a.count++;
    a.prog = pick(PROGS);
    a.arp = ARPS[pick(S.arp)];
    a.arpLo = S.reg ? 69 : 62;                       // A4.. or D4..
    a.arpBase = Math.floor(Math.random() * 2);
    a.motif = pick(MOTIFS);
    a.cLadder = S.counter === 'high' ? ladder(74, 88) : ladder(57, 71); // D5..E6 bell or A3..B4 flute
    a.cPos = Math.floor(a.cLadder.length / 2) + Math.floor(rand(-2, 2));
    a.cMem = [];                                     // remembered motif pitches so the phrase repeats
    a.bar = 0; a.step = 0;
  }

  function startGenerative(manual) {
    if (amb || !ctx || !musicOn || hidden || !musicBus) return;
    try {
      const t = ctx.currentTime + 0.05;
      const a = { oscs: [], nodes: [], count: 0, manual: !!manual, live: new Set() };
      a.bus = ctx.createGain();
      a.bus.gain.setValueAtTime(SILENT, t);
      a.bus.gain.setTargetAtTime(1, t, 0.45); // ~1.5 s fade in
      a.bus.connect(musicBus);
      a.nodes.push(a.bus);
      if (musicSend) {
        a.wet = ctx.createGain();
        a.wet.gain.setValueAtTime(SILENT, t);
        a.wet.gain.setTargetAtTime(1, t, 0.45);
        a.wet.connect(musicSend); a.nodes.push(a.wet);
      }
      const layer = (gain, send) => {
        const L = { out: ctx.createGain(), send: null };
        L.out.gain.value = gain; L.out.connect(a.bus); a.nodes.push(L.out);
        if (a.wet && send > 0) { L.send = ctx.createGain(); L.send.gain.value = send; L.send.connect(a.wet); a.nodes.push(L.send); }
        return L;
      };
      a.L = {
        arp: layer(1, 0.22), counter: layer(1, 0.3), bass: layer(1, 0.03), perc: layer(1, 0.06),
        pad: layer(1, 0.4), tick: layer(1, 0), crk: layer(1, 0.15)
      };
      // Very quiet D3 pedal: warmth under the pad on headphones, near-silent on phone speakers.
      const dr = ctx.createOscillator(); dr.type = 'sine'; dr.frequency.value = mtof(50);
      const drG = ctx.createGain(); drG.gain.setValueAtTime(SILENT, t); drG.gain.setTargetAtTime(0.01, t, 1.2);
      dr.connect(drG); drG.connect(a.L.pad.out); dr.start(t);
      a.oscs.push(dr); a.nodes.push(drG);

      a.variant = variantFor(scene);
      a.bpm = VARIANTS[a.variant].bpm;
      a.ten = 0;
      a.nextTime = t + 0.1;
      a.forceNew = false;
      newSection(a);
      a.crickets = [
        { f: 4300, pan: -0.5, g: 0.006, left: 0, period: 0.6, next: t + rand(1.5, 4.5) },
        { f: 4900, pan: 0.6, g: 0.004, left: 0, period: 0.7, next: t + rand(2.5, 6) }
      ];
      amb = a;
      if (!manual) schedLoop(a);
    } catch (e) {
      if (typeof console !== 'undefined') console.error('[audio:music]', e);
      amb = null;
    }
  }

  function schedLoop(a) {
    if (amb !== a || !ctx) return;
    try { schedule(a, ctx.currentTime + LOOKAHEAD); }
    catch (e) { if (typeof console !== 'undefined') console.error('[audio:sched]', e); }
    a.timer = setTimeout(() => schedLoop(a), TICK_MS);
  }

  // Schedule every 16th step whose time falls before `horizon`. If the timer fell behind (busy main thread,
  // throttled tab), skip the missed steps silently instead of playing them late or in the past.
  function schedule(a, horizon) {
    const now = ctx.currentTime;
    let guard = 0;
    if (a.nextTime < now + 0.01) {
      while (a.nextTime < now + 0.02 && guard++ < 2048) advance(a);
    }
    guard = 0;
    while (a.nextTime < horizon && guard++ < 4096) {
      if (a.nextTime >= now) playStep(a, a.nextTime);
      advance(a);
    }
    scheduleCrickets(a, now, horizon);
  }

  function tensionNow() { return Math.max(tens.manual, tens.moves, tens.time); }

  function stepDur(a) { return 60 / a.bpm / 4; }

  // Move one 16th step on: glide tension and tempo a little each step (smooth, no jumps), count bars/sections.
  function advance(a) {
    const V = VARIANTS[a.variant];
    a.ten += (tensionNow() - a.ten) * 0.06;
    const target = V.bpm * (1 + 0.12 * a.ten);
    a.bpm += (target - a.bpm) * 0.04;
    a.nextTime += stepDur(a);
    a.step++;
    if (a.step >= 16) {
      a.step = 0; a.bar++;
      if (a.forceNew || a.bar >= 8) { a.forceNew = false; newSection(a); }
    }
  }

  // ----- music instruments (all voices go through a layer, counted against the music voice limit) -----
  function mOsc(L, o) {
    if (voices >= MUSIC_VOICES) return;
    const t = o.t, at = o.a || 0.003, d = o.d;
    const osc = ctx.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(safeF(o.f), t);
    if (o.detune) setP(osc.detune, o.detune);
    const v = ctx.createGain();
    envelope(v, t, at, o.g, d);
    osc.connect(v); v.connect(L.out); if (L.send && !o.dry) v.connect(L.send);
    osc.start(t); osc.stop(t + at + d + 0.03);
    osc._t0 = t; track(osc, [osc, v], amb && amb.live);
  }
  function mNoise(L, o) {
    if (voices >= MUSIC_VOICES || !noiseBuf) return;
    const t = o.t, at = o.a || 0.002, d = o.d;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type; f.frequency.setValueAtTime(safeF(o.f), t); setP(f.Q, o.Q || 0.7);
    const v = ctx.createGain();
    envelope(v, t, at, o.g, d);
    src.connect(f); f.connect(v); v.connect(L.out); if (L.send) v.connect(L.send);
    src.start(t, Math.random() * 0.9); src.stop(t + at + d + 0.03);
    src._t0 = t; track(src, [src, f, v], amb && amb.live);
  }
  function marimba(a, m, t, g, d) {
    const f = mtof(m);
    mOsc(a.L.arp, { f, t, a: 0.002, d, g: 0.085 * g });
    mOsc(a.L.arp, { f: f * 4, t, a: 0.001, d: 0.05, g: 0.016 * g, dry: true }); // the bar's 4:1 overtone knock
  }
  function flute(a, m, t, g, d) { // soft ocarina-like counter line
    mOsc(a.L.counter, { f: mtof(m), t, type: 'triangle', a: 0.03, d, g: 0.05 * g, detune: rand(-4, 4) });
  }
  function bell(a, m, t, g, d) {
    const f = mtof(m);
    mOsc(a.L.counter, { f, t, a: 0.003, d, g: 0.04 * g });
    mOsc(a.L.counter, { f: f * 3, t, a: 0.001, d: d * 0.2, g: 0.006 * g, dry: true });
  }
  function bassPluck(a, m, t, g, d) {
    if (voices >= MUSIC_VOICES) return;
    const L = a.L.bass, f = mtof(m);
    const osc = ctx.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(safeF(f), t);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; setP(lp.Q, 1.6);
    lp.frequency.setValueAtTime(safeF(f * 14), t);              // bright pluck: phones hear the harmonics
    lp.frequency.exponentialRampToValueAtTime(safeF(f * 4), t + 0.18);
    const v = ctx.createGain();
    envelope(v, t, 0.004, 0.09 * g, d);
    osc.connect(lp); lp.connect(v); v.connect(L.out); if (L.send) v.connect(L.send);
    osc.start(t); osc.stop(t + d + 0.04);
    osc._t0 = t; track(osc, [osc, lp, v], a.live);
  }
  function pad(a, pcs, t, len, g) {
    const notes = ladder(57, 69, pcs).slice(0, 3); // A3..A4 chord tones
    for (const m of notes) {
      if (voices >= MUSIC_VOICES) return;
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(mtof(m), t); setP(osc.detune, rand(-5, 5));
      const v = ctx.createGain();
      v.gain.setValueAtTime(SILENT, t);
      v.gain.linearRampToValueAtTime(0.014 * g, t + len * 0.3);
      v.gain.exponentialRampToValueAtTime(SILENT, t + len * 1.15);
      osc.connect(v); v.connect(a.L.pad.out); if (a.L.pad.send) v.connect(a.L.pad.send);
      osc.start(t); osc.stop(t + len * 1.15 + 0.03);
      osc._t0 = t; track(osc, [osc, v], a.live);
    }
  }

  function playStep(a, t0) {
    const S = a.sec, V = VARIANTS[a.variant], step = a.step, bar = a.bar, sd = stepDur(a);
    const chord = CHORDS[a.prog[bar % 4]];
    const t = t0 + (step % 2 ? V.swing * sd : 0) + Math.random() * 0.003; // swing + a breath of human timing
    const vel = V.vel * (step % 4 === 0 ? 1 : step % 2 === 0 ? 0.85 : 0.7) * rand(0.9, 1.05);
    const lastBar = bar === 7, thin = S.build && bar < 4;
    const fill = lastBar && step >= 12;             // a short break: drums drop out, the arp runs up
    if (trace) { trace.push({ t: t0, bpm: a.bpm, step, bar, sec: a.secName, ten: a.ten }); if (trace.length > 4000) trace.shift(); }

    // pad: one soft chord per bar
    if (step === 0 && S.pad > 0) pad(a, chord.tones, t0, sd * 16, S.pad);

    // arpeggio
    let idx = a.arp[step];
    if (fill) idx = 3 + (step - 12);
    if (idx != null && (fill || Math.random() < S.dens)) {
      const lad = ladder(a.arpLo, a.arpLo + 19, chord.tones);
      const m = lad[Math.min(lad.length - 1, idx + a.arpBase)];
      marimba(a, m, t, vel * (fill ? 0.8 : 1), step % 4 === 0 ? 0.55 : 0.4);
    }

    // counter-melody: two-bar motif, pitches remembered so the phrase repeats, re-fitted to each chord
    if (S.counter && !(lastBar && step >= 8)) {
      for (const n of a.motif) {
        if (n[0] !== bar % 2 || n[1] !== step) continue;
        if (Math.random() > S.cDens && bar >= 2) continue;
        const key = n[0] * 16 + n[1];
        const phrase = Math.floor(bar / 2) % 4; // phrases 0,1 repeat; 2 varies; 3 answers
        let pos = a.cMem[key];
        if (pos == null || phrase === 2) {
          pos = Math.max(0, Math.min(a.cLadder.length - 1, a.cPos + Math.round(rand(-2.4, 2.4))));
          a.cPos = pos;
          if (phrase !== 2) a.cMem[key] = pos;
        }
        let m = a.cLadder[pos];
        if (n[1] % 8 === 0) { // strong beat: land on a chord tone
          const fit = ladder(m - 4, m + 4, chord.tones);
          if (fit.length) m = fit.reduce((b, x) => Math.abs(x - m) < Math.abs(b - m) ? x : b, fit[0]);
        }
        const len = n[2] * sd;
        if (S.counter === 'high') bell(a, m, t, vel * 0.9, Math.min(1.2, len + 0.3));
        else flute(a, m, t, vel, Math.min(1.4, len + 0.15));
      }
    }

    // bass on the beat (plus the tension pulse)
    const hit = BASSES[S.bass][step];
    const pulse = a.ten > 0.5 && step % 2 === 0 && !fill;
    if (!fill && !(thin && step % 8 !== 0) && hit) {
      const m = bassNote(hit === 'r' ? chord.root : chord.root + 7);
      bassPluck(a, m, t, hit === 'p' ? 0.55 : step === 0 ? 1 : 0.85, hit === 'p' ? 0.22 : 0.42);
    } else if (pulse) {
      bassPluck(a, bassNote(chord.root), t, 0.6 * Math.min(1, (a.ten - 0.5) * 2.5), 0.16);
    }

    // shaker on the off-beats, ghost 16ths, brush on 2 and 4
    if (!fill && !thin) {
      if (step % 4 === 2 && S.shaker > 0) mNoise(a.L.perc, { t, type: 'highpass', f: 6500, Q: 0.8, a: 0.006, d: 0.05, g: 0.065 * S.shaker * vel });
      else if (step % 2 === 1 && S.ghost > 0 && Math.random() < S.ghost) mNoise(a.L.perc, { t, type: 'highpass', f: 7500, a: 0.004, d: 0.03, g: 0.022 * vel });
      if ((step === 4 || step === 12) && S.brush > 0) mNoise(a.L.perc, { t, type: 'bandpass', f: 2600, Q: 0.6, a: 0.012, d: 0.16, g: 0.045 * S.brush });
    } else if (thin && bar >= 2 && step % 4 === 2) {
      mNoise(a.L.perc, { t, type: 'highpass', f: 6500, a: 0.006, d: 0.04, g: 0.025 * (bar - 1) / 3 });
    }

    // tension: a soft ticking hi-hat on every 16th once tension passes 0.5
    if (a.ten > 0.5) {
      const k = Math.min(1, (a.ten - 0.5) * 2.2);
      mNoise(a.L.tick, { t, type: 'highpass', f: 9000, a: 0.001, d: 0.022, g: (step % 4 === 0 ? 0.045 : 0.028) * k });
    }
  }

  // Crickets chirp in bouts (4-12 chirps), then rest a few seconds; timed on the audio clock with the music.
  function scheduleCrickets(a, now, horizon) {
    for (const c of a.crickets) {
      if (c.next < now) c.next = now + 0.02;
      let guard = 0;
      while (c.next < horizon && guard++ < 16) {
        if (c.left <= 0) {
          c.left = 4 + Math.floor(Math.random() * 9);
          c.period = 0.5 + Math.random() * 0.3;
          c.next += rand(2, 9);
        } else {
          chirp(a, c, c.next);
          c.left--;
          c.next += c.period * (0.95 + Math.random() * 0.1);
        }
      }
    }
  }

  function chirp(a, c, t) {
    if (voices >= MUSIC_VOICES) return;
    const pulses = Math.random() < 0.5 ? 3 : 4;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = safeF(c.f * (1 + (Math.random() - 0.5) * 0.01));
    const v = ctx.createGain(); v.gain.setValueAtTime(0, t);
    for (let i = 0; i < pulses; i++) {
      const ts = t + i * 0.033;
      v.gain.setValueAtTime(0, ts);
      v.gain.linearRampToValueAtTime(c.g, ts + 0.004);
      v.gain.linearRampToValueAtTime(0, ts + 0.018);
    }
    o.connect(v);
    const nodes = [o, v];
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner(); setP(p.pan, c.pan); v.connect(p); p.connect(a.L.crk.out); nodes.push(p);
    } else v.connect(a.L.crk.out);
    o.start(t); o.stop(t + pulses * 0.033 + 0.02);
    o._t0 = t; track(o, nodes, a.live);
  }

  function stopGenerative(fast) {
    const a = amb;
    if (!a) return;
    amb = null;
    clearTimeout(a.timer);
    if (!ctx) return;
    const t = ctx.currentTime, end = t + (fast ? 0.25 : 2.0);
    try {
      // No cancel/setValue: reading .value mid-automation is unreliable on older Safari and would click.
      a.bus.gain.setTargetAtTime(0, t, fast ? 0.04 : 0.35);
      if (a.wet) a.wet.gain.setTargetAtTime(0, t, fast ? 0.04 : 0.35);
    } catch (e) { /* ignore */ }
    // Cut every music voice still ringing or waiting in the lookahead once the fade is done (saves CPU).
    for (const s of a.live) { try { s.stop(Math.max(end, (s._t0 || 0) + 0.01)); } catch (e) { /* ignore */ } }
    const all = a.oscs, nodes = a.nodes.slice();
    let left = all.length;
    const done = () => { if (--left <= 0) disc(nodes); };
    for (const o of all) {
      o.onended = () => { disc([o]); done(); };
      try { o.stop(end); } catch (e) { done(); }
    }
    if (!all.length) disc(nodes);
  }

  // ================= music (build 5): Joshua's two tracks =================
  // Home plays "Firefly Jar Evening", levels and Tonight's Sky play "Garden Puzzle". Both are embedded in the page
  // as base64 (JL.MUSIC, written by tools/build.js), decoded with Web Audio and looped through the music bus, so the
  // Music switch, volume and ducking apply. The audio context is made as the page opens and the Home track starts at
  // once; where the browser holds audio until a first touch, the same track simply begins on that touch.
  // No tempo following. The generative engine above is kept only for offline renders.
  const TRACK_GAIN = 0.7;
  const bufs = {}, decoding = {}, tracks = {};
  let curTrack = null, wantTrack = null;
  function trackFor(name) { return name === 'home' ? 'home' : 'level'; }
  function decodeTrack(name) {
    if (bufs[name]) return Promise.resolve(bufs[name]);
    if (decoding[name]) return decoding[name];
    const b64 = JL.MUSIC && JL.MUSIC[name];
    if (!b64 || !ctx || typeof atob !== 'function') return Promise.resolve(null);
    let u8;
    try { const bin = atob(b64); u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); }
    catch (e) { return Promise.resolve(null); }
    decoding[name] = new Promise(res => {
      let done = false;
      const ok = buf => { if (done) return; done = true; bufs[name] = buf; res(buf); };
      const bad = e => { if (done) return; done = true; decoding[name] = null; if (typeof console !== 'undefined') console.error('[audio:track]', name, e); res(null); };
      try { const p = ctx.decodeAudioData(u8.buffer, ok, bad); if (p && typeof p.then === 'function') p.then(ok, bad); }
      catch (e) { bad(e); }
    });
    return decoding[name];
  }
  function fadeTrack(name, fast) {
    const tr = tracks[name];
    if (!tr || !ctx) return;
    delete tracks[name];
    const t = ctx.currentTime;
    try { tr.g.gain.setTargetAtTime(SILENT, t, fast ? 0.05 : 0.4); tr.src.stop(t + (fast ? 0.3 : 2.2)); } catch (e) { /* ignore */ }
    tr.src.onended = () => disc([tr.src, tr.g]);
  }
  function startAmbient() {
    if (!ctx || !musicOn || hidden || !musicBus) return;
    const want = trackFor(scene);
    wantTrack = want;
    if (curTrack === want && tracks[want]) return;
    decodeTrack(want).then(buf => {
      if (!buf || !ctx || wantTrack !== want || !musicOn || hidden) return;
      if (curTrack === want && tracks[want]) return;
      for (const k in tracks) if (k !== want) fadeTrack(k, false);
      try {
        const t = ctx.currentTime;
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        const g = ctx.createGain(); g.gain.setValueAtTime(SILENT, t); g.gain.setTargetAtTime(TRACK_GAIN, t, 0.35);
        src.connect(g); g.connect(musicBus); src.start(t);
        tracks[want] = { src: src, g: g };
        curTrack = want;
      } catch (e) { if (typeof console !== 'undefined') console.error('[audio:track]', e); }
    });
  }
  function stopAmbient(fast) {
    curTrack = null; wantTrack = null;
    for (const k in tracks) fadeTrack(k, fast);
  }

  // ---------- tension ----------
  function setTension(v) { tens.manual = clampN(v, 0, 1, 0); }
  function resetTension() { tens.manual = 0; tens.moves = 0; tens.time = 0; }
  function onMovesLow(d) {
    const left = clampN(d && d.left, 0, 99, 99);
    tens.moves = left > 5 ? 0 : left < 1 ? 0.9 : 0.3 + (5 - left) * 0.15; // 5 -> 0.3 ... 1 -> 0.9
  }
  function onTimer(d) {
    if (!d) return;
    const left = clampN(d.left, 0, 1e5, 1e5);
    if (d.kind === 'dawn') {
      const limit = clampN(d.limit, 1, 1e5, 60), f = left / limit;
      tens.time = left <= 10 ? lerp(0.7, 1, (10 - left) / 10)
        : f <= 0.25 ? lerp(0.2, 0.6, (0.25 - f) / 0.25) : 0;
    } else {
      const target = clampN(d.target, 1, 1e5, 60), f = left / target;
      tens.time = left <= 0 ? 0 : f <= 0.25 ? lerp(0.1, 0.35, (0.25 - f) / 0.25) : 0; // swift: only a nudge
    }
  }
  function onTimeLow(d) {
    const left = clampN(d && d.left, 0, 10, 10);
    tens.time = Math.max(tens.time, lerp(0.7, 1, (10 - left) / 10));
  }

  // Dip the music under a big moment (win, fail, dawn) so the phrase reads clearly, then bring it back.
  function duck(depth, hold) {
    if (!ctx || !duckG) return;
    try {
      const t = ctx.currentTime;
      const d = Math.max(0.75, depth); // build 5: shallow, slow dips so the song is never cut
      duckG.gain.setTargetAtTime(d, t, 0.3);
      duckG.gain.setTargetAtTime(1, t + hold, 1.2);
    } catch (e) { /* ignore */ }
  }

  function setMusic(on) {
    musicOn = !!on;
    refresh();
  }

  function setScene(name) {
    if (typeof name === 'string') scene = name;
    resetTension();
    if (amb) {
      const v = variantFor(scene);
      if (v !== amb.variant) { amb.variant = v; amb.forceNew = true; } // new arrangement from the next bar
    }
    if (musicOn && !hidden && ctx && wantTrack && wantTrack !== trackFor(scene)) startAmbient(); // crossfade to the other track
    if (ctx && musicBus) {
      try {
        const t = ctx.currentTime;
        musicBus.gain.setTargetAtTime(musicLevel(), t, 0.8);
        if (musicSend) musicSend.gain.setTargetAtTime(musicLevel(), t, 0.8);
      } catch (e) { /* ignore */ }
    }
  }

  // Start/stop music and suspend the context when nothing can sound (saves battery).
  function refresh() {
    clearTimeout(suspendTimer); suspendTimer = null;
    const want = !hidden && (soundOn || musicOn);
    if (!ctx && want) createCtx(); // made as the page opens (build 5), not only after a touch
    if (!ctx) return;
    if (want) {
      if (ctx.state !== 'running') resume();
      if (musicOn) startAmbient(); else stopAmbient(false);
    } else {
      stopAmbient(hidden);
      if (hidden) suspend();
      else suspendTimer = setTimeout(() => { if (!(soundOn || musicOn) || hidden) suspend(); }, 4000);
    }
  }

  // ---------- vibration ----------
  const BUZZ = { pour: 10, jar: 30, win: [20, 40, 20, 40, 60] };
  function buzz(kind) {
    if (!vibrateOn) return false;
    const nav = globalThis.navigator;
    if (!nav || typeof nav.vibrate !== 'function') return false;
    const p = BUZZ[kind] != null ? BUZZ[kind] : (typeof kind === 'number' || Array.isArray(kind) ? kind : null);
    if (p == null) return false;
    try { return !!nav.vibrate(p); } catch (e) { return false; }
  }

  // ---------- settings / gestures / visibility ----------
  function applySettings(s) {
    if (!s || typeof s !== 'object') return;
    if (typeof s.sound === 'boolean') soundOn = s.sound;
    if (typeof s.vibration === 'boolean') vibrateOn = s.vibration;
    if (typeof s.music === 'boolean') musicOn = s.music;
    refresh();
  }

  function onGesture() {
    gestured = true;
    if (hidden || !(soundOn || musicOn)) return;
    if (!ctx && !createCtx()) return;
    if (ctx.state !== 'running') {
      // As in Skybind: a tiny silent buffer inside the touch unlocks output on browsers that need it, then resume.
      try { const b = ctx.createBuffer(1, 1, ctx.sampleRate), sb = ctx.createBufferSource(); sb.buffer = b; sb.connect(ctx.destination); sb.start(0); } catch (e) { /* ignore */ }
      resume();
    }
    if (musicOn) startAmbient();
  }

  function onVisibility() {
    const doc = globalThis.document;
    hidden = !!(doc && (doc.hidden || doc.visibilityState === 'hidden'));
    refresh();
  }

  function init() {
    if (inited) return;
    inited = true;
    try { if (JL.settings && typeof JL.settings.all === 'function') applySettings(JL.settings.all()); } catch (e) { /* ignore */ }
    if (JL.bus) {
      const on = (e, fn) => JL.bus.on(e, fn);
      on('tap', () => play('tap'));
      on('invalid', () => play('invalid'));
      on('pour', d => { play('pour', d); buzz('pour'); });
      on('jarDone', d => { play('jarDone', d); buzz('jar'); });
      on('wake', d => play('wake', d));
      on('unlock', d => play('unlock', d));
      on('win', d => { resetTension(); duck(0.4, 1.8); play('win', d); buzz('win'); });
      on('fail', d => { resetTension(); duck(0.4, 2.2); play('fail', d); });
      on('jam', d => play('jam', d));
      on('button', d => play('button', d));
      on('taskDone', d => play('taskDone', d));
      on('laneDone', d => { duck(0.5, 2.0); play('laneDone', d); });
      on('settings', applySettings);
      on('scene', d => setScene(d && d.name));
      on('movesLow', d => { onMovesLow(d); play('movesLow', d); });
      on('timer', onTimer);
      on('timeLow', d => { onTimeLow(d); play('timeLow', d); });
      on('dawn', d => { resetTension(); duck(0.35, 3.2); play('dawn', d); });
      on('swift', d => play('swift', d));
    }
    const w = globalThis.window, doc = globalThis.document;
    try {
      // iOS: mix with the player's own music and respect the silent switch.
      const nav = globalThis.navigator;
      if (nav && nav.audioSession) nav.audioSession.type = 'ambient';
    } catch (e) { /* ignore */ }
    if (w && typeof w.addEventListener === 'function') {
      // Capture phase so the context exists before the UI's own handlers emit the first sound.
      for (const ev of ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'click', 'keydown']) {
        try { w.addEventListener(ev, onGesture, { capture: true, passive: true }); } catch (e) { /* ignore */ }
      }
    }
    if (doc && typeof doc.addEventListener === 'function') {
      // As in Skybind: listen on the document too, including touchstart, so the earliest touch counts.
      for (const ev of ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown']) {
        try { doc.addEventListener(ev, onGesture, { capture: true, passive: true }); } catch (e) { /* ignore */ }
      }
      doc.addEventListener('visibilitychange', onVisibility);
      hidden = !!doc.hidden;
    }
    // Build 5: start the audio as soon as the game opens, as Skybind does. If the browser holds audio until a touch,
    // the context stays suspended with the Home track queued, and the first touch (onGesture) lets it play.
    if (!hidden && (soundOn || musicOn) && createCtx()) {
      try { if (typeof ctx.addEventListener === 'function') ctx.addEventListener('statechange', () => { if (ctx && ctx.state === 'running' && musicOn && !hidden) startAmbient(); }); } catch (e) { /* ignore */ }
      resume();
      if (musicOn) startAmbient();
    }
  }

  // Test/tool hook: drive the music into an OfflineAudioContext (Chrome) to render it. Only works before
  // the real context exists. Returns a function(horizonSeconds) that schedules music up to that time.
  function offline(offCtx, opts) {
    if (ctx) return null;
    opts = opts || {};
    ctx = offCtx; buildGraph();
    scene = opts.scene || 'level';
    musicBus.gain.value = musicLevel(); if (musicSend) musicSend.gain.value = musicLevel();
    if (opts.tension != null) setTension(opts.tension);
    musicOn = true; hidden = false;
    startGenerative(true);
    const a = amb;
    return (h) => { if (amb === a) schedule(a, h); };
  }

  JL.audio = {
    init, play, setMusic, buzz, unlock: onGesture, setTension,
    setSound(on) { soundOn = !!on; refresh(); },
    get ready() { return !!ctx && ctx.state === 'running'; },
    get supported() { return !!AC(); },
    get tension() { return tensionNow(); },
    _debug() { return { ctx, voices, ambient: !!amb, soundOn, musicOn, vibrateOn, hidden, scene, gestured }; },
    _track() { return { cur: curTrack, want: wantTrack, decoded: Object.keys(bufs), state: ctx ? ctx.state : null }; },
    _music() {
      return amb ? { bpm: amb.bpm, ten: amb.ten, tension: tensionNow(), variant: amb.variant, section: amb.secName,
        bar: amb.bar, step: amb.step, nextTime: amb.nextTime, count: amb.count } : null;
    },
    _trace(on) { trace = on ? [] : null; return trace; },
    _offline: offline,
    _stopAmbient: stopAmbient,
    _sounds: Object.keys(SOUNDS),
    _pitch: { penta, mtof }
  };
})(globalThis.JL = globalThis.JL || {});
