import { MAX_TOTAL, START_POSITION } from './config.js';

/**
 * Pure game rules. Every operation returns a fresh state and never mutates the
 * one it was given. A block is { id, value, x, y, z }.
 */

export function createInitialState() {
  return {
    blocks: [
      {
        id: 'b1',
        value: 1,
        x: START_POSITION.x,
        y: START_POSITION.y,
        z: 1,
      },
    ],
    nextId: 2,
    nextZ: 2,
  };
}

export function totalValue(blocks) {
  let total = 0;
  for (const block of blocks) total += block.value;
  return total;
}

export function findBlock(state, id) {
  return state.blocks.find((block) => block.id === id) ?? null;
}

export function remainingBudget(state) {
  return MAX_TOTAL - totalValue(state.blocks);
}

export function splitValues(n) {
  if (!Number.isInteger(n) || n < 2) return null;
  const low = Math.floor(n / 2);
  return [low, n - low];
}

export function canCopy(state, id) {
  const block = findBlock(state, id);
  if (!block) return false;
  return totalValue(state.blocks) + block.value <= MAX_TOTAL;
}

/** Result of a copy attempt, with the reason when it is refused. */
export function copyPreview(state, id) {
  const block = findBlock(state, id);
  if (!block) return { allowed: false, reason: 'missing' };
  const total = totalValue(state.blocks);
  const nextTotal = total + block.value;
  if (nextTotal > MAX_TOTAL) {
    return {
      allowed: false,
      reason: 'budget',
      value: block.value,
      total,
      nextTotal,
    };
  }
  return { allowed: true, reason: null, value: block.value, total, nextTotal };
}

/**
 * Duplicate a block through the mirror. `placements.original` is where the
 * existing block ends up; `placements.twin` is where the new copy appears.
 */
export function copyBlock(state, id, placements) {
  const block = findBlock(state, id);
  if (!block) return { ok: false, reason: 'missing', state, removed: [], created: [] };

  const preview = copyPreview(state, id);
  if (!preview.allowed) {
    return { ok: false, reason: preview.reason, state, removed: [], created: [], preview };
  }
  if (!placements?.original || !placements?.twin) {
    throw new Error('copyBlock needs placements.original and placements.twin.');
  }

  const movedOriginal = {
    ...block,
    x: placements.original.x,
    y: placements.original.y,
  };
  const twin = {
    id: `b${state.nextId}`,
    value: block.value,
    x: placements.twin.x,
    y: placements.twin.y,
    z: state.nextZ,
  };

  return {
    ok: true,
    reason: null,
    state: {
      blocks: [...state.blocks.map((item) => (item.id === id ? movedOriginal : item)), twin],
      nextId: state.nextId + 1,
      nextZ: state.nextZ + 1,
    },
    removed: [block],
    created: [movedOriginal, twin],
    preview,
  };
}

/**
 * Merge two distinct blocks into their sum. Total value is conserved. The sum
 * may not exceed 100, and with the mat budget in place it cannot, but the
 * check is kept as a rule-level guard.
 */
export function mergeBlocks(state, idA, idB, position) {
  if (idA === idB) return { ok: false, reason: 'same', state, removed: [], created: [] };

  const a = findBlock(state, idA);
  const b = findBlock(state, idB);
  if (!a || !b) return { ok: false, reason: 'missing', state, removed: [], created: [] };

  const value = a.value + b.value;
  if (value > MAX_TOTAL) {
    return { ok: false, reason: 'limit', state, removed: [], created: [] };
  }
  if (!position) throw new Error('mergeBlocks needs a target position.');

  const merged = {
    id: `b${state.nextId}`,
    value,
    x: position.x,
    y: position.y,
    z: state.nextZ,
  };

  return {
    ok: true,
    reason: null,
    state: {
      blocks: [
        ...state.blocks.filter((item) => item.id !== idA && item.id !== idB),
        merged,
      ],
      nextId: state.nextId + 1,
      nextZ: state.nextZ + 1,
    },
    removed: [a, b],
    created: [merged],
  };
}

