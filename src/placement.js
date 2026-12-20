import { CELL, MIRROR_BOUNDS, MIRROR_ZONE, NUMBERLING, SCENE3D, WORLD } from './config.js';
import { projectPoint } from './camera3d.js';
import { layoutFor } from './layouts.js';

/** Geometry helpers for block footprints, targets, and free-spot searches. */

/**
 * Default breathing room between blocks. It is wide enough for a floating
 * numberling to hover above a block without touching the block above it.
 */
export const PLACEMENT_GAP = CELL * 0.54;

export function blockSize(value) {
  const layout = layoutFor(value);
  return { width: layout.cols * CELL, height: layout.rows * CELL };
}

export function blockRect(block) {
  const { width, height } = blockSize(block.value);
  return {
    minX: block.x - width / 2,
    minY: block.y - height / 2,
    maxX: block.x + width / 2,
    maxY: block.y + height / 2,
  };
}

export function centerOf(rect) {
  return {
    x: (rect.minX + rect.maxX) / 2,
    y: (rect.minY + rect.maxY) / 2,
    width: rect.maxX - rect.minX,
    height: rect.maxY - rect.minY,
  };
}

export function inflateRect(rect, pad) {
  return {
    minX: rect.minX - pad,
    minY: rect.minY - pad,
    maxX: rect.maxX + pad,
    maxY: rect.maxY + pad,
  };
}

