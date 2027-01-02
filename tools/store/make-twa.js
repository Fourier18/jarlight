#!/usr/bin/env node
/* Makes the Android project for Google Play: a Trusted Web Activity that opens the GitHub Pages game full screen,
   with Play Billing switched on for the Digital Goods API. Uses @bubblewrap/core (Google's TWA tool).
   Usage (repo root, after build-pages): BUBBLEWRAP=<folder with node_modules/@bubblewrap/core> node tools/store/make-twa.js
   Writes store/android/. The signed app bundle is built by .github/workflows/android.yml from a keystore kept in
   GitHub secrets; nothing secret is kept in the repo. */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const base = process.env.BUBBLEWRAP ? path.join(process.env.BUBBLEWRAP, 'node_modules') : '';
const { TwaManifest, TwaGenerator, ConsoleLog } = require(base ? path.join(base, '@bubblewrap/core') : '@bubblewrap/core');
const root = path.resolve(__dirname, '..', '..');
const out = path.join(root, 'store', 'android');
const ver = (/JL\.VERSION\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(root, 'core.js'), 'utf8')) || [])[1];
const [maj, min, pat] = ver.split('.').map(Number);
// icons are read from a local server, since the generator downloads them by address
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.webmanifest') ? 'application/manifest+json' : 'image/png' }); fs.createReadStream(f).pipe(res);
});
server.listen(0, '127.0.0.1', async () => {
  const local = 'http://127.0.0.1:' + server.address().port;
  const m = new TwaManifest({
    packageId: 'io.github.fourier18.jarlight',
    host: 'fourier18.github.io',
    name: 'Jarlight', launcherName: 'Jarlight',
    display: 'fullscreen', orientation: 'portrait',
    themeColor: '#050a1e', navigationColor: '#050a1e', backgroundColor: '#050a1e',
    startUrl: '/jarlight/',
    iconUrl: local + '/icons/icon-512.png', maskableIconUrl: local + '/icons/icon-maskable-512.png',
    webManifestUrl: local + '/manifest.webmanifest',
    appVersion: ver, appVersionCode: maj * 10000 + min * 100 + pat,
    signingKey: { path: './jarlight-upload.keystore', alias: 'upload' },
    splashScreenFadeOutDuration: 300, enableNotifications: false, isChromeOSOnly: false, isMetaQuest: false,
    features: { playBilling: { enabled: true } },
    fallbackType: 'customtabs', enableSiteSettingsShortcut: true, generatorApp: 'bubblewrap-cli',
    shortcuts: [], minSdkVersion: 24, fullScopeUrl: 'https://fourier18.github.io/jarlight/'
  });
  try {
    fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
    await new TwaGenerator().createTwaProject(out, m, new ConsoleLog('twa'));
    // the local icon server's address must not stay in the project
    const walk = d => { for (const f of fs.readdirSync(d)) { const q = path.join(d, f); if (fs.statSync(q).isDirectory()) walk(q); else if (/\.(gradle|xml|json|properties|java)$/.test(f)) { const t = fs.readFileSync(q, 'utf8'); if (t.includes(local)) fs.writeFileSync(q, t.split(local).join('https://fourier18.github.io/jarlight')); } } };
    walk(out);
    fs.writeFileSync(path.join(out, 'twa-manifest.json'), JSON.stringify(m.toJson(), null, 2).replace(new RegExp(local, 'g'), 'https://fourier18.github.io/jarlight') + '\n');
    console.log('Android project (v' + ver + ', code ' + m.appVersionCode + ') written to store/android');
  } catch (e) { console.error(e); process.exitCode = 1; }
  server.close(); process.exit(process.exitCode || 0);
});
