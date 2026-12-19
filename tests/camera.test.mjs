import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clampCamera,
  fitCamera,
  lerpCamera,
  panCamera,
  screenToWorld,
  worldToScreen,
  zoomCameraAround,
} from '../src/camera.js';
import { START_POSITION, WORLD } from '../src/config.js';
import { createInitialState } from '../src/rules.js';
import { contentBounds } from '../src/placement.js';

const limitDefaults = { world: WORLD, minZoom: 0.25, maxZoom: 3.2 };
const padDefaults = { top: 76, right: 24, bottom: 24, left: 24 };

function approximately(actual, expected, epsilon = 1e-6, message = '') {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} expected ${expected}, got ${actual}`);
}

test('screen and world transforms are inverses', () => {
  const viewport = { width: 1280, height: 800 };
  const cam = { x: 1000, y: 600, zoom: 0.85 };
  const point = { x: 1234, y: 567 };
  const screen = worldToScreen(cam, viewport, point);
  const back = screenToWorld(cam, viewport, screen);
  approximately(back.x, point.x, 1e-9);
  approximately(back.y, point.y, 1e-9);
  approximately(worldToScreen(cam, viewport, { x: cam.x, y: cam.y }).x, viewport.width / 2);
});

test('fitCamera keeps all content inside the padded area', () => {
  const content = { minX: 200, minY: 100, maxX: 1900, maxY: 1200 };
  const viewports = [
    { width: 1280, height: 800 },
    { width: 1280, height: 720 },
    { width: 800, height: 1280 },
    { width: 1920, height: 1080 },
    { width: 960, height: 600 },
  ];
  for (const viewport of viewports) {
    const padding = padDefaults;
    const cam = fitCamera(content, viewport, padding);
    const topLeft = worldToScreen(cam, viewport, { x: content.minX, y: content.minY });
    const bottomRight = worldToScreen(cam, viewport, { x: content.maxX, y: content.maxY });
    assert.ok(topLeft.x >= padding.left - 1e-6, `left at ${viewport.width}x${viewport.height}`);
    assert.ok(topLeft.y >= padding.top - 1e-6, `top at ${viewport.width}x${viewport.height}`);
    assert.ok(bottomRight.x <= viewport.width - padding.right + 1e-6, `right at ${viewport.width}x${viewport.height}`);
    assert.ok(bottomRight.y <= viewport.height - padding.bottom + 1e-6, `bottom at ${viewport.width}x${viewport.height}`);

    // At least one axis is snug against the padding.
    const snugX = Math.abs(topLeft.x - padding.left) < 1e-4 || Math.abs(bottomRight.x - (viewport.width - padding.right)) < 1e-4;
    const snugY = Math.abs(topLeft.y - padding.top) < 1e-4 || Math.abs(bottomRight.y - (viewport.height - padding.bottom)) < 1e-4;
    assert.ok(snugX || snugY, `one axis is snug at ${viewport.width}x${viewport.height}`);
  }
});

test('fitCamera caps the zoom for tiny content and honours the padding centre', () => {
  const tiny = { minX: 1000, minY: 1000, maxX: 1100, maxY: 1100 };
  const viewport = { width: 1280, height: 800 };
  const padding = { top: 80, right: 30, bottom: 100, left: 30 };
  const cam = fitCamera(tiny, viewport, padding, { maxFitZoom: 1.35 });
  assert.equal(cam.zoom, 1.35);

  const contentCenter = { x: 1050, y: 1050 };
  const screen = worldToScreen(cam, viewport, contentCenter);
  const availableW = viewport.width - padding.left - padding.right;
  const availableH = viewport.height - padding.top - padding.bottom;
  approximately(screen.x, padding.left + availableW / 2);
  approximately(screen.y, padding.top + availableH / 2);
});

test('initial tablet view fits One and the mirror at a comfortable zoom', () => {
  const state = createInitialState();
  const content = contentBounds(state.blocks, 34);
  for (const viewport of [{ width: 1280, height: 800 }, { width: 1280, height: 720 }]) {
    const cam = fitCamera(content, viewport, padDefaults);
    assert.ok(cam.zoom > 0.7 && cam.zoom < 1.1, `initial zoom ${cam.zoom} on ${viewport.width}x${viewport.height}`);
    const topLeft = worldToScreen(cam, viewport, { x: content.minX, y: content.minY });
    const bottomRight = worldToScreen(cam, viewport, { x: content.maxX, y: content.maxY });
    assert.ok(topLeft.y >= padDefaults.top - 1e-5);
    assert.ok(bottomRight.y <= viewport.height - padDefaults.bottom + 1e-5);
    assert.ok(START_POSITION.x > content.minX && START_POSITION.x < content.maxX);
  }
});

test('clampCamera limits zoom and keeps the centre over the world', () => {
  const cam = clampCamera({ x: -500, y: 99999, zoom: 99 }, limitDefaults);
  assert.equal(cam.zoom, 3.2);
  assert.equal(cam.x, 0);
  assert.equal(cam.y, WORLD.height);

  const zoomedOut = clampCamera({ x: 100, y: 100, zoom: 0.0001 }, limitDefaults);
  assert.equal(zoomedOut.zoom, 0.25);

  const inside = { x: 1000, y: 600, zoom: 1.2 };
  assert.deepEqual(clampCamera(inside, limitDefaults), inside);
});

test('panCamera moves the world with the finger and clamps at the world edge', () => {
  const viewport = { width: 1280, height: 800 };
  const cam = { x: 1080, y: 600, zoom: 1.5 };
  const limits = { ...limitDefaults, minZoom: 0.5, maxZoom: 3 };
  const panned = panCamera(cam, viewport, 60, -30, limits);
  approximately(panned.x, 1080 - 60 / 1.5);
  approximately(panned.y, 600 + 30 / 1.5);
  assert.equal(panned.zoom, 1.5);

  const edge = panCamera(cam, viewport, 100000, 100000, limits);
  assert.equal(edge.x, 0);
  assert.equal(edge.y, 0);
  const otherEdge = panCamera(cam, viewport, -100000, -100000, limits);
  assert.equal(otherEdge.x, WORLD.width);
  assert.equal(otherEdge.y, WORLD.height);
});

test('zoomCameraAround keeps the world point under the screen point fixed', () => {
  const viewport = { width: 1280, height: 800 };
  const cam = { x: 1080, y: 500, zoom: 0.8 };
  const limits = { world: WORLD, minZoom: 0.6, maxZoom: 3 };
  const screenPoint = { x: 900, y: 300 };
  const before = screenToWorld(cam, viewport, screenPoint);
  const zoomed = zoomCameraAround(cam, viewport, screenPoint, 1.6, limits);
  approximately(zoomed.zoom, 1.28);
  const after = worldToScreen(zoomed, viewport, before);
  approximately(after.x, screenPoint.x, 1e-6);
  approximately(after.y, screenPoint.y, 1e-6);

  const tooFar = zoomCameraAround(cam, viewport, screenPoint, 100, limits);
  assert.equal(tooFar.zoom, 3);
  const tooClose = zoomCameraAround(cam, viewport, screenPoint, 0.01, limits);
  assert.equal(tooClose.zoom, 0.6);
});

test('lerpCamera interpolates all three values', () => {
  const from = { x: 0, y: 10, zoom: 1 };
  const to = { x: 100, y: 30, zoom: 2 };
  assert.deepEqual(lerpCamera(from, to, 0), from);
  assert.deepEqual(lerpCamera(from, to, 1), to);
  const mid = lerpCamera(from, to, 0.25);
  assert.deepEqual(mid, { x: 25, y: 15, zoom: 1.25 });
});
