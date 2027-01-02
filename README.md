# Jarlight

Jarlight is a calm night-time sorting puzzle game for phones. Glowing fireflies sit mixed up in glass jars on a shelf. Pour them between jars until every jar holds one colour. Each finished jar lights a window in a little hamlet and brings back the stars.

The game has its own vivid night look: deep navy, electric cyan and gold, with glowing fireflies, ornate glass jars and a celebration the moment the last jar fills.

**Play it:** [fourier18.github.io/jarlight](https://fourier18.github.io/jarlight/) in any phone or desktop browser.

**Install it on your phone:** [fourier18.github.io/jarlight/install.html](https://fourier18.github.io/jarlight/install.html) has the steps for Android and iPhone. Installed, it opens full screen from your home screen and works with no connection once it has loaded.

There is also a private copy on Claude ([Jarlight](https://claude.ai/artifact/ARHTMDyoPG2BPjEGRsAr9b)) that opens while you're signed in to Claude.

## How to play

1. Tap a jar to lift its top fireflies.
2. Tap another jar to pour them in. Fireflies pour only onto the same colour or into an empty jar, and only while there's room.
3. Sort every jar to one colour to win the level.

- **Granny Moon** shows how many moves are left. When she runs out of moves, the level ends.
- **Dawn:** from level 11, finishing quickly earns a Swift bonus, and from level 25 the level must be finished before dawn.
- **Undo** takes back a pour, and **Restart** starts the shelf again.
- If a pour leaves the shelf impossible to finish, the game says so at once and offers to undo back to the last shelf that can still be finished.
- **Spare Jar** adds an empty jar, and **Lantern** wakes the sleeping fireflies so you can see their colours.
- **Tonight's Sky** is a free daily puzzle that follows the real moon phase, with a result picture and text you can share. Full moon and holiday nights pay extra stars.
- **Events:** a different event runs each week (Firefly Festival, Glow Week, Swift Week, Starfall Week). The Events screen on Home shows this week, the next three weeks and the coming moon and holiday nights.
- **Streaks:** Home shows your glow streak (levels won on the first try in a row) and your daily streak.
- **News & Events:** each time the game opens, Home shows the streak, Events and news panels first. Tap the round **Hide news** button beside Play to clear the sky and see the whole hamlet and its constellations; they stay hidden until you next open the game. Tap **News & Events** to bring them back; a gold badge on it counts what's new.
- **Lighting the hamlet:** each window you light glows and sparkles as it comes on.
- Extra moves are only offered when the game has checked that they can still win the level.
- **Music:** "Firefly Jar Evening" plays on Home and "Garden Puzzle" during levels and Tonight's Sky, each looping. Music starts as the game opens; if your browser holds sound until you touch the screen, it starts on your first touch.
- **Tip cards:** there is no tour at the start. The first time you meet each part of the game (Stars and the Light button, Glimmers, boosters, Granny Moon's moves, sleeping fireflies, stuck lids, Tonight's Sky, events, streaks, the clock and the album) one short card explains it. Each card shows once and has a **Skip all tips** button.
- **Play log:** every finished attempt (level, result, moves, time, boosters) is saved on your device, in every version of the game. Settings > **Send play log** opens your phone's share menu with the log as a file, and **Copy play log** copies it as text, so you can send it to Claude to read how you play. Each play is also posted in the background to the developer's private Google Form "Game play logs" (game, version and the play record; no name, account or location), and plays made offline wait on the device until there is a connection.
- **Settings** has a **How to play** page that collects every tip card (with a button to show them again), and switches for sound, music, vibration and reduced motion.

Jarlight plays upright. On a phone held sideways it asks you to turn the phone.

There are 60 levels and five lanes of the hamlet to light. Progress saves in your browser.

## Run it yourself

You need [Node.js](https://nodejs.org/) (any recent version). Nothing else is installed.

```
node tools/build.js
```

This builds the whole game into one file, `dist/index.html`. Open that file in a browser to play.

To update the GitHub Pages site after a change, run `node tools/build.js && node tools/build-pages.js`. It writes the installable game (`index.html`), the install page (`install.html`), `manifest.webmanifest`, `sw.js` (offline support) and `icons/` to the repo root. The install page and icons live in `pages/`; `node tools/make-icons.js` redraws the icons (it needs the npm `canvas` package).

Other commands:

- `node tools/test-rules.js` runs the rules, moon and level tests.
- `node tools/check-levels.js` checks that every level can be won within its moves and every daily puzzle can be won.
- `node tools/playtest/sim-players.js` plays every level with simulated players of three skill levels and runs the economy over a whole game; it writes its report to `tools/playtest/out/`.
- `node tools/playtest/browser-suite.mjs` plays the real game in headless Chrome: every level through real taps, a random-tap stress test, layout on ten screen sizes, speed, offline play, the play log and saves. It needs the npm packages `puppeteer-core` and `@sparticuz/chromium` (set `TESTENV` to the folder they're installed in) and sends nothing to the real play-log form.
- `node tools/gen-levels.js` regenerates the levels and daily puzzles (`levels.js` and `daily.js`). Add `--quick` for a fast check that writes nothing.

## Files

- `core.js`, `rules.js`, `moon.js`, `levels.js`, `daily.js`, `events.js`: the game rules, the moon phase, the levels, the daily puzzles and the weekly events and holiday nights.
- `render.js`: the scene drawn on a canvas.
- `ui.js`, `meta.js`, `styles.css`: the screens, progress and styles.
- `audio.js`, `share.js`, `settings.js`, `log.js`, `main.js`: the sound effects and music player, the share card, settings, the play log and start-up.
- `music/`: the two music tracks, `home.mp3` (Home) and `level.mp3` (levels and Tonight's Sky). The build embeds them in `index.html`, so the game is still one file.
- `pages/`: the install page, the web app manifest, the offline service worker and the icons for the GitHub Pages site.
- `tools/`: the build scripts, the icon drawer, the level generator, the level check and the tests.

The game is plain JavaScript with a canvas. It uses no engine or libraries, and the Fredoka font loads from Google Fonts.
