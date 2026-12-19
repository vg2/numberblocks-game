# Magic Mirror Numbers — Game Specification

**Status:** Implemented, version 1.0.0  
**Spec date:** 2026-12-19  
**Primary target:** 10-inch Android tablet, landscape, touch input, Chrome  
**Project:** Private, non-commercial fan game inspired by BBC *Numberblocks*. All artwork is drawn in code and all sounds/voices are synthesised at runtime; no BBC images, video, fonts, music, or voice clips are included.

---

## 1. Overview

Magic Mirror Numbers is a single-screen, open-ended number sandbox for young children. The player starts with Numberblock One and a magic mirror. By dragging blocks they can:

- copy any block at the mirror,
- merge any two blocks by dropping one onto the other,
- split a block into two roughly equal halves,
- knock one block off a number with a double-tap,
- move blocks freely around a mat.

The mat holds **100 unit blocks in total**. Copying is the only action that increases the mat total; merging, splitting and knocking one off conserve it. The game has no timer, score, losing condition, or failure state. The headline milestone is building a single block worth **100**.

Everything runs client-side: plain HTML, CSS, and JavaScript modules, Canvas 2D, Web Audio, Pointer Events, and `localStorage`. There are no runtime dependencies, no build step, no backend, no accounts, and no analytics.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Unit / cell** | One square block. Every Numberblock of value `n` is made of `n` cells. |
| **Block / character** | A Numberblock in play: `{ id, value, x, y, z }`. Its appearance comes from `layoutFor(value)`. |
| **Mat total** | Sum of `value` across every block currently in play. Always between 1 and 100. |
| **Mirror** | Fixed standing mirror near the top of the world; its drop zone copies blocks. |
| **Mirror zone** | The mirror's visual bounds expanded by 46 world pixels on every side. |
| **Numberling** | Floating black numeral hovering above every character. |
| **Accent colour** | Secondary character colour used for limbs, hands and sparkle bursts (`layout.color`). |
| **Reflow animation** | Transient cell-by-cell flying animation used by merge, split and knock-off. |
| **fx** | The single active action animation. While `fx` exists, canvas input is locked. |

---

## 3. Running and Testing

### Commands

```bash
npm start   # python3 serve.py  -> http://0.0.0.0:8765
npm test    # node --test      -> 69 tests
```

- `serve.py` is a zero-dependency Python 3 threaded static server. Defaults: `--bind 0.0.0.0`, `--port 8765`. It sends `Cache-Control: no-store, max-age=0`, `Pragma: no-cache`, and `Expires: 0` so refreshes always load current files.
- `package.json` has no dependencies. `"type": "module"` lets Node load the browser ES modules directly in tests.
- Node 20 or newer is recommended for the built-in test runner.
- The currently running instance is reachable over the tailnet at `http://100.64.71.76:8765` (environment-specific address).

### Platform requirements

- A modern browser with Pointer Events, Canvas 2D, Web Audio, and `<dialog>` (Chrome/Chromium on Android is the primary target).
- Service-worker offline support, installability, and fullscreen PWA behaviour require HTTPS or `localhost`. Plain HTTP on a LAN/tailnet IP still plays fully, but does not register the service worker.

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
  - The original block keeps its `id` and moves to the left-hand slot below the mirror.
  - The twin gets a new id and starts on the right-hand slot below the mirror. It visually emerges from the mirror.
  - Both slots are chosen with `findFreeSpot`; the twin ignores the original block (which is currently at the mirror) and treats the original's new slot as occupied.
  - The copy animation locks input until it finishes.
- On refusal:
  - The block is parked at its nearest free spot outside the mirror zone.
  - The mirror gets an amber denied tint and shake (shake skipped under Reduce Motion), and the `deny` sound effect plays.
  - Selection and toolbar are cleared; the camera refits.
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
7. Smoothly refits the camera (snaps under Reduce Motion).
8. Keeps `bestValue`, settings, and `seenHelp`.

Pressing **Keep playing**, Escape, or clicking the backdrop closes the reset dialog without changing state.

### 4.10 Selection

- A single tap on a block selects it; tapping it again after the double-tap window (or on an already selected block as a separate tap) deselects it. Tapping empty background, starting a background pan/pinch, pressing Escape, opening any dialog, or completing any action also clears selection.
- Selecting a block **never moves the camera**. This keeps the second tap of a double-tap on the same screen position and avoids motion on every tap.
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
- Active gesture is one of `null`, `'drag'`, `'pan'`, or `'pinch'`.
- While `fx` is active or any dialog is open, canvas `pointerdown` is ignored. The HUD/toolbar remain visually present; toolbar Split is disabled during animation.
- Active pointer IDs are captured on the canvas. On `window.blur` or tab hidden, any gesture is cancelled and a dragged block returns to its pre-drag position/z.

### 5.2 Hit testing and picking a block

- On `pointerdown`, the screen point is converted to world coordinates with the current camera.
- `blockAtPoint` checks every block's footprint rectangle:
  - inflated by at least 8 world px;
  - additionally inflated so the screen-space hit area is at least **58 CSS px** on the smaller axis, even when zoomed out far (`extra = max(0, (58 / camera.zoom − min(width, height)) / 2)`).
- The topmost block by `z` wins; if z values tie, the block with the nearest centre wins.

### 5.3 Dragging a block

1. Pointer down on a hit block starts a pending drag. The block's live position, z, and the current selection are recorded; the block is drawn lifted immediately. The camera does not move.
2. Movement below **7 CSS px** from the start point is ignored (a tap).
3. Once movement reaches 7 CSS px:
   - `drag.moved = true`, last-tap history is cleared, the block is brought to front (`z = nextZ`), and if a different block was selected the toolbar switches to the dragged block.
   - The block centre follows the pointer while preserving the screen-pixel grab offset computed at pointer-down, so it stays under the finger even if the camera is still gliding.
   - Its centre is clamped to the world with `WORLD.margin = 26`: the whole footprint stays inside `[26, width−26] × [26, height−26]`.