export function rectsOverlap(a, b) {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

export function intersectionArea(a, b) {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const h = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return w > 0 && h > 0 ? w * h : 0;
}

export function rectFromCircle(x, y, width, height) {
  return { minX: x - width / 2, minY: y - height / 2, maxX: x + width / 2, maxY: y + height / 2 };
}

/** Clamp a desired centre so the whole block footprint stays in the world. */
export function clampCenterToWorld(x, y, width, height, world = WORLD) {
  const m = world.margin;
  const minX = m + width / 2;
  const maxX = world.width - m - width / 2;
  const minY = m + height / 2;
  const maxY = world.height - m - height / 2;
  return {
    x: maxX < minX ? world.width / 2 : Math.min(Math.max(x, minX), maxX),
    y: maxY < minY ? world.height / 2 : Math.min(Math.max(y, minY), maxY),
  };
}

/** True when any part of the block touches the mirror's generous drop zone. */
export function isOverMirror(block) {
  return rectsOverlap(blockRect(block), MIRROR_ZONE);
}

/** True when the block's centre is inside the mirror's drop zone. */
export function isCenterOnMirror(block) {
  return block.x >= MIRROR_ZONE.minX && block.x <= MIRROR_ZONE.maxX
    && block.y >= MIRROR_ZONE.minY && block.y <= MIRROR_ZONE.maxY;
}

/**
 * Pick the merge target under a dragged block. Targets get a little extra
 * reach so a near miss still feels intentional, and the largest overlap wins.
 */
export function findMergeTarget(blocks, dragged, ignoreIds = []) {
  const source = blockRect(dragged);
  const ignore = new Set([dragged.id, ...ignoreIds]);
  let best = null;
  let bestArea = 0;
  let bestDistance = Infinity;

  for (const candidate of blocks) {
    if (ignore.has(candidate.id)) continue;
    const reach = inflateRect(blockRect(candidate), CELL * 0.28);
    const area = intersectionArea(source, reach);
    if (area <= 0) continue;
    const distance = Math.hypot(candidate.x - dragged.x, candidate.y - dragged.y);
    if (area > bestArea + 1e-6 || (Math.abs(area - bestArea) <= 1e-6 && distance < bestDistance)) {
      best = candidate;
      bestArea = area;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Find the free spot nearest to `desired` that does not overlap other blocks,
 * the mirror drop zone, optional extra rectangles, or leave the world.
 * Uses a quarter-cell grid and returns the clamped desired point as a last
 * resort (the mat budget and world size make that practically unreachable).
 */
export function findFreeSpot(
  blocks,
  {
    width,
    height,
    desired,
    ignoreIds = [],
    extraRects = [],
    world = WORLD,
    gap = PLACEMENT_GAP,
    blockedRects = [MIRROR_ZONE],
  },
) {
  const ignore = new Set(ignoreIds);
  const blockers = [];
  for (const block of blocks) {
    if (!ignore.has(block.id)) blockers.push(blockRect(block));
  }
  blockers.push(...extraRects, ...blockedRects);

  const margin = world.margin;
  const minX = margin + width / 2;
  const maxX = world.width - margin - width / 2;
  const minY = margin + height / 2;
  const maxY = world.height - margin - height / 2;

  const start = clampCenterToWorld(desired.x, desired.y, width, height, world);
  const halfW = width / 2 + gap / 2;
  const halfH = height / 2 + gap / 2;

  const fits = (x, y) => {
    const left = x - halfW;
    const right = x + halfW;
    const top = y - halfH;
    const bottom = y + halfH;
    for (const rect of blockers) {
      if (left < rect.maxX && right > rect.minX && top < rect.maxY && bottom > rect.minY) {
        return false;
      }
    }
    return true;
  };

  if (fits(start.x, start.y)) return start;

  if (maxX < minX || maxY < minY) {
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }

  const step = CELL / 4;
  const candidates = [];
  const epsilon = 1e-6;
  for (let x = minX; x <= maxX + epsilon; x += step) {
    for (let y = minY; y <= maxY + epsilon; y += step) {
      const cx = Math.min(x, maxX);
      const cy = Math.min(y, maxY);
      const ddx = cx - start.x;
      const ddy = cy - start.y;
      candidates.push({ x: cx, y: cy, d: ddx * ddx + ddy * ddy });
    }
  }
  candidates.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);

  for (const candidate of candidates) {
    if (fits(candidate.x, candidate.y)) return { x: candidate.x, y: candidate.y };
  }

  // Extremely crowded edge case: no gap-free spot exists. Choose the spot
  // with the least actual overlap rather than dropping the new block on top
  // of whatever happens to be at the desired point.
  let best = null;
  let bestOverlap = Infinity;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const rect = {
      minX: candidate.x - width / 2,
      minY: candidate.y - height / 2,
      maxX: candidate.x + width / 2,
      maxY: candidate.y + height / 2,
    };
    let overlap = 0;
    for (const blocker of blockers) overlap += intersectionArea(rect, blocker);
    if (overlap < bestOverlap - 1e-6 || (Math.abs(overlap - bestOverlap) <= 1e-6 && candidate.d < bestDistance)) {
      best = candidate;
      bestOverlap = overlap;
      bestDistance = candidate.d;
      if (overlap === 0) break;
    }
  }
  return best ? { x: best.x, y: best.y } : start;
}

/** World bounds that frame the mirror and every block, with breathing room. */
export function contentBounds(blocks, pad = 34, mirrorBounds = MIRROR_BOUNDS) {
  let minX = mirrorBounds.minX - pad;
  let minY = mirrorBounds.minY - pad;
  let maxX = mirrorBounds.maxX + pad;
  let maxY = mirrorBounds.maxY + pad;

  for (const block of blocks) {
    const rect = blockRect(block);
    minX = Math.min(minX, rect.minX - pad);
    // Leave headroom for the numberling hovering above the top edge.
    minY = Math.min(minY, rect.minY - pad - NUMBERLING.headroom);
    maxX = Math.max(maxX, rect.maxX + pad);
    maxY = Math.max(maxY, rect.maxY + pad);
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Screen-space bounding box (CSS pixels) of a block's standing 3D volume in
 * the fixed camera view.
 */
export function blockScreenRect(block, cam) {
  const layout = layoutFor(block.value);
  const halfW = layout.width / 2;
  const halfT = SCENE3D.thickness / 2;
  const bottom = SCENE3D.feetLift;
  const top = SCENE3D.feetLift + layout.rows * CELL;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const x of [block.x - halfW, block.x + halfW]) {
    for (const y of [bottom, top]) {
      for (const z of [block.y - halfT, block.y + halfT]) {
        const point = projectPoint(cam, { x, y, z });
        if (point.x < minX) minX = point.x;
        if (point.x > maxX) maxX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.y > maxY) maxY = point.y;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

/**
 * The block under a screen point in the fixed 3D view. Blocks nearer the
 * viewer (larger world y, which is floor depth) sit in front of blocks behind
 * them, so they win when projections overlap. Small blocks are padded out to
 * at least `minScreenHit` CSS pixels so they stay easy to touch.
 */
export function blockAtPoint3D(blocks, cam, screenPoint, minScreenHit = 58) {
  let best = null;
  let bestY = -Infinity;
  let bestZ = -Infinity;
  let bestDistance = Infinity;

  for (const block of blocks) {
    const rect = blockScreenRect(block, cam);
    const extraX = Math.max(0, (minScreenHit - (rect.maxX - rect.minX)) / 2);
    const extraY = Math.max(0, (minScreenHit - (rect.maxY - rect.minY)) / 2);
    const inside = screenPoint.x >= rect.minX - extraX && screenPoint.x <= rect.maxX + extraX
      && screenPoint.y >= rect.minY - extraY && screenPoint.y <= rect.maxY + extraY;
    if (!inside) continue;

    const distance = Math.hypot(
      screenPoint.x - (rect.minX + rect.maxX) / 2,
      screenPoint.y - (rect.minY + rect.maxY) / 2,
    );
    const inFront = block.y > bestY + 1e-6;
    const sameDepth = Math.abs(block.y - bestY) <= 1e-6;
    const higher = block.z > bestZ + 1e-6;
    const sameLayer = Math.abs(block.z - bestZ) <= 1e-6;
    if (inFront || (sameDepth && (higher || (sameLayer && distance < bestDistance)))) {
      best = block;
      bestY = block.y;
      bestZ = block.z;
      bestDistance = distance;
    }
  }
  return best;
}

/** The topmost block under a world point, with a minimum screen hit size. */
export function blockAtPoint(blocks, worldPoint, zoom, minScreenHit = 58) {
  const minWorldHit = minScreenHit / Math.max(zoom, 0.01);
  let best = null;
  let bestZ = -Infinity;
  let bestDistance = Infinity;

  for (const block of blocks) {
    const { width, height } = blockSize(block.value);
    const extra = Math.max(0, (minWorldHit - Math.min(width, height)) / 2);
    const rect = inflateRect(blockRect(block), Math.max(8, extra));
    const inside = worldPoint.x >= rect.minX && worldPoint.x <= rect.maxX
      && worldPoint.y >= rect.minY && worldPoint.y <= rect.maxY;
    if (!inside) continue;
    const distance = Math.hypot(worldPoint.x - block.x, worldPoint.y - block.y);
    if (block.z > bestZ + 1e-9 || (Math.abs(block.z - bestZ) <= 1e-9 && distance < bestDistance)) {
      best = block;
      bestZ = block.z;
      bestDistance = distance;
    }
  }
  return best;
}