/**
 * Split a block into floor(n/2) and ceil(n/2). `positions` is
 * [lowPosition, highPosition]. Total value is conserved.
 */
export function splitBlock(state, id, positions) {
  const block = findBlock(state, id);
  if (!block) return { ok: false, reason: 'missing', state, removed: [], created: [] };

  const halves = splitValues(block.value);
  if (!halves) {
    return { ok: false, reason: 'toosmall', state, removed: [], created: [] };
  }
  if (!Array.isArray(positions) || positions.length !== 2) {
    throw new Error('splitBlock needs [lowPosition, highPosition].');
  }

  const [lowValue, highValue] = halves;
  const low = {
    id: `b${state.nextId}`,
    value: lowValue,
    x: positions[0].x,
    y: positions[0].y,
    z: state.nextZ,
  };
  const high = {
    id: `b${state.nextId + 1}`,
    value: highValue,
    x: positions[1].x,
    y: positions[1].y,
    z: state.nextZ + 1,
  };

  return {
    ok: true,
    reason: null,
    state: {
      blocks: [...state.blocks.filter((item) => item.id !== id), low, high],
      nextId: state.nextId + 2,
      nextZ: state.nextZ + 2,
    },
    removed: [block],
    created: [low, high],
  };
}

/**
 * Knock one block off a number: N becomes (N - 1) plus a separate One.
 * `positions` is [remainderPosition, onePosition]. Total value is conserved.
 * A One has nothing to knock off.
 */
export function knockOneOff(state, id, positions) {
  const block = findBlock(state, id);
  if (!block) return { ok: false, reason: 'missing', state, removed: [], created: [] };
  if (block.value < 2) {
    return { ok: false, reason: 'toosmall', state, removed: [], created: [] };
  }
  if (!Array.isArray(positions) || positions.length !== 2) {
    throw new Error('knockOneOff needs [remainderPosition, onePosition].');
  }

  const remainder = {
    id: `b${state.nextId}`,
    value: block.value - 1,
    x: positions[0].x,
    y: positions[0].y,
    z: state.nextZ,
  };
  const one = {
    id: `b${state.nextId + 1}`,
    value: 1,
    x: positions[1].x,
    y: positions[1].y,
    z: state.nextZ + 1,
  };

  return {
    ok: true,
    reason: null,
    state: {
      blocks: [...state.blocks.filter((item) => item.id !== id), remainder, one],
      nextId: state.nextId + 2,
      nextZ: state.nextZ + 2,
    },
    removed: [block],
    created: [remainder, one],
  };
}

/** Raise a block above the others (used when a drag begins). */
export function bringToFront(state, id) {
  const block = findBlock(state, id);
  if (!block) return state;
  const raised = { ...block, z: state.nextZ };
  return {
    ...state,
    blocks: state.blocks.map((item) => (item.id === id ? raised : item)),
    nextZ: state.nextZ + 1,
  };
}

/** Structural check used by tests and before saving/restoring snapshots. */
export function validateState(state) {
  if (!state || !Array.isArray(state.blocks)) throw new Error('State has no blocks array.');
  const ids = new Set();
  let total = 0;
  for (const block of state.blocks) {
    if (!block || typeof block.id !== 'string') throw new Error('Block is missing an id.');
    if (ids.has(block.id)) throw new Error(`Duplicate block id: ${block.id}`);
    ids.add(block.id);
    if (!Number.isInteger(block.value) || block.value < 1 || block.value > MAX_TOTAL) {
      throw new Error(`Invalid block value: ${block.value}`);
    }
    if (!Number.isFinite(block.x) || !Number.isFinite(block.y)) {
      throw new Error(`Block ${block.id} has a non-finite position.`);
    }
    total += block.value;
  }
  if (total > MAX_TOTAL) throw new Error(`Mat total ${total} exceeds ${MAX_TOTAL}.`);
  return { total, count: state.blocks.length };
}
