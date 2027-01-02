// Jarlight playtest suite 2: the real game in headless Chrome, served like GitHub Pages.
// Needs puppeteer-core and @sparticuz/chromium (npm) and Node 22. It is not part of the game.
//   node tools/playtest/browser-suite.mjs [--only replay,monkey,layout,perf,pwa,log,save] [--out dir]
// Serves the repo root (the Pages build) on localhost, so the service worker and install manifest behave as
// on fourier18.github.io. Every request that leaves localhost is blocked, and posts to the play-log form are
// answered here and counted, so nothing reaches the real form.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(process.env.TESTENV ? path.join(process.env.TESTENV, 'x.js') : import.meta.url);
const chromiumMod = require('@sparticuz/chromium'); const chromium = chromiumMod.default || chromiumMod;
const puppeteer = require('puppeteer-core');

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const ONLY = (arg('--only', 'replay,monkey,layout,perf,pwa,log,save')).split(',');
const OUT = path.resolve(arg('--out', path.join(here, 'out')));
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- static server (like Pages: plain files, correct types) ----
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.mp3': 'audio/mpeg', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://localhost:' + server.address().port + '/';

const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args.concat(['--autoplay-policy=no-user-gesture-required']), headless: true, protocolTimeout: 600000 });
const results = {};
const report = [];
function line(s) { report.push(s); console.log(s); }

const PHONE = { width: 412, height: 915, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
async function openGame(opts = {}) {
  const ctx = await browser.createBrowserContext();
  const pg = await ctx.newPage();
  await pg.emulate({ viewport: opts.viewport || PHONE, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Mobile Safari/537.36' });
  const errs = [], forms = [];
  pg.on('pageerror', e => errs.push(e.message));
  pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errs.push(m.text()); });
  await pg.setRequestInterception(true);
  pg.on('request', r => {
    const u = r.url();
    if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:')) return r.continue();
    if (/docs\.google\.com\/forms/.test(u)) { forms.push({ url: u, body: r.postData() || '' }); return r.respond({ status: 200, body: 'ok' }); }
    r.abort();
  });
  if (opts.beforeLoad) await opts.beforeLoad(pg);
  const t0 = Date.now();
  await pg.goto(BASE + (opts.path || ''), { waitUntil: 'domcontentloaded', timeout: 120000 });
  await pg.waitForFunction(() => globalThis.JL && JL.ui && JL.ui.screen, { timeout: 60000 });
  const loadMs = Date.now() - t0;
  return { ctx, pg, errs, forms, loadMs };
}
async function skipIntro(pg, level = 61) {
  await pg.evaluate((level) => {
    const s = JL.meta.get(); s.firstRun = false; s.level = level; s.glimmers = 9999; JL.meta.save();
    try { localStorage.setItem('jarlight.tips.seen.v1', JSON.stringify(Object.fromEntries(['pour','glimmers','boosters','moves','sleeping','lids','daily','events','streaks','clock','album','light'].map(k => [k, 1])))); } catch (e) {}
    JL.ui.ARM_MS = 0;
  }, level);
}
async function playSolution(pg, id, gapMs = 330) {
  return pg.evaluate(async (id, gapMs) => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const R = JL.rules;
    JL.ui.startLevel(id); await wait(400);
    if (JL.ui.dialogOpen) { const b = document.querySelector('.dialog button:not([disabled])'); if (b) b.click(); await wait(200); }
    const g0 = JL.ui.game; if (!g0) return { ok: false, why: 'no game' };
    const sol = R.solve(g0.state, { maxNodes: 400000 });
    if (!Array.isArray(sol)) return { ok: false, why: 'no solution' };
    let ref = g0.state;
    for (let i = 0; i < sol.length; i++) {
      const [f, t] = sol[i];
      if (JL.ui.dialogOpen) return { ok: false, why: 'dialog before pour ' + (i + 1) + ': ' + (document.querySelector('.dialog') || {}).innerText };
      const before = JL.ui.game.state.moves;
      JL.ui.tapJar(f); await wait(40); JL.ui.tapJar(t);
      const exp = R.pour(ref, f, t); if (!exp) return { ok: false, why: 'rules refuse pour ' + (i + 1) };
      ref = exp.state;
      const st = JL.ui.game.state;
      if (st.moves !== before + 1) return { ok: false, why: 'pour ' + (i + 1) + ' not taken' };
      if (R.key(st) !== R.key(ref)) return { ok: false, why: 'state differs after pour ' + (i + 1) };
      await wait(i === sol.length - 1 ? 0 : gapMs);
    }
    const t0 = performance.now();
    for (let k = 0; k < 80 && !document.querySelector('.dialog-win'); k++) await wait(100);
    if (!document.querySelector('.dialog-win')) return { ok: false, why: 'no win dialog within 8 s', dlg: (document.querySelector('.dialog') || {}).innerText };
    return { ok: true, pours: sol.length, winMs: Math.round(performance.now() - t0) };
  }, id, gapMs);
}

