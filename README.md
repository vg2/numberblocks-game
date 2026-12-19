# Magic Mirror Numbers

A small, private, offline-capable touch game made for a 10-inch Android tablet. Start with Numberblock One, copy blocks at the magic mirror, merge any two blocks by dropping one on another, split blocks in half, or knock one block off with a double-tap to make room. The whole mat holds **100 unit blocks**, so the journey ends when every piece has been merged into **One Hundred**.

Everything is plain HTML, CSS, and JavaScript with Canvas 2D and Web Audio. There are no libraries, build step, accounts, analytics, or network requests at runtime. All artwork is drawn in code and all sounds and voices are synthesised at runtime.

## Run it

```bash
npm start
```

Open <http://localhost:8765>. `npm start` runs `python3 serve.py`, which binds to `0.0.0.0:8765` so the tablet can reach it over the LAN or a tailnet, and sends `no-store` headers so a refresh always picks up the latest files. No install step is needed. Use `python3 serve.py --port 9000` if you need another port.

Run the rule and layout tests with:

```bash
npm test
```

The tests use Node's built-in test runner and require Node 20 or newer. There are no dependencies to install.

### Playing on the Android tablet

For the full experience (offline cache, home-screen icon, fullscreen, wake lock), the game must be served over **HTTPS**; Android Chrome allows service workers on `localhost` and secure origins, but not on a plain `http://192.168.x.x` LAN address.

Easy options:

1. Deploy this folder to a private static host (Cloudflare Pages, Netlify, GitHub Pages, etc.) and open the HTTPS URL in Chrome on the tablet.
2. Then use Chrome's menu → **Add to Home screen / Install app**.
3. After the first successful load, the game works without a connection.

For a quick local check without installation, `http://<laptop-ip>:8765` also works while the server is running; the game itself plays fine, only offline install is unavailable without HTTPS.

## How to play

| Action | Gesture |
|---|---|
| **Copy** | Drag any block onto the mirror and let go. A twin pops out; the mat total rises by that block's value. Refused if the total would pass 100. |
| **Merge** | Drop one block on top of another. They become their sum; the mat total stays the same. Any two blocks can merge. |
| **Split** | Tap a block, then tap the **Split** button. `n` becomes `floor(n/2)` and `ceil(n/2)`; the total stays the same. |
| **Knock one off** | Double-tap a block within 0.4 seconds. `n` becomes `n - 1` plus a separate `1`; the total stays the same. One has nothing to knock off, so she stays selected with a short explanation. |
| **Move** | Drag a block to an empty spot and let go. Blocks settle in the nearest free space without overlapping. |
| **Look around** | Drag empty background with one finger to pan; pinch to zoom; mouse wheel also zooms. |
| **Fit view** | The top-right fit button, or just perform any action — the camera automatically frames the mirror and every block. |
| **Start again** | The orange top-right button asks first, then returns to a single One. The "biggest block" record is kept. |
| **Settings** | Voices, sound effects, numberlings, and Reduce Motion. |

There is no timer, no losing, and no wrong move. A One cannot be split, and only the mirror can make new blocks; copying stops when the mat is full.

### Why Split matters

With a single 64 on the mat, copying is refused because `64 + 64 = 128`. Split turns 64 into `32 + 32`; repeated halving always produces smaller pieces so the mat can be filled to exactly 100 and merged into One Hundred. The rules tests verify that no reachable position is a dead end.

### Reaching 100

A copy adds blocks to the mat; merging and splitting only rearrange them. To make One Hundred, first get the mat total to exactly 100 (copy to fill any remaining room), then merge every block into one. The game announces big results as they are made and shows a celebration when 100 is created.

## Character art and colours

Characters are drawn as cell blocks with a fill colour and an optional outline colour for every cell.

