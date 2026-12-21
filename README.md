# Magic Mirror Numbers

A small, private, offline-capable touch game made for a 10-inch Android tablet. Start with Numberblock One, copy blocks at the magic mirror, merge any two blocks by dropping one on another, split blocks in half, or knock one block off with a double-tap to make room. The whole mat holds **100 unit blocks**, so the journey ends when every piece has been merged into **One Hundred**.

Everything is plain HTML, CSS, and JavaScript (plus locally vendored Three.js) with no build step, accounts, or analytics; the only network requests fetch the game's own files, including optional PWA update checks. All artwork is generated in code, all sounds are synthesised at runtime, and voices use the device's speech engine with a built-in synthesiser as fallback. The full technical specification is in [`spec.md`](./spec.md).

> **3D renderer:** the game renders in 3D with [Three.js](https://threejs.org/) r187, vendored locally under `vendor/three/` (MIT licence). Characters are extruded rounded-cube blocks standing on a 3D mat with a 3D magic mirror, viewed from one fixed 30° angle by an auto-framing camera that sits close when there are few blocks and glides back as more arrive (no manual pan, pinch, orbit, or zoom). Gameplay, rules, layouts, audio, voices, HUD, dialogs, settings, and offline support are shared with the original 2D version. See [3D prototype](#3d-prototype) below. The original Canvas 2D renderer (`src/render.js`) is kept and still supplies the face artwork.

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

### Updates in the installed app

The installed PWA replaces the install button with a teal circular-arrows **update button**. Tapping it checks for a newer deployment straight away: if there is one it caches the new files and reloads into the new version ("Updating Magic Mirror…"), and if not it shows a short "Magic Mirror is up to date." toast. When offline it says so instead of failing silently.

The app also checks quietly on its own: about 2.5 seconds after launch, when it returns to the foreground (at most once a minute), when the connection comes back, and every 10 minutes while it is open. If an update is found, the button turns highlighted and starts pulsing ("Update available — tap to update"); in an ordinary browser tab the button stays hidden until then. After the update button is tapped, the new files are downloaded in full before the old offline cache is replaced, so a dropped connection leaves the working copy untouched so the tap can simply be retried.

How detection works: the service worker stores a SHA-256 fingerprint of every app file (except the large vendored Three.js files) alongside its cache in `magic-mirror-v6`. A check re-downloads those small files fresh and compares them, so any deployed change is noticed without anyone bumping a version number. If `sw.js` itself changes, the new worker activates and the page is marked as having an update ready too. Service workers need HTTPS (or localhost), so on plain `http://<laptop-ip>` the update button simply stays hidden.

## How to play

| Action | Gesture |
|---|---|
| **Copy** | Drag any block onto the mirror and let go. A twin pops out; the mat total rises by that block's value. Refused if the total would pass 100. |
| **Merge** | Drop one block on top of another. They become their sum; the mat total stays the same. Any two blocks can merge. |
| **Split** | Tap a block, then tap the **Split** button. `n` becomes `floor(n/2)` and `ceil(n/2)`; the total stays the same. |
| **Knock one off** | Double-tap a block within 0.4 seconds. `n` becomes `n - 1` plus a separate `1`; the total stays the same. One has nothing to knock off, so she stays selected with a short explanation. |
| **Move** | Drag a block to an empty spot and let go. Blocks settle in the nearest free space without overlapping. |
| **Deselect** | Tap empty mat. |
| **Look around** | Not in the 3D prototype — the camera aims itself at the mirror and every block, zooming in for a few blocks and out as they spread across the mat. Drag a block on the mat to move it; the pointer ray meets the mat under the block. |
| **Start again** | The orange top-right button asks first, then returns to a single One. The "biggest block" record is kept. |
| **Settings** | Voices on/off and voice style, sound effects, numberlings, and Reduce Motion. |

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
index.html                 page structure, HUD, dialogs, inline icons, import map
styles.css                 responsive tablet-first styling and dialogs
serve.py                   no-cache static server bound to 0.0.0.0:8765
manifest.webmanifest       PWA metadata and icons
sw.js                      network-first offline cache, file fingerprints, update check/apply messages
spec.md                    full technical specification
icons/                     generated app icons
vendor/three/              vendored Three.js r187 + RoundedBoxGeometry + MIT licence
src/
  config.js                mat size, mirror geometry, 3D block dimensions, timings, limit 100
  layout-overrides.js      <-- custom number layouts go here
  layouts.js               show layouts/colours for 1-20, portrait 21-100 generator, validation
  rules.js                 pure copy/merge/split/budget rules
  placement.js             footprints, targets, free-spot searches, 2D + 3D hit-testing
  camera.js                original 2D fit, pan, zoom, world/screen transforms (kept for tests/reference)
  camera3d.js              auto-framing 3D camera: fit content, glide maths, project, screen-to-mat ray
  render.js                original Canvas 2D renderer; its face artwork is reused in 3D
  render3d.js              Three.js scene: mat, mirror, standing blocks, faces, fx, particles
  main.js                  input, auto-framing camera, actions, animations, UI
  updates.js               PWA update manager: button states, scheduled checks, apply/reload
  number-words.js          English number names and phoneme tokens
  audio.js                 Web Audio sound effects and buses
  tts.js                   device text-to-speech voices (Web Speech API)
  voice.js                 voice engine choice, synth fallback, formant character voices
vendor/three/              vendored three.js r187 (three.module.js, three.core.js, RoundedBoxGeometry, licence)
tests/                     Node tests for layouts, rules, placement, 2D/3D cameras, words, update button states
```

`?debug&sw` enables the debug API and the service worker together (used for testing updates); plain `?debug` keeps the worker off.

### Implementation notes

- **State is pure where it matters.** `rules.js` owns all copy, merge, split, and budget decisions and is tested independently of the DOM. The browser layer only decides where things go and how they animate.
- **Budget is a conservation law.** `totalValue(blocks) <= 100` always; merging and splitting conserve the total, copying adds exactly the copied value.
- **Camera.** The 3D renderer keeps one viewing angle: the camera looks down at the mat from 30° above horizontal with a 32° field of view, so character fronts and faces are mostly square-on with just a sliver of cube tops showing. Pitch, field of view, and yaw never change; only the target and distance move, auto-framing the content. `camera3d.js` builds a 3D bounding box around the standing mirror and every block (plus numberling headroom), adds breathing-room margin, and finds the closest camera distance and target that frame all eight corners inside the HUD (and visible toast) padding. The result is close in for a lone One and progressively further back as blocks spread out. After every action the camera glides toward the new framing (snapping under Reduce Motion), pauses while a block is held so the mat does not slide under the pointer, and refits immediately on window resize or reset. The 2D camera module and the Fit button are not wired up in the 3D renderer.
- **Touch.** Pointer Events handle mouse, pen, and Android touch. One finger drags a block; extra fingers are ignored during a drag. Background touches do not pan or zoom; a background tap clears the selection. Hit areas are at least 58 CSS pixels in screen space, even for tiny blocks. A single tap selects or deselects immediately. If a second tap lands on the same block within 400 ms, it knocks one block off; two taps further apart than that stay separate select/deselect taps. The window is `TIMING.doubleTapMs` in `src/config.js`. The page disables browser scrolling, zooming, text selection, and long-press menus.
- **Density.** Because the mat is capped at 100 unit cells, the worst case is 100 Ones or one 100 Block. The placement solver uses a quarter-cell grid around the desired spot; 100 Ones placed in a test took well under a second, and the camera frames all of them.

## Voices and sound

All audio is generated at runtime or spoken by the device's speech engine; there are no audio files.

- **Sound effects** (`src/audio.js`): sparkle arpeggio for copying, a soft "boing" for merging, pops, a gentle refusal phrase, and a fanfare for 100.
- **Device voices** (`src/tts.js`, default): uses the browser's Web Speech API, which on Android Chrome delegates to the tablet's installed TTS engine. It prefers local English voices so installed/offline play still works, reuses each number's formant profile for modest pitch/rate variation, and rotates through available English voices by number family. It falls back automatically to the cartoon synth if Web Speech is unsupported, has no English voice, or reports an error.
- **Cartoon synth** (`src/voice.js`): each number has a voice profile with its own pitch, vocal-tract size, speed, and vibrato. Numbers are spoken from phoneme-like tokens (vowels through three formant filters, consonants as short voiced or noise bursts). Number names cover every value from 1 to 100, including "twenty-one" and "one hundred".
- Voices speak the number on a copy, the result on a merge, the two parts on a split, and "One hundred — yay!" on the 100 milestone.
- **Settings → Voice style** chooses *Device voice* (default) or *Cartoon synth*; **Character voices** mutes all spoken output. Device TTS plays through the system media stream rather than the Web Audio voice bus, so muting or resetting cancels it directly.
- The cartoon synthesiser aims for cheerful, childlike voices. It does **not** reproduce the actual voice actors from the show. Device voice quality and availability depend on the tablet's TTS engine and installed voices; the first utterance before voices load may fall back to the synth.

## What is deliberately not included

- Specific target challenges ("make 37") or a 100 chart of collected numbers
- Accounts, cloud sync, analytics, or any network calls
- Undo
- Exact copies of BBC artwork, logos, voices, or music

This is a private, non-commercial fan-made toy with original code-drawn art and synthesised audio; keep it private and don't distribute it commercially.

## 3D prototype

The 3D renderer swaps the rendering and pointer-camera layer for Three.js while leaving the game logic untouched:

- **World mapping.** Mat world `(x, y)` becomes the floor at 3D `(X = x, Z = y)`; `Y` points up. A block at `(x, y)` stands upright on the mat at that floor point, with its cells as rounded cubes (extruded toward the viewer) stacked in the layout's shape. World placement, merging, mirror targeting, and budget rules still run on the same 2D coordinates as before, so `rules.js` and `layouts.js` are unchanged.
- **Characters.** Each body cell is a `RoundedBoxGeometry` cube in its layout colour; outlined cells (the white/red ten-block, pale tens-family cells, and so on) get a slightly larger outline cube behind a protruding fill cube, so the border shows on the front and edges. Faces are redrawn from the shared 2D face artwork onto transparent texture planes in front of the blocks, so blinks, happy pops, and One/Hundred's special eyes work as before. Arms, hands, and feet are simple 3D capsules/spheres, and black numberlings are sprites hovering above each block.
- **Mirror.** A standing purple arch with a gold stand and finial sits at the back of the mat. Its glass is a canvas texture with the same stars and sheen; the halo, tint, flash, orbiting sparkles, and shake are driven by `mirrorState` exactly as in 2D.
- **Animations and particles.** Copy flights and cell reflows animate in 3D (with an up-and-over hop), and sparkles/confetti are simulated with an extra height coordinate so they fountain above the mat and fall under gravity.
- **Input.** `blockAtPoint3D` hit-tests blocks in screen space using their projected 3D bounding boxes with the camera's current state, preferring blocks nearer the viewer and padding small blocks to a 58 px touch target. Dragging intersects the pointer ray with the mat (`screenToGround`) and keeps the grab offset, so a block never jumps when picked up by its raised face. Background presses only clear the selection; there is no manual pan, pinch, zoom, or orbit, and the Fit button is removed.
- **Auto-framing details.** The mirror is always part of the framed content, so a lone One zooms in to roughly the mirror's height; copying blocks near the mirror can zoom in slightly, parking blocks far away or building tall numbers zooms out, and showing a toast briefly backs the camera out so the message does not cover the blocks. A full One Hundred or a spread-out gallery is still framed completely without ever showing the whole empty mat. A narrow portrait phone zooms in better than a fixed whole-mat view, but landscape remains the target orientation.

## Test coverage

`npm test` currently has 88 tests covering:

- All layouts 1–100: cell count, bounds, portrait/square orientation, 10×10 size limit, per-cell fill/outline validity, caching, immutability
- Show layouts and colour sets 1–20, including the joined teen blocks, rainbow Seven, three grey shades in Nineteen, and face anchors for all 1–20 characters
- Composite colouring 21–99 (pale tens + bright units), pale rainbow 70–79, and the alternating pink/red checkerboard for 100
- The portrait grid generator (24 = 4×6, 30 = 5×6, 60 = 6×10, 72 = 8×9, 100 = 10×10, and so on)
- Override parsing for uniform `color`, default show colours, multi-colour `palette`/`accent`, precedence, invalid fallback, cell-count validation, and face-anchor fallback
- Copy limits including exact budget boundaries, 100 not copyable, merge, split and knock-off conservation, the `n - 1` plus `1` rule for every n from 2 to 100, One refusing to be knocked off, and the no-dead-end property across randomised play sequences
- Placement: mirror targeting, merge targeting, free-spot search around the mirror and other blocks, tall/large blocks on a crowded mat, minimum touch hit size, numberling headroom in camera bounds, and default spacing that keeps numberlings clear when blocks are stacked
- Legacy 2D camera: framing across tablet, phone, desktop, and portrait viewports; pan, pinch-around-point, clamping (kept for reference, not wired to the UI)
- 3D camera framing: whole play volume framed inside HUD padding on tablet, desktop, and portrait viewports; tight fit and constant orientation; screen-to-mat round trip; ray direction; and 100 blocks staying on screen anywhere in the world
- 3D auto-framing: content volume wraps mirror, blocks, and numberling headroom with margin; camera sits close for one block and backs away for spread-out blocks and One Hundred; every block stays inside padded bounds on landscape and portrait viewports; toast padding backs the camera out; `lerpCamera3D` blends target and distance and always returns a finite, fixed-pitch camera
- 3D hit-testing: face/mat hits and misses, nearer-viewer priority when projections overlap, and minimum touch size on a small viewport
- Update button presentation: hidden in browser tabs when idle, shown when an update is ready, always shown in the installed PWA, busy/highlight states for checking and updating, and hidden when service workers are unsupported; sane check timings
- Number names and phoneme tables for all numbers 1–100

The browser flows were exercised in headless Chromium with mouse and emulated touch: copy at the mirror, merge, select/split, double-tap knock-off, refusal over budget with toast, making One Hundred with confetti and dialog, a 12-block gallery, touch drag with DPR 2, the camera gliding to and settling on its auto-fit goal after actions, zooming out for a gallery or One Hundred and back in for a single One, fixed 30° pitch/yaw, offline reload served from the service-worker cache, and the PWA update flow against a local copy of the site — fingerprint baseline in the cache, tap-to-check "up to date" toast, change detection, highlighted update button, cache refresh and reload into the changed version, refreshed baseline afterwards, a friendly offline-check toast, a failed apply leaving the old page and cache untouched with retry working, and a browser tab discovering an update on its own silent check then hiding the button again. The original 2D flows above were verified on the earlier 2D build before the 3D renderer replaced it. The remaining validation is real-device playtesting: GPU performance on the tablet, finger feel, tap timing tolerance, audio loudness, real installed-PWA update behaviour, and how your son actually uses it.
