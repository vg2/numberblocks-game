import test from 'node:test';
import assert from 'node:assert/strict';

import { MAX_TOTAL, START_POSITION } from '../src/config.js';
import {
  bringToFront,
  canCopy,
  copyBlock,
  copyPreview,
  createInitialState,
  findBlock,
  knockOneOff,
  mergeBlocks,
  remainingBudget,
  splitBlock,
  splitValues,
  totalValue,
  validateState,
} from '../src/rules.js';

function makeState(entries) {
  const blocks = entries.map(([value, x = 500, y = 500], index) => ({
    id: `t${index + 1}`,
    value,
    x,
    y,
    z: index + 1,
  }));
  return { blocks, nextId: blocks.length + 1, nextZ: blocks.length + 1 };
}

function spot(x = 100, y = 100) {
  return { x, y };
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('initial state is a single One at the start position', () => {
  const state = createInitialState();
  assert.equal(state.blocks.length, 1);
  assert.deepEqual(
    { value: state.blocks[0].value, x: state.blocks[0].x, y: state.blocks[0].y },
    { value: 1, x: START_POSITION.x, y: START_POSITION.y },
  );
  assert.equal(totalValue(state.blocks), 1);
  assert.equal(remainingBudget(state), 99);
  assert.deepEqual(validateState(state), { total: 1, count: 1 });
  assert.notEqual(createInitialState(), state);
});

test('copying adds a separate twin and increases the total by the block value', () => {
  const state = makeState([[3], [4]]);
  assert.equal(canCopy(state, 't1'), true);
  const result = copyBlock(state, 't1', { original: spot(10, 20), twin: spot(30, 40) });
  assert.equal(result.ok, true);
  assert.equal(result.state.blocks.length, 3);
  assert.equal(totalValue(result.state.blocks), 10);
  assert.deepEqual(result.created.map((b) => b.value), [3, 3]);

  const movedOriginal = result.created[0];
  const twin = result.created[1];
  assert.equal(movedOriginal.id, 't1');
  assert.equal(twin.id, 'b3');
  assert.deepEqual([movedOriginal.x, movedOriginal.y], [10, 20]);
  assert.deepEqual([twin.x, twin.y], [30, 40]);
  assert.notEqual(movedOriginal, twin);
  assert.ok(twin.z > state.nextZ - 1);

  // Input state is untouched.
  assert.equal(state.blocks.length, 2);
  assert.equal(totalValue(state.blocks), 7);
  assert.deepEqual(validateState(result.state), { total: 10, count: 3 });
});

test('copy is allowed exactly up to the 100 budget and refused beyond it', () => {
  let state = makeState([[50]]);
  let result = copyBlock(state, 't1', { original: spot(), twin: spot() });
  assert.equal(result.ok, true);
  assert.equal(totalValue(result.state.blocks), 100);
  assert.equal(remainingBudget(result.state), 0);

  const again = copyBlock(result.state, 'b2', { original: spot(), twin: spot() });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'budget');
  assert.equal(again.state, result.state);
  assert.equal(totalValue(again.state.blocks), 100);

  state = makeState([[51]]);
  assert.equal(canCopy(state, 't1'), false);
  const blocked = copyBlock(state, 't1', { original: spot(), twin: spot() });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'budget');
  assert.equal(totalValue(state.blocks), 51);

  const preview = copyPreview(state, 't1');
  assert.deepEqual(
    { allowed: preview.allowed, nextTotal: preview.nextTotal, total: preview.total },
    { allowed: false, nextTotal: 102, total: 51 },
  );
});

test('a 100 Block can never be copied because the mat is already full', () => {
  const state = makeState([[100]]);
  const result = copyBlock(state, 't1', { original: spot(), twin: spot() });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'budget');
  assert.equal(canCopy(state, 't1'), false);
  assert.equal(copyPreview(state, 't1').nextTotal, 200);
});

