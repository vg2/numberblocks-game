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

/**
 * Shared dimensions for the Three.js prototype. World (x, y) lies on the flat
 * mat at 3D (X = x, Z = y); these describe how tall and deep a standing block
 * is in 3D space.
 */
export const SCENE3D = Object.freeze({
  /** Gap between the mat surface and the bottom row of cells. */
  feetLift: CELL * 0.12,
  /** Depth of the standing cube body toward the viewer. */
  thickness: CELL * 0.52,
  /** Face size of one body cube; the rest of the cell pitch is the gap. */
  cellSize: CELL * 0.93,
  /** How high a held block floats above the mat while dragging. */
  dragLift: CELL * 0.34,
});

/** Dimensions of the standing 3D mirror built in render3d.js. */
export const MIRROR_3D = Object.freeze({
  standHeight: 78,
  frameWidth: 332,
  frameHeight: 334,
  frameDepth: 30,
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