// ---------------------------------------------------------------- 1. replay every level through the UI
if (ONLY.includes('replay')) {
  const { ctx, pg, errs, loadMs } = await openGame();
  await skipIntro(pg);
  let fails = 0; const slow = [];
  const count = await pg.evaluate(() => JL.levels.count);
  const gap = +(process.env.GAP || 330);
  for (let id = 1; id <= count; id++) {
    const r = await playSolution(pg, id, gap);
    if (!r.ok) { fails++; line(`  FAIL replay level ${id}: ${r.why}${r.dlg ? ' | ' + r.dlg : ''}`); }
    else if (r.winMs > 2500) slow.push(id + ' (' + r.winMs + ' ms)');
  }
  results.replay = { fails, errs: errs.slice(), loadMs, slow };
  line(`replay: ${count - fails}/${count} levels won through the real taps; page errors ${errs.length}; first load ${loadMs} ms` + (slow.length ? '; slow win dialog: ' + slow.join(', ') : ''));
  errs.forEach(e => line('  page error: ' + e));
  await ctx.close();
}

// ---------------------------------------------------------------- 2. monkey: random taps everywhere
if (ONLY.includes('monkey')) {
  const { ctx, pg, errs } = await openGame();
  await pg.evaluate(() => { JL.ui.ARM_MS = 0; });
  const N = +(process.env.MONKEY || 3000);
  const stats = await pg.evaluate(async (N) => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
    const screens = {}; let deadUi = 0, pours = 0, clicks = 0, stuckFor = 0, maxStuck = 0; const deadAt = [];
    const blocked = /share|copy|send|reset|erase|delete|privacy|support/i; // share sheet and clipboard can't run headless; reset would wipe
    for (let i = 0; i < N; i++) {
      const sc = JL.ui.screen; screens[sc] = (screens[sc] || 0) + 1;
      const btns = [...document.querySelectorAll('button')].filter(b => !b.disabled && b.offsetParent !== null && !blocked.test((b.dataset.id || '') + ' ' + b.innerText));
      const inGame = (sc === 'level' || sc === 'daily') && JL.ui.game && !JL.ui.dialogOpen && !JL.ui.game.over;
      if (!btns.length && !inGame) { deadUi++; stuckFor++; maxStuck = Math.max(maxStuck, stuckFor); if (deadAt.length < 5) deadAt.push(sc + ': ' + (document.querySelector('.dialog') || document.body).innerText.slice(0, 120)); await wait(300); continue; }
      stuckFor = 0;
      if (inGame && rnd() < 0.8) {
        const n = JL.ui.game.state.jars.length; JL.ui.tapJar(Math.floor(rnd() * n)); pours++;
        await wait(rnd() < 0.3 ? 5 : 60);
      } else if (btns.length) {
        const b = btns[Math.floor(rnd() * btns.length)]; b.click(); clicks++;
        await wait(80);
      }
    }
    return { screens, deadUi, maxStuck, pours, clicks, deadAt };
  }, N);
  results.monkey = Object.assign(stats, { errs: errs.slice() });
  line(`monkey: ${N} random actions (${stats.pours} jar taps, ${stats.clicks} button presses) over screens ${JSON.stringify(stats.screens)}; page errors ${errs.length}; moments with nothing to press ${stats.deadUi} (longest run ${stats.maxStuck})`);
  stats.deadAt.forEach(d => line('  nothing to press on ' + d));
  [...new Set(errs)].slice(0, 10).forEach(e => line('  page error: ' + e));
  await ctx.close();
}