test('copy reports missing blocks cleanly', () => {
  const state = createInitialState();
  assert.equal(canCopy(state, 'nope'), false);
  assert.equal(copyPreview(state, 'nope').reason, 'missing');
  const result = copyBlock(state, 'nope', { original: spot(), twin: spot() });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'missing');
  assert.equal(result.state, state);
});

test('merge replaces two blocks with their sum and conserves total', () => {
  const state = makeState([[3], [4], [5]]);
  const result = mergeBlocks(state, 't1', 't2', spot(700, 800));
  assert.equal(result.ok, true);
  assert.equal(result.state.blocks.length, 2);
  assert.equal(totalValue(result.state.blocks), 12);
  assert.equal(result.created.length, 1);
  assert.equal(result.created[0].value, 7);
  assert.deepEqual([result.created[0].x, result.created[0].y], [700, 800]);
  assert.deepEqual(result.removed.map((b) => b.value), [3, 4]);
  assert.equal(findBlock(result.state, 't1'), null);
  assert.equal(findBlock(result.state, 't2'), null);
  assert.ok(findBlock(result.state, 't3'));
  assert.ok(result.created[0].z >= state.nextZ);
  assert.deepEqual(validateState(result.state), { total: 12, count: 2 });

  // Input state is untouched.
  assert.equal(state.blocks.length, 3);
  assert.equal(totalValue(state.blocks), 12);
});

test('merge rules reject same-block, missing, and over-100 merges', () => {
  const state = makeState([[40], [60]]);
  assert.equal(mergeBlocks(state, 't1', 't1', spot()).reason, 'same');
  assert.equal(mergeBlocks(state, 't1', 'missing', spot()).reason, 'missing');
  const full = mergeBlocks(state, 't1', 't2', spot());
  assert.equal(full.ok, true);
  assert.equal(full.created[0].value, 100);

  const oversized = makeState([[60], [50]]); // only possible if a state was imported badly
  const refused = mergeBlocks(oversized, 't1', 't2', spot());
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'limit');
  assert.equal(refused.state, oversized);
});

test('merging can build 100 from a full mat of smaller blocks', () => {
  let state = makeState([[64], [32], [4]]);
  for (const [a, b] of [['t1', 't2'], ['b4', 't3']]) {
    const result = mergeBlocks(state, a, b, spot());
    assert.equal(result.ok, true);
    state = result.state;
  }
  assert.equal(state.blocks.length, 1);
  assert.equal(state.blocks[0].value, 100);
  assert.equal(totalValue(state.blocks), 100);
});

test('knockOneOff turns N into (N - 1) and 1 while conserving the total', () => {
  const state = makeState([[8], [5]]);
  const result = knockOneOff(state, 't1', [spot(11, 12), spot(13, 14)]);
  assert.equal(result.ok, true);
  assert.equal(result.state.blocks.length, 3);
  assert.equal(totalValue(result.state.blocks), 13);
  assert.deepEqual(result.created.map((b) => b.value), [7, 1]);
  assert.deepEqual([result.created[0].x, result.created[0].y], [11, 12]);
  assert.deepEqual([result.created[1].x, result.created[1].y], [13, 14]);
  assert.equal(findBlock(result.state, 't1'), null);
  assert.ok(result.created[1].z > result.created[0].z);
  assert.deepEqual(validateState(result.state), { total: 13, count: 3 });

  // Input state is untouched.
  assert.equal(state.blocks.length, 2);
  assert.equal(findBlock(state, 't1').value, 8);

  // Two knocks to one: 1 + 1. Four knocks to one: 3 + 1.
  const two = knockOneOff(makeState([[2]]), 't1', [spot(), spot()]);
  assert.deepEqual(two.created.map((b) => b.value), [1, 1]);
  const four = knockOneOff(makeState([[4]]), 't1', [spot(), spot()]);
  assert.deepEqual(four.created.map((b) => b.value), [3, 1]);
});

