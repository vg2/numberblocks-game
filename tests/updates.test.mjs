import test from 'node:test';
import assert from 'node:assert/strict';

import { UPDATE_TIMINGS, updateButtonPresentation } from '../src/updates.js';

test('update button stays hidden in a browser tab until an update is ready', () => {
  assert.deepEqual(updateButtonPresentation('idle', false), {
    visible: false,
    label: 'Check for updates',
    highlight: false,
    busy: false,
  });
  assert.equal(updateButtonPresentation('checking', false).visible, false);
  const available = updateButtonPresentation('available', false);
  assert.equal(available.visible, true);
  assert.equal(available.highlight, true);
  assert.match(available.label, /Update available/);
});

test('installed PWA always offers the update button and shows busy states', () => {
  const idle = updateButtonPresentation('idle', true);
  assert.equal(idle.visible, true);
  assert.equal(idle.highlight, false);
  assert.equal(idle.busy, false);
  assert.match(idle.label, /Check for updates/);

  const checking = updateButtonPresentation('checking', true);
  assert.equal(checking.visible, true);
  assert.equal(checking.busy, true);
  assert.equal(checking.highlight, false);

  const available = updateButtonPresentation('available', true);
  assert.equal(available.visible, true);
  assert.equal(available.highlight, true);
  assert.equal(available.busy, false);

  const updating = updateButtonPresentation('updating', true);
  assert.equal(updating.visible, true);
  assert.equal(updating.highlight, true);
  assert.equal(updating.busy, true);
});

test('unsupported environments never show the update button', () => {
  for (const installed of [true, false]) {
    assert.equal(updateButtonPresentation('unsupported', installed).visible, false);
  }
});

test('update timings are sane', () => {
  assert.ok(UPDATE_TIMINGS.firstCheckMs > 0);
  assert.ok(UPDATE_TIMINGS.minRecheckMs > 0);
  assert.ok(UPDATE_TIMINGS.intervalMs > UPDATE_TIMINGS.minRecheckMs);
  assert.ok(UPDATE_TIMINGS.requestTimeoutMs >= 10000, 'cache refresh gets time to download');
});
