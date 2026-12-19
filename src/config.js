// Core constants shared by the browser game and the Node tests.

export const MAX_TOTAL = 100;

/** One unit cell, in world pixels. */
export const CELL = 72;

/** The region blocks may occupy. The camera may show a little beyond it. */
export const WORLD = Object.freeze({
  cols: 30,
  rows: 18,
  width: 30 * CELL,
  height: 18 * CELL,
  margin: 26,
});

/** Visual bounds of the standing mirror, centred horizontally near the top. */
export const MIRROR = Object.freeze({
  x: WORLD.width / 2,
  y: 300,
  width: 348,
  height: 392,
  triggerPad: 46,
});

export const MIRROR_BOUNDS = Object.freeze({
  minX: MIRROR.x - MIRROR.width / 2,
  minY: MIRROR.y - MIRROR.height / 2,
  maxX: MIRROR.x + MIRROR.width / 2,
  maxY: MIRROR.y + MIRROR.height / 2,
});

/** Dropping any part of a block inside this rectangle targets the mirror. */
export const MIRROR_ZONE = Object.freeze({
  minX: MIRROR_BOUNDS.minX - MIRROR.triggerPad,
  minY: MIRROR_BOUNDS.minY - MIRROR.triggerPad,
  maxX: MIRROR_BOUNDS.maxX + MIRROR.triggerPad,
  maxY: MIRROR_BOUNDS.maxY + MIRROR.triggerPad,
});

export const START_POSITION = Object.freeze({
  x: WORLD.width / 2,
  y: 770,
});

/**
 * Floating numberlings: a black numeral hovering just above each character.
 * `headroom` is how much extra vertical room camera fitting allows above a
 * block; the free-spot gap below is chosen so neighbours leave room for it.
 */
export const NUMBERLING = Object.freeze({
  fontSize: CELL * 0.48,
  headroom: CELL * 0.55,
  bob: 2.8,
  lift: 0.6, // gap above the block as a multiple of fontSize (before bobbing)
});

export const TIMING = Object.freeze({
  reflowMs: 480,
  copyMs: 620,
  splitMs: 440,
  knockMs: 440,
  popMs: 320,
  fitMs: 420,
  hintDelayMs: 3200,
  doubleTapMs: 400,
});