test('knocking a block off never makes a fraction or exceeds the budget', () => {
  for (let n = 2; n <= 100; n += 1) {
    const state = makeState([[n]]);
    const result = knockOneOff(state, 't1', [spot(), spot()]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.created.map((b) => b.value), [n - 1, 1]);
    assert.equal(totalValue(result.state.blocks), n);
    assert.ok(result.state.blocks.every((b) => Number.isInteger(b.value) && b.value >= 1 && b.value <= 100));
  }
});

test('a One cannot have a block knocked off', () => {
  const state = makeState([[1], [2]]);
  const result = knockOneOff(state, 't1', [spot(), spot()]);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'toosmall');
  assert.equal(result.state, state);
  assert.equal(knockOneOff(state, 'missing', [spot(), spot()]).reason, 'missing');
  assert.throws(() => knockOneOff(state, 't2', [spot()]), /remainderPosition/u);
});

test('splitValues returns floor and ceil halves', () => {
  assert.deepEqual(splitValues(2), [1, 1]);
  assert.deepEqual(splitValues(3), [1, 2]);
  assert.deepEqual(splitValues(8), [4, 4]);
  assert.deepEqual(splitValues(9), [4, 5]);
  assert.deepEqual(splitValues(99), [49, 50]);
  assert.equal(splitValues(1), null);
  assert.equal(splitValues(0), null);
});

test('split replaces one block with two half-sized blocks and conserves total', () => {
  const state = makeState([[9], [4]]);
  const result = splitBlock(state, 't1', [spot(1, 2), spot(3, 4)]);
  assert.equal(result.ok, true);
  assert.equal(result.state.blocks.length, 3);
  assert.equal(totalValue(result.state.blocks), 13);
  assert.deepEqual(result.created.map((b) => b.value), [4, 5]);
  assert.deepEqual([result.created[0].x, result.created[0].y], [1, 2]);
  assert.deepEqual([result.created[1].x, result.created[1].y], [3, 4]);
  assert.equal(findBlock(result.state, 't1'), null);
  assert.ok(result.created[1].z > result.created[0].z);
  assert.deepEqual(validateState(result.state), { total: 13, count: 3 });
  assert.equal(state.blocks.length, 2);
});

test('a One cannot be split', () => {
  const state = makeState([[1], [2]]);
  const result = splitBlock(state, 't1', [spot(), spot()]);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'toosmall');
  assert.equal(result.state, state);
  assert.equal(splitBlock(state, 'missing', [spot(), spot()]).reason, 'missing');
});

test('bringToFront raises a block and leaves others alone', () => {
  const state = makeState([[1], [2]]);
  const raised = bringToFront(state, 't1');
  assert.ok(findBlock(raised, 't1').z > findBlock(raised, 't2').z);
  assert.equal(state.blocks[0].z, 1);
  assert.equal(bringToFront(state, 'missing'), state);
});

test('validateState rejects malformed states', () => {
  assert.throws(() => validateState(null), /no blocks array/u);
  assert.throws(() => validateState({ blocks: [{ id: 'a', value: 0, x: 0, y: 0 }] }), /Invalid block value/u);
  assert.throws(() => validateState({ blocks: [{ id: 'a', value: 1, x: 0, y: 0 }, { id: 'a', value: 2, x: 0, y: 0 }] }), /Duplicate/u);
  assert.throws(() => validateState({ blocks: [{ id: 'a', value: 101, x: 0, y: 0 }] }), /Invalid block value/u);
  assert.throws(() => validateState({ blocks: [{ id: 'a', value: 60, x: 0, y: 0 }, { id: 'b', value: 41, x: 0, y: 0 }] }), /exceeds 100/u);
  assert.throws(() => validateState({ blocks: [{ id: 'a', value: 1, x: NaN, y: 0 }] }), /non-finite/u);
});