4. Every move recomputes the current drop target (section 5.5).
5. On release (or pointer cancel):
   - `pointercancel` restores the block's origin position/z and previous selection; no action is performed.
   - On `pointerup`, the position/targets are recomputed from the release point.
   - Mirror drop → copy attempt (success or refusal).
   - Else merge target → merge.
   - Else → park at the nearest free spot; selection clears; camera auto-fits.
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

- Mirror target → mirror glows gold with sparkles and a plus sign; if copy budget is insufficient, the mirror glows amber instead.
- Merge target → target block gets a teal pulsing outline and scales up by 3.5%.
- No target → no ring.

### 5.6 Background navigation

- **One finger on empty background** starts a pan after 7 CSS px total movement. Pan moves `cameraGoal` opposite the finger delta (`x −= dx / zoom`, `y −= dy / zoom`), clamped to world centre bounds. Panning clears any selection. A background tap without movement deselects.
- **Two fingers on empty background** start a pinch. The midpoint and distance between the two pointers are captured at pinch start. On movement:
  - `zoom = clamp(startZoom × currentDistance / startDistance, fitZoom, maxZoom)`;
  - the world point that was under the starting midpoint stays under the current midpoint, then the camera is clamped.
  - Pinch clears selection and sets manual-view mode.
- If one finger lifts during a pinch, the remaining finger continues as a pan with movement already flagged.
- A third background finger is ignored while two are tracked.
- **Mouse wheel** zooms around the cursor with factor `exp(−deltaY × 0.0015)`, clamped to the same limits. Wheel is ignored during `fx` or while a dialog is open.
- Manual panning and zooming set `userAdjustedView = true`. Selection changes and hints do not alter the camera. The next game action, the **Fit view** button, a reset, or a window resize returns to automatic fit. Toast show/hide can also re-fit when in auto mode.

### 5.7 HUD and toolbar controls

| Control | Location | Behaviour |
|---|---|---|
| **Fit view** | HUD top right, crosshair icon | Sets auto-fit mode and smoothly fits mirror + blocks + numberling headroom + padding. |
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
- **Tab hidden:** active canvas gestures are cancelled; when visible again, the frame timestamp is reset to avoid a large `dt`.
- **Window resize / orientationchange / visualViewport resize:** active gestures are cancelled, canvas backing store is resized (DPR capped at 2), and the camera snaps to a fresh auto-fit.
- **Frame loop:** `requestAnimationFrame`; `dt` is capped at 50 ms. Rendering continues behind open dialogs.

### 5.9 Feedback events summary

| Event | Visual | Sound | Voice | Other |
|---|---|---|---|---|
| Select block | Amber pulsing ring + sparkle; toolbar slides up | `select` | — | Camera stays still |
| Deselect block | Ring/toolbar disappear | `deselect` | — | — |
| Block tap (first of a double-tap) | Same as select/deselect | `select`/`deselect` | — | Arms a 400 ms double-tap window |
| Copy accepted | Block glides left, twin emerges from mirror (delayed 140 ms), sparkles, pop scales | `copy` then `pop` | Number name of copied value at finish | Budget HUD updates immediately |
| Copy refused | Amber mirror pulse/shake, block parks outside zone, toast | `deny` | — | Toast 4.2 s |
| Merge | Source cells fly to result; result pops; sparkle burst | `merge` then `pop` | Result number name; at 100, celebration line | Best value may update |
| Split | Target-coloured cells fly into two blocks; both pop; sparkles | `split` then `pop` | Two resulting number names, low then high | — |
| Knock one off | Target-coloured cells fly into `n−1` and `1`; both pop; sparkles | `split` then `pop` | Two resulting number names, remainder then One | — |
| Double-tap One | One selected; toast | `deny` | — | No state change |
| 100 made | Confetti, crown sparkles, 100 dialog | `fanfare` | “one hundred — yay!” | Best 100, celebration flag |
| Reset | New One, camera refits | — | Active voice stopped | Record/settings persist |
| Idle with single One | Dotted curved arrow from One to mirror with star and arrowhead | — | — | Appears after 3.2 s idle |
| Button clicks | Press animation | `tap` | — | — |

---

## 6. Camera and Playfield

### 6.1 World geometry

| Constant | Value | Notes |
|---|---|---|
| `CELL` | 72 world px | Unit block size; characters are sized in whole cells. |
| `WORLD` | 30 × 18 cells = 2160 × 1296 world px | Logical region blocks may occupy. |
| `WORLD.margin` | 26 world px | Blocks must stay this far inside the world bounds. |
| `MIRROR.x, y` | 1080, 300 | Standing mirror centre (top-centre of world). |
| `MIRROR.width, height` | 348 × 392 | Visual frame + stand bounds. Visual bounds: x 906–1254, y 104–496. |
| `MIRROR.triggerPad` | 46 world px | Drop-zone padding on every side. |
| `MIRROR_ZONE` | x 860–1300, y 58–542 | Generous mirror target rectangle. |
| `START_POSITION` | (1080, 770) | One's initial position. |
| `PLACEMENT_GAP` | `CELL × 0.54 = 38.88` | Default gap between resting blocks; sized to fit a numberling + bob. |
| Numberling | font `CELL × 0.48 = 34.56`, headroom `CELL × 0.55 = 39.6`, bob ±2.8, lift `0.6 × font` | See section 8.7. |

The world is a soft-edged play mat drawn with a rounded translucent panel and a dot grid at cell spacing. The camera centre is clamped to `[0, world.width] × [0, world.height]`, so the view can show a little of the background beyond the mat edge but cannot be panned away entirely. Blocks cannot leave the world.

### 6.2 Camera model

The camera stores `{ x, y, zoom }` where zoom is CSS pixels per world pixel:

```
screenX = (worldX − cam.x) × cam.zoom + viewport.width / 2
screenY = (worldY − cam.y) × cam.zoom + viewport.height / 2
```

