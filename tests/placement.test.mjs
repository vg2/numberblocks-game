import test from 'node:test';
import assert from 'node:assert/strict';

import { CELL, MIRROR, MIRROR_BOUNDS, MIRROR_ZONE, NUMBERLING, START_POSITION, WORLD } from '../src/config.js';
import { layoutFor } from '../src/layouts.js';
import {
  PLACEMENT_GAP,
  blockAtPoint,
  blockRect,
  blockSize,
  centerOf,
  clampCenterToWorld,
  contentBounds,
  findFreeSpot,
  findMergeTarget,
  inflateRect,
  intersectionArea,
  isCenterOnMirror,
  isOverMirror,
  rectsOverlap,
} from '../src/placement.js';

function block(id, value, x, y, z = 1) {
  return { id, value, x, y, z };
}

function fitsAt(x, y, width, height, blocks, ignoreIds, extraRects = [], gap = PLACEMENT_GAP) {
  // Matches findFreeSpot: the candidate footprint is widened by gap / 2 and
  // tested against raw blocker rectangles.
  const candidate = inflateRect({ minX: x - width / 2, minY: y - height / 2, maxX: x + width / 2, maxY: y + height / 2 }, gap / 2);
  const blockers = blocks.filter((b) => !ignoreIds.includes(b.id)).map((b) => blockRect(b));
  for (const rect of [...blockers, ...extraRects, MIRROR_ZONE]) {
    if (rectsOverlap(candidate, rect)) return false;
  }
  return true;
}

test('blockSize and blockRect follow the character layout', () => {
  const four = block('a', 4, 500, 400);
  assert.deepEqual(blockSize(4), { width: 2 * CELL, height: 2 * CELL });
  assert.deepEqual(blockRect(four), {
    minX: 500 - CELL,
    minY: 400 - CELL,
    maxX: 500 + CELL,
    maxY: 400 + CELL,
  });
  const hundred = block('h', 100, 1000, 700);
  assert.deepEqual(blockSize(100), { width: 10 * CELL, height: 10 * CELL });
  assert.deepEqual(centerOf(blockRect(hundred)), { x: 1000, y: 700, width: 10 * CELL, height: 10 * CELL });
});

test('base rectangles are portrait', () => {
  assert.deepEqual(blockSize(2), { width: CELL, height: 2 * CELL });
  assert.deepEqual(blockSize(5), { width: CELL, height: 5 * CELL });
  assert.deepEqual(blockSize(6), { width: 2 * CELL, height: 3 * CELL });
  assert.deepEqual(blockSize(8), { width: 2 * CELL, height: 4 * CELL });
  assert.deepEqual(blockSize(10), { width: 2 * CELL, height: 5 * CELL });
  assert.deepEqual(blockSize(20), { width: 2 * CELL, height: 10 * CELL });
  // Generated rectangles stand tall too: 24 = 4 wide x 6 high.
  assert.deepEqual(blockSize(24), { width: 4 * CELL, height: 6 * CELL });
});

test('rect helpers compute overlap and intersection area', () => {
  const a = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
  const b = { minX: 5, minY: 5, maxX: 15, maxY: 15 };
  assert.equal(rectsOverlap(a, b), true);
  assert.equal(intersectionArea(a, b), 25);
  assert.equal(rectsOverlap(a, { minX: 10, minY: 0, maxX: 20, maxY: 10 }), false);
  assert.equal(intersectionArea(a, { minX: 20, minY: 20, maxX: 30, maxY: 30 }), 0);
});

test('a block targets the mirror when it overlaps the padded mirror zone', () => {
  const one = block('a', 1, START_POSITION.x, START_POSITION.y);
  assert.equal(isOverMirror(one), false);
  assert.deepEqual(MIRROR_ZONE, {
    minX: MIRROR_BOUNDS.minX - MIRROR.triggerPad,
    minY: MIRROR_BOUNDS.minY - MIRROR.triggerPad,
    maxX: MIRROR_BOUNDS.maxX + MIRROR.triggerPad,
    maxY: MIRROR_BOUNDS.maxY + MIRROR.triggerPad,
  });

  one.x = MIRROR.x;
  one.y = MIRROR.y + MIRROR.height / 2 + 30; // just below the frame, still in the zone
  assert.equal(isOverMirror(one), true);

  one.y = MIRROR_ZONE.maxY + 80;
  assert.equal(isOverMirror(one), false);
  assert.equal(isCenterOnMirror(one), false);

  // A tall block centred on a target below-left of the mirror can have its
  // top corner inside the mirror zone. That is a merge drop, not a mirror
  // drop, because its centre is well outside the zone.
  const tall = block('t', 7, MIRROR.x - 240, 760);
  assert.equal(isOverMirror(tall), true);
  assert.equal(isCenterOnMirror(tall), false);
  tall.x = MIRROR.x;
  tall.y = MIRROR.y;
  assert.equal(isCenterOnMirror(tall), true);
});

