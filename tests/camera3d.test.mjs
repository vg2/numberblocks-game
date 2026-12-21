import test from 'node:test';
import assert from 'node:assert/strict';

import { CELL, MIRROR, MIRROR_3D, SCENE3D, START_POSITION, WORLD } from '../src/config.js';
import {
  CONTENT_3D,
  VIEW_3D,
  contentVolume3D,
  fitCamera3D,
  fitCameraToBlocks,
  lerpCamera3D,
  makeCamera3D,
  projectPoint,
  rayFromScreen,
  screenToGround,
} from '../src/camera3d.js';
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
  // The fit leaves a 0.2% safety margin, which is a couple of pixels on screen.
  const slack = 4;
  const touchesWidth = Math.min(...xs) - TABLET_PAD.left < slack || (TABLET.width - TABLET_PAD.right) - Math.max(...xs) < slack;
  const touchesHeight = Math.min(...ys) - TABLET_PAD.top < slack || (TABLET.height - TABLET_PAD.bottom) - Math.max(...ys) < slack;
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
    { x: START_POSITION.x, y: START_POSITION.y },
    { x: WORLD.width, y: WORLD.height },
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

/** Lay out blocks like the game's setValues helper: four per row below the mirror. */
function tidyBlocks(values) {
  const mirrorLeft = MIRROR.x - MIRROR_3D.frameWidth / 2 - 46;
  const mirrorRight = MIRROR.x + MIRROR_3D.frameWidth / 2 + 46;
  const placed = [];
  values.forEach((value, index) => {
    const size = blockSize(value);
    const col = index % 4;
    const row = Math.floor(index / 4);
    const rectAt = (x, y) => ({
      minX: x - size.width / 2,
      minY: y - size.height / 2,
      maxX: x + size.width / 2,
      maxY: y + size.height / 2,
    });
    const desired = { x: 360 + col * 480, y: 760 + row * 310 };
    let chosen = { x: WORLD.width / 2, y: 900, rect: rectAt(WORLD.width / 2, 900) };
    // Nudge into the world and sideways/down until clear of the mirror zone and earlier blocks.
    for (let n = 0; n < 400; n += 1) {
      const x = Math.min(Math.max(desired.x + (n % 20) * CELL * 0.25, size.width / 2 + 26), WORLD.width - size.width / 2 - 26);
      const y = Math.min(Math.max(desired.y + Math.floor(n / 20) * CELL * 0.25, size.height / 2 + 26), WORLD.height - size.height / 2 - 26);
      const rect = rectAt(x, y);
      const hitsMirror = rect.maxX > mirrorLeft && rect.minX < mirrorRight
        && rect.maxY > MIRROR.y - 200 && rect.minY < MIRROR.y + 250;
      const hitsOther = placed.some((other) => rect.minX < other.rect.maxX && rect.maxX > other.rect.minX
        && rect.minY < other.rect.maxY && rect.maxY > other.rect.minY);
      if (!hitsMirror && !hitsOther) {
        chosen = { x, y, rect };
        break;
      }
    }
    placed.push({ id: `b${index}`, value, x: chosen.x, y: chosen.y, z: index + 1, rect: chosen.rect });
  });
  return placed;
}

test('content volume wraps the mirror and every block with margin', () => {
  const single = [{ id: 'one', value: 1, x: START_POSITION.x, y: START_POSITION.y, z: 1 }];
  const volume = contentVolume3D(single);
  assert.ok(volume.minX <= MIRROR.x - MIRROR_3D.frameWidth / 2 - CONTENT_3D.margin + 1e-6, 'mirror left edge is inside');
  assert.ok(volume.maxX >= MIRROR.x + MIRROR_3D.frameWidth / 2 + CONTENT_3D.margin - 1e-6, 'mirror right edge is inside');
  assert.ok(volume.minZ <= MIRROR.y - CONTENT_3D.mirrorHalfDepth - CONTENT_3D.margin + 1e-6, 'mirror back is inside');
  assert.ok(volume.maxZ >= START_POSITION.y + SCENE3D.thickness / 2 + CONTENT_3D.margin - 1e-6, 'One front is inside');
  assert.ok(volume.maxY >= CONTENT_3D.mirrorTop, 'mirror top is inside');

  const tall = [{ id: 'hundred', value: 100, x: 1000, y: 910, z: 1 }];
  const tallVolume = contentVolume3D(tall);
  assert.ok(tallVolume.maxY > tallVolume.minY + 10 * CELL, 'tall block height is included');
  assert.ok(tallVolume.minX < 1000 - 5 * CELL, 'tall block width is included');
  assert.ok(tallVolume.maxY > volume.maxY, 'taller content frames higher than just the mirror');
});

