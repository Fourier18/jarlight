// Store listing pictures for Google Play and the App Store, taken from the real game in headless Chrome.
//   TESTENV=<folder with puppeteer-core and @sparticuz/chromium and canvas> node tools/store/make-store-art.mjs
// Writes store/listing/: icons, the Play feature graphic and phone, iPhone and iPad screenshots.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const require = createRequire(path.join(process.env.TESTENV || '.', 'x.js'));
const c = require('@sparticuz/chromium'); const chromium = c.default || c; const puppeteer = require('puppeteer-core');
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..', '..');
const out = path.join(root, 'store', 'listing'); fs.mkdirSync(out, { recursive: true });
// icons (the game's own drawing, larger)
process.env.NODE_PATH = path.join(process.env.TESTENV || '.', 'node_modules'); require('module').Module._initPaths();
const { draw } = require(path.join(root, 'tools', 'make-icons.js'));
fs.writeFileSync(path.join(out, 'icon-1024.png'), draw(1024, false)); // App Store icons must have no transparency: the drawing fills every pixel
fs.writeFileSync(path.join(out, 'icon-512.png'), draw(512, false));
const b = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
const file = 'file://' + path.join(root, 'index.html');
const TIPS = JSON.stringify({ pour: 1, glimmers: 1, boosters: 1, moves: 1, sleeping: 1, lids: 1, daily: 1, events: 1, streaks: 1, clock: 1, album: 1, light: 1 });
async function page(w, h, dpr) {
  const pg = await b.newPage();
  await pg.emulate({ viewport: { width: w, height: h, deviceScaleFactor: dpr, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile' });
  await pg.setRequestInterception(true); pg.on('request', r => r.url().startsWith('file://') || r.url().startsWith('data:') ? r.continue() : r.abort());
  await pg.goto(file, { waitUntil: 'domcontentloaded' }); await new Promise(r => setTimeout(r, 1500));
  await pg.evaluate((tips) => { const s = JL.meta.get(); s.firstRun = false; s.level = 34; s.stars = 2; s.lanes = [6, 6, 3, 0, 0]; s.album = [0, 1]; s.glimmers = 214; JL.meta.save(); localStorage.setItem('jarlight.tips.seen.v1', tips); JL.ui.ARM_MS = 0; }, TIPS);
  return pg;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const scenes = {
  '1-home': async pg => { await pg.evaluate(() => { localStorage.setItem('jarlight.panels.seen.v1', '{}'); JL.ui.goHome(); }); await wait(1800); },
  '2-level': async pg => { await pg.evaluate(async () => { JL.ui.startLevel(33); await new Promise(r => setTimeout(r, 500)); const sol = JL.rules.solve(JL.ui.game.state, { maxNodes: 400000 }); for (const [f, t] of sol.slice(0, 9)) { JL.ui.tapJar(f); await new Promise(r => setTimeout(r, 40)); JL.ui.tapJar(t); await new Promise(r => setTimeout(r, 650)); } const m = sol[9]; JL.ui.tapJar(m[0]); }); await wait(900); },
  '3-win': async pg => { await pg.evaluate(async () => { JL.ui.startLevel(12); await new Promise(r => setTimeout(r, 500)); const sol = JL.rules.solve(JL.ui.game.state, { maxNodes: 400000 }); for (const [f, t] of sol) { JL.ui.tapJar(f); await new Promise(r => setTimeout(r, 40)); JL.ui.tapJar(t); await new Promise(r => setTimeout(r, 450)); } }); await wait(1400); },
  '4-tonights-sky': async pg => { await pg.evaluate(async () => { JL.ui.goHome(); await new Promise(r => setTimeout(r, 300)); JL.ui.openDaily(); await new Promise(r => setTimeout(r, 600)); const sol = JL.rules.solve(JL.ui.game.state, { maxNodes: 400000 }); for (const [f, t] of sol.slice(0, 4)) { JL.ui.tapJar(f); await new Promise(r => setTimeout(r, 40)); JL.ui.tapJar(t); await new Promise(r => setTimeout(r, 600)); } }); await wait(900); },
  '5-events': async pg => { await pg.evaluate(() => JL.ui.showEvents()); await wait(900); }
};
const sizes = { 'play-phone': [360, 640, 3], 'iphone-6.9': [440, 956, 3], 'ipad-13': [1032, 1376, 2] };
for (const [name, [w, h, dpr]] of Object.entries(sizes)) {
  const pg = await page(w, h, dpr);
  for (const [sn, go] of Object.entries(scenes)) { await go(pg); await pg.screenshot({ path: path.join(out, `${name}-${sn}.jpg`), type: 'jpeg', quality: 90 }); }
  await pg.close();
}
// Play feature graphic, 1024 x 500
{
  const pg = await b.newPage(); await pg.setViewport({ width: 1024, height: 500, deviceScaleFactor: 1 });
  const icon = fs.readFileSync(path.join(out, 'icon-512.png')).toString('base64');
  const shot = fs.readFileSync(path.join(out, 'play-phone-1-home.jpg')).toString('base64');
  const font = fs.readFileSync(path.join(root, 'fonts', 'fredoka-latin.woff2')).toString('base64');
  await pg.setContent(`<html><head><style>@font-face{font-family:F;font-weight:300 700;src:url(data:font/woff2;base64,${font})}
  body{margin:0;width:1024px;height:500px;overflow:hidden;font-family:F;background:radial-gradient(ellipse at 30% 40%,#0d48a0 0%,#0a1d5e 40%,#050a1e 80%);color:#fff}
  .i{position:absolute;left:70px;top:96px;width:200px;height:200px;border-radius:44px;box-shadow:0 0 0 4px #ffc21a,0 0 50px rgba(30,232,255,.6)}
  h1{position:absolute;left:300px;top:96px;margin:0;font-size:104px;font-weight:700;color:#ffe066;text-shadow:0 4px 0 #0a1d5e,0 0 30px rgba(255,194,26,.5)}
  p{position:absolute;left:304px;top:236px;margin:0;font-size:36px;font-weight:500;color:#c9f6ff;width:420px;line-height:1.25}
  .s{position:absolute;right:60px;top:30px;height:440px;border-radius:26px;border:4px solid #1ee8ff;box-shadow:0 0 40px rgba(30,232,255,.45)}</style></head>
  <body><img class="i" src="data:image/png;base64,${icon}"><h1>Jarlight</h1><p>Pour the fireflies.<br>Light the night.</p><img class="s" src="data:image/jpeg;base64,${shot}"></body></html>`);
  await wait(500); await pg.screenshot({ path: path.join(out, 'play-feature-graphic-1024x500.png') }); await pg.close();
}
await b.close();
console.log('store pictures written to store/listing: ' + fs.readdirSync(out).length + ' files');
