#!/usr/bin/env node
// Copies the GitHub Pages build of the game (index.html and icons) into store/ios/www for Capacitor, and puts the
// 1024 px icon in the Xcode project. Run after tools/build-pages.js. Then, in store/ios: npm install && npx cap sync ios
'use strict';
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..'), www = path.join(root, 'store', 'ios', 'www');
fs.rmSync(www, { recursive: true, force: true }); fs.mkdirSync(path.join(www, 'icons'), { recursive: true });
fs.copyFileSync(path.join(root, 'index.html'), path.join(www, 'index.html'));
for (const f of fs.readdirSync(path.join(root, 'icons'))) fs.copyFileSync(path.join(root, 'icons', f), path.join(www, 'icons', f));
const icon = path.join(root, 'store', 'listing', 'icon-1024.png');
const set = path.join(root, 'store', 'ios', 'ios', 'App', 'App', 'Assets.xcassets', 'AppIcon.appiconset', 'AppIcon-512@2x.png');
if (fs.existsSync(icon) && fs.existsSync(path.dirname(set))) fs.copyFileSync(icon, set);
console.log('game copied to store/ios/www');
