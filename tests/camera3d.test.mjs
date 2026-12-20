import test from 'node:test';
import assert from 'node:assert/strict';

import { CELL, SCENE3D, WORLD } from '../src/config.js';
import { VIEW_3D, makeCamera3D, projectPoint, rayFromScreen, screenToGround } from '../src/camera3d.js';
import { blockAtPoint3D, blockScreenRect, blockSize } from '../src/placement.js';
import { faceOpenness, hashText } from '../src/render.js';

function approximately(actual, expected, epsilon = 1e-6, message = '') {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} expected ${expected}, got ${actual}`);
}

function block(id, value, x, y, z = 1) {
  return { id, value, x, y, z };
}

const TABLET = { width: 1280, height: 800 };
const TABLET_PAD = { top: 90, right: 24, bottom: 22, left: 24 };

function volumeCorners() {
  const corners = [];
  for (const x of [0, WORLD.width]) {
    for (const y of [-VIEW_3D.floorDrop, VIEW_3D.maxHeight]) {
      for (const z of [0, WORLD.height]) corners.push({ x, y, z });
    }
  }
  return corners;
}

test('the fixed camera frames the whole play volume inside the HUD padding', () => {
  const viewports = [
    { width: 1280, height: 800 },
    { width: 1920, height: 1080 },
    { width: 1024, height: 768 },
    { width: 800, height: 1280 },
    { width: 2560, height: 1600 },
  ];
  for (const viewport of viewports) {
    const cam = makeCamera3D(viewport, TABLET_PAD);
    for (const corner of volumeCorners()) {
      const p = projectPoint(cam, corner);
      const label = `viewport ${viewport.width}x${viewport.height} corner ${JSON.stringify(corner)}`;
      assert.ok(p.depth > cam.near, `${label} in front of camera`);
      assert.ok(p.x >= TABLET_PAD.left - 1e-3, `${label} x=${p.x}`);
      assert.ok(p.x <= viewport.width - TABLET_PAD.right + 1e-3, `${label} x=${p.x}`);
      assert.ok(p.y >= TABLET_PAD.top - 1e-3, `${label} y=${p.y}`);
      assert.ok(p.y <= viewport.height - TABLET_PAD.bottom + 1e-3, `${label} y=${p.y}`);
    }
  }
});

test('the fixed camera is tight: backing it away is no longer needed and it does not depend on blocks', () => {
  const cam = makeCamera3D(TABLET, TABLET_PAD);
  // At least one corner touches the padded frame within the small margin.
  const xs = [];
  const ys = [];
  for (const corner of volumeCorners()) {
    const p = projectPoint(cam, corner);
    xs.push(p.x);
    ys.push(p.y);
  }
  const touchesWidth = Math.min(...xs) - TABLET_PAD.left < 1 || (TABLET.width - TABLET_PAD.right) - Math.max(...xs) < 1;
  const touchesHeight = Math.min(...ys) - TABLET_PAD.top < 1 || (TABLET.height - TABLET_PAD.bottom) - Math.max(...ys) < 1;
  assert.ok(touchesWidth || touchesHeight, 'volume fills at least one padded axis');
  // The camera looks down from the front and never rotates with yaw.
  assert.equal(cam.position.x, cam.target.x);
  assert.ok(cam.position.y > cam.target.y, 'camera is above the mat');
  assert.ok(cam.position.z > cam.target.z, 'camera sits on the viewer side of the mat');
  const pitch = Math.atan2(cam.position.y - cam.target.y, cam.position.z - cam.target.z);
  approximately(pitch, (VIEW_3D.pitchDeg * Math.PI) / 180, 1e-9, 'pitch');
  // Same viewport always gives the same camera.
  assert.deepEqual(makeCamera3D(TABLET, TABLET_PAD), cam);
});

test('screenToGround is the inverse of projecting a mat point', () => {
  const cam = makeCamera3D(TABLET, TABLET_PAD);
  const points = [
    { x: 0, y: 0 },
    { x: 1080, y: 770 },
    { x: 2160, y: 1296 },
    { x: 350, y: 1200 },
    { x: 1800, y: 200 },
  ];
  for (const point of points) {
    const screen = projectPoint(cam, { x: point.x, y: 0, z: point.y });
    const back = screenToGround(cam, screen);
    approximately(back.x, point.x, 1e-6, `x for ${JSON.stringify(point)}`);
    approximately(back.y, point.y, 1e-6, `y for ${JSON.stringify(point)}`);
  }
});

test('the mat projects in the expected orientation: right is right, front is lower', () => {
  const cam = makeCamera3D(TABLET, TABLET_PAD);
  const leftBack = projectPoint(cam, { x: 200, y: 0, z: 200 });
  const rightBack = projectPoint(cam, { x: 1900, y: 0, z: 200 });
  const leftFront = projectPoint(cam, { x: 200, y: 0, z: 1100 });
  assert.ok(rightBack.x > leftBack.x, 'world x increases to the right');
  assert.ok(leftFront.y > leftBack.y, 'world y toward the viewer is lower on screen');
  // Centre of the mat sits horizontally centred in the viewport.
  const centre = projectPoint(cam, { x: WORLD.width / 2, y: 0, z: WORLD.height / 2 });
  approximately(centre.x, TABLET.width / 2, 1e-6, 'mat centre x');
});

test('rays through a screen point pass through the projected point', () => {
  const cam = makeCamera3D(TABLET, TABLET_PAD);
  const target = { x: 900, y: 300, z: 700 };
  const screen = projectPoint(cam, target);
  const ray = rayFromScreen(cam, screen);
  const toTarget = { x: target.x - ray.origin.x, y: target.y - ray.origin.y, z: target.z - ray.origin.z };
  const length = Math.hypot(toTarget.x, toTarget.y, toTarget.z);
  const dot = (toTarget.x * ray.direction.x + toTarget.y * ray.direction.y + toTarget.z * ray.direction.z) / length;
  approximately(dot, 1, 1e-9, 'ray direction aligns with the point');
});

test('a block anywhere in the play volume stays on screen', () => {
  const cam = makeCamera3D(TABLET, TABLET_PAD);
  const size = blockSize(100);
  const corners = [
    { x: 26 + size.width / 2, y: 26 + size.height / 2 },
    { x: WORLD.width - 26 - size.width / 2, y: 26 + size.height / 2 },
    { x: 26 + size.width / 2, y: WORLD.height - 26 - size.height / 2 },
    { x: WORLD.width - 26 - size.width / 2, y: WORLD.height - 26 - size.height / 2 },
  ];
  for (const corner of corners) {
    const rect = blockScreenRect(block('hundred', 100, corner.x, corner.y), cam);
    const label = `hundred at ${JSON.stringify(corner)}`;
    assert.ok(rect.minX >= TABLET_PAD.left - 1e-3, `${label} left ${rect.minX}`);
    assert.ok(rect.maxX <= TABLET.width - TABLET_PAD.right + 1e-3, `${label} right ${rect.maxX}`);
    assert.ok(rect.minY >= TABLET_PAD.top - 1e-3, `${label} top ${rect.minY}`);
    assert.ok(rect.maxY <= TABLET.height - TABLET_PAD.bottom + 1e-3, `${label} bottom ${rect.maxY}`);
  }
});

test('blockAtPoint3D hits a block at its face centre and misses empty mat', () => {
  const cam = makeCamera3D(TABLET, TABLET_PAD);
  const one = block('one', 1, 1080, 770, 1);
  const face = projectPoint(cam, { x: 1080, y: SCENE3D.feetLift + CELL * 0.5, z: 770 + SCENE3D.thickness / 2 + 1 });
  assert.equal(blockAtPoint3D([one], cam, face)?.id, 'one');
  const base = projectPoint(cam, { x: 1080, y: 0, z: 770 });
  assert.equal(blockAtPoint3D([one], cam, base)?.id, 'one');
  const farAway = projectPoint(cam, { x: 300, y: 0, z: 1100 });
  assert.equal(blockAtPoint3D([one], cam, farAway), null);
});

test('blockAtPoint3D prefers the block nearer the viewer when projections overlap', () => {
  const cam = makeCamera3D(TABLET, TABLET_PAD);
  const back = block('back', 5, 1000, 500, 1);
  const front = block('front', 1, 1000, 600, 2);
  const backTop = projectPoint(cam, { x: 1000, y: SCENE3D.feetLift + 5 * CELL - CELL * 0.4, z: 500 });
  const frontFace = projectPoint(cam, {
    x: 1000,
    y: SCENE3D.feetLift + CELL * 0.5,
    z: 600 + SCENE3D.thickness / 2 + 1,
  });
  assert.equal(blockAtPoint3D([back, front], cam, backTop)?.id, 'back', 'high part of the tall back block');
  assert.equal(blockAtPoint3D([back, front], cam, frontFace)?.id, 'front', 'front block covers the overlap');
  assert.equal(blockAtPoint3D([front, back], cam, frontFace)?.id, 'front', 'order does not matter');
});

test('blockAtPoint3D keeps small blocks touchable on a small viewport', () => {
  const viewport = { width: 390, height: 844 };
  const cam = makeCamera3D(viewport, { top: 70, right: 12, bottom: 22, left: 12 });
  const one = block('one', 1, 1080, 770, 1);
  const rect = blockScreenRect(one, cam);
  const cx = (rect.minX + rect.maxX) / 2;
  const cy = (rect.minY + rect.maxY) / 2;
  assert.ok(rect.maxX - rect.minX < 58, 'block is smaller than the minimum touch size on a phone');
  assert.equal(blockAtPoint3D([one], cam, { x: cx + 26, y: cy })?.id, 'one', 'padded hit area');
  assert.equal(blockAtPoint3D([one], cam, { x: cx + 60, y: cy }), null, 'outside padded hit area');
});

test('face openness animates blinks and stays open for happy or surprised faces', () => {
  const seed = hashText('block-1');
  assert.equal(faceOpenness(0.2, seed, true, false), 1, 'happy faces stay open');
  assert.equal(faceOpenness(0.2, seed, false, true), 1.14, 'surprised faces widen');
  // A blink happens for a short window each 4.3 seconds; sample the cycle.
  let sawClosed = false;
  let sawOpen = false;
  for (let t = 0; t < 4.3; t += 0.02) {
    const openness = faceOpenness(t, seed, false, false);
    if (openness < 0.5) sawClosed = true;
    if (openness > 0.99) sawOpen = true;
  }
  assert.ok(sawClosed && sawOpen, 'normal faces blink and reopen');
});