- **1–6:** fully saturated rainbow colours — red, orange, yellow, green, blue, purple. Two, Three and Five are vertical columns; Six is a 2×3 portrait rectangle.
- **7:** a rainbow column (red, orange, yellow, green, cyan, indigo, violet from bottom to top).
- **8:** pink 2×4 portrait block. **9:** grey 3×3 square.
- **10:** white 2×5 portrait block with red outlines and red limbs.
- **11–19:** the ten white red-outlined blocks joined to the bright 1–9 blocks in their show colours (Twelve has the two orange blocks in the middle; Sixteen wraps the ten-block around six purple blocks; Seventeen builds a rainbow step around the ten-block; Nineteen has nine grey blocks in three shades; and so on).
- **20–99:** pale, desaturated tens-family cells with bright unit cells attached: 20s apricot, 30s pale yellow, 40s pale green, 50s pale blue, 60s pale purple, 70s pale rainbow, 80s pale pink, 90s pale grey. Extra units use the original bright 1–9 colours. Multiples of ten are entirely in their pale family colour.
- **100:** a 10×10 checkerboard of alternating pink and red blocks, with one large rounded-rectangle eye, a big round pupil and a wide smile.
- **One** has a single large circular eye in the middle of her block instead of the usual pair of eyes.
- **Numberlings:** every character has a black numeral hovering just above it. A numberling bobs gently at rest and follows its character while dragging, copying or popping, then settles above it again. The setting **Settings → Numberlings** hides them all. Free-spot placement leaves a slightly larger gap and camera fitting adds headroom so numberlings stay readable between stacked blocks.
- **1–20** use the show's main arrangements, including portrait rectangles. **21–100** use a generator that always picks a portrait or square layout of at most 10×10 cells (for example 24 = 4×6, 30 = 5×6, 60 = 6×10, 72 = 8×9, 100 = 10×10).

## Customising number layouts

Every number has a cell layout with per-cell colours, a face position, and generated limbs. The built-in 1–20 show layouts and the 21–100 generator live in `src/layouts.js`.

To force any number (1–100) to look the way you want, edit **`src/layout-overrides.js`**:

```js
export const LAYOUT_OVERRIDES = {
  11: {
    rows: [
      "XXXX",
      "XXXX",
      "XXX.",
    ],
    color: "#38bdf8",
  },
};
```

- The key is the number.
- `rows` is written top to bottom. `X` or `#` is a block cell; `.`, `-`, `_`, or a space is an empty cell.
- The number of filled cells **must equal the key**. Rows can be different lengths; shorter rows are padded with empty cells on the right. Empty outer rows and columns are trimmed automatically.
- `X/#` cells inherit the number's normal show colours cell by cell (ten white/red cells, bright unit colours, pale tens colours, or pink/red for 100).
- `color` is optional and accepts a 6-digit hex colour; it makes all `X/#` cells one uniform colour instead, as in the example above.
- For multi-colour custom art, add `palette` and use your own token characters in `rows`. Palette entries can be a hex fill or `{ fill, outline }`; optional `accent` sets the limb/sparkle colour. See the commented examples in `src/layout-overrides.js`.
- Your override always wins over the built-in 1–20 shapes and the generated 21–100 shapes.
- An invalid override (wrong cell count, bad token, bad colour) is reported by `npm test` and `validateOverrides()`. At runtime the game logs a console warning and falls back to the normal shape instead of breaking.

After editing, run `npm test` to check the table is valid. No other file needs changing.

## Project map

```text
index.html                 page structure, HUD, dialogs, inline icons
styles.css                 responsive tablet-first styling and dialogs
serve.py                   no-cache static server bound to 0.0.0.0:8765
manifest.webmanifest       PWA metadata and icons
sw.js                      network-first offline cache
icons/                     generated app icons
src/
  config.js                mat size, mirror geometry, timings, limit 100
  layout-overrides.js      <-- custom number layouts go here
  layouts.js               show layouts/colours for 1-20, portrait 21-100 generator, validation
  rules.js                 pure copy/merge/split/budget rules
  placement.js             footprints, targets, free-spot searches, hit-testing
  camera.js                fit, pan, zoom, world/screen transforms
  render.js                everything drawn on the canvas
  main.js                  input, camera behaviour, actions, animations, UI
  number-words.js          English number names and phoneme tokens
  audio.js                 Web Audio sound effects and buses
  voice.js                 formant-synthesis character voices
tests/                     Node tests for layouts, rules, placement, camera, words
```

### Implementation notes

