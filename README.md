# Jarlight

Jarlight is a calm night-time sorting puzzle game for phones. Glowing fireflies sit mixed up in glass jars on a shelf. Pour them between jars until every jar holds one colour. Each finished jar lights a window in a little hamlet and brings back the stars.

The game has its own bright, jewel-toned night look, with ornate glass jars and a celebration the moment the last jar fills.

**Play it:** [Jarlight](https://claude.ai/artifact/ARHTMDyoPG2BPjEGRsAr9b). The link is private and opens while you're signed in to Claude. It runs in a phone or desktop browser.

## How to play

1. Tap a jar to lift its top fireflies.
2. Tap another jar to pour them in. Fireflies pour only onto the same colour or into an empty jar, and only while there's room.
3. Sort every jar to one colour to win the level.

- **Granny Moon** shows how many moves are left. When she runs out of moves, the level ends.
- **Dawn:** from level 11, finishing quickly earns a Swift bonus, and from level 25 the level must be finished before dawn.
- **Undo** takes back a pour, and **Restart** starts the shelf again.
- **Spare Jar** adds an empty jar, and **Lantern** wakes the sleeping fireflies so you can see their colours.
- **Tonight's Sky** is a free daily puzzle that follows the real moon phase, with a result card you can share.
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
- `node tools/gen-levels.js` regenerates the levels and daily puzzles (`levels.js` and `daily.js`). Add `--quick` for a fast check that writes nothing.

## Files

- `core.js`, `rules.js`, `moon.js`, `levels.js`, `daily.js`: the game rules, the moon phase, the levels and the daily puzzles.
- `render.js`: the scene drawn on a canvas.
- `ui.js`, `meta.js`, `styles.css`: the screens, progress and styles.
- `audio.js`, `share.js`, `settings.js`, `log.js`, `main.js`: sound and music made in code, the share card, settings, the play log and start-up.
- `tools/`: the build script, the level generator and the tests.

The game is plain JavaScript with a canvas. It uses no engine or libraries, and the Fredoka font loads from Google Fonts.