`camera` is the currently rendered camera; `cameraGoal` is the target it glides toward.

### 6.3 Automatic fit

`computeFitGoal()`:

1. `bounds = contentBounds(state.blocks, 34)`:
   - starts with the mirror visual bounds expanded by 34;
   - unions each block's footprint expanded by 34 on left/right/bottom and by `34 + NUMBERLING.headroom` on top.
2. Padding:
   - top = `max(64, hud.getBoundingClientRect().bottom + 10)`;
   - if a toast is visible: top = `max(top, toast.getBoundingClientRect().bottom + 12)`;
   - bottom = 24;
   - sides = 24 (12 when viewport width < 640).
3. `fitCamera(bounds, viewport, padding, { maxFitZoom: 1.35 })`:
   - `zoom = max(0.05, min(availableWidth / boundsWidth, availableHeight / boundsHeight, 1.35))`;
   - the bounds centre is placed at the centre of the padded available rectangle;
   - the resulting camera centre is clamped to world bounds.
4. `fitZoom` is updated to the resulting zoom. Manual zoom is limited to `[fitZoom, min(3.2, max(2, fitZoom × 3.6))]`.

Automatic fit is triggered by:

- initial load (snaps),
- starting any copy, merge, split, knock-off, park or copy-refusal,
- reset (smooth unless Reduce Motion),
- **Fit view** button,
- window/orientation/viewport resize (snaps),
- showing or hiding a toast while `userAdjustedView === false` and no `fx` is active.

It is **not** triggered by selection, hint visibility, or manual pan/pinch/wheel. Camera glide uses `1 − exp(−dt × 9.5)`; Reduce Motion snaps `camera` directly to `cameraGoal`. When within 0.25 world px and 0.0004 zoom of the goal, the camera snaps to it.

### 6.4 Edge auto-pan while dragging

When a block is being dragged, has moved, and the current camera zoom is more than 3% above `fitZoom`, holding the pointer within 58 CSS px of a viewport edge pans `cameraGoal` in that direction at up to 600 CSS px/s, scaled by proximity to the edge. The dragged block keeps following the finger because its grab offset is preserved in screen pixels.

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

### 8.1 Canvas setup

- `<canvas id="stage">` fills the viewport (`position: absolute; inset: 0`), DPR = `min(2, max(1, devicePixelRatio))`.
- Backing store is `round(cssWidth × DPR) × round(cssHeight × DPR)`.
- Each frame: background fill in device pixels, then world transform `(DPR × zoom, 0, 0, DPR × zoom, DPR × (W/2 − cam.x × zoom), DPR × (H/2 − cam.y × zoom))`.
- Background: CSS-like linear gradient from warm cream through pale blue to lavender; inside the world a rounded play-mat overlay with a subtle dot grid at cell centres.

### 8.2 Drawing order

1. Background (gradient + mat + dot grid)
2. Idle hint arrow
3. Mirror
4. Blocks in ascending `z` order (skipping hidden and dragged blocks):
   - selected/merge-target ring behind the character;
   - per-cell ground shadow;
   - arms and hands;
   - feet;
   - body cells;
   - face (generic, One special, or 100 special);
   - celebration crown sparkles for 100;
   - numberling;
   - selected sparkle accents.
5. Active fx:
   - `reflow` flying cells;
   - `copy` flying characters.
6. Particles.
7. Dragged block, drawn last above everything (lifted scale 1.055, larger shadow, no selection ring).

### 8.3 Mirror

Drawn in local coordinates around `(MIRROR.x + shake, MIRROR.y)`:

- Soft floor shadow ellipses; gold stand neck and base with brown outlines and highlights.
- Purple gradient arch frame (rounded top, flat bottom) with dark indigo outline and dotted gold side ornaments.
- Gradient glass (pale cyan to lavender) clipped to the arch, with moving diagonal sheen bands (static under Reduce Motion), inner lower glow, central sparkle star cluster with twinkle, and small surrounding stars.
- Gold glass lip and inner dark-gold inset line.
- Gold four-point star finial at the top with pulse; small sparkles on frame shoulders.
- States:
  - `highlight === 'copy'`: pulsing gold halo around frame, orbiting sparkles, warm yellow glass tint, ring and plus sign in the glass.
  - `highlight === 'blocked'`: pulsing amber halo and orange tint.
  - `flash` (after successful copy): white glass flash, gold halo, sparkles; decays at 2.8/s.
  - `denied` (after refused copy): amber halo/tint; decays at 2/s.
  - `shake`: horizontal sine offset (up to ~16 world px) over 0.4 s; suppressed under Reduce Motion.

### 8.4 Cells

`drawCell(ctx, x, y, size, fill, outline)`:

- `edge = outline ?? shade(fill, −0.34)`, `depth = outline ? shade(outline, −0.28) : edge`.
- Lower rounded extrusion (6.5% of cell height) filled `depth` gives a chunky block feel.
- Top face rounded rectangle filled `fill`, stroked `edge` (line width ≈ 5.5% of size, minimum 2.6).
- Glossy white highlight near top-left; bottom-right clipped dark ellipse overlay.
- Cell size is `CELL − GAP` with `GAP = CELL × 0.07 = 5.04`; radius 20% of cell size.

### 8.5 Characters: limbs, faces and numberlings

- Character local origin is the centre of its bounding grid. `halfW = cols × CELL / 2`, `halfH = rows × CELL / 2`.
- **Limbs** use the layout accent colour:
  - Arms are drawn behind cells with a dark accent stroke and lighter accent hand circles. Reach and hand size grow with block width (`growth = clamp(halfW / CELL − 1, 0, 4)`).
  - Feet are dark slate ellipses with highlights, spread wider and enlarged for larger characters.
  - Per-cell ground shadows follow the cell silhouette rather than a bounding box.
