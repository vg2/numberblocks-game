# Magic Mirror Numbers — Game Specification

**Status:** Implemented on `main`, version 1.1.0 (3D Three.js renderer, auto-framing camera, installed-PWA updates)  
**Spec date:** 2026-12-20  
**Primary target:** 10-inch Android tablet, landscape, touch input, Chrome  
**Project:** Private, non-commercial fan game inspired by BBC *Numberblocks*. All artwork is drawn in code (2D face artwork, 3D geometry, canvas textures), all sounds are synthesised at runtime, and voices use device text-to-speech with a built-in synthesiser fallback; no BBC images, video, fonts, music, or voice clips are included.

---

## 1. Overview

Magic Mirror Numbers is a single-screen, open-ended number sandbox for young children. The player starts with Numberblock One and a magic mirror. By dragging blocks they can:

- copy any block at the mirror,
- merge any two blocks by dropping one onto the other,
- split a block into two roughly equal halves,
- knock one block off a number with a double-tap,
- move blocks freely around a mat.

The mat holds **100 unit blocks in total**. Copying is the only action that increases the mat total; merging, splitting and knocking one off conserve it. The game has no timer, score, losing condition, or failure state. The headline milestone is building a single block worth **100**.

The game is rendered in 3D with Three.js r187, vendored locally under `vendor/three/` (MIT licence, loaded through an import map in `index.html`) and drawn with WebGL. Characters are extruded rounded-cube blocks standing on a 3D mat with a 3D magic mirror, viewed from one fixed 30° angle by an auto-framing camera that sits close for a few blocks and glides back as more arrive. There is no manual pan, zoom, or orbit. The original Canvas 2D renderer (`src/render.js`) is kept and still supplies all face artwork as textures.

Everything runs client-side: plain HTML, CSS, and JavaScript modules, WebGL via the vendored Three.js files, Web Audio, Pointer Events, `localStorage`, and a service worker. There is no build step, no backend, no accounts, and no analytics. The only network requests are same-origin fetches of the game's own files, including the update checks made by the service worker.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Unit / cell** | One square block. Every Numberblock of value `n` is made of `n` cells. |
| **Block / character** | A Numberblock in play: `{ id, value, x, y, z }`. Its appearance comes from `layoutFor(value)`. World `(x, y)` is also the floor point `(X = x, Z = y)` where the character stands in 3D; `z` is the stacking order (higher `z` = brought to front more recently). |
| **Mat total** | Sum of `value` across every block currently in play. Always between 1 and 100. |
| **Mirror** | Standing 3D mirror at the back of the mat (floor centre `MIRROR.x, MIRROR.y`); its drop zone copies blocks. |
| **Mirror zone** | The mirror's 2D visual bounds expanded by 46 world pixels on every side (world coordinates still drive the copy drop target). |
| **Numberling** | Floating black numeral sprite hovering above every character. |
| **Accent colour** | Secondary character colour used for limbs, hands and sparkle bursts (`layout.color`). |
| **Reflow animation** | Transient cell-by-cell flying animation used by merge, split and knock-off. |
| **fx** | The single active action animation. While `fx` exists, canvas input is locked. |
| **Mat / floor plane** | World `(x, y)` maps to the horizontal floor at 3D `(X = x, Z = y)` with `Y` pointing up; the mat surface is `Y = 0`. |
| **Auto-framing camera** | The fixed-orientation 3D camera (30° elevation, 32° FOV, no yaw) that refits and glides to frame the mirror and every block. |
| **Update button** | HUD circular-arrows button (`#btnUpdate`) shown in place of the install button in the installed PWA (or whenever an update is ready), which checks for and applies new deployments. |
| **Fingerprint baseline** | SHA-256 hashes of the small app files stored by the service worker next to its offline cache, used to detect deployed changes without version bumps. |

---

## 3. Running and Testing

### Commands

```bash
npm start   # python3 serve.py  -> http://0.0.0.0:8765
npm test    # node --test      -> 88 tests
```

- `serve.py` is a zero-dependency Python 3 threaded static server. Defaults: `--bind 0.0.0.0`, `--port 8765`. It sends `Cache-Control: no-store, max-age=0`, `Pragma: no-cache`, and `Expires: 0` so refreshes always load current files.
- `package.json` has no npm dependencies. `"type": "module"` lets Node load the browser ES modules directly in tests.
- Three.js r187 is vendored as static files in `vendor/three/` (`three.module.js`, `three.core.js`, `addons/geometries/RoundedBoxGeometry.js`, `LICENSE`) and resolved with an import map (`"three": "./vendor/three/three.module.js"`, `"three/addons/": "./vendor/three/addons/"`) placed before the module script in `index.html`.
- Node 20 or newer is recommended for the built-in test runner.
- The currently running instance is reachable over the tailnet at `http://100.64.71.76:8765` (environment-specific address).

### Platform requirements

- A modern browser with WebGL, import maps, Pointer Events, Canvas 2D (for face textures and canvas-drawn sprites), Web Audio, and `<dialog>` (Chrome/Chromium on Android is the primary target).
- Service-worker offline support, installability, update checks, and fullscreen PWA behaviour require HTTPS or `localhost`. Plain HTTP on a LAN/tailnet IP still plays fully, but does not register the service worker, so the update button stays hidden there.
- Debug/test URLs: `?debug` enables the debug API and skips the service worker; `?debug&sw` enables both; `?nosw` always skips the service worker.

---

## 4. Game Rules

### 4.1 Initial state

A new game (on page load or after **Start again**) contains exactly one block:

| Field | Value |
|---|---|
| Block | One (`value = 1`) |
| World position | `(START_POSITION.x, START_POSITION.y) = (1080, 770)` |
| Mat total | 1 |
| Other blocks | none |
| Selected block | none |

The block list is stored as `state = { blocks, nextId, nextZ }`; each block has `{ id, value, x, y, z }` (plus an optional presentation-only `popStart` timestamp). IDs are `b1`, `b2`, …; `nextId` and `nextZ` only increase.

### 4.2 The 100 budget invariant

For every reachable game state:

1. Every block value is an integer in `[1, 100]`.
2. At least one block exists.
3. The mat total `sum(value)` is in `[1, 100]`.
4. `validateState(state)` is checked after every mutating action.

Only **Copy** increases the mat total. **Merge**, **Split**, and **Knock one off** conserve it. **Start again** resets it to 1. Block positions do not affect the budget.

### 4.3 Action rules

All rule functions live in `src/rules.js`, are pure (return a fresh state, do not mutate the input), and are unit-tested independently of the DOM.

| Action | Trigger | Preconditions | Effect | Total change |
|---|---|---|---|---|
| **Copy** | Drop a block on the mirror zone | `total + n ≤ 100`; block exists | Existing block keeps its id and moves to `placements.original`; a new twin block with a new id is created at `placements.twin`, with `z = nextZ`. | `+n` |
| **Merge** | Drop block A on block B | A and B are distinct; both exist; `A + B ≤ 100` | Both blocks are removed and replaced by one new block of value `A + B` at the chosen position, with `z = nextZ`. | unchanged |
| **Split** | Tap block, then press **Split** in the toolbar | Block exists; `n ≥ 2` | Block is removed and replaced by two new blocks: `floor(n/2)` at `positions[0]`, then `ceil(n/2)` at `positions[1]`. | unchanged |
| **Knock one off** | Double-tap a block | Block exists; `n ≥ 2` | Block is removed and replaced by two new blocks: `n − 1` at `positions[0]`, then `1` at `positions[1]`. | unchanged |
| **Move / park** | Drag and drop on empty mat, or a non-mirror/non-target area | Block exists | Block settles at the nearest free spot and is clamped inside the world. | unchanged |
| **Bring to front** | First movement of a drag | Block exists | Block's `z` becomes the next z value (no value/position change). | unchanged |
| **Start again** | Confirm **Start again** in HUD/dialog | — | Returns to a single One; keeps best record and settings. | resets to 1 |

Rule-level failure reasons returned by the pure functions:

- Copy: `missing`, `budget` (preview returns `allowed:false` plus `total`, `nextTotal`, `value`).
- Merge: `same` (same id), `missing`, `limit` (`sum > 100`; defensive guard — unreachable under the total budget).
- Split: `missing`, `toosmall` (`value < 2`).
- Knock one off: `missing`, `toosmall` (`value < 2`).

### 4.4 Why the game cannot dead-end

A single 64-block cannot be copied because `64 + 64 = 128 > 100`. Since Split can repeatedly halve any block, any block can be reduced to Ones. From Ones, the remaining budget can be filled one copy at a time until the mat total is exactly 100, and then every block can be merged into a single 100. Knocking one off provides an additional operation, `n → (n − 1) + 1`, but Split remains the dead-end escape.

A randomised property test verifies that for every generated state (copies, merges, splits, fronting), splitting everything to Ones, copying up to total 100, and merging everything always produces a single block of value 100.

### 4.5 Copy rules in detail

- `copyPreview(state, id)` returns `{ allowed, reason, value, total, nextTotal }`.
- Copy is allowed when `total + value ≤ 100`. It is allowed when the result is exactly 100.
- A block of value 100 can never be copied because any copy would total 200; the budget refusal is shown.
- On success:
  - The original block keeps its `id` and moves to the left-hand slot in front of the mirror (world `y = MIRROR_BOUNDS.maxY + 60 + height/2`).
  - The twin gets a new id and starts on the right-hand slot in front of the mirror. It visually emerges from the mirror and arcs over to its slot.
  - Both slots are chosen with `findFreeSpot`; the twin ignores the original block (which is currently at the mirror) and treats the original's new slot as occupied.
  - The copy animation locks input until it finishes.
- On refusal:
  - The block is parked at its nearest free spot outside the mirror zone.
  - The mirror gets an amber denied tint and shake (shake skipped under Reduce Motion), and the `deny` sound effect plays.
  - Selection and toolbar are cleared; the camera refits (glides out to keep the refusal toast clear).
  - A toast explains the refusal for 4.2 seconds. Exact messages:
    - `n = 100`: “One Hundred is already the biggest block of all!”
    - `total ≥ 100` (and `n < 100`): “The mat is full — it already holds 100 blocks. Merge your blocks to make One Hundred, or start again.”
    - Otherwise: “Too many for the mat! `n + n = nextTotal`, and the mat only holds 100. Try splitting `n` into smaller pieces.”
- When a successful copy makes the new mat total reach 100 while the copied value is below 100, the completion toast says: “The mat is full — 100 blocks! Merge them all to make One Hundred.” (3.8 s).

### 4.6 Merge rules in detail

- Any two distinct blocks may merge, regardless of colour, shape or value. There is no requirement to merge equal values or adjacent values.
- Target selection uses geometric overlap, not arithmetic: `findMergeTarget(blocks, dragged)` finds the block whose bounds, expanded by `CELL × 0.28 = 20.16` world pixels, overlap the dragged block's bounds the most. Ties go to the nearest centre. The dragged block itself is ignored.
- The new block's desired position is the value-weighted centre of the two source blocks:
  `desired = (A.x × A.value + B.x × B.value) / (A.value + B.value)`.
- `findFreeSpot` places it in the nearest gap-free spot around that point, ignoring the two source blocks.
- Reflow animation: every source cell (A's cells, then B's cells, in cell order) flies to the corresponding cell position of the result; source cell fills and outlines are preserved while flying. At completion the result appears with a pop, sparkle burst and voice line.
- On reaching a merged block of 100, the 100 milestone triggers (section 4.8).

### 4.7 Split and Knock-off rules in detail

- **Split** (`splitBlock`): `n → floor(n/2)` and `ceil(n/2)`. Examples: `2 → 1+1`, `3 → 1+2`, `8 → 4+4`, `9 → 4+5`, `11 → 5+6`. Low piece comes first; on equal halves both are identical in shape and colour.
- **Knock one off** (`knockOneOff`): `n → (n − 1)` and `1`. Examples: `8 → 7+1`, `20 → 19+1`, `100 → 99+1`, `2 → 1+1`. Remainder comes first, then the One.
- Placement for both: the two results are laid out side by side around the original block's centre, separated by `CELL × 0.42 = 30.24` world pixels:
  - result A (for Split: `floor(n/2)`; for Knock-off: `n − 1`) is placed to the left, result B (`ceil(n/2)` for Split, `1` for Knock-off) to the right, both at the original y;
  - `findFreeSpot` finds the left spot ignoring the original, then the right spot ignoring the original and treating the left result's full footprint as occupied.