test('random play maintains every invariant and copies/splits/merges conserve or add value correctly', () => {
  for (let trial = 0; trial < 14; trial += 1) {
    const random = rng(1000 + trial * 7919);
    let state = createInitialState();
    let highest = 1;

    for (let step = 0; step < 220; step += 1) {
      validateState(state);
      const total = totalValue(state.blocks);
      assert.ok(total >= 1 && total <= MAX_TOTAL, 'total stays within 1..100');
      assert.ok(state.blocks.length >= 1, 'at least one block always remains');
      assert.ok(state.blocks.length <= total, 'never more blocks than unit cells');

      const before = state;
      const block = state.blocks[Math.floor(random() * state.blocks.length)];
      const roll = random();

      if (roll < 0.34) {
        const expected = total + block.value <= MAX_TOTAL;
        const result = copyBlock(state, block.id, { original: spot(10, 10), twin: spot(20, 20) });
        assert.equal(result.ok, expected, `copy allow rule at step ${step}`);
        if (expected) {
          assert.equal(totalValue(result.state.blocks), total + block.value);
          assert.equal(result.state.blocks.length, before.blocks.length + 1);
          assert.equal(result.state.blocks.filter((b) => b.value === block.value).length >= 2, true);
          state = result.state;
        } else {
          assert.equal(result.reason, 'budget');
          assert.equal(result.state, before);
        }
      } else if (roll < 0.67 && state.blocks.length >= 2) {
        const first = state.blocks[Math.floor(random() * state.blocks.length)];
        let second = state.blocks[Math.floor(random() * state.blocks.length)];
        if (second.id === first.id) second = state.blocks.find((b) => b.id !== first.id);
        const result = mergeBlocks(state, first.id, second.id, spot(30, 30));
        assert.equal(result.ok, true);
        assert.equal(result.created[0].value, first.value + second.value);
        assert.equal(totalValue(result.state.blocks), total);
        assert.equal(result.state.blocks.length, before.blocks.length - 1);
        state = result.state;
      } else if (roll < 0.86) {
        const result = splitBlock(state, block.id, [spot(40, 40), spot(50, 50)]);
        if (block.value >= 2) {
          assert.equal(result.ok, true);
          assert.deepEqual(result.created.map((b) => b.value), splitValues(block.value));
          assert.equal(result.created[0].value + result.created[1].value, block.value);
          assert.equal(totalValue(result.state.blocks), total);
          assert.equal(result.state.blocks.length, before.blocks.length + 1);
          state = result.state;
        } else {
          assert.equal(result.ok, false);
          assert.equal(result.reason, 'toosmall');
          assert.equal(result.state, before);
        }
      } else {
        state = bringToFront(state, block.id);
        assert.equal(totalValue(state.blocks), total);
      }

      for (const b of state.blocks) highest = Math.max(highest, b.value);
      assert.ok(highest <= MAX_TOTAL);
    }

    // Dead-end freedom: split everything into Ones, copy up to a total of 100,
    // then merge the whole mat into a single 100 Block.
    const totalAtEnd = totalValue(state.blocks);
    let guard = 0;
    while (state.blocks.some((b) => b.value > 1)) {
      const block = state.blocks.find((b) => b.value > 1);
      const result = splitBlock(state, block.id, [spot(), spot()]);
      assert.equal(result.ok, true);
      state = result.state;
      guard += 1;
      assert.ok(guard < 1000, 'split-to-ones terminates');
    }
    assert.equal(totalValue(state.blocks), totalAtEnd);

    while (totalValue(state.blocks) < MAX_TOTAL) {
      const one = state.blocks.find((b) => b.value === 1);
      const result = copyBlock(state, one.id, { original: spot(), twin: spot() });
      assert.equal(result.ok, true);
      state = result.state;
    }

    guard = 0;
    while (state.blocks.length > 1) {
      const [a, b] = state.blocks;
      const result = mergeBlocks(state, a.id, b.id, spot());
      assert.equal(result.ok, true);
      state = result.state;
      guard += 1;
      assert.ok(guard <= 100, 'merge-to-100 terminates');
    }
    assert.equal(state.blocks[0].value, 100);
    assert.deepEqual(validateState(state), { total: 100, count: 1 });
    assert.equal(state.blocks[0].value, MAX_TOTAL);
  }
});
