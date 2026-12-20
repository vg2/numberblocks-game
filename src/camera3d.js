/**
 * 3D camera maths for the Three.js prototype. Pure functions shared by the
 * WebGL renderer, the pointer input layer, and Node tests.
 *
 * World coordinates keep the 2D game's convention: x runs right and y runs
 * "down the mat" toward the viewer. In 3D, world (x, y) lies on the mat at
 * (X = x, Z = y) and Y points up out of the mat.
 *
 * The camera orientation never changes (fixed pitch, field of view and yaw);
 * only its target and distance move. The game keeps it fitted to the mirror
 * and every block, so it sits close when there are few blocks and backs away
 * as blocks spread across the mat. There is no manual pan, zoom, or orbit.
 */

import { CELL, MIRROR, MIRROR_3D, NUMBERLING, SCENE3D, WORLD } from './config.js';
import { layoutFor } from './layouts.js';

export const VIEW_3D = Object.freeze({
  fovDeg: 32,
  /**
   * Elevation above the mat: 90 would look straight down and 0 would be level
   * with the mat. A lower angle shows more of the characters' fronts and only
   * a sliver of their tops.
   */
  pitchDeg: 30,
  near: 60,
  far: 40000,
  /** Tallest point in the whole-mat volume: a full One Hundred plus headroom. */
  maxHeight: 10 * CELL + CELL * 1.7,
  /** Space framed below the mat surface for the slab and its shadow. */
  floorDrop: 60,
});

export const CONTENT_3D = Object.freeze({
  /** Breathing room kept around the mirror and blocks, in world pixels. */
  margin: CELL * 0.6,
  /** Top of the mirror including its star finial. */
  mirrorTop: MIRROR_3D.standHeight + MIRROR_3D.frameHeight + 48,
  /** Half depth of the mirror's stand and frame. */
  mirrorHalfDepth: 36,
});

const DEG = Math.PI / 180;

function clampPadding(value) {
  return Math.max(0, Number.isFinite(value) ? value : 0);
}

function buildCamera({ target, distance, width, height, fovDeg, near, far, pitchDeg }) {
  const pitch = pitchDeg * DEG;
  const sinP = Math.sin(pitch);
  const cosP = Math.cos(pitch);
  const tanHalfV = Math.tan((fovDeg * DEG) / 2);
  return {
    width,
    height,
    aspect: width / height,
    fovDeg,
    pitchDeg,
    near,
    far,
    target: { ...target },
    distance,
    position: {
      x: target.x,
      y: target.y + distance * sinP,
      z: target.z + distance * cosP,
    },
    tanHalfV,
    basis: {
      forward: { x: 0, y: -sinP, z: -cosP },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: cosP, z: -sinP },
    },
  };
}

function volumeCorners(volume) {
  const corners = [];
  for (const x of [volume.minX, volume.maxX]) {
    for (const y of [volume.minY, volume.maxY]) {
      for (const z of [volume.minZ, volume.maxZ]) corners.push({ x, y, z });
    }
  }
  return corners;
}

/** The box framed when the whole mat must be visible. */
export function worldVolume3D(world = WORLD, view = VIEW_3D) {
  return {
    minX: 0,
    maxX: world.width,
    minY: -view.floorDrop,
    maxY: view.maxHeight,
    minZ: 0,
    maxZ: world.height,
  };
}

/**
 * Axis-aligned 3D box around the standing mirror and every block (including
 * the numberling floating above it), expanded by `margin` world pixels.
 */
export function contentVolume3D(blocks, { margin = CONTENT_3D.margin } = {}) {
  let minX = MIRROR.x - MIRROR_3D.frameWidth / 2;
  let maxX = MIRROR.x + MIRROR_3D.frameWidth / 2;
  let minZ = MIRROR.y - CONTENT_3D.mirrorHalfDepth;
  let maxZ = MIRROR.y + CONTENT_3D.mirrorHalfDepth;
  let maxY = CONTENT_3D.mirrorTop;

  const numberlingRise = NUMBERLING.fontSize * (NUMBERLING.lift + 0.5) + NUMBERLING.bob;
  for (const block of blocks) {
    const layout = layoutFor(block.value);
    const halfW = layout.width / 2;
    const halfT = SCENE3D.thickness / 2;
    const top = SCENE3D.feetLift + layout.height + numberlingRise;
    minX = Math.min(minX, block.x - halfW);
    maxX = Math.max(maxX, block.x + halfW);
    minZ = Math.min(minZ, block.y - halfT);
    maxZ = Math.max(maxZ, block.y + halfT);
    maxY = Math.max(maxY, top);
  }

  return {
    minX: minX - margin,
    maxX: maxX + margin,
    minY: -margin,
    maxY: maxY + margin,
    minZ: minZ - margin,
    maxZ: maxZ + margin,
  };
}