- Reflow animation (440 ms, or 160 ms under Reduce Motion): source cells fly into the target cells of the two new blocks, using the new blocks' target fills and outlines. At completion both results pop in with sparkles and the voice speaks the two resulting number names (A then B).
- Split and knock-off clear selection and the toolbar; neither changes the total.
- **One special case:** Split is disabled for One (button reads “One can't split”). Double-tapping One keeps/selects One, plays the gentle deny sound, and shows “One is already a single block — there's nothing to knock off.” for 2.2 s. One never changes.
- **Double-tap window:** two taps on the same block whose releases occur within `TIMING.doubleTapMs = 400 ms` count as a double-tap. Because the first tap acts immediately, a double-tap on a valid block selects it briefly and then knocks a block off. Two taps further apart than 400 ms are separate select/deselect taps. A double-tap on a selected block works too: the first tap deselects, the second triggers the knock-off.

### 4.8 100 milestone and record keeping

- A persistent `bestValue` starts at 1. It is updated whenever a copy or merge creates a block whose value is larger than the current best. Splits, knock-offs and movement do not increase it.
- When a **merge** creates a block of value 100:
  1. `bestValue` becomes 100 and is saved.
  2. `celebrateHundred` is set to true (stays true until Start again; the record line in Settings then reads “Biggest block so far: One Hundred — you made One Hundred!”).
  3. A 160-piece confetti burst (or a reduced sparkle burst under Reduce Motion), the fanfare sound effect, and the voice line “one hundred — yay!” play.
  4. The **“You made One Hundred!”** dialog opens with **Play with 100** and **Start again**.
     - If another modal dialog is already open at that moment (for example the reset confirmation), the 100 dialog is deferred until that dialog closes, unless the game was reset in the meantime.
  5. **Play with 100** closes the dialog; 100 remains on the mat and is still draggable. **Start again** resets the game.
- A 100 block gets small gold crown-sparkle accents while `celebrateHundred` is true and the block exists.
- The 100 dialog is not shown when a copy (rather than a merge) makes the total 100; that shows the full-mat toast instead.
- Knock-off and Split can break a 100 block (`100 → 99+1` or `50+50`); `celebrateHundred` and the saved record remain until Start again.

### 4.9 Start again

The HUD reset button opens a confirmation dialog: “Start again from One?” with **Keep playing** and **Start again**. Confirming (or choosing Start again from the 100 dialog):

1. Cancels any active canvas gesture, animation, hidden blocks, particles, toast, pending 100 dialog and selection.
2. Closes open dialogs.
3. Stops any active voice line.
4. Resets state to the single One at `(1080, 770)` with total 1.
5. Clears mirror highlights/flash/shake, `celebrateHundred`, idle hint progress and `lastTap`.
6. Updates the budget HUD and record text.
7. Requests an auto-fit so the camera glides back to the single One and mirror (snaps under Reduce Motion).
8. Keeps `bestValue`, settings, and `seenHelp`.

Pressing **Keep playing**, Escape, or clicking the backdrop closes the reset dialog without changing state.

### 4.10 Selection

- A single tap on a block selects it; tapping it again after the double-tap window (or on an already selected block as a separate tap) deselects it. Tapping empty background, pressing Escape, opening any dialog, or completing any action also clears selection.
- Selecting a block does not request a camera fit, so it never starts a camera move. (If a glide from a previous action is still in progress, selecting does not stop it, but the block's larger touch target keeps the second tap on the same block.) Starting to drag a block freezes any glide so the mat under the pointer stays still.
- The bottom selection bar shows one button:
  - For `n ≥ 2`: “Split `n` into `floor(n/2)` + `ceil(n/2)`” — enabled unless an animation/drag is active.
  - For `n = 1`: disabled button reading “One can't split”.
- If a block is already selected and the child starts dragging a *different* block, the toolbar switches its label to the dragged block on the first movement without moving the camera. Any drop clears the selection (parking, copying, merging, splitting, knocking off, refusing).

---

## 5. Controls and Interaction

### 5.1 Pointer model

- Input uses Pointer Events on the full-screen canvas plus ordinary DOM controls for HUD, toolbar, settings and dialogs.
- Pointer Type can be touch, pen, or mouse. Mouse primary button only (`button === 0`).
- `touch-action: none` on the canvas, plus page CSS `overflow: hidden`, fixed body positioning, `overscroll-behavior: none`, disabled user selection and touch callout, and `contextmenu` prevention.
- Active gesture is `null` or `'drag'`. There is no pan, pinch, or manual zoom gesture. Background presses are tracked in `backgroundPointers` only to recognise a background tap.
- While `fx` is active or any dialog is open, canvas `pointerdown` is ignored. The HUD/toolbar remain visually present; toolbar Split is disabled during animation.
- Active pointer IDs are captured on the canvas. On `window.blur` or tab hidden, any gesture is cancelled and a dragged block returns to its pre-drag position/z.

### 5.2 Hit testing and picking a block

- On `pointerdown`, `blockAtPoint3D(state.blocks, camera, screenPoint, 58)` hit-tests in screen space with the currently rendered camera.
- For each block it projects the eight corners of the block's upright 3D bounding box — `x ± width/2`, `Y` from `SCENE3D.feetLift` to `SCENE3D.feetLift + rows × CELL`, `Z = y ± SCENE3D.thickness/2` — and takes the screen-space bounding rectangle (`blockScreenRect`).
- That rectangle is padded symmetrically so both screen dimensions are at least **58 CSS px**, even when zoomed out far or on a small viewport.
- Candidates are ranked by the block nearest the viewer: largest world `y` (floor depth) wins because it is drawn in front; ties go to higher `z`; remaining ties go to the block whose projected centre is nearest the pointer.
- Empty mat or background hits nothing.

### 5.3 Dragging a block

1. Pointer down on a hit block starts a pending drag. The pointer ray is intersected with the mat (`screenToGround(camera, point)` → floor world `{ x, y }`), and the grab offset `grabDx = hit.x − ground.x`, `grabDy = hit.y − ground.y` is recorded. The block's live position, z, and the current selection are recorded; the block is drawn lifted (`SCENE3D.dragLift = 0.34 × CELL`) with scale 1.055 and a surprised face immediately. Any camera glide in progress pauses while the block is held.
2. Movement below **7 CSS px** from the start point is ignored (a tap).
3. Once movement reaches 7 CSS px:
   - `drag.moved = true`, last-tap history is cleared, the block is brought to front (`z = nextZ`), and if a different block was selected the toolbar switches to the dragged block.
   - The block's floor anchor follows the pointer's mat intersection plus the preserved grab offset (`ground + (grabDx, grabDy)`), so the block does not jump when picked up by its raised face and stays under the finger even if a pending glide resumes.
   - Its centre is clamped to the world with `WORLD.margin = 26`: the whole 2D footprint stays inside `[26, width−26] × [26, height−26]`.
4. Every move recomputes the current drop target (section 5.5) from the block's floor-space `(x, y)`.
5. On release (or pointer cancel):
   - `pointercancel` restores the block's origin position/z and previous selection; no action is performed.
   - On `pointerup`, the position/targets are recomputed from the release point.
   - Mirror drop → copy attempt (success or refusal).
   - Else merge target → merge.
   - Else → park at the nearest free spot; selection clears; camera requests an auto-fit and glides to frame the result.
6. Extra fingers during a block drag are ignored. If a drag is cancelled by blur/visibility/resize/dialog opening, the block returns to its origin.

### 5.4 Tapping and double-tapping

- A press that releases with < 7 CSS px movement is a tap; the block never enters the dragged state (it is drawn lifted while held but returns on release).
- Tap handling (`handleBlockTap`):
  1. If the previous tap was on the same block and ended within 400 ms: this is a double-tap. Clear last-tap state.
     - If block value ≥ 2 → `performKnockOff`.
     - If block value = 1 → keep/select One, play `deny`, show toast “One is already a single block — there's nothing to knock off.”
  2. Otherwise record `{ blockId, time }` and toggle selection: if the block was selected when this press started, deselect it; otherwise select it.
- Last-tap history is cleared by: any background pointer down, drag movement, cancel, opening dialogs, reset, and starting copy/merge/split/knock actions.
- Timing is measured between pointer releases using `performance.now()`.

### 5.5 Drop target priority

Drop targeting is computed live during a drag and again at release (`updateDraggedBlock`):

1. Compute `mergeTarget = findMergeTarget(state.blocks, dragged)` (overlap of dragged footprint with candidate footprints inflated by `0.28 × CELL = 20.16` world px; largest overlap wins; tie → nearest centre; ignores the dragged block).
2. Compute:
   - `isCenterOnMirror(block)` — block centre lies inside `MIRROR_ZONE`;
   - `isOverMirror(block)` — any part of the block footprint intersects `MIRROR_ZONE`.
3. The **mirror is the target** if `isCenterOnMirror(block)` is true, **or** if `isOverMirror(block)` is true and there is no merge target.
4. Otherwise, if `mergeTarget` exists, that block is the target.
5. Otherwise the drop is a park.

This means a tall block whose centre is on another block below the mirror merges even if its top corner/tip brushes the mirror zone; while a block dropped onto the mirror without a block target copies if any part touches the mirror zone.

Visual target feedback while dragging:

- Mirror target → mirror glows gold with a halo ring, orbiting sparkles, a yellow glass tint and a plus sign; if the copy budget is insufficient, the mirror glows amber instead.
- Merge target → target block gets a teal pulsing frame plane in front of it and scales up by 3.5%.
- Selected block → amber pulsing frame plane and a small sparkle.
- No target → no frame.

### 5.6 Background navigation

The 3D camera has no manual controls: no pan, pinch, zoom, or orbit. The view is fully managed by the auto-framing camera (section 6).

- **One finger on empty background** only tracks a tap. Releasing after less than 7 CSS px clears the selection; moving further does nothing (no pan). A second background finger is ignored.
- **Two-finger pinch** and **mouse wheel** do nothing; the wheel listener only calls `preventDefault()` so the page never scrolls or browser-zooms over the canvas.
- Selection changes and hints never trigger a camera fit.

### 5.7 HUD and toolbar controls

| Control | Location | Behaviour |
|---|---|---|
| **Update** | HUD top right, teal circular-arrows icon (`#btnUpdate`), in the install button's slot | Shown in the installed (standalone) PWA and whenever an update is ready. Tap when idle: check for updates now, and if one is found refresh the cache and reload immediately; tap when highlighted: apply the update. See section 11.3. |
| **Install app** | HUD top right, download-tray icon (`#btnInstall`) | Shown when the browser fires `beforeinstallprompt` (or on iOS with Share-sheet guidance). Hidden in the installed app and after installing. |
| **Settings** | HUD top right, sliders icon | Opens the Settings dialog (voices, sound effects, numberlings, reduce motion, record, How to play). |
| **Start again** | HUD top right, orange reset icon | Opens confirmation dialog. |
| **Split / selection bar** | Bottom-centre pill, visible only when a block is selected | Describes and triggers halving; disabled for One or while locked. |
| **Play with 100** | 100 dialog | Closes the celebration dialog, leaving 100 in play. |
| **Start again (100 dialog)** | 100 dialog | Closes dialog and resets immediately. |
| **Keep playing / Start again** | Reset dialog | Cancel or confirm reset. |
| **Let's play / Got it** | How-to-play dialog | Closes help; first-run discovery is recorded. |
| **How to play** | Settings dialog | Closes Settings and reopens the help dialog with “Got it”. |
| **Settings switches** | Settings dialog | Character voices, Sound effects, Numberlings, Reduce motion. |
| **Done** | Settings dialog | Closes Settings. |

All enabled HTML buttons play a short `tap` sound effect on click. Dialogs can be dismissed by their buttons, Escape, or clicking their backdrop.

### 5.8 Keyboard and lifecycle

- **Escape** when no dialog is open: cancels an active drag or clears selection. Dialogs handle Escape natively.
- **Any keydown or pointerdown** unlocks/resumes the shared `AudioContext` on first use.
- **Screen Wake Lock:** `navigator.wakeLock.request('screen')` is attempted on load, on first canvas pointerdown, and when returning to a visible tab. Unsupported or denied requests are ignored.
- **Tab hidden:** active canvas gestures are cancelled; when visible again, the frame timestamp is reset to avoid a large `dt`, and the update manager runs a silent update check if at least 60 s have passed since the last check.
- **Window resize / orientationchange / visualViewport resize:** active gestures are cancelled, the renderer resizes its backing store to `cssSize × min(2, DPR)` on the next frame, and the camera snaps to a fresh auto-fit for the new viewport and HUD padding.
- **Frame loop:** `requestAnimationFrame`; `dt` is capped at 50 ms. Rendering continues behind open dialogs.

### 5.9 Feedback events summary

| Event | Visual | Sound | Voice | Other |
|---|---|---|---|---|
| Select block | Amber pulsing frame plane + sparkle; toolbar slides up | `select` | — | Does not request a camera fit |
| Deselect block | Frame/toolbar disappear | `deselect` | — | — |
| Block tap (first of a double-tap) | Same as select/deselect | `select`/`deselect` | — | Arms a 400 ms double-tap window |
| Copy accepted | Block hops left, twin emerges from mirror (delayed 140 ms) and hops right; sparkles, pop scales | `copy` then `pop` | Number name of copied value at finish | Budget HUD updates immediately; camera glides to frame both |
| Copy refused | Amber mirror halo/tint, shake (unless Reduce Motion), block parks outside zone, toast | `deny` | — | Toast 4.2 s; camera backs out for the toast |
| Merge | Source cubes fly in 3D arcs to the result; result pops; sparkle burst | `merge` then `pop` | Result number name; at 100, celebration line | Best value may update; camera refits |
| Split | Target-coloured cubes fly into two blocks; both pop; sparkles | `split` then `pop` | Two resulting number names, low then high | Camera refits |
| Knock one off | Target-coloured cubes fly into `n−1` and `1`; both pop; sparkles | `split` then `pop` | Two resulting number names, remainder then One | Camera refits |
| Double-tap One | One selected; toast | `deny` | — | No state change |
| 100 made | Confetti fountain, crown sparkles, 100 dialog | `fanfare` | “one hundred — yay!” | Best 100, celebration flag; camera frames the 100 |
| Reset | New One, camera glides back to the starting frame | — | Active voice stopped | Record/settings persist |
| Idle with single One | Dotted purple 3D arc of spheres from above One to the mirror, gold star and arrowhead | — | — | Appears after 3.2 s idle |
| Update checking | Teal update button spins while checking; "up to date" or offline toast when tapped | `tap` on click | — | Reduce Motion stops the spin |
| Update available | Update button turns highlighted teal, pulses, label “Update available — tap to update” | — | — | Appears in tabs and installed PWA |
| Applying update | Button busy, toast “Updating Magic Mirror…”, cache refreshed, page reloads into the new version | — | Active voice stopped by reload | Mat returns to One after reload |
| Button clicks | Press animation | `tap` | — | — |

---

## 6. Camera and Playfield

### 6.1 World geometry

World coordinates stay in the 2D game's mat pixels; the 3D scene maps world `(x, y)` to the horizontal floor at `(X = x, Z = y)` with `Y` pointing up, and the mat surface at `Y = 0`. A block at `(x, y)` stands upright on the mat at that floor point, its cells stacked in the layout's shape with thicker depth toward the viewer.

| Constant | Value | Notes |
|---|---|---|
| `CELL` | 72 world px | Unit block pitch; characters are sized in whole cells. |
| `WORLD` | 40 × 24 cells = 2880 × 1728 world px | Logical floor region blocks may occupy. |
| `WORLD.margin` | 26 world px | Blocks must stay this far inside the world bounds. |
| `MIRROR.x, y` | 1080, 300 | Standing mirror floor anchor (back-centre of the mat). |
| `MIRROR.width, height` | 348 × 392 | 2D mirror bounds used for copy positions and the drop zone. 3D mirror: `MIRROR_3D = { standHeight: 78, frameWidth: 332, frameHeight: 334, frameDepth: 30 }`. |
| `MIRROR.triggerPad` | 46 world px | Drop-zone padding on every side. |
| `MIRROR_ZONE` | x 860–1300, y 58–542 | Generous mirror target rectangle (world/floor coordinates). |
| `START_POSITION` | (1080, 770) | One's initial floor position (in front of the mirror). |
| `PLACEMENT_GAP` | `CELL × 0.54 = 38.88` | Default gap between resting blocks; sized to fit a numberling + bob. |
| `SCENE3D.feetLift` | `CELL × 0.12 = 8.64` | Gap between the mat and the bottom row of cells. |
| `SCENE3D.thickness` | `CELL × 0.52 = 37.44` | Depth of the standing cube body toward the viewer. |
| `SCENE3D.cellSize` | `CELL × 0.93 = 66.96` | Cube face size; the rest of the cell pitch is the gap. |
| `SCENE3D.dragLift` | `CELL × 0.34 = 24.48` | Height a held block floats above the mat while dragging. |
| Numberling | font `CELL × 0.48 = 34.56`, headroom `CELL × 0.55 = 39.6`, bob ±2.8, lift `0.6 × font` | See section 8.5. |

The mat is a rounded slab (`WORLD − 28` wide/deep, corner radius 54, 24 thick plus bevel) with its top surface at `Y = 0`, a cream-white canvas texture with an inner border and dot grid at cell centres, and a soft shadow on a ground plane below. Blocks cannot leave the floor region. World `y` is depth: larger `y` is nearer the viewer (the front of the mat).

### 6.2 Camera model

The camera is a fixed-orientation perspective camera built by `makeCamera3D` / `fitCamera3D` / `fitCameraToBlocks` in `src/camera3d.js`. Orientation constants live in `VIEW_3D`:

| Property | Value | Meaning |
|---|---|---|
| `fovDeg` | 32 | Vertical field of view. |
| `pitchDeg` | 30 | Angle above the mat's horizontal plane (90° would look straight down, 0° would be level with the mat). The low tilt shows characters' fronts and faces mostly square-on with only a sliver of cube tops visible. |
| Yaw | 0 (implicit) | The camera never turns; it sits on the viewer side (+Z) of the mat, directly in line with its target in X. |
| `near`, `far` | 60, 40000 | Clip planes. |
| `maxHeight` | `10 × CELL + 1.7 × CELL = 842` | Top of the whole-mat reference volume (One Hundred plus headroom). |
| `floorDrop` | 60 | Space below the mat in the whole-mat reference volume. |

A camera state is a plain object: `{ position, target, distance, fovDeg, pitchDeg, near, far, width, height, aspect, tanHalfV, basis: { forward, right, up } }`. The camera sits at `target + distance × (0, sin pitch, cos pitch)`; forward is `(0, −sin pitch, −cos pitch)`, right is `(1, 0, 0)`, up is `(0, cos pitch, −sin pitch)`. Only `target` and `distance` ever change during play.

Key pure functions:

- `projectPoint(cam, point)` → `{ x, y, depth }` in CSS pixels of the camera's stored viewport.
- `rayFromScreen(cam, screen)` → `{ origin, direction }` through a screen pixel.
- `screenToGround(cam, screen)` → `{ x, y }` world floor coordinates where that ray meets `Y = 0` (null if it does not).
- `contentVolume3D(blocks, { margin })` → axis-aligned 3D box around the standing mirror and all blocks (section 6.3).
- `fitCamera3D(volume, viewport, padding, view)` → camera state that frames a volume.
- `fitCameraToBlocks(blocks, viewport, padding)` → `fitCamera3D(contentVolume3D(blocks), …)`.
- `makeCamera3D(viewport, padding, world, view)` → fit of the whole-mat reference volume (`worldVolume3D`), kept for tests and comparison.
- `lerpCamera3D(from, to, t)` → camera state with interpolated target and distance at the same orientation.

`camera` is the state being rendered and used for picking; `cameraGoal` is the framing it glides toward.

### 6.3 Automatic fit

`requestFit({ snap })` sets `cameraGoal = fitCameraToBlocks(state.blocks, viewport, viewportPadding())` and snaps `camera` immediately when `snap`, under Reduce Motion, or before the first camera exists.

**Content volume** (`contentVolume3D`, `CONTENT_3D`):

1. Start with the mirror: `x ∈ MIRROR.x ± frameWidth/2`, `z ∈ MIRROR.y ± mirrorHalfDepth (36)`, `maxY = mirrorTop = standHeight + frameHeight + 48 = 460`.
2. For every block in `state.blocks`: `x ± layout.width/2`, `z ∈ y ± thickness/2`, and `maxY` at least `feetLift + layout.height + numberlingRise`, where `numberlingRise = fontSize × (lift + 0.5) + bob = 40.8`.
3. Expand `minX/maxX/minZ/maxZ/maxY` by `CONTENT_3D.margin = CELL × 0.6 = 43.2`; set `minY = −margin`.

**Padding** (`viewportPadding()`):

- top = `max(72, round(hud.bottom) + 14)`;
- if a toast is visible: top = `max(top, round(toast.bottom) + 14)`;
- bottom = 20;
- sides = 24 (14 when viewport width < 640).

**Fit** (`fitCamera3D`): target = centre of the volume; binary search (52 iterations) for the smallest distance such that all eight corners of the volume project inside the padded viewport (`projectPoint` within left/right/top/bottom, `depth > near`). The returned distance includes a 0.2% safety margin. Because the mirror is always in the volume, a single One frames closely (about 1560 distance on a 1280×800 tablet, One ≈ 78 px tall) and the view backs away as blocks spread out (a 12-block gallery ≈ 2580; One Hundred ≈ 2190 with the block ≈ 438 px tall). The whole mat is never framed as empty space.

**Triggers:**

- initial load, window/orientation/viewport resize, and debug `setValues`: snap;
- start of copy, merge, split, knock-off, park, copy refusal, and reset: glide;
- showing or hiding a toast (when not dragging): glide, so the message does not cover the blocks;
- Reduce Motion: snap.

Fitting is **not** triggered by selection or hint visibility. There is no manual camera control and no Fit button.

**Glide:** each frame, unless a block is being held (`drag && gesture === 'drag'`), `camera = lerpCamera3D(camera, cameraGoal, 1 − exp(−dt × 6.5))`; Reduce Motion snaps directly. When `distance` is within 0.5, and every `target` component within 0.4, of the goal, `camera` snaps to `cameraGoal`. Picking and dragging always use the currently rendered `camera`, so input matches what is on screen.

### 6.4 View stability and occlusion

- While a block is held, the camera glide pauses; no edge auto-pan exists, so the mat under the pointer does not slide. A block may be dragged towards the edge of the frame; on drop the camera glides to bring the parked or merged result back into view.
- At the 30° tilt, blocks standing directly in front of other blocks can overlap them slightly on screen (natural 3D depth). Placement still guarantees non-overlapping floor footprints with `PLACEMENT_GAP`, and the auto-fit guarantees every block's projected bounds stay inside the padded viewport.
- A narrow portrait phone fits the same volume width-limited; blocks are smaller than on the landscape tablet target but remain fully visible and touchable through the 58 CSS px minimum hit target.

---

## 7. Character System and Layouts

### 7.1 Data model

`layoutFor(n)` returns a cached, frozen layout:

```js
{
  value: n,
  cols, rows,              // bounding grid size in cells, 1..10
  width, height,           // cols * CELL, rows * CELL (world px)
  cells: [{ x, y, fill, outline? }], // sorted top-to-bottom, left-to-right
  color,                   // accent colour (limbs, sparkle bursts, record)
  source                   // 'base' (1-20), 'override', or 'generated'
}
```

- Cells may have half-integer `x` when a partial final row is centred (generated layouts).
- `fill` is always a 6-digit lowercase hex colour. `outline` is optional; if omitted the renderer derives `shade(fill, −0.34)`.
- All layouts satisfy `rows ≥ cols` (portrait or square), `rows ≤ 10`, `cols ≤ 10`, and cell count equals `n`.

### 7.2 Colour palette

**Unit characters (fully saturated):**

| Number | Colour | Fill |
|---|---|---|
| 1 | Red | `#ed1310` |
| 2 | Orange | `#f8931f` |
| 3 | Yellow | `#f0dd18` |
| 4 | Green | `#42d117` |
| 5 | Blue / cyan-blue | `#2fd2f2` |
| 6 | Purple / indigo | `#5b2bc0` |
| 8 | Pink | `#f22ac1` |
| 9 | Grey | `#9fa1a3` |

**Seven rainbow (ordered red → violet; bottom → top in the 1×7 column):**

| Step | Colour | Fill |
|---|---|---|
| 0 | Red | `#ed1310` |
| 1 | Orange | `#fe8d06` |
| 2 | Yellow | `#efeb18` |
| 3 | Green | `#42da01` |
| 4 | Cyan | `#4fd7f7` |
| 5 | Indigo | `#6d1ce9` |
| 6 | Violet | `#b26ad5` |

**Ten cell (used for 10–19):** fill `#ffffff`, outline `#e52432`.

**Tens families (20–90) — pale/desaturated with explicit outlines:**

| Family | Appearance | Fill | Outline |
|---|---|---|---|
| 20s | Apricot with orange border | `#fddea4` | `#e9a53a` |
| 30s | Pale yellow | `#fbeea0` | `#d6b12c` |
| 40s | Pale green | `#bfe9b2` | `#67a85d` |
| 50s | Pale blue | `#b3e4f0` | `#5a9fbb` |
| 60s | Pale purple | `#d0c4ee` | `#7f6fba` |
| 70s | Pale rainbow, cycling red → violet every 7 cells | `#f4b5bd`, `#f8d2a8`, `#f5eda6`, `#bfe6ae`, `#b6e5ed`, `#bdb4e8`, `#d9b9e7` | `#c46d7a`, `#c98d4d`, `#c2b24a`, `#6fa263`, `#5f9eae`, `#7d70b7`, `#9a76b5` |
| 80s | Pale pink | `#f6c1e4` | `#c572a6` |
| 90s | Pale grey | `#d9dbd8` | `#98a09a` |

**Nineteen's three grey shades:** dark `#a4a199`, medium `#bcc0b6`, light `#f2efe5` (three cells each, top to bottom in the right column).

**One Hundred checkerboard:**

| Cell parity `(x + y) % 2` | Fill | Outline |
|---|---|---|
| Even | Pink `#f22ac1` | `#a81787` |
| Odd | Red `#e52432` | `#98131d` |

**Accent colours** (`layout.color`, used for limbs/hands, sparkle bursts and particles):

- 1–6, 8, 9: the unit fill.
- 7: indigo `#6d1ce9`.
- 10–19: ten outline red `#e52432`.
- 20–69, 80s, 90s: the tens-family outline.
- 70–79: pale indigo outline `#7d70b7`.
- 100: pink fill `#f22ac1`.

### 7.3 Show layouts 1–20

Rows are listed top → bottom. `w` = Ten cell (white fill, red outline), `r/o/y/g/b/p` = unit colours 1–6, `k` = pink 8, `d/m/l` = nineteen's dark/medium/light greys, `t` = Twenty's apricot cell, and lowercase `v i c g y o r` = rainbow violet, indigo, cyan, green, yellow, orange, red.

| # | Size (cols×rows) | Cell layout | Notes | Face anchor override |
|---|---|---|---|---|
| 1 | 1×1 | red | Single large circular eye (special face). | — |
| 2 | 1×2 | two orange cells stacked | Portrait column. | — (top cell) |
| 3 | 1×3 | three yellow cells | Portrait column. | — (top cell) |
| 4 | 2×2 | green square | — | — |
| 5 | 1×5 | five blue cells | Portrait column. | — (top cell) |
| 6 | 2×3 | two columns of three purple cells | `XX / XX / XX`. | row 1, width 2 |
| 7 | 1×7 | `v i c g y o r` top → bottom | Rainbow column, red bottom. | — (top cell) |
| 8 | 2×4 | four rows of two pink cells | `XX ×4`. | row 1, width 2 |
| 9 | 3×3 | three rows of three grey cells | `XXX ×3`. | row 1, cols 0–1 |
| 10 | 2×5 | five rows of `ww` | White cells with red outlines. | — (row 0) |
| 11 | 2×6 | `.r / ww / ww / ww / ww / ww` | Red One sits on top of the right column of Ten. | (0, 4), width 2 |
| 12 | 3×4 | `www / wow / wow / www` | Two orange cells in the middle column. | (1, 2), width 2 |
| 13 | 3×6 | `.yy / wwy / ww. / ww. / ww. / ww.` | Three yellow cells at the top-right. | (0, 4), width 2 |
| 14 | 2×7 | `gg / gg / ww / ww / ww / ww / ww` | Green Four stacked on Ten. | (0, 5), width 2 |
| 15 | 5×5 | `....b / ...wb / ..wwb / .wwwb / wwwwb` | White staircase with Five's blue column as the tall right side. | (1, 3), width 2 |
| 16 | 4×4 | `wwww / wwww / wppw / pppp` | Ten wraps around six purple blocks. | (1, 2), width 2 |
| 17 | 4×7 | `...v / ygci / oww. / rww. / .ww. / .ww. / .ww.` | Rainbow Seven step around Ten's 2×5 block. | (1, 5), width 2 |
| 18 | 3×6 | `wwk / wwk / wwk / wwk / wwk / kkk` | Pink column plus pink bottom row attached to Ten. | (0, 4), width 2 |
| 19 | 2×10 | `w. / wd / wd / wd / wm / wm / wm / wl / wl / wl` | White Ten column left; three shades of grey (3 each) right; top-right empty. | (0, 8), width 2 |
| 20 | 2×10 | ten rows of `tt` | Apricot cells, orange outline. | (0, 8), width 2 |

Rows may be shorter than the widest row; `.` is an empty cell. Outer empty rows/columns are trimmed automatically.

**Face anchor overrides** (top-left cell of a two-cell-wide face region; eyes sit in that row, the mouth extends into the row below):

```text
6: (0,1)   8: (0,1)   9: (0,1)   11: (0,4)  12: (1,2)  13: (0,4)
14: (0,5)  15: (1,3)  16: (1,2)  17: (1,5)  18: (0,4)  19: (0,8)  20: (0,8)
```

All other characters use the geometric face anchor: for one-column layouts the top cell (width 1); otherwise the topmost row containing an adjacent pair, choosing the pair whose start is closest to horizontally centred on the shape. If no adjacent pair exists in any row, the topmost cell is used with width 1. If a custom override breaks a pinned 1–20 anchor (missing required cells), the geometric fallback is used automatically.

### 7.4 Generated layouts 21–100

For `n = 21..99` (and 100, which is fixed as 10×10):

1. Candidate column counts `cols` run from `max(2, ceil(n / 10))` to `10`.
2. For each, `rows = ceil(n / cols)`. Candidates with `rows > 10` or `rows < cols` are rejected — generated layouts are always portrait or square.
3. Score = `holes + 0.35 × (rows / cols)` where `holes = cols × rows − n`. Lowest score wins (few holes, not excessively tall). Ties are resolved in favour of the smaller `cols` (first encountered).
4. Cells are filled full rows top-to-bottom; if the final row is partial, it is horizontally centred (so its x coordinates may end in `.5`).
5. Colours come from `defaultCellStyles(n)`, assigned to cells in reading order:
   - `T = floor(n/10) × 10` cells use the tens family for `T` (pale orange, yellow, green, blue, purple, rainbow, pink, or grey). For 70s, each successive cell cycles through the seven pale rainbow styles red → violet.
   - The remaining `U = n mod 10` cells use the bright unit colours: 1–6 and 8–9 are uniform; unit 7 uses seven bright rainbow cells in reading order red, orange, yellow, green, cyan, indigo, violet.
   - Under the row-major fill this puts the extra unit cells at the bottom/bottom-right as a contiguous attached group.
6. `n = 100` is a 10×10 checkerboard with pink at top-left (`(0,0)`) and alternating pink/red.
7. `layout.color` (accent) follows section 7.2.

Example grids (cols × rows): 21 = 3×7, 22 = 4×6, 24 = 4×6, 27 = 3×9, 30 = 5×6, 32 = 4×8, 36 = 6×6, 40 = 5×8, 42 = 6×7, 48 = 6×8, 50 = 5×10, 60 = 6×10, 64 = 8×8, 70 = 7×10, 72 = 8×9, 80 = 8×10, 90 = 9×10, 100 = 10×10.

### 7.5 Layout overrides

`src/layout-overrides.js` exports `LAYOUT_OVERRIDES`, an object keyed by number 1–100. Overrides beat both the built-in 1–20 layouts and the generated 21–100 layouts.

Supported fields:

| Field | Required | Meaning |
|---|---|---|
| `rows` | yes | Array of strings, top row first. `.`, `-`, `_`, space = empty. `X`/`#` = default-coloured cell. Any other character is looked up in `palette`; using a token not defined there is an error. |
| `color` | no | 6-digit hex. If present, every `X/#` cell becomes this uniform fill (and accent unless `accent` is also given). |
| `palette` | no | Object mapping single-character tokens to either a 6-digit hex fill or `{ fill, outline }` (each hex). Palette entries take priority over `X/#` handling for that character. |
| `accent` | no | 6-digit hex accent colour for limbs and sparkles. |

Rules:

- Trailing whitespace on each row is trimmed; shorter rows are padded with empty cells on the right. Outer empty rows/columns are trimmed.
- Exactly `n` filled cells are required. If `color` is absent, `X/#` cells consume `defaultCellStyles(n)` in reading order.
- `X/#` without `color` therefore inherit the show colours for that number (ten white/red cells, unit colours, pale tens colours, 100 checkerboard).
- All validation errors are thrown by `parseLayout` (descriptive messages including the number, row, token, or palette field) and surface through `npm test` / `validateOverrides()`.
- At runtime, an invalid override logs one `console.warn` per number and falls back: to the built-in base layout for 1–20, or to the generated layout for 21–100.
- Face anchors for overrides are computed geometrically (pinned 1–20 anchors are used only when their cells exist).
- `layoutFor(n)` caches parsed layouts; `clearLayoutCache()` is exported for tests.

Commented examples ship in `src/layout-overrides.js`: a uniform-colour 11, a default-coloured 37 barrel, a two-colour 14 palette example, and a 25 uniform example.

---

## 8. Rendering and Visual Design

### 8.1 WebGL setup

- `<canvas id="stage">` fills the viewport; `createRenderer3D(canvas)` (`src/render3d.js`) creates a `THREE.WebGLRenderer` with antialiasing, `PCFShadowMap` shadows (2048×2048 map), `SRGBColorSpace` output and `NeutralToneMapping` at exposure 1.04.
- Every frame the renderer syncs its `PerspectiveCamera` from the frame's camera state (fov, aspect, near, far, position, lookAt target) and resizes itself when viewport size or DPR changes (`setPixelRatio(min(2, DPR))`, `setSize(width, height, false)` — CSS size stays 100%).
- `scene.background` is a vertical gradient texture (cream `#fbf4e4` → pale blue `#eaf4fb` → lavender `#e4e8fb`).
- Lighting: `HemisphereLight(0xffffff, 0xb9c3e8, 1.6)` plus a shadow-casting `DirectionalLight(0xfff4e0, 2.3)` positioned at `(WORLD.width/2 − 900, 3000, WORLD.height/2 + 1700)` aiming at the mat centre; orthographic shadow camera ±`ceil(hypot(WORLD.width, WORLD.height) × 0.7)` (currently ±2351), near 100, far 9000, bias −0.0005, normalBias 16.
- Shared geometry: one unit `RoundedBoxGeometry(1, 1, 1, 3, 0.17)` for cubes and the stand, a sphere for feet/hands, a capsule for arms, and flat `ShapeGeometry`/`ExtrudeGeometry` shapes for the mirror. Materials are cached per colour (`MeshStandardMaterial`, roughness 0.58) so blocks share them.

### 8.2 Scene composition

WebGL depth sorting replaces a manual paint order; positions map world `(x, y)` to `(X = x, Z = y)` with `Y` up:

1. **Mat and ground.** Extruded rounded-rectangle slab (`WORLD − 28`, radius 54, depth 24, bevel 5) with its top cap at `Y = 0`, textured by a half-scale canvas (warm white fill, inner border, dot grid at cell centres, mapped by raw cap UVs) on the top and warm beige sides. It casts and receives shadows. A large `ShadowMaterial` plane at `Y = −46` receives the mat's soft shadow.
2. **Mirror** group at `(MIRROR.x, 0, MIRROR.y)` (section 8.3).
3. **Blocks** (`createBlockView`, one group per block id; moved to `(block.x, isDragged ? dragLift : 0, block.y)` and scaled each frame; hidden when in `hiddenIds` unless animated by copy fx):
   - **Limbs** use the accent colour: two flattened sphere feet (`#3f3a52`) at the front of the bottom row; per side a tilted capsule arm (dark accent `shade(base, −0.36)`) from the shoulder to a round hand sphere (`shade(base, 0.08)`), reach and sizes growing with block width (`growth = clamp(halfW / CELL − 1, 0, 4)`). Arms, hands and feet cast shadows.
   - **Body cells**: one rounded cube per cell at `X = (cell.x − cols/2 + 0.5) × CELL`, `Y = feetLift + (rows − 1 − cell.y + 0.5) × CELL`, `Z = 0`, scaled `cellSize × cellSize × thickness`. Cells with an `outline` colour get an outer cube in the outline colour plus a fill cube inset by 5.5% of the cell on each side and 4 units deeper on both faces, so the outline reads as a border on the front and edges. Cells cast and receive shadows.
   - **Face plane**: transparent plane (`layout.width × layout.height` world px, at `Y = feetLift + height/2`, `Z = thickness/2 + 5`, just in front of the deepest fill cube) using a per-block `CanvasTexture` drawn at 1 px per world px by `drawFaceLayer` from the 2D artwork (section 8.5). Material is unlit (`MeshBasicMaterial`, `toneMapped: false`, `depthWrite: false`). The texture is redrawn only when the expression or blink changes (key = happy flag, surprised flag, eye openness to 3 decimals).
   - **Numberling sprite**: 128×80 world-unit sprite (`SpriteMaterial`, unlit) using a cached per-value texture drawn at 2× with the same bold 34.56 px font and white halo; local position `(0, topY + fontSize × 0.6 + 4 + bob, 0)`. Hidden when Numberlings is off.
   - **Selection / merge-target frame**: a plane at the face depth + 1.2 showing a cached rounded-rectangle ring texture per `value:colour` (amber `#f59e0b` selected, teal `#0d9488` merge target), scaled with a ±2.5% pulse at 7 rad/s.
   - **One Hundred celebration**: two cached gold star sprites near the top corners bobbing in opposite phases while `celebrateHundred` is true.
   - Pop scale (7% sine hump over 0.36 s after `popStart`, skipped under Reduce Motion), merge-target scale 1.035 and drag scale 1.055 are applied to the whole group.
4. **Copy fx**: the two real block groups (hidden from the normal pass) are positioned along their flight paths with a hop of `sin(π × eased) × 0.95 × CELL` in `Y` (0 under Reduce Motion), delayed twin (0.14), start scale 0.3, ease-out scaling and alpha fade-in.
5. **Reflow fx**: a pool of cube groups (outer + inner fill for outlined cells) flies from `from` to `to` using `{ x, y (floor depth), h (cell-centre height above the mat) }`, eased with ease-in-out cubic, lifted by `sin(π × eased) × 0.42 × CELL` (0 under Reduce Motion), scaled `cellSize × (0.88 + 0.12 × eased)`.
6. **Particles** as sprites (section 8.7).
7. **Idle hint** (section 8.8).

The dragged block is rendered in the same pass as other blocks, elevated by `dragLift` (and scaled 1.055) so it sits visually above the mat.

### 8.3 Mirror

Built in `buildMirror()` in `render3d.js` around the floor anchor `(MIRROR.x, 0, MIRROR.y)`:

- **Stand:** gold rounded boxes for the base (230×30×68) and neck (84×42×52) sitting slightly in front of dark-brown trim boxes (244×40×62 and 100×54×46) so the outline reads as a rim; `standHeight = 78` places the frame on the neck. Gold `#fbbf24` with roughness 0.38; dark trim `#92400e`.
- **Frame:** extruded arch (rounded rectangle 332×334, radii `[166, 166, 46, 46]`, depth 30, bevel 3) in purple `#6d28d9` (roughness 0.42), spanning local `Y = 78…412`.
- **Glass:** 280×286 arch shape (radii `[140, 140, 26, 26]`, local `Y = 102…388`) on the frame front, textured with a 2× canvas: pale cyan → lavender gradient, three diagonal sheen bands, lower white glow, central white/gold four-point star cluster at the glass centre, and five small twinkles.
- **Golden lip:** flat ring shape (glass expanded 5.5 px) in warm gold on the frame front.
- **Overlays:** tint shape (glass inset 3 px) whose colour/opacity follow the mirror state; white flash shape above it; plus-sign sprite at the glass centre; halo ring shape around the frame (outer 360×362, inner 340×342); extruded star finial (gold star over a dark outline star) above the frame top; two cream shoulder sparkle sprites; eight small gold circle dots down the frame sides at local `Y = 78 + {233, 191, 149, 107}`; five orbiting sparkle sprites.
- **States** (same as `mirrorState`):
  - `highlight === 'copy'`: gold halo (`0.58 + 0.22 sin 6t`), yellow glass tint (`0.19 + 0.05 sin 6t`), plus sprite pulsing at `1 ± 0.07 sin 6t`, orbiting sparkles; `highlight === 'blocked'`: amber halo (`0.55 + 0.2 sin 8t`) and amber tint (`0.2 + 0.08 sin 8t`).
  - `flash` (after a successful copy): white overlay at `0.9 × flash`, plus halo/sparkle strength; decays at 2.8/s.
  - `denied` (after a refused copy): amber halo/tint; decays at 2/s.
  - `shake`: group X offset up to ±16 world px over 0.4 s; suppressed under Reduce Motion.
  - Star finial pulses (`1 ± 0.05 sin(3.2t + 0.8)`; static under Reduce Motion).
  - Orbiting sparkles: `angle = 1.25t + i × 1.256` (fixed spacing under Reduce Motion), ellipse radii `MIRROR.width/2 + 30` by `MIRROR.height/2 − 24` around the glass centre, alternating `#fef08a`/`#ffffff`, size 30/42 world px, opacity `strength × twinkle`.

### 8.4 Cells and limbs

- **3D cells** are described in section 8.2. The 2D `drawCell` routine in `render.js` (chunky extruded rounded squares with glossy highlight and bottom shade) is no longer used by the game; `render.js` remains as the 2D renderer and as the source of face artwork.
- **Limbs and feet** are 3D capsules, spheres, and flattened ellipsoids as described in section 8.2.

### 8.5 Characters: faces and numberlings

- **Faces** are drawn by the original 2D routines in `src/render.js` onto the per-block face texture. `drawFaceLayer(ctx, layout, { seed, happy, surprised }, time)` centres the canvas origin and dispatches to the generic, One, or One Hundred face; `faceOpenness(time, seed, happy, surprised)` exposes the current blink factor for redraw detection; `hashText` seeds the blink phase from the block id.
  - **Generic face** (all values except 1 and 100):
    - Face region from `faceAnchor`; widths 1 or 2 cells. `faceGrow = clamp(cols / 4.5, 1, 1.35)` for values ≥ 11 (larger faces on wide blocks).
    - Two white eyes with dark outline, dark pupils and highlights; eye separation/radius scale with region width and `faceGrow`.
    - Blink: 4.3 s cycle with a 180 ms squash; skipped while happy/surprised. Surprised eyes are 14% taller.
    - Ink colour is chosen from the average perceived lightness of the actual cells under the face: lightness > 0.58 → dark `#1f2937`, else white. This keeps faces readable on white, pale, grey and rainbow cells.
    - Mouth: default smile curve (line width 5.6 × weight); happy open mouth (dark maroon fill, pink tongue, stroke) during the first 600 ms after a block pops (`popStart`); surprised small open oval while dragging. Rosy translucent cheeks appear only when face-cell lightness > 0.35.
    - Expression sources: `happy` true when `time*1000 − popStart < 600 ms` (`popStart` is a `performance.now()` timestamp); `surprised` true while dragging; copy fx passes both false.
  - **One special face** (`value === 1`):
    - A single large white circular eye (radius `0.30 × CELL`) with a thick dark-red rim `#6b1117`, inner warm ring, dark pupil (radius 46% of eye) with highlight, centred on the anchor cell.
    - Blinks by vertically squashing the eye and pupil.
    - Small mouth below with dark ink `#4a1015`; supports normal/happy/surprised mouths.
  - **One Hundred special face** (`value === 100`):
    - One large white rounded-rectangle eye (3.6 × 2.9 cells, corner radius up to 0.62 cell) centred at local `(0, −0.82 CELL)`, with a thick plum rim `#5c1433` (line width 0.16 cell), soft inner border, and a large round pupil (radius 0.56 cell) with highlights.
    - Blinks by squashing the rounded rectangle and pupil around the eye centre.
    - Wide smile below (half-width 0.88 cell, stroke weight 1.65), using white ink; happy/surprised mouths supported.
- **Numberlings**:
  - Present above every character (1–100) when `settings.numerals` is true, as a camera-facing sprite hovering above the block top (`topY = feetLift + rows × CELL`). Texture text is black `#111111` bold (`900` weight, rounded sans stack) at `fontSize = 0.48 × CELL = 34.56` world px with a white halo stroke (`0.16 × font`), drawn at 2× resolution into a 128×80 logical canvas; the sprite is 128×80 world units.
  - Local centre `y = topY + fontSize × 0.6 + 4 + bob`, where `bob = sin(time × 2.4 + phase) × 2.8` world px (`phase` from block id hash); bob is 0 under Reduce Motion. Its visibility is controlled by the Numberlings setting.
  - The sprite is a child of the block group, so it scales with pop/target/drag scaling, moves with dragging, follows fly-in copy animations, and pops with new blocks. During reflow fx the old blocks are gone and the new blocks are hidden; new blocks reveal with their numberlings at completion.
  - The camera content volume includes numberling rise, and the default placement gap reserves room for numberlings.
  - When numberlings are off, no digits are drawn on or above characters; the Settings record and dialog title still show numbers.

### 8.6 Copy and reflow animations

- **Copy** (`type: 'copy'`, duration `TIMING.copyMs = 620 ms`, reduced 180 ms):
  - Item 1: original block from its mirror-drop position to its left-hand slot, delay 0, start scale 1.
  - Item 2: twin from `(MIRROR.x, MIRROR.y + 14)` to its right-hand slot, delay 0.14, start scale 0.3.
  - Floor position eased with ease-in-out cubic; in 3D the blocks hop along a sine arc of `0.95 × CELL` in `Y` (none under Reduce Motion); twin scales with ease-out cubic; item alpha ramps in over the first fifth of its span.
  - Both real blocks are hidden during the normal pass; at completion they are revealed with `popStart = performance.now()` and enter the normal pass with a pop scale.
- **Reflow** (`type: 'reflow'`, kinds `'merge'`, `'split'`, `'knock'`):
  - Each item `{ from: { x, y, h }, to: { x, y, h }, fill, outline }` interpolates its 3D centre; `h` is the cell-centre height above the mat computed by `cellVisuals` (`feetLift + (rows − 1 − cell.y + 0.5) × CELL`), so cells fly from their old heights to their new heights.
  - Duration: merge `TIMING.reflowMs = 480 ms`; split `TIMING.splitMs = 440 ms`; knock `TIMING.knockMs = 440 ms`; reduced motion uses 160 ms for all.
  - Cells lift along a sine arc of `0.42 × CELL` in `Y` (0 under Reduce Motion) and scale from 0.88 to 1.0 of `cellSize`; depth stays `thickness` (outlined cells use the inner fill cube too).
  - Source colours: merge cells fly in the source blocks' fills/outlines; split and knock cells fly in the target blocks' fills/outlines.
- **Pop**: after reveal, block groups scale up by 7% in a sine hump over 0.36 s (skipped under Reduce Motion) and show a happy face for 600 ms.

### 8.7 Particles

- Every particle carries world floor `(x, y)` plus a height `h` above the mat and vertical velocity `vh`; it is drawn as a camera-facing sprite at 3D `(x, h, y)`.
- `star`: four-point star texture, rotates, shrinks/fades with life.
- `dot`: shrinking circle.
- `confetti`: small rounded rectangles with rotation and flutter, falling under stronger gravity; only used for the 100 celebration (160 pieces at full motion; replaced by a sparkle burst under Reduce Motion).
- Simulated properties: `vx, vy, vh`, drag, horizontal gravity `g` (world `y` drift), vertical gravity `gh` (negative = downward), rotation `vr`, finite life. Particles are removed when their life ends, they drift past `WORLD.height + 400`, or `h < −80`.
- Burst origins use `particleHeight(value, fraction) = feetLift + layout.rows × CELL × fraction` (default 0.55; reveal effects 0.6); sparkles start with `vh` 130–380 and `gh` −900; 100 confetti starts around `particleHeight(100, 0.55)` with `h` spread, `vh` 60–460, `gh` −560.
- Sparkle burst counts: copy reveal 10 per block (spread `min(width,height) × 0.36`), merge 15 (spread `min(width,height) × 0.34`), split/knock 6 per block (spread 24), 100 crown/celebration as above. Reduce Motion cuts star/dot burst counts to 40%.
- Sprite rendering: cached white star/dot/confetti textures tinted by particle colour; opacity `min(1, ratio × 1.8)` for confetti and `min(1, ratio × 2.2)` for stars/dots; stars scale with `0.55 + 0.45 × ratio`, dots with `ratio`, confetti flutters between 10% and 100% of its height. Particles are cleared on reset.

### 8.8 Idle hint

- Shown only when all are true: exactly one block, its value is 1, no drag, no `fx`, no selected block, no open dialog, `celebrateHundred === false`, and at least `TIMING.hintDelayMs = 3200 ms` since the last interaction.
- In 3D it is a group of ten purple spheres marching along a quadratic Bézier arc from just above One's head `(block.x, topY + 66, block.y)` to just in front of the mirror base `(MIRROR.x, standHeight + 58, MIRROR.y + 56)` with an upward/outward control point, a purple cone arrowhead tangent to the curve at t = 0.93, and a pulsing gold star sprite near the start. Dot phase advances with `time × 0.22` (static under Reduce Motion); star pulse `0.86 + 0.14 sin 4t` and rotation `0.5t` (static under Reduce Motion).
- Opacity follows `hintAlpha`; alpha fades in at rate 4.2/s and out at 9/s; snaps under Reduce Motion. It fades out immediately (target 0) while a drag, animation, selection or dialog is active.

---

## 9. Audio and Voice

### 9.1 Audio engine

- Web Audio for all sound effects and the built-in voice synth; no audio files. `AudioContext` is created lazily on the first user gesture via `installAudioUnlock(window)` (capture-phase `pointerdown`/`keydown`), and resumed if suspended.
- Graph: master gain (`0.85`) → destination. Separate buses: SFX (`0.62`) and Voice (`0.92`), each gain-muted smoothly with `setTargetAtTime` when toggled in Settings.
- Device TTS (Web Speech API) plays through the system media stream, not through this graph; `isVoiceEnabled()` gates it and `stopVoice()` cancels it on mute/reset/engine change.
- One second of white noise is generated once and reused for noise bursts/sparkles.
- Helpers: `tone` (oscillator + exponential envelope, optional pitch glide, pan), `noise` (buffer source + biquad filter + envelope).

### 9.2 Sound effects

`SFX_PLAYERS` keys: `tap`, `select`, `deselect`, `pop`, `copy`, `merge`, `split`, `deny`, `fanfare`.

- `tap`: short sine chirp 620→760 Hz.
- `select`: 720→940 Hz; `deselect`: 520→400 Hz.
- `pop`: sine 420→840 Hz plus triangle 840→1180 Hz; used when new blocks appear.
- `copy`: four-note rising triangle arpeggio (E5, G5, B5, E6) with a high-pass shimmer.
- `merge`: triangle 190→480 Hz, then sine 480→330 Hz, then 330→660 Hz.
- `split` (also used for knock-off): descending triangle chirps 620→460 and 500→340 Hz with a small band-pass noise tick.
- `deny`: gentle descending two-note triangle phrase (330→300, then 255→215 Hz).
- `fanfare`: six rising triangle notes with lower sine octaves, a sustained final chord, and a high shimmer.
- All enabled HTML buttons also play `tap` via a document-level click listener.

### 9.3 Voice synthesis

Device TTS lives in `src/tts.js`; the synth fallback and engine routing live in `src/voice.js`, using pure data tables from `src/number-words.js`.

- **Engine choice:** `setVoiceEngine('tts' | 'synth')`, persisted as `settings.voiceEngine` (default `'tts'`). `'tts'` tries device speech first and falls back to the built-in synth whenever Web Speech is unsupported, no English voice is loaded, `speak()` throws, or an asynchronous speech error occurs. `'synth'` always uses the built-in formant synthesiser. `Character voices` off gates both paths.
- **Device TTS (`src/tts.js`):** uses `window.speechSynthesis` / `SpeechSynthesisUtterance`. Voices refresh on `voiceschanged` and each call; English voices are ranked with local (`localService === true`) first, then `en-GB`, `en-US`, other `en-*`. Numbers 1–10, tens families and 100 rotate deterministically through available English voices. Pitch is `profile.pitch / 330` clamped to `0.78..1.25`; rate is `profile.rate × rateScale × 0.96` clamped to `0.75..1.25`. Number text comes from `numberWord(n)`; Split speaks `"low, high"`, celebration speaks `"one hundred! Yay!"`. A new utterance cancels the previous one; if speech was already active the replacement starts after a 40 ms settle delay to avoid a Chrome Android cancel/speak drop. Async errors other than `canceled`/`interrupted` trigger the synth fallback once unless superseded.
- **Words / phonemes:** all numbers 1–100 have English names (`one` … `ninety-nine`, `one hundred`). Validated token sequences (vowels in `VOWELS`, consonants in `CONSONANTS`, `_` = 55 ms pause) are supplied for every word.
- **Voice profiles:** per-character profile for 1–10 with distinct pitch, formant scale, rate, vibrato depth/rate and dry-source mix. Numbers 11–99 map by tens family to a base profile with slightly lower pitch/formants/rate for larger families; 100 uses the Ten-family profile lowered further. Examples: One 432 Hz / formant 1.24 / rate 1.08; Four 264 Hz / 1.06 / 0.96; Seven 398 Hz / 1.22 / 1.10; Ten 232 Hz / 1.02 / 0.94.
- **Voiced tokens:** sawtooth oscillator with a small pitch rise/fall contour and optional vibrato LFO (cents) feeding three parallel band-pass formant filters (Q 5.2, 7.5, 9; gains 1, 0.6, 0.36) plus a small dry mix, through an attack/sustain/release gain envelope. Diphthongs glide between two formant targets.
- **Noise tokens:** filtered white-noise bursts for `t, k, p, f, th, s, h`; voiced sonorants `w, y, l, r, m, n, v, z, d, b, g` use short voiced formant segments.
- **Token timing:** each token advances a cursor by its duration divided by the profile rate; consonants hand over at 88% of duration; `_` adds a pause.
- **Utterances:** a new utterance fades out the previous active utterance. Tokens schedule nodes against `AudioContext.currentTime + 0.035`; a timed cleanup disconnects the utterance gain. Failures are caught with a warning.
- **Public functions:**
  - `speakNumber(n, options)` — number names for copies and merge results.
  - `speakSplit(low, high)` — two number names for Split and Knock-off results.
  - `speakCelebration()` — “one hundred — yay!”.
  - `stopVoice()` — cancels device speech and fades the active synth utterance (used on mute/reset/engine change).
  - `setVoiceEngine(engine)` / `getVoiceEngine()` — choose or read the active backend.
- **Limitations:** the synth is a characterful formant synthesiser, not a clone of the show's voice actors. Device TTS quality, voice count and offline availability depend on the tablet's installed TTS engine; per-number character variety is limited to modest pitch/rate offsets and whichever English voices exist. Voices are not routed through the Web Audio voice bus, so device speech relies on system media volume and is cancelled directly on mute/reset. Voice character/volume is isolated in `voice.js` for tuning; the public `speak*` functions leave room for recorded clips later.

---

## 10. UI, Settings, Persistence and Dialogs

### 10.1 Page layout

- Full-viewport WebGL canvas behind all overlays.
- **HUD** top bar:
  - left: brand pill with purple star mark and “Magic Mirror”;
  - centre: budget meter pill with “On the mat” label, horizontal fill bar (teal → indigo → purple gradient; gold when full), and `total / 100` text; ARIA `role="meter"` with `aria-valuemin=0`, `aria-valuemax=100`, updated `aria-valuenow` and label “Blocks on the mat: N of 100”;
  - right: 48 px circular buttons in this order — **Update** (teal circular-arrows icon; `hidden` unless the app is installed or an update is ready; turns gradient teal and pulses when an update is available; icon spins while checking/updating; disabled while busy), **Install app** (hidden unless installable), **Settings**, **Start again** (warm orange styling). There is no Fit view button on the 3D renderer.
- **Selection toolbar** bottom-centre with rounded pill background, slide-up/fade transition, disabled/enabled Split button.
- **Toast** top-centre below the HUD, dark rounded pill, `role="status"`, `aria-live="polite"`.
- Dialogs use native `<dialog>` with backdrop blur, rounded cream sheets, responsive widths, and focus handling. Open dialog count gates canvas input.

### 10.2 Dialogs

| Dialog | Opened by | Contents / actions |
|---|---|---|
| **How to play** | First run automatically (if `seenHelp` false); Settings → How to play | Title “Magic Mirror”; four icon/tile steps: copy at mirror (1→1+1), merge (2+1→3), take apart (8→7+1, text mentions Split halving and double-tap knock-off), fill the mat (100). Fineprint explains no timer/losing, Start again, Settings. Single button “Let's play” (first run) or “Got it” (reopened). Closing sets `seenHelp = true` and saves. |
| **Settings** | HUD sliders button | Kicker “For grown-ups”, title “Settings”; four switch rows (Character voices, Sound effects, Numberlings, Reduce motion) plus a Voice style select (Device voice / Cartoon synth) after Character voices. Record line “Biggest block so far: X” (plus “— you made One Hundred!” when `celebrateHundred`). Buttons: How to play, Done. |
| **Reset confirmation** | HUD reset button | “Start again from One?” / “Everything on the mat will go back to a single One. Nothing else changes.” Buttons: Keep playing (safe default focus), Start again. |
| **100 celebration** | Merge producing 100 | Gold 100 badge, kicker “Amazing!”, title “You made One Hundred!”, descriptive line. Buttons: Play with 100, Start again. Backdrop click acts like Play with 100. |

### 10.3 Settings behaviour

| Setting | Internal key | Default | Effect |
|---|---|---|---|
| Character voices | `settings.voice` | true (or saved) | Voice output on/off; turning off calls `stopVoice()` (cancels device TTS and fades synth) and mutes the voice bus. |
| Voice style | `settings.voiceEngine` | `'tts'` (or saved) | `'tts'` = device Web Speech with automatic synth fallback; `'synth'` = built-in cartoon formant synth. Changing stops any active voice. |
| Sound effects | `settings.sfx` | true | SFX bus target volume; turning on plays a short select confirmation. |
| Numberlings | `settings.numerals` | true | Draws/hides the floating black number above every character. |
| Reduce motion | `settings.reduceMotion` | `prefers-reduced-motion` at first run | Camera snaps instead of gliding; copy/reflow durations shortened (180/160 ms); no copy hop, reflow lift or pop scale in 3D; no confetti (replaced with a small sparkle burst); no numberling bob; no mirror shake, halo scale/tint/plus pulsing, finial pulse or hint dot march; hint alpha snaps; CSS transitions/animations (including update-button pulse/spin) reduced via the media query. |

All settings write immediately to `localStorage`.

### 10.4 Saved profile

- Key: `magicMirror.v1`.
- Saved shape: `{ seenHelp: boolean, bestValue: integer 1..100, settings: { voice, voiceEngine, sfx, numerals, reduceMotion } }`; `voiceEngine` is `'tts'` or `'synth'` (anything else loads as `'tts'`).
- Loaded at startup with validation/fallbacks; `reduceMotion` defaults to the OS `prefers-reduced-motion` value if no profile exists. Unreadable or invalid data falls back to defaults with a console warning.
- Reads/writes are wrapped in try/catch; storage failure never blocks play.
- Not saved: current blocks/positions, selection, current total, particles, made-number history, sound context state, or anything about pending updates. A reload (including the reload performed when applying an update) always starts from One. Best record and settings persist across resets, reloads and new sessions.

### 10.5 Responsive layout

- Tablet landscape (e.g. 1280×800 CSS, DPR 2) is the primary composition.
- Budget label hides below 900 px width, then brand name hides below 760 px; icon buttons shrink to 44 px (including the update/install buttons, which share one slot in practice), budget track narrows; help steps stack on narrow widths (≤ 560 px); dialog max-height scrolls on very short screens; fineprint hides at ≤ 560 px height.
- HUD stays within the viewport down to 412 px CSS width (tested).
- HUD respects safe-area insets; text and icons scale in `rem`/fluid units.
- Narrow portrait viewports are supported by the auto-framing camera (the whole mirror + block volume stays framed and touch targets remain 58 px), though the intended layout is landscape.

---

## 11. PWA, Offline Support and Serving

### 11.1 Manifest

`manifest.webmanifest`:

- `name`: “Magic Mirror Numbers”; `short_name`: “Magic Mirror”.
- `start_url` / `scope`: `./`.
- `display`: `fullscreen`; `display_override`: `["fullscreen", "standalone"]`.
- `orientation`: `landscape`.
- `background_color`: `#f6efdf`; `theme_color`: `#6d28d9`.
- Icons: `icons/icon-192.png` (192, any), `icons/icon-512.png` (512, any), `icons/icon-maskable-512.png` (512, maskable). Generated PNGs: purple rounded-square background with gold star/mirror motif.

### 11.2 Service worker

- Cache name: `magic-mirror-v6`.
- Precache list (`ASSETS`, 25 entries): `./`, `./index.html`, `./styles.css`, `./manifest.webmanifest`, the three icons, all 15 `src/*.js` modules (`audio`, `camera`, `camera3d`, `config`, `layout-overrides`, `layouts`, `main`, `number-words`, `placement`, `render`, `render3d`, `rules`, `tts`, `updates`, `voice`), and the three vendored Three.js files (`vendor/three/three.module.js`, `three.core.js`, `addons/geometries/RoundedBoxGeometry.js`).
- **Fingerprint baseline:** the 22 non-vendor assets (`WATCHED = ASSETS` minus `./vendor/…`) are hashed with SHA-256 (`crypto.subtle.digest`) and stored as JSON `{ files: { asset: hexHash }, savedAt }` in the same cache under a synthetic key `META_URL = new URL('./__asset-fingerprints__', registration.scope).href`. A cache therefore holds 26 entries (25 assets + baseline).
- **Install / precache:** `precache()` fetches every asset with `cache: 'no-store'` one at a time (sequential on purpose: parallel fetches issued from inside a service worker can stall against simple static servers, including `serve.py` with its `no-store` headers), hashes each watched file, and only after all downloads succeed writes the responses and baseline into the cache. Install waits for `precache()` then calls `skipWaiting()`. Activate deletes caches whose name is not `CACHE_NAME` and calls `clients.claim()`.
- **Fetch** (same-origin GET only): unchanged network-first using `fetch(request, { cache: 'no-cache' })`; successful responses are cloned and written back to the current cache. On failure, serve `caches.match(request)`; if that misses and the request is a navigation, serve cached `./index.html`; otherwise `Response.error()`. Cross-origin and non-GET requests are not intercepted.
- **Messages** (`event.ports[0]` reply channel):
  - `{ type: 'CHECK_UPDATE' }` → `checkForUpdates()`: compare fresh sequential `no-store` downloads of every watched asset against the stored baseline. Replies `{ ok: true, available, changed: [asset…] }`, or `{ ok: false, reason: 'no-baseline' }` when the baseline is missing/unreadable, `{ ok: false, reason: 'offline' }` when any fetch fails, or `{ ok: false, reason: 'error' }` on unexpected failure.
  - `{ type: 'APPLY_UPDATE' }` → `precache()` again (downloads everything fresh before touching the cache), replies `{ ok: true }` or `{ ok: false, reason: 'offline' }`.
- **Registration conditions** (`registerServiceWorker`): skipped when `?nosw` is present, or when `?debug` is present without `sw` (`?debug&sw` forces registration for tests); requires `navigator.serviceWorker`, protocol `http:`/`https:`, and for `http:` hostname `localhost` or `127.0.0.1`. Registered on `window.load`; on success `updates.attach(registration)` is called; failures are logged as warnings.
- Bumping `CACHE_NAME` is still the way to ship a changed `sw.js`; asset changes within the same `sw.js` are detected by the fingerprint check.

### 11.3 Update checks and the update button

Implemented in `src/updates.js` (`createUpdateManager`, `updateButtonPresentation`, `UPDATE_TIMINGS`).

- **Manager states:** `unsupported` (no service worker registered, e.g. plain HTTP LAN, `?nosw`, `?debug` without `sw`) → button always hidden; `idle` → label “Check for updates”, visible only in the installed PWA; `checking` → label “Checking for updates…”, busy (button disabled, icon spins, hidden in tabs); `available` → label “Update available — tap to update”, highlighted (teal gradient, pulsing; visible in both installed PWA and browser tabs); `updating` → label “Updating Magic Mirror…”, busy + highlighted.
- **Installed detection:** `isStandaloneDisplay()` is true when `matchMedia('(display-mode: fullscreen), (display-mode: standalone)')` matches or `navigator.standalone === true`. In that mode `bindInstallPrompt()` does nothing, so the update button occupies the install button's HUD slot.
- **Check flow (`check({ manual })`):** ignores calls while checking/updating; if already `available` returns immediately; sets `checking` and records `lastCheckedAt`; calls `registration.update()` (errors ignored); picks `navigator.serviceWorker.controller || registration.active`, waiting on `navigator.serviceWorker.ready` if the first install is still finishing; sends `CHECK_UPDATE` over a `MessageChannel` with a 30 s timeout. Available → state `available` (no toast; a manual tap proceeds to apply). Otherwise → state `idle`; if manual, toasts “Magic Mirror is up to date.” (2.6 s) or “Couldn't check for updates right now. You might be offline.” (3.4 s).
- **Automatic checks** (started on `attach`, only when the document is visible and state is `idle`): 2.5 s after attach; on `visibilitychange` back to visible and on `online` when at least 60 s have elapsed since the last check; a 60 s interval tick that checks once at least 10 minutes have elapsed. Silent (no toasts). A `controllerchange` from an existing controller to a new one (a newer `sw.js` activated) sets state `available` directly unless updating.
- **Tap handling:**
  - state `available` → `apply()`;
  - state `idle` (installed PWA) → `check({ manual: true })`; if an update is found, toasts “Updating Magic Mirror…”, then `apply()` immediately; if not, the up-to-date/offline toast above;
  - busy states ignore taps (button disabled), and `notify` is the main `showToast`.
- **Apply flow (`apply()`):** sets `updating`, sends `APPLY_UPDATE` (30 s timeout). On success calls `registration.update()` (errors ignored) and `window.location.reload()`. The location is reloaded through the service worker's network-first handler, so the new version loads (and is cached) online; offline the precache refresh has already stored the new version. On failure the state returns to `available` and toasts “Couldn't update right now. Check the connection and try again.” (3.8 s); the old page and old cache remain untouched and a later tap retries.
- **Limitations:** applying an update reloads the page, so the current mat position is lost (the game always restarts from One after reload); check/apply require network access; the large vendored Three.js files are not fingerprinted directly (a `sw.js` change that updates them still triggers `controllerchange` → update available).

### 11.4 Server

`serve.py` (used by `npm start`) is a threaded `SimpleHTTPRequestHandler` subclass serving the project directory with no-store headers. Defaults bind all interfaces (`0.0.0.0`) on port 8765. CLI: `--port`, `--bind`. No TLS; for PWA install/offline over a network use an HTTPS static host (GitHub Pages works) or `tailscale serve`, or play over plain HTTP on a LAN/tailnet without installability or update checks.

---

## 12. Architecture and Implementation

### 12.1 File map

```text
index.html                HUD (update, install, settings, reset), dialogs, inline SVG icon sprite, import map
styles.css                responsive UI, dialogs, switches, toolbar, toast, update-button states, animations
serve.py                  no-store static server, 0.0.0.0:8765 default
manifest.webmanifest      PWA metadata
sw.js                     network-first offline cache (magic-mirror-v6), fingerprints, CHECK_UPDATE/APPLY_UPDATE
icons/                    generated PNG app icons
vendor/three/             vendored Three.js r187 (three.module.js, three.core.js, RoundedBoxGeometry, MIT licence)
package.json              scripts (test, start); no npm dependencies
README.md                 user-facing setup, controls, update notes, 3D prototype notes, test notes
spec.md                   this document

src/
  config.js               constants: budget, world/mirror geometry, SCENE3D/MIRROR_3D, numberlings, timings
  layout-overrides.js     user-editable custom layout table (empty by default)
  layouts.js              show layouts 1-20, palette/parser, overrides, 21-100 generator, face anchors
  rules.js                pure state operations and validation
  placement.js            footprints, mirror/merge targeting, free-spot search, 3D screen bounds/hit test, legacy 2D helpers
  camera3d.js             fixed-orientation camera: content volume, fit, glide lerp, projection, screen-to-ground ray
  render3d.js             Three.js scene: mat, mirror, blocks, faces, numberling sprites, fx, particles, hint
  camera.js               original 2D camera maths (kept, not wired to the UI)
  render.js               original Canvas 2D renderer; exports shade, hashText, faceOpenness, drawFaceLayer for 3D faces
  main.js                 bootstrap, input, auto-framing camera requests, actions, animations, UI/dialog wiring, update manager, debug API
  updates.js              PWA update manager: button presentation, scheduled checks, apply/reload, toasts
  number-words.js         number names, word→phoneme tokens, vowel/consonant tables, pause duration
  audio.js                Web Audio graph, SFX synthesis, category buses, unlock helper
  tts.js                  device speech backend: voice ranking, profile-to-pitch/rate mapping, cancellation, fallback hooks
  voice.js                voice engine routing + fallback, formant profiles/scheduler, speakNumber/speakSplit/speakCelebration/stopVoice

tests/
  camera.test.mjs         8 tests (2D camera maths)
  camera3d.test.mjs       15 tests (3D camera, auto-framing, 3D hit-testing, face openness)
  layouts.test.mjs        23 tests
  number-words.test.mjs   6 tests
  placement.test.mjs      15 tests
  rules.test.mjs          17 tests
  tts.test.mjs            4 tests (voice ranking/selection, pitch/rate bounds)
  updates.test.mjs        4 tests (update button presentation, timings)
```

### 12.2 State and data flow

- `main.js` owns mutable runtime state:
  - `state` — logical game state from `rules.js` (`blocks`, `nextId`, `nextZ`);
  - `selectedId`, `lastTap`, `drag`, `gesture`, `backgroundPointers` (input);
  - `hiddenIds`, `fx`, `particles` (animation/effects; cells carry heights `h` and particles carry height `h`/`vh`/`gh`);
  - `mirrorState` (`highlight`, `allowed`, `flash`, `denied`, `shake`, `shakeLeft`);
  - `camera`, `cameraGoal` (3D camera state being rendered and the auto-fit goal it glides toward);
  - `hintAlpha`, `lastInteractionAt`;
  - `celebrateHundred`, `pendingHundredDialog`;
  - `updates` — the update manager created at module load in `updates.js`;
  - DOM/settings state, `settings`, `seenHelp`, `bestValue`.
- Pure functions in `rules.js` produce new state objects; `main.js` only replaces `state` and decorates created blocks with `popStart` when revealed. During an active drag, the dragged block's floor `x/y` are mutated live for rendering/layout; the next rules operation reads those positions and returns fresh block objects.
- A single `requestAnimationFrame` loop computes `dt` (capped at 50 ms), calls `update(dt, now)` (camera glide unless holding a block, fx progress, particles, mirror effect decay, hint alpha), then `draw(now)`, which assembles a frame description (including the current `camera` and `viewport`) and calls `renderer3d.render(frame)`.
- `renderer3d.render` reads only from the frame object and its persisted scene objects; it never mutates game state. It syncs the `THREE.PerspectiveCamera` and renderer size from the frame's camera/viewport, updates mirror, hint, block views, reflow fx, particles, then renders the scene.
- All animations are time-based and use `performance.now()` for `popStart`/tap timestamps. `frame.time` is `nowMs / 1000`.

### 12.3 Action orchestration in `main.js`

Each action is a `perform*` function:

1. **performCopy(blockId)**
   - Guards: block exists, no `fx`.
   - `hideToast`, clear `lastTap`.
   - Computes left/right free spots below the mirror (`y = MIRROR_BOUNDS.maxY + 60 + height/2`; left centre `MIRROR.x − width/2 − 28`; right centre `MIRROR.x + width/2 + 28`), ignoring the dragged block; uses the original's new spot as an extra blocker for the twin.
   - Calls `copyBlock`; replaces state; validates. Clears selection/toolbar, updates budget, hides both created ids, sets mirror flash, calls `requestFit()` so the camera glides to frame both copies, plays `copy`, sets `fx = copy` with items and optional full-mat toast, resets hint/idle timer.
2. **performMerge(idA, idB)**
   - Guards distinct existing blocks, no `fx`.
   - Weighted desired centre; free spot ignoring both. Captures source cell visuals (`cellVisuals` returns `{ x, y: block.y, h: cell height above the mat, fill, outline }`) before merging. Calls `mergeBlocks`; validates.
   - Maps source cells (A then B) to target cells of the merged layout, carrying `from.h` and `to.h`; hides merged id; clears selection; updates HUD; `requestFit()`; plays `merge`; sets `fx = reflow/merge`.
3. **performSplit(blockId)**
   - Guards block value ≥ 2, no `fx`.
   - Computes low/high sizes and desired side-by-side spots around the block; free spots sequentially. Captures source cell visuals. Calls `splitBlock`; validates.
   - Maps source cells to low/high target cells (target fills/outlines, source and target heights). Clears selection; updates HUD; `requestFit()`; plays `split`; sets `fx = reflow/split`.
4. **performKnockOff(blockId)**
   - Same structure as Split, but values are `block.value − 1` and `1`, calls `knockOneOff`, and sets `fx = reflow/knock`.
5. **parkBlock(blockId)**
   - Finds nearest free spot around the current position ignoring the block, updates its position, clears selection, calls `requestFit()` so the camera glides to include the parked block.
6. **refuseCopy(block, preview)**
   - Calls parkBlock; clears selection; sets mirror denied, shake (unless reduced motion); plays `deny`; shows refusal toast (showing the toast requests a fit with extra top padding so the message does not cover blocks).

### 12.4 Animation completion (`finishFx`)

- `revealBlocks(ids, now)` clears `hiddenIds` and sets `popStart = now` on revealed blocks.
- Copy: plays `pop`, spawns sparkle bursts at both blocks (height `particleHeight(value, 0.6)`), updates best, speaks the copied value, optionally shows the full-mat toast (which refits the camera with toast padding).
- Merge: plays `pop`, spawns a burst at `particleHeight(value, 0.55)`, updates best; if result is 100 → `handleHundredMade` (celebrate flag, record update, confetti from `particleHeight(100, 0.55)`, fanfare, celebration voice, queue 100 dialog); otherwise speaks the result value.
- Split / Knock: plays `pop`, spawns small bursts at both blocks, speaks the two result numbers (`speakSplit(lowValue, highValue)`).

### 12.5 Placement algorithm (`findFreeSpot`)

Inputs: `blocks`, `{ width, height, desired, ignoreIds?, extraRects?, world?, gap = PLACEMENT_GAP, blockedRects = [MIRROR_ZONE] }`.

1. Build blockers: footprints of all blocks not in `ignoreIds`, plus `extraRects`, plus `blockedRects`.
2. Clamp desired centre so the actual footprint stays inside `world.margin`.
3. A candidate centre fits if its footprint expanded by `gap / 2` on every side does not overlap any raw blocker. This guarantees at least `gap` between resting blocks and `gap / 2` from the mirror zone.
4. If the clamped desired point fits, return it.
5. Otherwise enumerate candidate centres on a quarter-cell grid (step 18 world px) across the allowed centre range, sorted by squared distance to the desired point (tie-break y, then x), and return the first fit.
6. If no gap-free candidate exists (extremely crowded mat), choose the candidate with the smallest total actual overlap area with blockers (tie-break nearest desired); return the clamped desired point only if there are no candidates.
7. Callers use `ignoreIds` and `extraRects` to place multiple blocks sequentially without overlap.

`contentBounds(blocks, pad, mirrorBounds)` unions the mirror bounds + pad with each block's bounds expanded by pad on left/right/bottom and `pad + NUMBERLING.headroom` on top (used by the legacy 2D camera/tests). `clampCenterToWorld` keeps whole footprints inside the margin. `blockAtPoint` applies the 58 CSS px minimum hit rule in 2D world space (legacy, tested; the game uses `blockAtPoint3D`).

**3D helpers (`src/placement.js`):**

- `blockScreenRect(block, cam)` — projects the eight corners of the block's standing volume (`x ± width/2`, `Y` from `SCENE3D.feetLift` to `SCENE3D.feetLift + rows × CELL`, `Z = y ± SCENE3D.thickness/2`) with `projectPoint` and returns `{ minX, minY, maxX, maxY }` in CSS px.
- `blockAtPoint3D(blocks, cam, screenPoint, minScreenHit = 58)` — pads each block's screen rect symmetrically until both dimensions reach `minScreenHit`, keeps rects containing the point, and chooses the candidate with the largest world `y` (nearest the viewer), then largest `z`, then nearest projected centre.

### 12.6 Camera functions

**Active 3D camera (`src/camera3d.js`)** — see section 6.2 for the model and state shape:

- Orientation and framing constants: `VIEW_3D`, `CONTENT_3D`.
- `worldVolume3D(world, view)` — whole-mat reference volume.
- `contentVolume3D(blocks, { margin })` — mirror + blocks + numberling headroom + margin.
- `fitCamera3D(volume, viewport, padding, view)` — binary-search fit of all eight volume corners inside the padded viewport.
- `fitCameraToBlocks(blocks, viewport, padding, options)` — content fit used by `requestFit`.
- `makeCamera3D(viewport, padding, world, view)` — whole-mat fit (tests/reference).
- `lerpCamera3D(from, to, t)` — blends `target` and `distance` at the same orientation and returns a complete camera state (including `pitchDeg`).
- `projectPoint`, `rayFromScreen`, `screenToGround` — projection and pointer-ray maths.

**Legacy 2D camera (`src/camera.js`)** — unit-tested, no longer wired to the UI:

- `worldToScreen(cam, viewport, point)`, `screenToWorld(cam, viewport, point)`.
- `fitCamera(content, viewport, padding, { maxFitZoom = 1.35 })`.
- `clampCamera(cam, { world, minZoom, maxZoom })`.
- `panCamera(cam, viewport, dx, dy, limits)`.
- `zoomCameraAround(cam, viewport, screenPoint, factor, limits)`.
- `lerpCamera(from, to, t)`.

### 12.7 Debug API

Enabled when the URL has `?debug` (any value; also skips service-worker registration unless `sw` is also present, e.g. `?debug&sw`). Exposes `window.__magicMirror`:

- `snapshot()` returns:
  - `blocks`: visible blocks with `id, value, x, y, z`, `screen` (projected floor base), `faceScreen` (projected face centre on the front plane), `screenRect`, `screenWidth`, `screenHeight`;
  - `total`, `allValues`, `hiddenIds`;
  - `mirror`: `world { x, y }`, `screen` (projection of `(MIRROR.x, 200, MIRROR.y)`), `bottomScreen` (projection of floor at the mirror anchor);
  - `camera`: `{ position, target, distance, fovDeg, pitchDeg, aspect, width, height }`; `goal`: `{ target, distance }`; `viewport { width, height, dpr }`;
  - active `fx` type/kind/progress; `selectedId`; open dialog ids; `bestValue`; `celebrateHundred`; settings; `hintAlpha`; gesture; background pointer count; drag blockId/moved; particle count; split-button visible/disabled/label;
  - `update`: `{ state, buttonVisible, highlighted, busy, label }`.
- `setValues(values)` — test helper. Validates a non-empty array of integers 1–100 with sum ≤ 100, cancels gestures/voices, closes dialogs, clears fx/particles/selection/pending flags and rebuilds `state` from scratch. Each value is placed sequentially using `findFreeSpot` around desired points `(360 + (index % 4) × 480, 760 + floor(index / 4) × 310)`. It does not alter `bestValue`. Then updates HUD, snaps the camera (`requestFit({ snap: true })`), and returns the new snapshot. It is not used by normal gameplay.
- `checkForUpdates()` → `updates.check({ manual: true })` (debug/test helper; resolves with the service worker check result and updates the button state/toasts).
- `applyUpdate()` → `updates.apply()` (debug/test helper; refreshes the cache and reloads on success).

### 12.8 Event/UI wiring

- DOM IDs: `stage` (canvas), `hud`, `budget`, `budgetFill`, `budgetText`, `toast`, `selectionBar`, `btnSplit`, `splitLabel`, `btnUpdate`, `btnInstall`, `btnSettings`, `btnReset`, `btnHelpClose`, `btnHowTo`, `btnSettingsClose`, `btnResetCancel`, `btnResetConfirm`, `btnHundredPlay`, `btnHundredReset`, and dialogs `helpDialog`, `settingsDialog`, `resetDialog`, `hundredDialog`. (There is no `btnFit`.)
- Settings inputs: `optVoice`, `optSfx`, `optNumerals`, `optMotion`; record line `recordText`.
- A single document click listener plays `tap` for enabled `<button>` elements.
- Dialog backdrop clicks close the dialog; all dialogs share a `close` listener that finalizes help seen-state and calls `maybeShowHundredDialog`.
- `btnUpdate` click is handled by the update manager created at module load; `updates.attach(registration)` is called after service-worker registration succeeds. Install button wiring (`bindInstallPrompt`) is skipped in standalone display.
- Canvas pointer listeners are non-passive for pointer events; wheel is `{ passive: false }` only so it can call `preventDefault()` (no zoom).
- `index.html` defines the SVG symbol sprite (`i-install`, `i-update`, `i-star`, `i-settings`, `i-reset`, `i-scissors`) and the import map for `three` and `three/addons/` before the `<script type="module" src="./src/main.js">`.

### 12.9 Configuration constants reference

| Constant | Value |
|---|---|
| `MAX_TOTAL` | 100 |
| `CELL` | 72 |
| `WORLD` | 40 × 24 cells (2880 × 1728), margin 26 |
| `MIRROR` | centre (1080, 300), 348 × 392, trigger pad 46 |
| `MIRROR_3D` | standHeight 78, frame 332 × 334 × 30 |
| `START_POSITION` | (1080, 770) |
| `NUMBERLING` | font 34.56, headroom 39.6, bob 2.8, lift 0.6 |
| `SCENE3D` | feetLift 8.64, thickness 37.44, cellSize 66.96, dragLift 24.48 |
| `VIEW_3D` | fov 32°, pitch 30°, near 60, far 40000, maxHeight 842, floorDrop 60 |
| `CONTENT_3D` | margin 43.2 (`CELL × 0.6`), mirrorTop 460, mirrorHalfDepth 36 |
| `TIMING` | reflow 480 ms, copy 620 ms, split 440 ms, knock 440 ms, pop 320 ms, fit 420 ms (declared; unused in 3D), hint delay 3200 ms, double-tap 400 ms |
| `PLACEMENT_GAP` | `CELL × 0.54 = 38.88` |
| Camera glide | `1 − exp(−dt × 6.5)`; pause while holding a block; snap within 0.5 distance / 0.4 target |
| Update timings (`UPDATE_TIMINGS`) | first check 2500 ms, interval 10 min, min recheck 60 s, tick 60 s, worker timeout 30 s |
| Max DPR | 2 |
| Hit target minimum | 58 CSS px |
| Drag/tap threshold | 7 CSS px |
| Blink | 4.3 s cycle, 180 ms duration |
| Pop happy duration | 600 ms |
| Longest app toast | 4.2 s (copy refusal) |
| Longest update toast | 3.8 s (failed update) |

---

## 13. Testing and Verification

### 13.1 Automated tests (`npm test`)

88 tests, run with Node's built-in `node:test` and `node:assert/strict`; zero test dependencies.

| File | Tests | Coverage |
|---|---|---|
| `tests/layouts.test.mjs` | 23 | Every layout 1–100: cell count, bounds, portrait/square orientation, ≤10×10, fill/outline validity, caching, immutability; show shapes 1–20; colour sets 1–6/8/9; rainbow 7; Ten white/red; joined teens 11–19; exact placements for 11–19; Twenty; 21–99 composite colouring and 70s pale rainbow; 100 checkerboard; generated grid table and centred final row; palette parsing and errors; override precedence, uniform colour, palette override, invalid fallback; face anchors for 1–20, 100, generated layout, and fallback when an override breaks a pinned anchor; `defaultCellStyles` for all n. |
| `tests/rules.test.mjs` | 17 | Initial state; copy totals/ids/positions/immutability; exact 100 budget boundaries; 100 not copyable; missing blocks; merge replacement/conservation/guards; building 100; knock-one-off values, positions, immutability, every n=2..100, One refusal; split values and edge cases; bringToFront; `validateState`; 14 randomised 220-step play sequences checking invariants and copy/merge/split conservation plus the split-all → copy-to-100 → merge-to-100 dead-end test. |
| `tests/placement.test.mjs` | 15 | Block size/rect for 4 and 100; portrait base rectangles; rect overlap/area; mirror zone and centre checks including tall-block corner case; merge target picking/reach/tie-breaking; world clamping; free-spot desired-fit and avoidance; two copies near mirror; blocked-mat least-overlap fallback; crowded-mat large block; content bounds with numberling headroom; default gap vs numberling rise; topmost hit with minimum 58 CSS px hit area (2D legacy). |
| `tests/camera.test.mjs` | 8 | Legacy 2D camera: screen/world inverse; fit across five viewport sizes; zoom cap and padded centre; initial tablet composition; clamp; pan and edge clamps; zoom-around-point invariants; camera lerp. |
| `tests/camera3d.test.mjs` | 15 | 3D fixed camera: whole play volume framed inside HUD padding on tablet, desktop and portrait viewports; tight fit and constant 30° pitch; screen-to-ground round trip and orientation; ray direction; 100 blocks on screen anywhere; block face/mat hits and misses; nearer-viewer priority on overlap; 58 px touch padding on small viewports; face openness (blink/happy/surprised); content volume wraps mirror, blocks and numberling headroom with margin; camera closer for one block, further for galleries and One Hundred; every block inside padded bounds; toast padding backs the camera out; portrait framing; `lerpCamera3D` blends target/distance and stays finite. |
| `tests/number-words.test.mjs` | 6 | Number names 0–100; every number token 1–100 known and well-formed; compound tens+units; word concatenation; phoneme table shape; diphthong glide target. |
| `tests/updates.test.mjs` | 4 | Update button hidden in tabs until an update is ready, visible when available and highlighted; installed PWA always shows it with checking/available/updating busy/highlight states; unsupported environments hide it; update timings are sane (first check, recheck gap, interval, worker timeout). |

Run with `npm test`. Test files use temporary in-memory mutations of `LAYOUT_OVERRIDES` and restore them in `finally`.

### 13.2 Browser verification performed (not committed as an automated suite)

Ad-hoc headless Chromium sessions were used during development via CDP with mouse and emulated touch events, against local servers and the live GitHub Pages deployment. Verified flows include:

- **Gameplay in 3D:** copy One at the mirror, merge 1+1→2 (and 50+50→100 with dialog and confetti), select/split 2→1+1, double-tap knock-off 3→2+1, over-budget copy refusal with toast, and a 12-block gallery including 10, 12, 33 and the tens family (10, 20, 30, 40) rendered as standing rounded-cube characters with faces.
- **Auto-framing camera:** camera settles on `cameraGoal` after each action; fixed 30° pitch and zero yaw; single One framed closer (distance ≈ 1560, One ≈ 78 px tall) than a 12-block gallery (≈ 2580) or One Hundred (≈ 2190, block ≈ 438 px tall); fixed view invariants hold after every action; every block's screen rect inside the viewport; camera pauses while holding a block; hint arc and mirror highlight visuals checked.
- **Input:** mouse drag and real touch drag (CDP touch events, DPR 2, 1280×800 tablet emulation) copying One at the mirror; background tap deselects; no pan/pinch/wheel zoom.
- **Offline:** service worker `magic-mirror-v6` precaches 24 assets + fingerprint baseline (25 entries); offline reload renders the game from cache.
- **Update flow (local copy of the site with `?debug&sw`):** installed (standalone-emulated) PWA shows the update button in place of install; first automatic check and manual tap report “Magic Mirror is up to date.”; a changed `index.html` is detected via fingerprints (`available`, highlighted button, label “Update available — tap to update”); tapping the button refreshes the cache and reloads into the changed version; the refreshed baseline reports up to date; stopping the server gives the offline-check toast; a failed apply leaves the page and cached files untouched and stays ready to retry; restarting the server and tapping again succeeds. A normal browser tab hides the button while idle, discovers a change on its own silent 2.5 s check, shows the highlighted button, updates on tap, and hides the button again after reload.
- **Live deployment:** GitHub Pages build checked out; site files served (including vendored Three.js files, `src/updates.js`, `sw.js` v6); headless check on the live URL confirmed the update button appears in place of install in standalone emulation and a tap reports “Magic Mirror is up to date.” after building the fingerprint baseline on Pages.
- **UI/responsive:** 1280×800 DPR 2 tablet, 390×844 portrait, 1920×1080 and 800×1280 camera fits; settings, dialogs, HUD button layout with update/install/settings/reset slots.

The original 2D-renderer browser verification (wheel zoom, pinch, Fit view, 2D flows) was performed on `main` before the 3D branch merged.

### 13.3 Remaining validation

Real-device playtesting is still required for GPU performance and battery use on the tablet, finger feel through the 3D view, double-tap timing tolerance for a child, audio loudness/character on tablet speakers, real installed-PWA update behaviour (Chrome Android standalone install, update tapping), and long-session behaviour. A committed browser E2E test suite is not included (only pure-logic Node tests are in the repo; browser flows were exercised with ad-hoc headless Chrome scripts outside the repo).

---

## 14. Known Limitations and Non-Goals

### Deliberately out of scope for now

- Target challenges (“Can you make 37?”), a 100-chart collection screen, stickers, achievements, or guided levels.
- Undo/redo, save/resume of the current mat, multiple save slots.
- Accounts, cloud sync, analytics, telemetry, multiplayer, or any network API.
- Exact BBC artwork, logos, fonts, music, or voice-actor recordings; device TTS uses the tablet's system voices only.
- Customisation UI for layouts (editing is via `src/layout-overrides.js`) or customisation UI for voice profiles.
- Split-screen or simultaneous multi-block dragging (one active drag; extra fingers ignored).
- Manual 3D camera controls (pan, pinch-zoom, wheel zoom, orbit, or a Fit view button); the camera only auto-frames.
- Save/resume of the current mat across reloads or update reloads.

### Technical constraints and edge cases

- **Generic layouts 21–100** are algorithmic approximations, not a claim to reproduce every official arrangement. Large numbers may look tall or slightly ragged (e.g. 73 is 8×10 with 7 holes); 100 is the fixed 10×10 checkerboard.
- **Faces and limbs** are a simplified generic system plus explicit anchors for 1–20; accessories, costumes, eyebrows and multi-eye arrangements from the show are not reproduced. Only One and One Hundred have special single-eye faces.
- **Split/knock placement gap** for the two new pieces is 0.42 cell, narrower than the default resting gap; normal `findFreeSpot` clearance is still applied against other blocks. In a pathologically crowded mat, `findFreeSpot` falls back to the least-overlapping spot rather than refusing an action.
- **Double-tap ambiguity:** a quick deselect-and-reselect on the same block within 400 ms is interpreted as a double-tap knock-off. Two deliberate taps should be slower than 400 ms, or the child can deselect by tapping the background.
- **Numberlings in extremely dense scenes** (e.g. 100 Ones at minimum gap) sit between rows but can look visually busy; they are never hidden automatically. A slight bob at peak is within the reserved gap.
- **Camera:** one fixed viewing angle (30° elevation, 32° FOV, zero yaw) and no manual pan/zoom/orbit. Blocks standing directly in front of other blocks can overlap them on screen at this tilt (natural 3D depth). While holding a block the camera is frozen, so a block can be dragged to the edge of the frame; it is reframed on drop. The selected toolbar overlays the bottom of the canvas and does not move the camera, so it can cover the bottom edge of a block framed near the bottom of the viewport.
- **3D rendering:** WebGL is required; there is no runtime fallback to the 2D renderer (the 2D renderer in `src/render.js` is kept only as face-art source and reference). Three.js is vendored unminified (about 2.1 MB across `three.module.js` and `three.core.js`), which is fine for local/LAN use and GitHub Pages but is larger than the rest of the app combined. Mat/character textures are generated canvases; the numberling and face sprites are drawn into 2D canvases each time their state changes. Portrait phones frame much smaller blocks than landscape tablets because the whole mirror + block volume must fit the narrow width.
- **Audio:** the built-in synth aims for characterful cartoon voices, not close actor likeness; device TTS quality, voice availability and offline behaviour depend on the tablet's installed engine, and its output is not routed through the Web Audio voice bus. Volume constants live in `audio.js`; TTS voice ranking and mapping live in `tts.js`; voice profiles/phonemes live in `voice.js` and `number-words.js`.
- **PWA:** install prompt, offline cache, update checks, fullscreen and wake lock depend on browser support and a secure context. The no-store development server (`serve.py`) is for local/LAN/tailnet use and is not HTTPS, so the update button does not appear there; updates need HTTPS (GitHub Pages) or `localhost`. The update button is only shown in standalone display or when an update is ready; service workers are not registered under `?nosw` or plain `?debug`.
- **Service worker:** the service worker script itself is cached by the browser; changes to `sw.js` or the asset list still require bumping `CACHE_NAME` (currently `magic-mirror-v6`). Asset changes under the same `sw.js` are detected through the fingerprint check without a bump. Precache, checks and cache refreshes fetch files sequentially because parallel service-worker fetches can stall against `serve.py`'s `no-store` responses. The vendored Three.js files are excluded from fingerprinting (a changed `sw.js` still triggers an update via `controllerchange`).
- **Applying an update** reloads the page after caching the new files, so the current mat is lost and the game restarts from One. Update checks and apply need network access; offline checks show a toast and leave state unchanged.
- **Milestone state:** `celebrateHundred` and the best record stay true after a 100 block is split or knocked apart, until Start again; the record text still celebrates that 100 was made.
- **Browser APIs:** `<dialog>` and `Element.showModal` fall back to the `open` attribute if unavailable. Rounded rectangles are drawn with manual quadratic curves, so `CanvasRenderingContext2D.roundRect` support is not required. Older browsers without Pointer Events or Web Audio may degrade or fail.

---

## 15. Appendix

### 15.1 Exact control reference

| Input | Context | Result |
|---|---|---|
| Pointer down + move < 7 px + release | On a block | Tap; select/deselect or double-tap detection |
| Quick second tap (≤ 400 ms between releases) | Same block | Knock one off (`n → n−1 + 1`); if One → toast + deny |
| Press block + move ≥ 7 px + release | On mirror zone (centre in zone, or any overlap with no block target) | Copy if budget allows, otherwise refusal |
| Press block + move ≥ 7 px + release | Over another block (and mirror rule does not apply) | Merge |
| Press block + move ≥ 7 px + release | Empty mat | Park at nearest free spot; deselect |
| Tap background | No dialog, no fx | Deselect if selected |
| Drag background one finger | Empty background | Nothing (no pan; selection unchanged) |
| Pinch two fingers | Canvas | Nothing (no zoom) |
| Mouse wheel | Canvas | Nothing; default prevented so the page does not scroll |
| Tap **Update** (idle) | HUD, installed PWA | Check now; if an update is found, refresh cache and reload; otherwise “up to date” or offline toast |
| Tap highlighted **Update** | HUD, installed PWA or browser tab with update ready | Refresh cache and reload into the new version |
| Tap **Install app** | HUD, browser tab when installable | Native install prompt (or iOS Share-sheet guidance) |
| Tap **Settings** | HUD | Open Settings |
| Tap **Start again** | HUD or 100 dialog | Confirmation (HUD) or immediate reset (100 dialog) |
| Tap disabled **Split** button | Toolbar visible with One selected | Nothing (label “One can't split”) |
| Tap enabled **Split** button | Toolbar visible with selected value ≥ 2 | Halve selected block |
| **Escape** | No dialog | Cancel drag or clear selection |
| **Escape** / backdrop click | Dialog open | Close dialog (native cancel / backdrop listener) |
| Any pointer/key input | First use | Unlock Web Audio |

### 15.2 localStorage schema

```json
{
  "seenHelp": true,
  "bestValue": 100,
  "settings": {
    "voice": true,
    "voiceEngine": "tts",
    "sfx": true,
    "numerals": true,
    "reduceMotion": false
  }
}
```

Key: `magicMirror.v1`.

### 15.3 Toast catalogue

| Situation | Text | Duration |
|---|---|---|
| Copy 100 attempted | “One Hundred is already the biggest block of all!” | 4.2 s |
| Copy on a mat already at total 100 | “The mat is full — it already holds 100 blocks. Merge your blocks to make One Hundred, or start again.” | 4.2 s |
| Copy would exceed 100 from a lower total | “Too many for the mat! `n + n = nextTotal`, and the mat only holds 100. Try splitting `n` into smaller pieces.” | 4.2 s |
| Successful copy fills the mat to total 100 (value < 100) | “The mat is full — 100 blocks! Merge them all to make One Hundred.” | 3.8 s |
| Double-tap on One | “One is already a single block — there's nothing to knock off.” | 2.2 s |
| Manual update check finds nothing | “Magic Mirror is up to date.” | 2.6 s |
| Manual update check cannot reach the network | “Couldn't check for updates right now. You might be offline.” | 3.4 s |
| Manual update check without a service worker (debug helper only) | “Updates aren't available in this preview.” | 2.6 s |
| Update found from an installed-app tap | “Updating Magic Mirror…” | 2.6 s (followed by reload) |
| Applying an update fails | “Couldn't update right now. Check the connection and try again.” | 3.8 s |
| App just installed (existing) | “Magic Mirror is installed. Open it any time from your home screen.” | 4.2 s |

Toasts are hidden by the next successful action, reset, debug reset, or when their timer expires. While a toast is visible, the camera's top padding grows to clear it (and returns when it hides), so the auto-framed content is not covered; showing or hiding any toast (including update toasts) requests a camera fit unless a block is being held.

### 15.4 SFX and voice call sites

| Trigger | SFX | Voice |
|---|---|---|
| Any enabled HTML button click | `tap` | — |
| Select / deselect block | `select` / `deselect` | — |
| Copy begins / reveals | `copy` / `pop` | `speakNumber(value)` at reveal |
| Refused copy or double-tap One | `deny` | — |
| Merge begins / reveals | `merge` / `pop` | `speakNumber(resultValue)` at reveal |
| Split begins / reveals | `split` / `pop` | `speakSplit(lowValue, highValue)` |
| Knock-off begins / reveals | `split` / `pop` | `speakSplit(remainderValue, 1)` |
| Merge result 100 | `pop` + `fanfare` | `speakCelebration()` |

### 15.5 Override definition example

```js
// src/layout-overrides.js
export const LAYOUT_OVERRIDES = {
  14: {
    rows: [
      "gg..",
      "ggww",
      "wwww",
      "wwww",
    ],
    palette: {
      g: "#42d117",
      w: { fill: "#ffffff", outline: "#e52432" },
    },
    accent: "#e52432",
  },
};
```

This defines 14 cells: 4 green, 10 white with red outline, forming a 4×4 shape whose top-left is 2×2 green. Geometric face anchor centers the face on the top row pair. `npm test` validates the count, tokens and colours.
