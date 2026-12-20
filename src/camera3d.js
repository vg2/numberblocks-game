/**
 * Fixed 3D camera maths for the Three.js prototype. Pure functions shared by
 * the WebGL renderer, the pointer input layer, and Node tests.
 *
 * World coordinates keep the 2D game's convention: x runs right and y runs
 * "down the mat" toward the viewer. In 3D, world (x, y) lies on the mat at
 * (X = x, Z = y) and Y points up out of the mat. The camera never pans,
 * zooms, or rotates during play: it is always fitted to the whole play
 * volume for the current viewport so every block is on screen.
 */

import { CELL, WORLD } from './config.js';

export const VIEW_3D = Object.freeze({
  fovDeg: 32,
  /** Elevation above the mat: 90 would look straight down. */
  pitchDeg: 50,
  near: 60,
  far: 40000,
  /** Tallest framed point: a full One Hundred block plus numberling headroom. */
  maxHeight: 10 * CELL + CELL * 1.7,
  /** Space framed below the mat surface for the slab and its shadow. */
  floorDrop: 60,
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

function volumeCorners(world, view) {
  const corners = [];
  for (const x of [0, world.width]) {
    for (const y of [-view.floorDrop, view.maxHeight]) {
      for (const z of [0, world.height]) corners.push({ x, y, z });
    }
  }
  return corners;
}

/**
 * Build the fixed camera for a viewport. `padding` is the CSS-pixel margin
 * kept clear for the HUD and screen edges (top, right, bottom, left).
 */
export function makeCamera3D(viewport, padding = {}, world = WORLD, view = VIEW_3D) {
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  const pad = {
    top: clampPadding(padding.top),
    right: clampPadding(padding.right),
    bottom: clampPadding(padding.bottom),
    left: clampPadding(padding.left),
  };
  const target = {
    x: world.width / 2,
    y: (view.maxHeight - view.floorDrop) / 2,
    z: world.height / 2,
  };
  const corners = volumeCorners(world, view);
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
  let lo = 100;
  let hi = 100000;
  for (let i = 0; i < 48; i += 1) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return buildCamera({ ...shared, distance: hi * 1.002 });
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
