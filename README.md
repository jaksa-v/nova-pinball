# Nova Pinball

A pinball game for the browser and the Mac. The table is modelled and lit in Blender, and played live in [Blood](https://github.com/anomalyco/blood), with a chrome ball that reflects everything around it.

![The table in the Synthwave theme](docs/synthwave.jpg)

| Daylight | Jungle | Inferno |
|---|---|---|
| ![Daylight](docs/daylight.jpg) | ![Jungle](docs/jungle.jpg) | ![Inferno](docs/inferno.jpg) |

There are eight themes in all.

## Play

**[Play in your browser](https://jaksav.com/pinball/play)**, on any computer or phone with an up-to-date browser. It loads about 3 MB.

Or **[download it for the Mac](https://github.com/jaksa-v/nova-pinball/releases/latest/download/Nova-Pinball.dmg)** (59 MB), open it and drag the game into Applications. You need a Mac with Apple Silicon and macOS 15 or later.

## Build it yourself

You also need [Blood](https://github.com/anomalyco/blood#get-started).

```sh
git clone https://github.com/jaksa-v/nova-pinball
cd nova-pinball
blood build -o pinball && ./pinball
```

Run it from this folder, because it loads `assets/`. The download is about 85 MB, nearly all of it the rendered table.

To make a normal app you can open from Applications, which also needs Xcode for the icon:

```sh
mac/package.sh --install
```

To make a disk image to give to friends, which lands in `dist/Nova Pinball.dmg`:

```sh
mac/dmg.sh
```

They open it and drag the game into Applications. They need a Mac with Apple Silicon and macOS 15 or later, but not Blood.

If you have a paid Apple developer account, the script has Apple check the image, so it opens without a warning. The top of `mac/dmg.sh` says how to set that up. Otherwise macOS says the app was "Not Opened" the first time. Click Done (not Move to Trash), open System Settings › Privacy & Security, scroll down and click Open Anyway.

To build the browser version and try it at http://localhost:8000/play.html:

```sh
web/build.sh web/dist
python3 -m http.server -d web/dist
```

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

The best score, theme and sound setting are kept in `~/Library/Application Support/Nova Pinball/saved.json`, or by the browser. On a touch screen, hold and let go to launch, tap the left or right side to flip, and swipe to nudge.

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
| `web.blood` | the same game for the browser, as WebAssembly |
| `web/` | the browser's page, shader (`table.frag`), sound mixer and art |
| `native/` | the shader (`table.metal`), its host (`stage.m`) and the sound mixer (`sound.m`) |

The browser version runs the same Blood code for the ball, rules, lights and sounds. Only the drawing and mixing are written again, in WebGL 2 and Web Audio, so a change to `table.metal` also belongs in `table.frag`. Its art is the same renders on a logarithmic scale in 8-bit AVIF files, which takes them from 85 MB to 3.

To add a theme, add it to the list in `lights.blood`.

## Changing the table

Rendering uses Blender through [Baku](https://github.com/anomalyco/baku) (`ba`). Edit `blender/layout.js` (shapes, lamps, also used for collisions) or `blender/build.js` (models, materials). Then render, which takes about ten minutes:

```sh
blender/ba.sh build.js
blender/ba.sh layers.js '{"percentage":100,"samples":512,"out":"blender/out/full"}'
blender/ba.sh parts.js '{"samples":384}'
python3 blender/pack.py blender/out/full assets
python3 blender/pack.py --parts blender/out/parts assets
ba --session pinball session.shutdown
```

Then make the browser's copy of the art with `npm install --prefix web` and `node web/pack.mjs`.

To redo the app's icon, run `SESSION=icon blender/ba.sh icon.js`, which uses a Blender session of its own.

Always pack the parts after the table, because they are stored as changes to it. To redo only some of it, run `blender/ba.sh open.js` first, then `layers.js` with `"only":"probes"` for just the 360° pictures, or `physics.js` for just the collision shapes.

Run the tests with `blood test --release`.

## Licence

[MIT](LICENSE)
