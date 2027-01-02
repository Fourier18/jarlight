// Draws Jarlight's home-screen icons: a glowing jar of fireflies on a deep navy night.
// Needs the npm "canvas" package (node-canvas). Run: node tools/make-icons.js [outDir]  (default: pages/icons)
const path = require('path'); const fs = require('fs');
const { createCanvas } = require('canvas');
const out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'pages', 'icons'));
fs.mkdirSync(out, { recursive: true });

function draw(size, maskable) {
  const c = createCanvas(size, size), g = c.getContext('2d');
  const S = size / 512;
  // background: deep navy with a blue-cyan glow behind the jar
  g.fillStyle = '#050a1e'; g.fillRect(0, 0, size, size);
  let rg = g.createRadialGradient(256 * S, 280 * S, 10 * S, 256 * S, 280 * S, 300 * S);
  rg.addColorStop(0, 'rgba(30,232,255,0.45)'); rg.addColorStop(0.45, 'rgba(13,72,160,0.45)'); rg.addColorStop(1, 'rgba(5,10,30,0)');
  g.fillStyle = rg; g.fillRect(0, 0, size, size);
  // stars
  const stars = [[70, 80, 3], [430, 70, 4], [455, 190, 2.5], [60, 220, 2.5], [120, 430, 2], [400, 450, 3], [250, 50, 2]];
  g.fillStyle = '#9ff8ff';
  for (const [x, y, r] of stars) { g.beginPath(); g.arc(x * S, y * S, r * S, 0, Math.PI * 2); g.fill(); }
  // the jar sits in the maskable safe zone (inner 80%) either way
  const k = maskable ? 0.78 : 0.9, cx = 256 * S, ox = cx, oy = 270 * S;
  g.save(); g.translate(ox, oy); g.scale(k, k); g.translate(-ox, -oy);
  const jx = 256 * S, top = 150 * S, bot = 430 * S, w = 210 * S, neck = 140 * S, r = 46 * S;
  function jarPath() {
    g.beginPath();
    g.moveTo(jx - neck / 2, top); g.lineTo(jx + neck / 2, top);
    g.quadraticCurveTo(jx + neck / 2, top + 30 * S, jx + w / 2, top + 60 * S);
    g.lineTo(jx + w / 2, bot - r); g.quadraticCurveTo(jx + w / 2, bot, jx + w / 2 - r, bot);
    g.lineTo(jx - w / 2 + r, bot); g.quadraticCurveTo(jx - w / 2, bot, jx - w / 2, bot - r);
    g.lineTo(jx - w / 2, top + 60 * S); g.quadraticCurveTo(jx - neck / 2, top + 30 * S, jx - neck / 2, top);
    g.closePath();
  }
  // glass body
  jarPath();
  let lg = g.createLinearGradient(0, top, 0, bot);
  lg.addColorStop(0, 'rgba(26,78,230,0.35)'); lg.addColorStop(1, 'rgba(30,232,255,0.35)');
  g.fillStyle = lg; g.fill();
  // fireflies inside: glowing orbs (colours from the game's set)
  const flies = [[215, 380, '#00CEFF'], [298, 380, '#FF9800'], [256, 318, '#FFF500'], [212, 262, '#FF00B8'], [300, 270, '#00B280']];
  g.save(); jarPath(); g.clip();
  for (const [x, y, col] of flies) {
    const X = x * S, Y = y * S, R = 30 * S;
    const glow = g.createRadialGradient(X, Y, 0, X, Y, R * 2.4);
    glow.addColorStop(0, col); glow.addColorStop(0.35, col + 'aa'); glow.addColorStop(1, col + '00');
    g.fillStyle = glow; g.beginPath(); g.arc(X, Y, R * 2.4, 0, Math.PI * 2); g.fill();
    const body = g.createRadialGradient(X - R * 0.35, Y - R * 0.35, R * 0.1, X, Y, R);
    body.addColorStop(0, '#ffffff'); body.addColorStop(0.35, col); body.addColorStop(1, col);
    g.fillStyle = body; g.beginPath(); g.arc(X, Y, R, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  // rim light and outline
  jarPath(); g.lineWidth = 9 * S; g.strokeStyle = '#1ee8ff'; g.shadowColor = '#1ee8ff'; g.shadowBlur = 24 * S; g.stroke(); g.shadowBlur = 0;
  g.beginPath(); g.moveTo(jx - w / 2 + 24 * S, top + 90 * S); g.lineTo(jx - w / 2 + 24 * S, bot - 60 * S);
  g.lineWidth = 10 * S; g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,0.55)'; g.stroke();
  // gold lid
  const lid = g.createLinearGradient(0, top - 44 * S, 0, top + 6 * S);
  lid.addColorStop(0, '#ffe066'); lid.addColorStop(0.55, '#ffc21a'); lid.addColorStop(1, '#ff9d00');
  g.fillStyle = lid;
  const lw = neck + 34 * S, lh = 40 * S, lx = jx - lw / 2, ly = top - lh + 4 * S, lr = 12 * S;
  g.beginPath(); g.moveTo(lx + lr, ly); g.lineTo(lx + lw - lr, ly); g.quadraticCurveTo(lx + lw, ly, lx + lw, ly + lr);
  g.lineTo(lx + lw, ly + lh - lr); g.quadraticCurveTo(lx + lw, ly + lh, lx + lw - lr, ly + lh); g.lineTo(lx + lr, ly + lh);
  g.quadraticCurveTo(lx, ly + lh, lx, ly + lh - lr); g.lineTo(lx, ly + lr); g.quadraticCurveTo(lx, ly, lx + lr, ly); g.closePath(); g.fill();
  g.fillStyle = '#1ee8ff'; g.beginPath(); g.arc(jx, ly + lh / 2, 9 * S, 0, Math.PI * 2); g.fill();
  g.restore();
  return c.toBuffer('image/png');
}
module.exports = { draw };
if (require.main !== module) return;
const files = { 'icon-192.png': draw(192, false), 'icon-512.png': draw(512, false), 'icon-maskable-512.png': draw(512, true), 'apple-touch-icon.png': draw(180, false), 'favicon-32.png': draw(32, false) };
for (const [n, b] of Object.entries(files)) fs.writeFileSync(path.join(out, n), b);
console.log('icons written to ' + out + ': ' + Object.keys(files).join(', '));