- **Generic face** (all values except 1 and 100):
  - Face region from `faceAnchor`; widths 1 or 2 cells. `faceGrow = clamp(cols / 4.5, 1, 1.35)` for values ≥ 11 (larger faces on wide blocks).
  - Two white eyes with dark outline, dark pupils and highlights; eye separation/radius scale with region width and `faceGrow`.
  - Blink: 4.3 s cycle with a 180 ms squash; skipped while happy/surprised. Surprised eyes are 14% taller.
  - Ink colour is chosen from the average perceived lightness of the actual cells under the face: lightness > 0.58 → dark `#1f2937`, else white. This keeps faces readable on white, pale, grey and rainbow cells.
  - Mouth: default smile curve (line width 5.6 × weight); happy open mouth (dark maroon fill, pink tongue, stroke) during the first 600 ms after a block pops (`popStart`) and for other happy calls; surprised small open oval while dragging. Rosy translucent cheeks appear only when face-cell lightness > 0.35.
  - Expression sources: `happy` true when `time − popStart < 600 ms`; `surprised` true while dragging; fx copy passes both false.
- **One special face** (`value === 1`):
  - A single large white circular eye (radius `0.30 × CELL`) with a thick dark-red rim `#6b1117`, inner warm ring, dark pupil (radius 46% of eye) with highlight, centred on the anchor cell.
  - Blinks by vertically squashing the eye and pupil.
  - Small mouth below with dark ink `#4a1015`; supports normal/happy/surprised mouths.
- **One Hundred special face** (`value === 100`):
  - One large white rounded-rectangle eye (3.6 × 2.9 cells, corner radius up to 0.62 cell) centred at local `(0, −0.82 CELL)`, with a thick plum rim `#5c1433` (line width 0.16 cell), soft inner border, and a large round pupil (radius 0.56 cell) with highlights.
  - Blinks by squashing the rounded rectangle and pupil around the eye centre.
  - Wide smile below (half-width 0.88 cell, stroke weight 1.65), using white ink; happy/surprised mouths supported.
- **Numberlings**:
  - Present above every character (1–100) when `settings.numerals` is true; the old in-block number badges were removed so numbers are not duplicated.
  - Black `#111111` bold text (`900` weight, rounded sans stack) at `fontSize = 0.48 × CELL = 34.56` world px, horizontally centred on the shape.
  - Local y = `−halfH − fontSize × 0.6 + bob`, where `bob = sin(time × 2.4 + phase) × 2.8` world px (`phase` from block id hash); bob is 0 under Reduce Motion. A white halo stroke (0.16 × font) sits behind the black fill.
  - Drawn inside the block's transform, so it scales with the character, moves with dragging, follows fly-in/fly-out copy animations, and pops with new blocks. It is omitted in merge/split/knock reflow while source blocks are hidden; new blocks reveal with their numberlings at completion.
  - Camera fit and default placement gap reserve room for numberlings (section 6.3 and 6.1).
  - When numberlings are off, no digits are drawn on or above characters; the Settings record and dialog title still show numbers.

### 8.6 Copy and reflow animations

- **Copy** (`type: 'copy'`, duration `TIMING.copyMs = 620 ms`, reduced 180 ms):
  - Item 1: original block from its mirror-drop position to its left-hand slot, delay 0, start scale 1.
  - Item 2: twin from `(MIRROR.x, MIRROR.y + 14)` to its right-hand slot, delay 0.14, start scale 0.3.
  - Position eased with ease-in-out cubic plus a 28-world-px vertical arc (none under Reduce Motion); twin scales with ease-out cubic.
  - Both real blocks are hidden during the flight; at completion they are revealed with `popStart = performance.now()`.
- **Reflow** (`type: 'reflow'`, kinds `'merge'`, `'split'`, `'knock'`):
  - Each item `{ from, to, fill, outline }` is a cell centre interpolation.
  - Duration: merge `TIMING.reflowMs = 480 ms`; split `TIMING.splitMs = 440 ms`; knock `TIMING.knockMs = 440 ms`; reduced motion uses 160 ms for all.
  - Cells lift along a sine arc of `0.42 × CELL` (0 under Reduce Motion) and scale from 0.88 to 1.0.
  - Source colours: merge cells fly in the source blocks' fills/outlines; split and knock cells fly in the target blocks' fills/outlines.
- **Pop**: after reveal, blocks scale up by 7% in a sine hump over 0.36 s (skipped under Reduce Motion).

### 8.7 Particles

- `star`: four-point star, rotates, shrinks/fades with life.
- `dot`: shrinking circle.
- `confetti`: small rounded rectangles with gravity, drag, rotation and flutter; only used for the 100 celebration (160 pieces at full motion; replaced by a sparkle burst under Reduce Motion).
- Sparkle burst counts: copy reveal 10 per block (spread `min(width,height) × 0.36`), merge 15 (spread `min(width,height) × 0.34`), split/knock 6 per block (spread 24), 100 crown/celebration as above. Reduce Motion cuts star/dot burst counts to 40%.
- Particles are simulated in world coordinates with velocity, drag, gravity, rotation and finite life, and are cleared on reset.

### 8.8 Idle hint

- Shown only when all are true: exactly one block, its value is 1, no drag, no `fx`, no selected block, no open dialog, `celebrateHundred === false`, and at least `TIMING.hintDelayMs = 3200 ms` since the last interaction.
- Draws a dotted curved purple arrow from above One to just below the mirror, with a pulsing gold star at the start and an arrowhead pointing toward the mirror. Dash offset animates unless Reduce Motion is on.
- Alpha fades in at rate 4.2/s and out at 9/s; snaps under Reduce Motion. It fades out immediately (target 0) while a drag, animation, selection or dialog is active.

---

## 9. Audio and Voice

### 9.1 Audio engine

- Entirely Web Audio; no audio files. `AudioContext` is created lazily on the first user gesture via `installAudioUnlock(window)` (capture-phase `pointerdown`/`keydown`), and resumed if suspended.
- Graph: master gain (`0.85`) → destination. Separate buses: SFX (`0.62`) and Voice (`0.92`), each gain-muted smoothly with `setTargetAtTime` when toggled in Settings.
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