// ---------------------------------------------------------------- 3. layout on phone and tablet sizes
if (ONLY.includes('layout')) {
  const VIEWS = [
    ['iPhone SE', 320, 568, 2], ['small Android', 360, 640, 3], ['iPhone 8', 375, 667, 2], ['iPhone 15', 393, 852, 3],
    ['Pixel 8', 412, 915, 2.6], ['iPhone Pro Max', 430, 932, 3], ['iPad', 768, 1024, 2], ['iPad Pro', 1024, 1366, 2],
    ['phone landscape', 852, 393, 3], ['desktop', 1366, 768, 1]
  ];
  const problems = []; let checks = 0;
  for (const [name, w, h, dpr] of VIEWS) {
    const { ctx, pg, errs } = await openGame({ viewport: { width: w, height: h, deviceScaleFactor: dpr, isMobile: w < 1100, hasTouch: w < 1100 } });
    await skipIntro(pg);
    const shots = {
      home: async () => pg.evaluate(() => JL.ui.goHome()),
      level40: async () => pg.evaluate(() => JL.ui.startLevel(40)),
      daily: async () => pg.evaluate(() => JL.ui.openDaily()),
      album: async () => pg.evaluate(() => JL.ui.showAlbum()),
      settings: async () => pg.evaluate(() => JL.ui.showSettings()),
      shop: async () => pg.evaluate(() => JL.ui.showShop()),
      events: async () => pg.evaluate(() => JL.ui.showEvents()),
      win: async () => { await playSolution(pg, 4, 60); },
      fail: async () => pg.evaluate(async () => { JL.ui.startLevel(5); await new Promise(r => setTimeout(r, 300)); const g = JL.ui.game; g.state = Object.assign({}, g.state, { budget: g.state.moves + 1 }); const m = JL.rules.legalMoves(g.state)[0]; JL.ui.tapJar(m[0]); JL.ui.tapJar(m[1]); await new Promise(r => setTimeout(r, 1800)); })
    };
    for (const [sname, go] of Object.entries(shots)) {
      await go(); await sleep(700);
      const found = await pg.evaluate(() => {
        const out = []; const vw = innerWidth, vh = innerHeight;
        if (document.documentElement.scrollWidth > vw + 1) out.push('page scrolls sideways (' + document.documentElement.scrollWidth + ' px wide)');
        for (const b of document.querySelectorAll('button')) {
          if (b.offsetParent === null) continue;
          const r = b.getBoundingClientRect(); const label = (b.getAttribute('aria-label') || b.innerText || b.dataset.id || '').replace(/\s+/g, ' ').slice(0, 40);
          const inScroller = (() => { for (let e = b.parentElement; e; e = e.parentElement) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight) return true; } return false; })();
          if (!inScroller && (r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1 || r.top < -1)) out.push('button off screen: "' + label + '"');
          if (r.width < 44 || r.height < 44) out.push('small touch target ' + Math.round(r.width) + 'x' + Math.round(r.height) + ': "' + label + '"');
          for (const t of b.querySelectorAll('.btn-label, .btn-sub')) if (t.scrollWidth > t.clientWidth + 1) out.push('text spills out of "' + label + '"');
        }
        for (const t of document.querySelectorAll('h2, h3, p, .dialog-text, .shop-name, .shop-price')) if (t.offsetParent !== null && t.scrollWidth > t.clientWidth + 2) out.push('text clipped: "' + t.innerText.slice(0, 40) + '"');
        return out;
      });
      checks++;
      for (const f of [...new Set(found)]) problems.push(`${name} ${w}x${h} ${sname}: ${f}`);
      if (['iPhone SE', 'Pixel 8', 'iPad', 'phone landscape'].includes(name)) await pg.screenshot({ path: path.join(OUT, 'shots', `${name.replace(/\s+/g, '-')}-${sname}.png`) });
      await pg.evaluate(() => { if (JL.ui.dialogOpen) { const b = document.querySelector('.dialog .btn-quiet, .dialog button:last-child'); if (b) b.click(); } });
    }
    if (errs.length) problems.push(`${name}: page errors: ${[...new Set(errs)].join(' / ')}`);
    await ctx.close();
  }
  results.layout = { checks, problems };
  line(`layout: ${checks} screen checks on ${VIEWS.length} sizes; problems ${problems.length}`);
  problems.forEach(p => line('  ' + p));
}