test('the camera sits close for few blocks and backs away as blocks spread out', () => {
  const pad = { top: 92, right: 24, bottom: 20, left: 24 };
  const wholeMat = makeCamera3D(TABLET, pad);
  const one = [{ id: 'one', value: 1, x: START_POSITION.x, y: START_POSITION.y, z: 1 }];
  const closed = fitCameraToBlocks(one, TABLET, pad);
  assert.ok(closed.distance < wholeMat.distance * 0.75, `one block zoomed in (${closed.distance.toFixed(0)} vs whole mat ${wholeMat.distance.toFixed(0)})`);

  const gallery = tidyBlocks([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 33]);
  const wide = fitCameraToBlocks(gallery, TABLET, pad);
  assert.ok(wide.distance > closed.distance * 1.25, `more blocks zoom out (${closed.distance.toFixed(0)} -> ${wide.distance.toFixed(0)})`);

  const hundred = fitCameraToBlocks([{ id: 'h', value: 100, x: 1000, y: 910, z: 1 }], TABLET, pad);
  assert.ok(hundred.distance > closed.distance, 'a One Hundred needs a wider view than a single One');

  // Every block in the gallery stays inside the padded part of the viewport.
  for (const b of gallery) {
    const r = blockScreenRect(b, wide);
    assert.ok(r.minX >= pad.left - 1e-3 && r.maxX <= TABLET.width - pad.right + 1e-3, `block ${b.value} within padded x`);
    assert.ok(r.minY >= pad.top - 1e-3 && r.maxY <= TABLET.height - pad.bottom + 1e-3, `block ${b.value} within padded y`);
  }
});

test('visible toasts make the camera back out to keep the framed content clear', () => {
  const blocks = tidyBlocks([1, 2, 3, 4, 5, 6]);
  const normal = fitCameraToBlocks(blocks, TABLET, TABLET_PAD);
  const withToast = fitCameraToBlocks(blocks, TABLET, { ...TABLET_PAD, top: TABLET_PAD.top + 70 });
  assert.ok(withToast.distance > normal.distance, 'extra top padding zooms out');
  for (const b of blocks) {
    const r = blockScreenRect(b, withToast);
    assert.ok(r.minY >= TABLET_PAD.top + 70 - 1e-3, `block ${b.value} starts below the toast area`);
  }
});

test('a lone block is framed inside the padding even on a portrait viewport', () => {
  const viewport = { width: 390, height: 844 };
  const pad = { top: 90, right: 14, bottom: 20, left: 14 };
  const blocks = tidyBlocks([1, 2, 3]);
  const cam = fitCameraToBlocks(blocks, viewport, pad);
  for (const b of blocks) {
    const r = blockScreenRect(b, cam);
    assert.ok(r.minX >= pad.left - 1e-3 && r.maxX <= viewport.width - pad.right + 1e-3, `portrait block ${b.value} x`);
    assert.ok(r.minY >= pad.top - 1e-3 && r.maxY <= viewport.height - pad.bottom + 1e-3, `portrait block ${b.value} y`);
  }
  // Orientation is unchanged by the fit.
  assert.equal(cam.position.x, cam.target.x);
  assert.ok(cam.position.y > cam.target.y && cam.position.z > cam.target.z);
});

test('lerpCamera3D blends target and distance and always returns a valid camera', () => {
  const pad = { top: 92, right: 24, bottom: 20, left: 24 };
  const one = fitCameraToBlocks([{ id: 'one', value: 1, x: START_POSITION.x, y: START_POSITION.y, z: 1 }], TABLET, pad);
  const many = fitCameraToBlocks(tidyBlocks([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 33]), TABLET, pad);
  assert.ok(many.distance > one.distance + 1, 'test needs different goal distances');
  assert.ok(Number.isFinite(one.pitchDeg), 'camera state records its pitch');

  const mid = lerpCamera3D(one, many, 0.5);
  approximately(mid.distance, (one.distance + many.distance) / 2, 1e-9, 'mid distance');
  for (const axis of ['x', 'y', 'z']) {
    approximately(mid.target[axis], (one.target[axis] + many.target[axis]) / 2, 1e-9, `mid target ${axis}`);
    assert.ok(Number.isFinite(mid.position[axis]), `mid position ${axis} finite`);
    assert.ok(Number.isFinite(mid.basis.forward[axis]) && Number.isFinite(mid.basis.up[axis]), `mid basis ${axis} finite`);
  }
  const projected = projectPoint(mid, { x: 1000, y: 100, z: 600 });
  assert.ok(Number.isFinite(projected.x) && Number.isFinite(projected.y) && Number.isFinite(projected.depth), 'projection stays finite');
  // The camera still sits along the fixed pitch offset from its target.
  const pitch = Math.atan2(mid.position.y - mid.target.y, mid.position.z - mid.target.z);
  approximately(pitch, (VIEW_3D.pitchDeg * Math.PI) / 180, 1e-9, 'mid pitch');

  const start = lerpCamera3D(one, many, 0);
  const end = lerpCamera3D(one, many, 1);
  assert.deepEqual(start.position, one.position);
  assert.deepEqual(end.position, many.position);
  assert.deepEqual(end.basis, many.basis);

  // A fitted volume takes its own framing: a pad-only call still frames corners.
  const volume = contentVolume3D([{ id: 'one', value: 1, x: START_POSITION.x, y: START_POSITION.y, z: 1 }]);
  const direct = fitCamera3D(volume, TABLET, pad);
  assert.deepEqual(direct.position, one.position);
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