Implemented in `src/voice.js` using pure data tables from `src/number-words.js`.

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
  - `stopVoice()` — fades the active utterance (used on mute/reset).
- **Limitations:** this is a characterful formant synthesiser, not a clone of the show's voice actors. Android TTS is not used. Voice character/volume is isolated in `voice.js` for tuning; the public `speak*` functions leave room for recorded clips later.

---

## 10. UI, Settings, Persistence and Dialogs

### 10.1 Page layout

- Full-viewport canvas behind all overlays.
- **HUD** top bar:
  - left: brand pill with purple star mark and “Magic Mirror”;
  - centre: budget meter pill with “On the mat” label, horizontal fill bar (teal → indigo → purple gradient; gold when full), and `total / 100` text; ARIA `role="meter"` with `aria-valuemin=0`, `aria-valuemax=100`, updated `aria-valuenow` and label “Blocks on the mat: N of 100”;
  - right: three 48 px circular buttons — Fit view, Settings, Start again (warm orange styling).
- **Selection toolbar** bottom-centre with rounded pill background, slide-up/fade transition, disabled/enabled Split button.
- **Toast** top-centre below the HUD, dark rounded pill, `role="status"`, `aria-live="polite"`.
- Dialogs use native `<dialog>` with backdrop blur, rounded cream sheets, responsive widths, and focus handling. Open dialog count gates canvas input.

### 10.2 Dialogs

| Dialog | Opened by | Contents / actions |
|---|---|---|
| **How to play** | First run automatically (if `seenHelp` false); Settings → How to play | Title “Magic Mirror”; four icon/tile steps: copy at mirror (1→1+1), merge (2+1→3), take apart (8→7+1, text mentions Split halving and double-tap knock-off), fill the mat (100). Fineprint explains no timer/losing, Start again, Settings. Single button “Let's play” (first run) or “Got it” (reopened). Closing sets `seenHelp = true` and saves. |
| **Settings** | HUD sliders button | Kicker “For grown-ups”, title “Settings”; four switch rows: Character voices, Sound effects, Numberlings, Reduce motion. Record line “Biggest block so far: X” (plus “— you made One Hundred!” when `celebrateHundred`). Buttons: How to play, Done. |
| **Reset confirmation** | HUD reset button | “Start again from One?” / “Everything on the mat will go back to a single One. Nothing else changes.” Buttons: Keep playing (safe default focus), Start again. |
| **100 celebration** | Merge producing 100 | Gold 100 badge, kicker “Amazing!”, title “You made One Hundred!”, descriptive line. Buttons: Play with 100, Start again. Backdrop click acts like Play with 100. |

### 10.3 Settings behaviour

| Setting | Internal key | Default | Effect |
|---|---|---|---|
| Character voices | `settings.voice` | true (or saved) | Voice bus target volume; turning off calls `stopVoice()` and mutes voices. |
| Sound effects | `settings.sfx` | true | SFX bus target volume; turning on plays a short select confirmation. |
| Numberlings | `settings.numerals` | true | Draws/hides the floating black number above every character. |
| Reduce motion | `settings.reduceMotion` | `prefers-reduced-motion` at first run | Camera snaps instead of gliding; copy/reflow durations shortened (180/160 ms); no confetti (replaced with a small sparkle burst); no numberling bob; no mirror shake; hint alpha snaps; CSS transitions/animations reduced via the media query. |

All settings write immediately to `localStorage`.

### 10.4 Saved profile

- Key: `magicMirror.v1`.
- Saved shape: `{ seenHelp: boolean, bestValue: integer 1..100, settings: { voice, sfx, numerals, reduceMotion } }`.
- Loaded at startup with validation/fallbacks; `reduceMotion` defaults to the OS `prefers-reduced-motion` value if no profile exists. Unreadable or invalid data falls back to defaults with a console warning.
- Reads/writes are wrapped in try/catch; storage failure never blocks play.
- Not saved: current blocks/positions, selection, current total, particles, made-number history, sound context state. A reload always starts from One. Best record and settings persist across resets, reloads and new sessions.

### 10.5 Responsive layout

- Tablet landscape (e.g. 1280×800 CSS, DPR 2) is the primary composition.
- Budget label hides below 900 px width, then brand name hides below 760 px; icon buttons shrink to 44 px, budget track narrows; help steps stack on narrow widths (≤ 560 px); dialog max-height scrolls on very short screens; fineprint hides at ≤ 560 px height.
- HUD stays within the viewport down to 412 px CSS width (tested).
- HUD respects safe-area insets; text and icons scale in `rem`/fluid units.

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

- Cache name: `magic-mirror-v3`.
- Precache list: `./`, `./index.html`, `./styles.css`, `./manifest.webmanifest`, three icons, and all 11 `src/*.js` modules (`audio`, `camera`, `config`, `layout-overrides`, `layouts`, `main`, `number-words`, `placement`, `render`, `rules`, `voice`).
- Install: `cache.addAll(ASSETS)`, then `skipWaiting()`. Activate: delete caches not matching the current name, then `clients.claim()`.
- Fetch (same-origin GET only): network-first using `fetch(request, { cache: 'no-cache' })` so a fresh online deploy is revalidated; successful responses are cloned and written back to the current cache. On failure, serve `caches.match(request)`; if that misses and the request is a navigation, serve cached `./index.html`; otherwise `Response.error()`. Cross-origin requests and non-GET requests are not intercepted.
- Registration conditions (`registerServiceWorker`): skipped when `?debug=1` or `?nosw`; requires `navigator.serviceWorker`, protocol `http:`/`https:`, and for `http:` requires hostname `localhost` or `127.0.0.1`. Registered on `window.load`; failures are logged as warnings.
- Bumping the cache name is required when changing the precache asset list; existing assets are refreshed online by the network-first strategy.

### 11.3 Server

