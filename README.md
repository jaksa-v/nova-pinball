# Nova Pinball

A pinball table modelled and lit in Blender, played live in Blood.

```sh
mac/package.sh --install
```

This builds `dist/Nova Pinball.app` and copies it to Applications. Leave out `--install` to only build it. The app holds everything it needs, about 190 MB. It needs macOS 15 or later.

While working on the game, `blood build -o pinball && ./pinball` is quicker. Run that from this folder, because it loads `assets/`.

The app is signed for this Mac only. To give it to other people without a security warning, set `SIGN_ID` to an Apple "Developer ID Application" identity when packaging, then have Apple notarize the result.

| Key | Does |
|---|---|
| Left and right arrows (or `A` and `D`, or `Z` and `/`) | flippers |
| `Space` or down arrow | starts a game; then hold to pull the plunger, let go to launch |
| Up arrow, `Q`, `E` | nudge the ball up, left or right |
| `P` or `Esc` | pause; `Space` carries on |
| `1` to `8` | theme |
| `M` | sound on or off |

## Scoring

A game is three balls. A ball lost in its first 12 seconds, or within 3 seconds of a kickback, comes back.

The panel shows each goal, what it pays right now and how far along it is.

| Hit | Points |
|---|---|
| Bumper | 100 |
| Twelve bumper hits | 2,500 for the first full ring of lamps, 5,000 for the second, up to 10,000 |
| Slingshot | 10 |
| Side target | 250, or 1,000 straight off a flipper |
| All six side targets | 25,000 (a Nova) |
| All three top lanes | raises the bonus multiplier, up to 5 |

- **Aimed shots:** a shot straight off a flipper at a lit target lights the one next to it, so three good shots finish a side.
- **Top lanes:** the inner lanes beside the slingshots light them too, and the flippers move the lit ones left and right. Pulling the plunger back a quarter to a half of the way drops the ball into them. A lost ball costs one level of the multiplier.
- **Kickbacks:** while the lamp in an outer lane is lit, a ball that falls in is kicked back into play, once. Lighting all three targets on that side makes it ready again, and so does a new ball.
- **Tilt:** three quick nudges tilt the table. The flippers die and nothing scores until the ball is gone.

The game pauses by itself when another window comes to the front.

The best score, theme and sound setting are kept in `~/Library/Application Support/Nova Pinball/saved.json`.

## How it works

Blender renders the table once per group of lamps, always in white light. Light adds up, so the game can tint, dim and flash each group live by mixing those pictures, and every reflection and shadow stays right. The flippers and plunger are rendered at several positions each, and stored as what they change in the table picture.

A Metal shader draws the whole frame. The ball is not prerendered: it is ray traced against the table as it is lit at that moment. It mirrors the playfield below it and, for everything above, 360° pictures taken from five places on the table. A map of what each pixel looks at lets posts, bumper caps and the apron hide it.

The sounds are made from scratch when the game starts, so there are no audio files.

| File | Holds |
|---|---|
| `physics.blood` | the ball, flippers and plunger, and what the ball hits |
| `rules.blood` | scoring, balls and bonuses |
| `lights.blood` | themes, and what each lamp does |
| `sounds.blood` | every sound |
| `picture.blood` | loads the renders and describes each frame to the shader |
| `game.blood` | game state and controls |
| `screen.blood` | the table view and side panel |
| `main.blood` | the window loop and saved settings |
| `mac/` | the app's icon and packaging |
| `native/` | the shader (`table.metal`), its host (`stage.m`) and the sound mixer (`sound.m`) |

To add a theme, add it to the list in `lights.blood`.

## Changing the table

Edit `blender/layout.js` (shapes, lamps, also used for collisions) or `blender/build.js` (models, materials). Then render, which takes about ten minutes:

```sh
blender/ba.sh build.js
blender/ba.sh layers.js '{"percentage":100,"samples":512,"out":"blender/out/full"}'
blender/ba.sh parts.js '{"samples":384}'
python3 blender/pack.py blender/out/full assets
python3 blender/pack.py --parts blender/out/parts assets
ba --session pinball session.shutdown
```

`blender/icon.js` renders the app's icon; run it the same way in a session of its own.

Always pack the parts after the table, because they are stored as changes to it. To redo only some of it, run `blender/ba.sh open.js` first, then `layers.js` with `"only":"probes"` for just the 360° pictures, or `physics.js` for just the collision shapes.

Run the tests with `blood test --release`.