/**
 * Fit the fixed-orientation camera around an arbitrary volume so every corner
 * lands inside the padded part of the viewport. Returns a serialisable camera
 * state used by the renderer, input ray maths, and tests.
 */
export function fitCamera3D(volume, viewport, padding = {}, view = VIEW_3D) {
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  const pad = {
    top: clampPadding(padding.top),
    right: clampPadding(padding.right),
    bottom: clampPadding(padding.bottom),
    left: clampPadding(padding.left),
  };
  const target = {
    x: (volume.minX + volume.maxX) / 2,
    y: (volume.minY + volume.maxY) / 2,
    z: (volume.minZ + volume.maxZ) / 2,
  };
  const corners = volumeCorners(volume);
  const shared = { target, width, height, fovDeg: view.fovDeg, near: view.near, far: view.far, pitchDeg: view.pitchDeg };

  const fits = (distance) => {
    const candidate = buildCamera({ ...shared, distance });
    for (const corner of corners) {
      const point = projectPoint(candidate, corner);
      if (point.depth <= view.near) return false;
      if (point.x < pad.left - 1e-6 || point.x > width - pad.right + 1e-6) return false;
      if (point.y < pad.top - 1e-6 || point.y > height - pad.bottom + 1e-6) return false;
    }
    return true;
  };

  // The projected volume shrinks monotonically as the camera backs away, so a
  // binary search finds the closest distance that still frames every corner.
  let lo = 20;
  let hi = 200000;
  for (let i = 0; i < 52; i += 1) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return buildCamera({ ...shared, distance: hi * 1.002 });
}

/** Fit the camera so the mirror and all blocks are framed with breathing room. */
export function fitCameraToBlocks(blocks, viewport, padding = {}, { margin = CONTENT_3D.margin, view = VIEW_3D } = {}) {
  return fitCamera3D(contentVolume3D(blocks, { margin }), viewport, padding, view);
}

/** Fit the whole mat (used by tests and as a reference framing). */
export function makeCamera3D(viewport, padding = {}, world = WORLD, view = VIEW_3D) {
  return fitCamera3D(worldVolume3D(world, view), viewport, padding, view);
}

/** Blend two camera states with the same orientation (target and distance). */
export function lerpCamera3D(from, to, t) {
  const k = Math.min(Math.max(t, 0), 1);
  return buildCamera({
    target: {
      x: from.target.x + (to.target.x - from.target.x) * k,
      y: from.target.y + (to.target.y - from.target.y) * k,
      z: from.target.z + (to.target.z - from.target.z) * k,
    },
    distance: from.distance + (to.distance - from.distance) * k,
    width: to.width,
    height: to.height,
    fovDeg: to.fovDeg,
    near: to.near,
    far: to.far,
    pitchDeg: to.pitchDeg,
  });
}

/** Project a 3D point to CSS pixels within the camera's stored viewport. */
export function projectPoint(cam, point) {
  const dx = point.x - cam.position.x;
  const dy = point.y - cam.position.y;
  const dz = point.z - cam.position.z;
  const { right, up, forward } = cam.basis;
  const xc = dx * right.x + dy * right.y + dz * right.z;
  const yc = dx * up.x + dy * up.y + dz * up.z;
  const zc = dx * forward.x + dy * forward.y + dz * forward.z;
  const depth = Math.max(zc, 1e-6);
  const ndcX = xc / (depth * cam.tanHalfV * cam.aspect);
  const ndcY = yc / (depth * cam.tanHalfV);
  return {
    x: (ndcX * 0.5 + 0.5) * cam.width,
    y: (0.5 - ndcY * 0.5) * cam.height,
    depth: zc,
  };
}

/** Ray through a CSS-pixel screen point, pointing into the scene. */
export function rayFromScreen(cam, screen) {
  const ndcX = (screen.x / cam.width) * 2 - 1;
  const ndcY = 1 - (screen.y / cam.height) * 2;
  const { right, up, forward } = cam.basis;
  const sx = ndcX * cam.tanHalfV * cam.aspect;
  const sy = ndcY * cam.tanHalfV;
  const dx = forward.x + right.x * sx + up.x * sy;
  const dy = forward.y + right.y * sx + up.y * sy;
  const dz = forward.z + right.z * sx + up.z * sy;
  const length = Math.hypot(dx, dy, dz) || 1;
  return {
    origin: { ...cam.position },
    direction: { x: dx / length, y: dy / length, z: dz / length },
  };
}

/**
 * Where a screen point lands on the mat (the Y = 0 plane). Returns world
 * coordinates { x, y } matching the 2D game's placement space.
 */
export function screenToGround(cam, screen) {
  const ray = rayFromScreen(cam, screen);
  if (ray.direction.y >= -1e-6) return null;
  const t = -ray.origin.y / ray.direction.y;
  if (t <= 0) return null;
  return {
    x: ray.origin.x + ray.direction.x * t,
    y: ray.origin.z + ray.direction.z * t,
  };
}