`serve.py` (used by `npm start`) is a threaded `SimpleHTTPRequestHandler` subclass serving the project directory with no-store headers. Defaults bind all interfaces (`0.0.0.0`) on port 8765. CLI: `--port`, `--bind`. No TLS; for PWA install/offline over a network use an HTTPS static host or `tailscale serve`, or play over plain HTTP on a LAN/tailnet without installability.

---

## 12. Architecture and Implementation

### 12.1 File map

```text
index.html                HUD, dialogs, inline SVG icon sprite, help/settings markup
styles.css                responsive UI, dialogs, switches, toolbar, toast, animations
serve.py                  no-store static server, 0.0.0.0:8765 default
manifest.webmanifest      PWA metadata
sw.js                     network-first offline cache (magic-mirror-v3)
icons/                    generated PNG app icons
package.json              scripts (test, start); no dependencies
README.md                 user-facing setup, controls, customization, test notes
spec.md                   this document

src/
  config.js               constants: budget, world/mirror geometry, numberlings, timings
  layout-overrides.js     user-editable custom layout table (empty by default)
  layouts.js              show layouts 1-20, palette/parser, overrides, 21-100 generator, face anchors
  rules.js                pure state operations and validation
  placement.js            footprints, mirror/merge targeting, free-spot search, content bounds, hit testing
  camera.js               fit, clamp, pan, zoom-around-point, interpolation
  render.js               all canvas drawing: background, mirror, cells, characters, fx, particles, hint
  main.js                 bootstrap, input gestures, actions, animations, camera loop, UI/dialog wiring, audio/voice calls, debug API
  number-words.js         number names, word→phoneme tokens, vowel/consonant tables, pause duration
  audio.js                Web Audio graph, SFX synthesis, category buses, unlock helper
  voice.js                formant voice profiles, token scheduler, speakNumber/speakSplit/speakCelebration/stopVoice

tests/
  camera.test.mjs         8 tests
  layouts.test.mjs        23 tests
  number-words.test.mjs   6 tests
  placement.test.mjs      15 tests
  rules.test.mjs          17 tests
```

### 12.2 State and data flow

- `main.js` owns mutable runtime state:
  - `state` — logical game state from `rules.js` (`blocks`, `nextId`, `nextZ`);
  - `selectedId`, `lastTap`, `drag`, `gesture`, `pinch`, `backgroundPointers` (input);
  - `hiddenIds`, `fx`, `particles` (animation/effects);
  - `mirrorState` (`highlight`, `allowed`, `flash`, `denied`, `shake`, `shakeLeft`);
  - `camera`, `cameraGoal`, `fitZoom`, `userAdjustedView`;
  - `hintAlpha`, `lastInteractionAt`;
  - `celebrateHundred`, `pendingHundredDialog`;
  - DOM/settings state, `settings`, `seenHelp`, `bestValue`.
- Pure functions in `rules.js` produce new state objects; `main.js` only replaces `state` and decorates created blocks with `popStart` when revealed. During an active drag, the dragged block's `x/y` are mutated live for rendering/layout; the next rules operation reads those positions and returns fresh block objects.
- A single `requestAnimationFrame` loop computes `dt` (capped at 50 ms), calls `update(dt, now)` (camera glide, edge auto-pan, fx progress, particles, mirror effect decay, hint alpha), then `draw(now)`, which assembles a frame description and calls `renderScene`.
- `renderScene` reads only from the frame object; it never mutates game state except through canvas drawing.
- All animations are time-based and use `performance.now()` for `popStart`/tap timestamps.

### 12.3 Action orchestration in `main.js`

Each action is a `perform*` function:

1. **performCopy(blockId)**
   - Guards: block exists, no `fx`.
   - `hideToast`, clear `lastTap`.
   - Computes left/right free spots below the mirror (`y = MIRROR_BOUNDS.maxY + 60 + height/2`; left centre `MIRROR.x − width/2 − 28`; right centre `MIRROR.x + width/2 + 28`), ignoring the dragged block; uses the original's new spot as an extra blocker for the twin.
   - Calls `copyBlock`; replaces state; validates. Clears selection/toolbar, updates budget, hides both created ids, sets mirror flash, auto-fits, plays `copy`, sets `fx = copy` with items and optional full-mat toast, resets hint/idle timer.
2. **performMerge(idA, idB)**
   - Guards distinct existing blocks, no `fx`.
   - Weighted desired centre; free spot ignoring both. Captures source cell visuals before merging. Calls `mergeBlocks`; validates.
   - Maps source cells (A then B) to target cells of the merged layout; hides merged id; clears selection; updates HUD; auto-fits; plays `merge`; sets `fx = reflow/merge`.
3. **performSplit(blockId)**
   - Guards block value ≥ 2, no `fx`.
   - Computes low/high sizes and desired side-by-side spots around the block; free spots sequentially. Captures source cell visuals. Calls `splitBlock`; validates.
   - Maps source cells to low/high target cells (target fills/outlines). Clears selection; updates HUD; auto-fits; plays `split`; sets `fx = reflow/split`.
4. **performKnockOff(blockId)**
   - Same structure as Split, but values are `block.value − 1` and `1`, calls `knockOneOff`, and sets `fx = reflow/knock`.
5. **parkBlock(blockId)**
   - Finds nearest free spot around the current position ignoring the block, updates its position, clears selection, auto-fits.
6. **refuseCopy(block, preview)**
   - Calls parkBlock; clears selection; sets mirror denied, shake (unless reduced motion); plays `deny`; shows refusal toast.

### 12.4 Animation completion (`finishFx`)

- `revealBlocks(ids, now)` clears `hiddenIds` and sets `popStart = now` on revealed blocks.
- Copy: plays `pop`, spawns sparkle bursts at both blocks, updates best, speaks the copied value, optionally shows the full-mat toast.
- Merge: plays `pop`, spawns a burst, updates best; if result is 100 → `handleHundredMade` (celebrate flag, record update, confetti, fanfare, celebration voice, queue 100 dialog); otherwise speaks the result value.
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

