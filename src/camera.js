/**
 * Camera maths. The camera stores its centre in world pixels plus a zoom
 * factor, where zoom is CSS pixels per world pixel.
 *
 *   screenX = (worldX - cam.x) * cam.zoom + viewport.width / 2
 *   screenY = (worldY - cam.y) * cam.zoom + viewport.height / 2
 */

export function worldToScreen(cam, viewport, point) {
  return {
    x: (point.x - cam.x) * cam.zoom + viewport.width / 2,
    y: (point.y - cam.y) * cam.zoom + viewport.height / 2,
  };
}

export function screenToWorld(cam, viewport, point) {
  return {
    x: (point.x - viewport.width / 2) / cam.zoom + cam.x,
    y: (point.y - viewport.height / 2) / cam.zoom + cam.y,
  };
}

/**
 * Frame `content` inside the padded part of the viewport and return the
 * camera that does so. `maxFitZoom` keeps a lone One from becoming huge on a
 * large display.
 */
export function fitCamera(content, viewport, padding, { maxFitZoom = 1.35 } = {}) {
  const safeViewport = {
    width: Math.max(1, viewport.width),
    height: Math.max(1, viewport.height),
  };
  const availableW = Math.max(1, safeViewport.width - padding.left - padding.right);
  const availableH = Math.max(1, safeViewport.height - padding.top - padding.bottom);
  const contentW = Math.max(1, content.maxX - content.minX);
  const contentH = Math.max(1, content.maxY - content.minY);

  const zoom = Math.max(
    0.05,
    Math.min(availableW / contentW, availableH / contentH, maxFitZoom),
  );

  const contentCx = (content.minX + content.maxX) / 2;
  const contentCy = (content.minY + content.maxY) / 2;
  const targetScreenCx = padding.left + availableW / 2;
  const targetScreenCy = padding.top + availableH / 2;

  return {
    x: contentCx - (targetScreenCx - safeViewport.width / 2) / zoom,
    y: contentCy - (targetScreenCy - safeViewport.height / 2) / zoom,
    zoom,
  };
}

/**
 * Keep zoom within limits and the camera centre over the world. The world
 * edge is deliberately soft: the camera may show background beyond it, but it
 * cannot be panned so far that the play area is lost.
 */
export function clampCamera(cam, { world, minZoom, maxZoom }) {
  const zoom = Math.min(Math.max(cam.zoom, minZoom), maxZoom);
  return {
    x: Math.min(Math.max(cam.x, 0), world.width),
    y: Math.min(Math.max(cam.y, 0), world.height),
    zoom,
  };
}

/** Pan by a screen-space delta (dragging the background moves the world). */
export function panCamera(cam, viewport, dx, dy, limits) {
  return clampCamera(
    {
      x: cam.x - dx / cam.zoom,
      y: cam.y - dy / cam.zoom,
      zoom: cam.zoom,
    },
    limits,
  );
}

/**
 * Zoom around a screen point, keeping the world point under that point fixed.
 * Used for pinch gestures and the mouse wheel.
 */
export function zoomCameraAround(cam, viewport, screenPoint, factor, limits) {
  const nextZoom = Math.min(Math.max(cam.zoom * factor, limits.minZoom), limits.maxZoom);
  const worldX = (screenPoint.x - viewport.width / 2) / cam.zoom + cam.x;
  const worldY = (screenPoint.y - viewport.height / 2) / cam.zoom + cam.y;
  return clampCamera(
    {
      x: worldX - (screenPoint.x - viewport.width / 2) / nextZoom,
      y: worldY - (screenPoint.y - viewport.height / 2) / nextZoom,
      zoom: nextZoom,
    },
    limits,
  );
}

export function lerpCamera(from, to, t) {
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    zoom: from.zoom + (to.zoom - from.zoom) * t,
  };
}