// ---------------------------------------------------------------- 4. performance on a slow phone
if (ONLY.includes('perf')) {
  const { ctx, pg } = await openGame();
  await skipIntro(pg);
  const cdp = await pg.createCDPSession();
  const runs = {};
  for (const rate of [1, 4, 6]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await pg.evaluate(() => { globalThis.__ft = []; let last = performance.now(); const f = t => { __ft.push(t - last); last = t; if (__ft.length < 100000) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await playSolution(pg, 44, 250);
    const s = await pg.evaluate(() => { const a = __ft.slice(5).sort((x, y) => x - y); __ft.length = 100000; const q = p => a[Math.floor(a.length * p)]; return { frames: a.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), over33: a.filter(x => x > 33.4).length / a.length }; });
    runs['x' + rate] = s;
    await pg.evaluate(() => { if (JL.ui.dialogOpen) { const b = document.querySelector('.dialog button'); if (b) b.click(); } });
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  for (let id = 1; id <= 20; id++) await playSolution(pg, id, 40);
  const heap = await pg.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
  const size = fs.statSync(path.join(root, 'index.html')).size;
  results.perf = { runs, heapMBAfter20: heap, pageBytes: size };
  for (const [k, s] of Object.entries(runs)) line(`perf CPU ${k}: frame p50 ${s.p50.toFixed(1)} ms, p95 ${s.p95.toFixed(1)} ms, p99 ${s.p99.toFixed(1)} ms, frames over 33 ms ${(s.over33 * 100).toFixed(1)}%`);
  line(`perf: JS heap after 20 more levels ${heap} MB; page file ${(size / 1048576).toFixed(1)} MB`);
  await ctx.close();
}

// ---------------------------------------------------------------- 5. installable app and offline
if (ONLY.includes('pwa')) {
  const { ctx, pg, errs } = await openGame();
  const out = {};
  out.manifest = await pg.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); if (!l) return null; const r = await fetch(l.href); return r.ok ? r.json() : null; });
  const m = out.manifest || {};
  out.manifestProblems = [];
  if (!m.name) out.manifestProblems.push('no name');
  if (!(m.icons || []).some(i => /512/.test(i.sizes))) out.manifestProblems.push('no 512 icon');
  if (!(m.icons || []).some(i => /maskable/.test(i.purpose || ''))) out.manifestProblems.push('no maskable icon');
  if (!m.id) out.manifestProblems.push('no "id" (Chrome and store packagers want a fixed app id)');
  if (!m.screenshots) out.manifestProblems.push('no "screenshots" (Chrome shows a richer install sheet with them)');
  if (!m.categories) out.manifestProblems.push('no "categories"');
  out.swReady = await pg.evaluate(async () => { if (!navigator.serviceWorker) return false; const r = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 15000))]); return !!r; });
  await sleep(1500);
  out.cached = await pg.evaluate(async () => { const ks = await caches.keys(); const all = []; for (const k of ks) { const c = await caches.open(k); all.push(...(await c.keys()).map(r => new URL(r.url).pathname)); } return { caches: ks, files: all }; });
  await pg.setOfflineMode(true);
  await pg.reload({ waitUntil: 'domcontentloaded' }).catch(e => { out.offlineReloadError = e.message; });
  out.offlineBoots = await pg.waitForFunction(() => globalThis.JL && JL.ui && JL.ui.screen, { timeout: 20000 }).then(() => true).catch(() => false);
  out.offlineMusic = await pg.evaluate(() => !!(globalThis.JL && JL.MUSIC && JL.MUSIC.home));
  await pg.setOfflineMode(false);
  results.pwa = Object.assign(out, { errs: errs.slice() });
  line(`pwa: service worker ${out.swReady ? 'ready' : 'NOT ready'}; cached ${out.cached.files.length} files in ${out.cached.caches.join(', ')}; offline reload ${out.offlineBoots ? 'boots the game' : 'FAILS'}${out.offlineMusic ? ' with music' : ''}`);
  line('pwa manifest: ' + (out.manifestProblems.length ? out.manifestProblems.join('; ') : 'complete'));
  await ctx.close();
}