`contentBounds(blocks, pad, mirrorBounds)` unions the mirror bounds + pad with each block's bounds expanded by pad on left/right/bottom and `pad + NUMBERLING.headroom` on top. `clampCenterToWorld` keeps whole footprints inside the margin. `blockAtPoint` applies the 58 CSS px minimum hit rule.

### 12.6 Camera functions (`src/camera.js`)

- `worldToScreen(cam, viewport, point)`, `screenToWorld(cam, viewport, point)`.
- `fitCamera(content, viewport, padding, { maxFitZoom = 1.35 })`.
- `clampCamera(cam, { world, minZoom, maxZoom })` — clamps zoom and clamps centre to `[0, worldW] × [0, worldH]`.
- `panCamera(cam, viewport, dx, dy, limits)` — screen-pixel pan converted by zoom.
- `zoomCameraAround(cam, viewport, screenPoint, factor, limits)` — keeps the world point fixed under the cursor (tested; the game uses its own equivalent `zoomAtGoal` for wheel to operate on `cameraGoal`).
- `lerpCamera(from, to, t)`.

### 12.7 Debug API

Enabled only when the URL has `?debug=1` (also disables service-worker registration). Exposes `window.__magicMirror`:

- `snapshot()` returns: visible blocks with world and screen positions, screen dimensions, values, z; `total`; `allValues`; hidden ids; mirror world/screen coordinates; current camera, goal, `fitZoom`, `zoom`; viewport/DPR; active `fx` type/kind/progress; `selectedId`; open dialog ids; `bestValue`; `celebrateHundred`; settings; `hintAlpha`; gesture; background pointer count; pinching; drag blockId/moved; particle count; split-button visible/disabled/label.
- `setValues(values)` — test helper. Validates a non-empty array of integers 1–100 with sum ≤ 100, cancels gestures/voices, closes dialogs, clears fx/particles/selection/pending flags and rebuilds `state` from scratch. Each value is placed sequentially using `findFreeSpot` around desired points `(360 + (index % 4) × 480, 760 + floor(index / 4) × 310)`. It does not alter `bestValue`. Then updates HUD, snaps camera to fit, and returns the new snapshot. It is not used by normal gameplay.

### 12.8 Event/UI wiring

- DOM IDs: `stage` (canvas), `hud`, `budget`, `budgetFill`, `budgetText`, `toast`, `selectionBar`, `btnSplit`, `splitLabel`, `btnFit`, `btnSettings`, `btnReset`, `btnHelpClose`, `btnHowTo`, `btnSettingsClose`, `btnResetCancel`, `btnResetConfirm`, `btnHundredPlay`, `btnHundredReset`, and dialogs `helpDialog`, `settingsDialog`, `resetDialog`, `hundredDialog`.
- Settings inputs: `optVoice`, `optSfx`, `optNumerals`, `optMotion`; record line `recordText`.
- A single document click listener plays `tap` for enabled `<button>` elements.
- Dialog backdrop clicks close the dialog; all dialogs share a `close` listener that finalizes help seen-state and calls `maybeShowHundredDialog`.
- Canvas pointer listeners are non-passive for pointer events; wheel is explicitly `{ passive: false }` because it calls `preventDefault`.

### 12.9 Configuration constants reference

| Constant | Value |
|---|---|
| `MAX_TOTAL` | 100 |
| `CELL` | 72 |
| `WORLD` | 30 × 18 cells (2160 × 1296), margin 26 |
| `MIRROR` | centre (1080, 300), 348 × 392, trigger pad 46 |
| `START_POSITION` | (1080, 770) |
| `NUMBERLING` | font 34.56, headroom 39.6, bob 2.8, lift 0.6 |
| `TIMING` | reflow 480 ms, copy 620 ms, split 440 ms, knock 440 ms, pop 320 ms, fit 420 ms (declared), hint delay 3200 ms, double-tap 400 ms |
| `PLACEMENT_GAP` | `CELL × 0.54 = 38.88` |
| Fit max zoom | 1.35 |
| Manual max zoom | `min(3.2, max(2, fitZoom × 3.6))` |
| Minimum manual zoom | `fitZoom` |
| Max DPR | 2 |
| Hit target minimum | 58 CSS px |
| Drag/tap threshold | 7 CSS px |
| Edge auto-pan | 58 CSS px edge zone, 600 CSS px/s max, when zoomed > 3% above fit |
| Blink | 4.3 s cycle, 180 ms duration |
| Pop happy duration | 600 ms |
| Longest toast | 4.2 s (copy refusal) |

---

## 13. Testing and Verification

### 13.1 Automated tests (`npm test`)

69 tests, run with Node's built-in `node:test` and `node:assert/strict`; zero test dependencies.

| File | Tests | Coverage |
|---|---|---|
| `tests/layouts.test.mjs` | 23 | Every layout 1–100: cell count, bounds, portrait/square orientation, ≤10×10, fill/outline validity, caching, immutability; show shapes 1–20; colour sets 1–6/8/9; rainbow 7; Ten white/red; joined teens 11–19; exact placements for 11–19; Twenty; 21–99 composite colouring and 70s pale rainbow; 100 checkerboard; generated grid table and centred final row; palette parsing and errors; override precedence, uniform colour, palette override, invalid fallback; face anchors for 1–20, 100, generated layout, and fallback when an override breaks a pinned anchor; `defaultCellStyles` for all n. |
| `tests/rules.test.mjs` | 17 | Initial state; copy totals/ids/positions/immutability; exact 100 budget boundaries; 100 not copyable; missing blocks; merge replacement/conservation/guards; building 100; knock-one-off values, positions, immutability, every n=2..100, One refusal; split values and edge cases; bringToFront; `validateState`; 14 randomised 220-step play sequences checking invariants and copy/merge/split conservation plus the split-all → copy-to-100 → merge-to-100 dead-end test. |
| `tests/placement.test.mjs` | 15 | Block size/rect for 4 and 100; portrait base rectangles; rect overlap/area; mirror zone and centre checks including tall-block corner case; merge target picking/reach/tie-breaking; world clamping; free-spot desired-fit and avoidance; two copies near mirror; blocked-mat least-overlap fallback; crowded-mat large block; content bounds with numberling headroom; default gap vs numberling rise; topmost hit with minimum 58 CSS px hit area. |
| `tests/camera.test.mjs` | 8 | Screen/world inverse; fit across five viewport sizes; zoom cap and padded centre; initial tablet composition; clamp; pan and edge clamps; zoom-around-point invariants; camera lerp. |
| `tests/number-words.test.mjs` | 6 | Number names 0–100; every number token 1–100 known and well-formed; compound tens+units; word concatenation; phoneme table shape; diphthong glide target. |

