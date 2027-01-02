// Builds the GitHub Pages site: the game as an installable web app plus an install page.
// Run after tools/build.js:  node tools/build.js && node tools/build-pages.js [outDir]
// Writes index.html (the game), install.html, manifest.webmanifest, sw.js, icons/, screens/ and music/ to outDir (default: the repo root).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || root);
const src = path.join(root, 'pages');
let html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
const ver = (/JL\.VERSION\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(root, 'core.js'), 'utf8')) || [])[1] || 'dev';
const head = [
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="icon" type="image/png" sizes="32x32" href="icons/favicon-32.png">',
  '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="Jarlight">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">'
].join('\n');
const reg = "<script>if ('serviceWorker' in navigator) addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });</script>";
if (!/<\/head>/i.test(html) || !/<\/body>/i.test(html)) throw new Error('dist/index.html has no </head> or </body>');
html = html.replace(/<\/head>/i, head + '\n</head>').replace(/<\/body>/i, reg + '\n</body>');
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, 'sw.js'), fs.readFileSync(path.join(src, 'sw.template.js'), 'utf8').replace(/__VERSION__/g, ver));
fs.copyFileSync(path.join(src, 'manifest.webmanifest'), path.join(out, 'manifest.webmanifest'));
for (const f of ['install.html', 'privacy.html', 'support.html']) fs.copyFileSync(path.join(src, f), path.join(out, f));
for (const f of fs.readdirSync(path.join(src, 'icons'))) fs.copyFileSync(path.join(src, 'icons', f), path.join(out, 'icons', f));
// the built-in font for install.html (the game carries its own copy inside index.html)
if (path.resolve(out) !== path.resolve(root)) { fs.mkdirSync(path.join(out, 'fonts'), { recursive: true }); for (const f of fs.readdirSync(path.join(root, 'fonts'))) fs.copyFileSync(path.join(root, 'fonts', f), path.join(out, 'fonts', f)); }
// install-sheet screenshots named in the manifest
if (fs.existsSync(path.join(src, 'screens'))) { fs.mkdirSync(path.join(out, 'screens'), { recursive: true }); for (const f of fs.readdirSync(path.join(src, 'screens'))) fs.copyFileSync(path.join(src, 'screens', f), path.join(out, 'screens', f)); }
// music tracks (src/music), referenced by audio.js as music/home.mp3 and music/level.mp3
const mus = path.join(root, 'music');
if (path.resolve(mus) !== path.resolve(out, 'music')) {
  fs.mkdirSync(path.join(out, 'music'), { recursive: true });
  for (const f of fs.readdirSync(mus)) fs.copyFileSync(path.join(mus, f), path.join(out, 'music', f));
}
console.log('Pages site (v' + ver + ') written to ' + out + ': index.html, install.html, privacy.html, support.html, manifest.webmanifest, sw.js, icons/, screens/, music/');