test('findMergeTarget picks the block under the dragged footprint and ignores itself', () => {
  // Dragged 4 is 2 x 2 cells (144 x 144); a target One is 1 x 1 (72 x 72)
  // with CELL * 0.28 of extra reach on each side.
  const dragged = block('a', 4, 600, 900, 3);
  const target = block('b', 1, 700, 900, 1);
  const far = block('c', 8, 1400, 900, 2);

  assert.equal(findMergeTarget([dragged, target, far], dragged)?.id, 'b');
  dragged.x = 760;
  dragged.y = 900;
  assert.equal(findMergeTarget([dragged, target, far], dragged)?.id, 'b');

  dragged.x = 1200;
  assert.equal(findMergeTarget([dragged, target, far], dragged), null);

  // Overlap ends once the dragged block's left edge passes the target's
  // reach: target right 700 + 36 + 20.16 = 756.16; dragged left = x - 72.
  dragged.x = target.x + CELL + 20; // left edge 720 -> still reaches
  dragged.y = target.y;
  assert.equal(findMergeTarget([dragged, target], dragged)?.id, 'b');

  dragged.x = target.x + 2 * CELL; // left edge 772 -> too far
  assert.equal(findMergeTarget([dragged, target], dragged), null);

  // With two candidates, the one with more overlap wins.
  const left = block('l', 1, 500, 900, 1);
  const right = block('r', 1, 640, 900, 1);
  dragged.x = 560;
  dragged.y = 900;
  assert.equal(findMergeTarget([dragged, left, right], dragged)?.id, 'l');
  dragged.x = 610;
  assert.equal(findMergeTarget([dragged, left, right], dragged)?.id, 'r');
});

test('clampCenterToWorld keeps the whole footprint inside the margins', () => {
  const { width, height } = blockSize(4);
  const topLeft = clampCenterToWorld(-999, -999, width, height);
  assert.equal(topLeft.x, WORLD.margin + width / 2);
  assert.equal(topLeft.y, WORLD.margin + height / 2);
  const bottomRight = clampCenterToWorld(99999, 99999, width, height);
  assert.equal(bottomRight.x, WORLD.width - WORLD.margin - width / 2);
  assert.equal(bottomRight.y, WORLD.height - WORLD.margin - height / 2);
});

test('findFreeSpot returns the desired point when it is already free', () => {
  const desired = { x: 600, y: 900 };
  const spot = findFreeSpot([block('a', 1, 1600, 900)], { width: CELL, height: CELL, desired });
  assert.deepEqual(spot, desired);
});

test('findFreeSpot avoids the mirror, other blocks, and the world edge', () => {
  const existing = [block('a', 1, START_POSITION.x, START_POSITION.y)];
  const desired = { x: MIRROR.x, y: MIRROR.y };
  const size = blockSize(4);
  const spot = findFreeSpot(existing, { width: size.width, height: size.height, desired });

  assert.ok(fitsAt(spot.x, spot.y, size.width, size.height, existing, [], [], PLACEMENT_GAP));
  assert.ok(spot.x - size.width / 2 >= WORLD.margin - 1e-6);
  assert.ok(spot.x + size.width / 2 <= WORLD.width - WORLD.margin + 1e-6);
  assert.ok(spot.y - size.height / 2 >= WORLD.margin - 1e-6);
  assert.ok(spot.y + size.height / 2 <= WORLD.height - WORLD.margin + 1e-6);

  const clamped = findFreeSpot([], { width: size.width, height: size.height, desired: { x: -500, y: 100000 } });
  assert.ok(clamped.x >= WORLD.margin + size.width / 2);
  assert.ok(clamped.y <= WORLD.height - WORLD.margin - size.height / 2);
});

test('two copies can be placed near the mirror without overlapping each other', () => {
  const original = block('a', 8, MIRROR.x, MIRROR.y);
  const size = blockSize(8);
  const gap = PLACEMENT_GAP;
  const mirrorBottom = MIRROR.y + MIRROR.height / 2;
  const desiredOriginal = { x: MIRROR.x - size.width / 2 - 30, y: mirrorBottom + 50 + size.height / 2 };
  const desiredTwin = { x: MIRROR.x + size.width / 2 + 30, y: mirrorBottom + 50 + size.height / 2 };

  const first = findFreeSpot([original], {
    width: size.width, height: size.height, desired: desiredOriginal, ignoreIds: ['a'],
  });
  const tempBlock = block('temp', 8, first.x, first.y);
  const second = findFreeSpot([original], {
    width: size.width, height: size.height, desired: desiredTwin, ignoreIds: ['a'], extraRects: [blockRect(tempBlock)],
  });

  assert.ok(fitsAt(first.x, first.y, size.width, size.height, [], [], [], gap));
  assert.ok(fitsAt(second.x, second.y, size.width, size.height, [tempBlock], [], [], gap));
  assert.ok(rectsOverlap(blockRect(block('x', 8, first.x, first.y)), blockRect(block('y', 8, second.x, second.y))) === false);
  assert.equal(isOverMirror(block('x', 8, first.x, first.y)), false);
  assert.equal(isOverMirror(block('y', 8, second.x, second.y)), false);
});