Run with `npm test`. Test files use temporary in-memory mutations of `LAYOUT_OVERRIDES` and restore them in `finally`.

### 13.2 Browser verification performed (not committed as an automated suite)

Ad-hoc headless Chromium sessions were used during development via CDP with mouse, wheel, and emulated touch events. Verified flows include:

- First-run help, settings, reset confirmation, and 100 celebration dialogs.
- Copy One at the mirror, merge 1+1→2, copy Two, merge 2+2→4, and the same chain through 100.
- Selected Split toolbar: 16→8+8, 64→32+32, 100→50+50, 11→5+6.
- Mixed-style merges: 10+1→11, 12+8→20, 7+3→10, 10+10→20, 50+50→100 and 100 dialog start-again.
- Budget refusal: 64 copy refused (toast with 128), 32s at total 96; second 32 copy refused; full-mat refusal with 50+50; block parked outside mirror.
- Double-tap knock-off: 8→7+1, 100→99+1, real touch 6→5+1; One refused with toast; slow taps only select/deselect; first tap does not move the camera.
- 100 Ones worst-case layout and crowd drag; debug placement took ~0.1 s.
- Camera wheel zoom, background pan, Fit view, real two-finger pinch in/out, synthetic pinch clamp at fit zoom.
- Settings toggles (voices off, numberlings off, persistence across reload) and record text.
- Offline reload through the service worker after first load; `magic-mirror-v3` cache verified; offline page renders from cache.
- Numberlings visually verified above every block, following a dragged 8, and hidden/re-enabled via Settings.
- Tablet emulation 1280×800 DPR 2, portrait 800×1280, phone 412×915 HUD fit; help dialog fits without scrolling at 713 px viewport height.

### 13.3 Remaining validation

Real-device playtesting is still required for finger feel, double-tap timing tolerance for a child, audio loudness/character on tablet speakers, and long-session behaviour. A committed browser E2E test suite is not included (only pure-logic Node tests are in the repo).

---

## 14. Known Limitations and Non-Goals

### Deliberately out of scope for now

- Target challenges (“Can you make 37?”), a 100-chart collection screen, stickers, achievements, or guided levels.
- Undo/redo, save/resume of the current mat, multiple save slots.
- Accounts, cloud sync, analytics, telemetry, multiplayer, or any network API.
- Exact BBC artwork, logos, fonts, music, or voice-actor recordings; Android TTS is not used.
- Customisation UI for layouts (editing is via `src/layout-overrides.js`) or customisation UI for voice profiles.
- Split-screen or simultaneous multi-block dragging (one active drag; extra fingers ignored).

### Technical constraints and edge cases

- **Generic layouts 21–100** are algorithmic approximations, not a claim to reproduce every official arrangement. Large numbers may look tall or slightly ragged (e.g. 73 is 8×10 with 7 holes); 100 is the fixed 10×10 checkerboard.
- **Faces and limbs** are a simplified generic system plus explicit anchors for 1–20; accessories, costumes, eyebrows and multi-eye arrangements from the show are not reproduced. Only One and One Hundred have special single-eye faces.
- **Split/knock placement gap** for the two new pieces is 0.42 cell, narrower than the default resting gap; normal `findFreeSpot` clearance is still applied against other blocks. In a pathologically crowded mat, `findFreeSpot` falls back to the least-overlapping spot rather than refusing an action.
- **Double-tap ambiguity:** a quick deselect-and-reselect on the same block within 400 ms is interpreted as a double-tap knock-off. Two deliberate taps should be slower than 400 ms, or the child can deselect by tapping the background.
- **Numberlings in extremely dense scenes** (e.g. 100 Ones at minimum gap) sit between rows but can look visually busy; they are never hidden automatically. A slight bob at peak is within the reserved gap.
- **Camera:** manual zoom cannot go below the current auto-fit zoom; manual pan/zoom is discarded on the next action. The selected toolbar overlays the bottom of the canvas and does not move the camera, so it can cover the bottom edge of a block positioned at the very bottom of the viewport.
- **Audio:** voice synthesis has not been auditioned on a real tablet in this environment; it aims for characterful synthetic voices, not close actor likeness. Volume constants live in `audio.js`; voice profiles/phonemes live in `voice.js` and `number-words.js`.
- **PWA:** install prompt, offline cache, fullscreen and wake lock depend on browser support and a secure context. The no-store development server (`serve.py`) is for local/LAN/tailnet use and is not HTTPS.
- **Service worker:** the service worker itself is cached by the browser; changes to `sw.js` or the asset list require updating `CACHE_NAME` and reloading (potentially twice on first upgrade). Online asset updates are network-revalidated (`no-cache`) and written back to the active cache.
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
| Drag background one finger | Empty background | Pan after 7 px; deselect |
| Pinch two fingers | Empty background | Zoom around midpoint, clamped; deselect |
| Mouse wheel | Canvas, no dialog/fx | Zoom around cursor |
| Tap **Fit view** | HUD | Auto-fit camera |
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

Toasts are hidden by the next successful action, reset, debug reset, or when their timer expires. While visible in auto-camera mode, they reduce the available camera top padding so content stays clear.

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