// ---------------------------------------------------------------- 6. play log: device history, form posts, offline queue
if (ONLY.includes('log')) {
  // v0.6.0: posting is for the developer's devices only; a fresh device must not post until switched on
  const fresh = await openGame(); await skipIntro(fresh.pg); await playSolution(fresh.pg, 4, 60); await sleep(1500);
  const freshPosts = fresh.forms.length; const freshDev = await fresh.pg.evaluate(() => JL.playlog.devOn()); await fresh.ctx.close();
  line(`play log on a new device: developer switch ${freshDev ? 'ON' : 'off'}, form posts ${freshPosts} (should be off and 0)`);
  const { ctx, pg, errs, forms } = await openGame({ beforeLoad: p => p.evaluateOnNewDocument(() => localStorage.setItem('jarlight.dev.v1', '1')) });
  await skipIntro(pg);
  await sleep(1500); const baseForms = forms.length;
  await playSolution(pg, 4, 60); await sleep(1500);
  const afterWin = await pg.evaluate(() => ({ hist: JL.playlog.all().length, waiting: JL.playlog.formWaiting() }));
  const posted1 = forms.length - baseForms;
  const rec = forms.length ? Object.fromEntries(new URLSearchParams(forms[forms.length - 1].body)) : {};
  // offline: two plays queue, then go online and they post once each
  await pg.setOfflineMode(true);
  await pg.evaluate(() => { try { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); } catch (e) {} });
  await playSolution(pg, 5, 60); await pg.evaluate(() => JL.ui.goHome()); await playSolution(pg, 6, 60); await sleep(1000);
  const offlineWaiting = await pg.evaluate(() => JL.playlog.formWaiting());
  const postedOffline = forms.length - baseForms - posted1;
  await pg.setOfflineMode(false);
  await pg.evaluate(() => { delete navigator.onLine; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); dispatchEvent(new Event('online')); });
  await sleep(4000);
  const afterOnline = await pg.evaluate(() => JL.playlog.formWaiting());
  const recs = forms.map(f => { try { return JSON.parse(new URLSearchParams(f.body).get('entry.959500977')); } catch (e) { return null; } }).filter(Boolean);
  const ids = recs.map(r => r.id); const dup = ids.length - new Set(ids).size;
  // quitting mid-level logs "left"
  await pg.evaluate(async () => { JL.ui.startLevel(7); await new Promise(r => setTimeout(r, 300)); const m = JL.rules.legalMoves(JL.ui.game.state)[0]; JL.ui.tapJar(m[0]); JL.ui.tapJar(m[1]); await new Promise(r => setTimeout(r, 300)); JL.ui.startLevel(8); await new Promise(r => setTimeout(r, 300)); const m2 = JL.rules.legalMoves(JL.ui.game.state)[0]; JL.ui.tapJar(m2[0]); JL.ui.tapJar(m2[1]); await new Promise(r => setTimeout(r, 300)); JL.ui.goHome(); await new Promise(r => setTimeout(r, 300)); });
  const left = await pg.evaluate(() => JL.playlog.all().filter(r => r.result === 'left').length); // level 7 (replaced) and level 8 (went Home)
  results.log = { afterWin, posted1, fields: Object.keys(rec), offlineWaiting, postedOffline, afterOnline, total: recs.length, dup, left, errs: errs.slice() };
  line(`play log: a win is kept on the device (${afterWin.hist}) and posted to the form (${posted1} post${posted1 === 1 ? '' : 's'}, fields ${Object.keys(rec).length}); offline: ${offlineWaiting} waited, ${postedOffline} posted while offline, ${afterOnline} still waiting after the connection came back; duplicates ${dup}; levels left mid-play logged as "left": ${left} of 2`);
  await ctx.close();
}

