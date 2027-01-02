// Builds dist/index.html from the source files. Usage: node tools/build.js  (run from src/)
const fs = require('fs'), path = require('path');
const src = path.resolve(__dirname, '..');
const order = ['core.js', 'settings.js', 'moon.js', 'rules.js', 'levels.js', 'daily.js', 'events.js', 'audio.js', 'share.js', 'render.js', 'meta.js', 'ui.js', 'log.js', 'main.js'];
const css = fs.readFileSync(path.join(src, 'styles.css'), 'utf8');
const js = order.map(f => '/* ---- ' + f + ' ---- */\n' + fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
if (js.includes('</script')) throw new Error('a source file contains </script');
// Music tracks (music/home.mp3, music/level.mp3) are embedded as base64 so the page needs no other files,
// the same way Skybind carries its songs. audio.js decodes them with Web Audio.
const musicDir = path.join(src, 'music');
const music = {};
for (const k of ['home', 'level']) { const f = path.join(musicDir, k + '.mp3'); if (fs.existsSync(f)) music[k] = fs.readFileSync(f).toString('base64'); }
const musicJs = 'globalThis.JL = globalThis.JL || {}; JL.MUSIC = ' + JSON.stringify(music) + ';';
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="theme-color" content="#050a1e">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600;700&display=swap">
<title>Jarlight</title>
<meta name="claude:search" content="Jarlight is a calm night-time sort puzzle game for phones. You tap glass jars to pour glowing fireflies until each jar holds one colour, and finished jars light the windows of a silhouette village and bring back the stars. A Granny Moon face shows the moves left, and a free daily puzzle follows the real moon phase. Similar to ball sort and water sort puzzles.">
<style>
${css}
</style>
</head>
<body>
<canvas id="scene" aria-label="Jarlight game scene"></canvas>
<div id="ui"></div>
<div id="rotate-note" role="alert"><div class="rot-icon" aria-hidden="true">\u{1F4F1}</div><div class="rot-text">Turn your phone upright</div><div class="rot-sub">Jarlight plays in portrait.</div></div>
<script>
${musicJs}
</script>
<script>
${js}
</script>
</body>
</html>
`;
fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
fs.writeFileSync(path.join(src, 'dist', 'index.html'), html);
const gz = require('zlib').gzipSync(html).length;
console.log('dist/index.html', html.length, 'bytes,', gz, 'gzipped');