- **State is pure where it matters.** `rules.js` owns all copy, merge, split, and budget decisions and is tested independently of the DOM. The browser layer only decides where things go and how they animate.
- **Budget is a conservation law.** `totalValue(blocks) <= 100` always; merging and splitting conserve the total, copying adds exactly the copied value.
- **Camera.** The camera fits the mirror plus all block footprints and numberling headroom, with padding for the HUD or a visible message. Manual pan/pinch sets a flag so the next action or the Fit button returns to auto-fit. Selecting a block never moves the camera, which keeps taps (and double-taps) predictable.
- **Touch.** Pointer Events handle mouse, pen, and Android touch. One finger drags a block; extra fingers are ignored during a drag. On the background, one finger pans and two fingers pinch-zoom. Hit areas are at least 58 CSS pixels in screen space, even when zoomed out. A single tap selects or deselects immediately. If a second tap lands on the same block within 400 ms, it knocks one block off; two taps further apart than that stay separate select/deselect taps. The window is `TIMING.doubleTapMs` in `src/config.js`. The page disables browser scrolling, zooming, text selection, and long-press menus.
- **Density.** Because the mat is capped at 100 unit cells, the worst case is 100 Ones or one 100 Block. The placement solver uses a quarter-cell grid around the desired spot; 100 Ones placed in a test took well under a second, and the camera frames all of them.

## Voices and sound

All audio is generated at runtime; there are no audio files.

- **Sound effects** (`src/audio.js`): sparkle arpeggio for copying, a soft "boing" for merging, pops, a gentle refusal phrase, and a fanfare for 100.
- **Voices** (`src/voice.js`): each number has a voice profile with its own pitch, vocal-tract size, speed, and vibrato. Numbers are spoken from phoneme-like tokens (vowels through three formant filters, consonants as short voiced or noise bursts). Number names cover every value from 1 to 100, including "twenty-one" and "one hundred".
- Voices speak the number on a copy, the result on a merge, the two parts on a split, and "One hundred — yay!" on the 100 milestone.
- The synthesiser aims for cheerful, childlike cartoon voices. It does **not** reproduce the actual voice actors from the show, and the exact sound has not been auditioned on a real tablet in this environment. Volume and character are isolated in `voice.js` if they need tuning, and the small `speak*` entry points leave room for recorded clips later.
- Android's built-in TTS is not used by default because its quality and offline availability vary by device.

## What is deliberately not included

- Specific target challenges ("make 37") or a 100 chart of collected numbers
- Accounts, cloud sync, analytics, or any network calls
- Undo
- Exact copies of BBC artwork, logos, voices, or music

This is a private, non-commercial fan-made toy with original code-drawn art and synthesised audio; keep it private and don't distribute it commercially.

## Test coverage

`npm test` currently has 69 tests covering:

- All layouts 1–100: cell count, bounds, portrait/square orientation, 10×10 size limit, per-cell fill/outline validity, caching, immutability
- Show layouts and colour sets 1–20, including the joined teen blocks, rainbow Seven, three grey shades in Nineteen, and face anchors for all 1–20 characters
- Composite colouring 21–99 (pale tens + bright units), pale rainbow 70–79, and the alternating pink/red checkerboard for 100
- The portrait grid generator (24 = 4×6, 30 = 5×6, 60 = 6×10, 72 = 8×9, 100 = 10×10, and so on)
- Override parsing for uniform `color`, default show colours, multi-colour `palette`/`accent`, precedence, invalid fallback, cell-count validation, and face-anchor fallback
- Copy limits including exact budget boundaries, 100 not copyable, merge, split and knock-off conservation, the `n - 1` plus `1` rule for every n from 2 to 100, One refusing to be knocked off, and the no-dead-end property across randomised play sequences
- Placement: mirror targeting, merge targeting, free-spot search around the mirror and other blocks, tall/large blocks on a crowded mat, minimum touch hit size, numberling headroom in camera bounds, and default spacing that keeps numberlings clear when blocks are stacked
- Camera framing across tablet, phone, desktop, and portrait viewports; pan, pinch-around-point, clamping
- Number names and phoneme tables for all numbers 1–100

The browser flows were exercised in headless Chromium with mouse and emulated touch, including copy, merge, split, double-tap knock-off (8 → 7 + 1, 100 → 99 + 1, real touch 6 → 5 + 1), slow taps not knocking, double-tapping One, refusal, 100 celebration, reset, settings persistence, offline reload via the service worker, a visual gallery of every colour family, and numberlings (visible above every block, following a dragged block, and hidden via Settings). The remaining validation is real-device playtesting: finger feel, tap timing tolerance, audio loudness, and how your son actually uses it.
