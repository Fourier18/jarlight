# Jarlight

Jarlight is a calm night-time sorting puzzle game for phones. Glowing fireflies sit mixed up in glass jars on a shelf. Pour them between jars until every jar holds one colour. Each finished jar lights a window in a little hamlet and brings back the stars.

The game has its own vivid night look: deep navy, electric cyan and gold, with glowing fireflies, ornate glass jars and a celebration the moment the last jar fills.

**Play it:** [Jarlight](https://claude.ai/artifact/ARHTMDyoPG2BPjEGRsAr9b). The link is private and opens while you're signed in to Claude. It runs in a phone or desktop browser.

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
- Extra moves are only offered when the game has checked that they can still win the level.
- **Settings** has switches for sound, music, vibration and reduced motion.

There are 60 levels and five lanes of the hamlet to light. Progress saves in your browser.

## Run it yourself

You need [Node.js](https://nodejs.org/) (any recent version). Nothing else is installed.

```
node tools/build.js
```

This builds the whole game into one file, `dist/index.html`. Open that file in a browser to play.

Other commands:

- `node tools/test-rules.js` runs the rules, moon and level tests.
- `node tools/check-levels.js` checks that every level can be won within its moves and every daily puzzle can be won.
- `node tools/gen-levels.js` regenerates the levels and daily puzzles (`levels.js` and `daily.js`). Add `--quick` for a fast check that writes nothing.

## Files

- `core.js`, `rules.js`, `moon.js`, `levels.js`, `daily.js`, `events.js`: the game rules, the moon phase, the levels, the daily puzzles and the weekly events and holiday nights.
- `render.js`: the scene drawn on a canvas.
- `ui.js`, `meta.js`, `styles.css`: the screens, progress and styles.
- `audio.js`, `share.js`, `settings.js`, `log.js`, `main.js`: sound and music made in code, the share card, settings, the play log and start-up.
- `tools/`: the build script, the level generator, the level check and the tests.

The game is plain JavaScript with a canvas. It uses no engine or libraries, and the Fredoka font loads from Google Fonts.
