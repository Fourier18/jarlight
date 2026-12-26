// Builds dist/index.html from the source files. Usage: node tools/build.js  (run from src/)
const fs = require('fs'), path = require('path');
const src = path.resolve(__dirname, '..');
const order = ['core.js', 'settings.js', 'moon.js', 'rules.js', 'levels.js', 'daily.js', 'events.js', 'audio.js', 'share.js', 'render.js', 'meta.js', 'ui.js', 'log.js', 'main.js'];
const css = fs.readFileSync(path.join(src, 'styles.css'), 'utf8');
const js = order.map(f => '/* ---- ' + f + ' ---- */\n' + fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
if (js.includes('</script')) throw new Error('a source file contains </script');
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="theme-color" content="#0b1033">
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