// ---------------------------------------------------------------- 7. saves: reload, blocked storage, corrupt save
if (ONLY.includes('save')) {
  const out = {};
  { const { ctx, pg } = await openGame();
    await pg.evaluate(() => { const s = JL.meta.get(); s.firstRun = false; JL.meta.save(); JL.ui.ARM_MS = 0; });
    for (const id of [1, 2, 3]) await playSolution(pg, id, 60);
    const before = await pg.evaluate(() => ({ level: JL.meta.get().level, stars: JL.meta.get().stars }));
    await pg.reload({ waitUntil: 'domcontentloaded' }); await pg.waitForFunction(() => globalThis.JL && JL.ui && JL.ui.screen);
    const after = await pg.evaluate(() => ({ level: JL.meta.get().level, stars: JL.meta.get().stars }));
    out.reloadKeeps = before.level === after.level && before.stars === after.stars; out.before = before; out.after = after;
    await ctx.close(); }
  { const { ctx, pg, errs } = await openGame({ beforeLoad: p => p.evaluateOnNewDocument(() => { Storage.prototype.setItem = function () { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); }; }) });
    await pg.evaluate(() => { JL.ui.ARM_MS = 0; });
    const r = await playSolution(pg, 1, 60);
    out.blockedStorage = { playable: r.ok, errs: errs.slice() }; await ctx.close(); }
  { const { ctx, pg, errs } = await openGame({ beforeLoad: p => p.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.setItem('jarlight.save.v1', '{"level":"banana","stars":-4,"glimmers":null,"lanes":"x","boosters":7'); localStorage.setItem('jarlight.playlog.all.v1', 'not json'); } }) });
    const st = await pg.evaluate(() => { const s = JL.meta.get(); return { level: s.level, stars: s.stars, glimmers: s.glimmers, lanes: Array.isArray(s.lanes) }; });
    out.corrupt = { state: st, errs: errs.slice() }; await ctx.close(); }
  results.save = out;
  line(`saves: reload keeps progress ${out.reloadKeeps ? 'yes' : 'NO'} (level ${out.after.level}); blocked storage still playable ${out.blockedStorage.playable ? 'yes' : 'NO'} (errors ${out.blockedStorage.errs.length}); corrupt save recovers to ${JSON.stringify(out.corrupt.state)} (errors ${out.corrupt.errs.length})`);
}

fs.writeFileSync(path.join(OUT, 'browser.json'), JSON.stringify(results, null, 1));
fs.writeFileSync(path.join(OUT, 'browser-report.md'), '# Jarlight browser suite (' + new Date().toISOString().slice(0, 10) + ')\n\n' + report.map(s => s.startsWith('  ') ? '    -' + s.slice(1) : '- ' + s).join('\n') + '\n');
await browser.close(); server.close();