test('findFreeSpot falls back to the least-overlapping spot on a completely blocked tiny mat', () => {
  const tinyWorld = { width: 4 * CELL, height: 4 * CELL, margin: 0 };
  const size = blockSize(4); // 2 x 2 cells
  const blocker = block('a', 4, 2 * CELL, 2 * CELL);
  const desired = { x: 2 * CELL, y: 2 * CELL };
  const spot = findFreeSpot([blocker], {
    width: size.width,
    height: size.height,
    desired,
    world: tinyWorld,
    blockedRects: [],
  });

  assert.ok(Number.isFinite(spot.x) && Number.isFinite(spot.y));
  const candidate = blockRect(block('x', 4, spot.x, spot.y));
  const overlap = intersectionArea(candidate, blockRect(blocker));
  const centeredOverlap = intersectionArea(blockRect(block('x', 4, desired.x, desired.y)), blockRect(blocker));
  assert.ok(overlap < centeredOverlap, 'fallback moves the block away from the worst overlap');
  assert.ok(overlap <= CELL * CELL * 1.01, 'fallback overlap is limited to a corner-sized intersection');
});

test('large blocks still find a spot when smaller ones share the mat', () => {
  const existing = [
    block('a', 9, 500, 1000),
    block('b', 9, 900, 1100),
    block('c', 7, 1300, 900),
    block('d', 5, 800, 750),
    block('e', 3, 1100, 650),
    block('f', 2, 1500, 1100),
  ];
  const size = blockSize(55);
  const spot = findFreeSpot(existing, { width: size.width, height: size.height, desired: { x: 1080, y: 800 } });
  assert.ok(fitsAt(spot.x, spot.y, size.width, size.height, existing, [], [], PLACEMENT_GAP),
    '55 Block finds a non-overlapping spot');
});

test('contentBounds frames the mirror and all blocks, with numberling headroom above blocks', () => {
  const blocks = [block('a', 1, 600, 900), block('b', 4, 1500, 1000)];
  const bounds = contentBounds(blocks, 30);
  assert.ok(bounds.minX <= MIRROR_BOUNDS.minX - 30);
  assert.ok(bounds.minY <= MIRROR_BOUNDS.minY - 30);
  assert.ok(bounds.maxX >= MIRROR_BOUNDS.maxX + 30);
  assert.ok(bounds.maxY >= MIRROR_BOUNDS.maxY + 30);
  for (const b of blocks) {
    const rect = blockRect(b);
    assert.ok(bounds.minX <= rect.minX - 30);
    assert.ok(bounds.maxX >= rect.maxX + 30);
    assert.ok(bounds.minY <= rect.minY - 30 - NUMBERLING.headroom, 'room for the numberling above a block');
    assert.ok(bounds.maxY >= rect.maxY + 30);
  }

  // A block placed above the mirror makes the numberling headroom visible in
  // the fitted top edge.
  const high = block('high', 1, 600, 100);
  const topBound = contentBounds([high], 20).minY;
  const expectedTop = blockRect(high).minY - 20 - NUMBERLING.headroom;
  assert.ok(Math.abs(topBound - expectedTop) < 1e-6, `expected top ${expectedTop}, got ${topBound}`);
});

test('the default placement gap leaves room for a numberling between stacked blocks', () => {
  // A numberling rises about fontSize * (lift + half a glyph) plus its bob
  // above the block top. The default gap must be at least that much.
  const rise = NUMBERLING.fontSize * (NUMBERLING.lift + 0.38) + NUMBERLING.bob;
  assert.ok(PLACEMENT_GAP > rise, `gap ${PLACEMENT_GAP} should exceed numberling rise ${rise}`);
});

test('blockAtPoint prefers the topmost block and respects a minimum screen hit size', () => {
  const lower = block('lower', 4, 700, 900, 1);
  const upper = block('upper', 2, 705, 895, 5);
  assert.equal(blockAtPoint([lower, upper], { x: 705, y: 895 }, 1)?.id, 'upper');
  assert.equal(blockAtPoint([lower, upper], { x: 300, y: 300 }, 1), null);

  const one = block('one', 1, 600, 900, 1);
  // At fit zoom on a small viewport a One can be under 58 screen px wide.
  const tinyZoom = 0.4;
  assert.equal(blockAtPoint([one], { x: 600 + 60, y: 900 }, tinyZoom)?.id, 'one');
  assert.equal(blockAtPoint([one], { x: 600 + 120, y: 900 }, tinyZoom), null);
});

test('topmost hit is stable when only the tighter min-hit radius reaches a distant block', () => {
  const a = block('a', 1, 600, 900, 4);
  const b = block('b', 1, 800, 900, 2);
  assert.equal(blockAtPoint([a, b], { x: 798, y: 900 }, 0.5)?.id, 'b');
  assert.equal(blockAtPoint([a, b], { x: 602, y: 900 }, 0.5)?.id, 'a');
});
