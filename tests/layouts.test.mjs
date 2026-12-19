import test from 'node:test';
import assert from 'node:assert/strict';

import { CELL, MAX_TOTAL } from '../src/config.js';
import {
  BASE_DEFS,
  PALE_RAINBOW_STYLES,
  RAINBOW_COLORS,
  TENS_STYLES,
  UNIT_COLORS,
  clearLayoutCache,
  defaultCellStyles,
  faceAnchor,
  generatedGrid,
  layoutFor,
  parseLayout,
  validateOverrides,
} from '../src/layouts.js';
import { LAYOUT_OVERRIDES } from '../src/layout-overrides.js';

const isHex = (value) => /^#[0-9a-f]{6}$/u.test(value);
const coordKeys = (layout) => layout.cells.map((cell) => `${cell.x},${cell.y}`);
const fillsOf = (layout) => layout.cells.map((cell) => cell.fill);
const countFill = (layout, fill) => layout.cells.filter((cell) => cell.fill === fill).length;
const cellsWhere = (layout, predicate) => layout.cells.filter(predicate);
const hasCell = (layout, x, y, fill) => layout.cells.some((cell) => cell.x === x && cell.y === y && (!fill || cell.fill === fill));

const SHOW_SHAPES = {
  1: [1, 1], 2: [1, 2], 3: [1, 3], 4: [2, 2], 5: [1, 5], 6: [2, 3],
  7: [1, 7], 8: [2, 4], 9: [3, 3], 10: [2, 5], 11: [2, 6], 12: [3, 4],
  13: [3, 6], 14: [2, 7], 15: [5, 5], 16: [4, 4], 17: [4, 7], 18: [3, 6],
  19: [2, 10], 20: [2, 10],
};

test('every number 1-100 has a valid portrait-or-square layout inside 10 x 10 cells', () => {
  for (let n = 1; n <= MAX_TOTAL; n += 1) {
    const layout = layoutFor(n);
    assert.equal(layout.value, n, `value for ${n}`);
    assert.equal(layout.cells.length, n, `cell count for ${n}`);
    assert.equal(layout.width, layout.cols * CELL, `width for ${n}`);
    assert.equal(layout.height, layout.rows * CELL, `height for ${n}`);
    assert.ok(isHex(layout.color), `accent colour for ${n}: ${layout.color}`);
    assert.ok(layout.cols >= 1 && layout.cols <= 10, `cols for ${n}: ${layout.cols}`);
    assert.ok(layout.rows >= 1 && layout.rows <= 10, `rows for ${n}: ${layout.rows}`);
    assert.ok(layout.rows >= layout.cols, `layout ${n} must be portrait or square (${layout.cols}x${layout.rows})`);

    const seen = new Set();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const cell of layout.cells) {
      assert.ok(cell.x >= 0 && cell.x <= layout.cols - 1, `x in range for ${n}`);
      assert.ok(cell.y >= 0 && cell.y <= layout.rows - 1, `y in range for ${n}`);
      assert.ok(isHex(cell.fill), `valid fill for cell in ${n}`);
      if (cell.outline !== undefined) assert.ok(isHex(cell.outline), `valid outline for cell in ${n}`);
      const key = `${cell.x},${cell.y}`;
      assert.ok(!seen.has(key), `duplicate cell ${key} for ${n}`);
      seen.add(key);
      minX = Math.min(minX, cell.x);
      maxX = Math.max(maxX, cell.x);
      minY = Math.min(minY, cell.y);
      maxY = Math.max(maxY, cell.y);
    }
    assert.equal(minX, 0, `layout ${n} touches left edge`);
    assert.equal(minY, 0, `layout ${n} touches top edge`);
    assert.equal(maxX, layout.cols - 1, `layout ${n} fills to right edge`);
    assert.equal(maxY, layout.rows - 1, `layout ${n} fills to bottom edge`);
  }
});

test('layouts are cached and immutable', () => {
  const first = layoutFor(37);
  const second = layoutFor(37);
  assert.equal(first, second);
  assert.ok(Object.isFrozen(first));
  assert.ok(Object.isFrozen(first.cells));
  assert.ok(Object.isFrozen(first.cells[0]));
  assert.throws(() => {
    'use strict';
    first.cells.push({ x: 0, y: 0, fill: '#000000' });
  });
});

test('1-20 use the show main shapes with portrait rectangles', () => {
  for (let n = 1; n <= 20; n += 1) {
    const layout = layoutFor(n);
    assert.equal(layout.source, 'base', `source for ${n}`);
    assert.deepEqual([layout.cols, layout.rows], SHOW_SHAPES[n], `shape for ${n}`);
    assert.equal(layout.cells.length, n);
    assert.ok(BASE_DEFS[n], `base def for ${n}`);
  }
});

test('1-6, 8 and 9 use fully saturated rainbow/pink/grey fills', () => {
  for (const n of [1, 2, 3, 4, 5, 6, 8, 9]) {
    const layout = layoutFor(n);
    assert.equal(countFill(layout, UNIT_COLORS[n]), n, `${n} should be entirely ${UNIT_COLORS[n]}`);
    assert.equal(layout.color, UNIT_COLORS[n], `accent for ${n}`);
  }
  // Portrait rectangles: Two is two stacked blocks, Six is 2 wide x 3 tall, Eight is 2 x 4.
  assert.deepEqual(coordKeys(layoutFor(2)), ['0,0', '0,1']);
  assert.deepEqual(coordKeys(layoutFor(6)), ['0,0', '1,0', '0,1', '1,1', '0,2', '1,2']);
  assert.deepEqual(coordKeys(layoutFor(8)), ['0,0', '1,0', '0,1', '1,1', '0,2', '1,2', '0,3', '1,3']);
});

test('7 is one rainbow column with red at the bottom and violet at the top', () => {
  const layout = layoutFor(7);
  assert.deepEqual(coordKeys(layout), ['0,0', '0,1', '0,2', '0,3', '0,4', '0,5', '0,6']);
  assert.deepEqual(coordKeys(layout), ['0,0', '0,1', '0,2', '0,3', '0,4', '0,5', '0,6']);
  assert.deepEqual(
    layout.cells.map((cell) => cell.fill),
    [
      RAINBOW_COLORS.violet, RAINBOW_COLORS.indigo, RAINBOW_COLORS.cyan,
      RAINBOW_COLORS.green, RAINBOW_COLORS.yellow, RAINBOW_COLORS.orange, RAINBOW_COLORS.red,
    ],
  );
  assert.equal(new Set(fillsOf(layout)).size, 7);
});

test('10 is ten white blocks with a red outline', () => {
  const layout = layoutFor(10);
  for (const cell of layout.cells) {
    assert.equal(cell.fill, '#ffffff');
    assert.equal(cell.outline, '#e52432');
  }
});

test('11-19 are ten white red-outlined blocks joined with the bright 1-9 colours', () => {
  const white = { fill: '#ffffff', outline: '#e52432' };
  const cases = {
    11: { unit: 1, pale: null },
    12: { unit: 2, pale: null },
    13: { unit: 3, pale: null },
    14: { unit: 4, pale: null },
    15: { unit: 5, pale: null },
    16: { unit: 6, pale: null },
    17: { unit: 7, pale: null },
    18: { unit: 8, pale: null },
    19: { unit: 9, pale: null },
  };

  for (const [key, spec] of Object.entries(cases)) {
    const n = Number(key);
    const layout = layoutFor(n);
    const unitCount = spec.unit;
    let whiteCount = 0;
    let unitCells = [];
    for (const cell of layout.cells) {
      if (cell.fill === white.fill) {
        assert.equal(cell.outline, white.outline, `white cell outline in ${n}`);
        whiteCount += 1;
      } else {
        unitCells.push(cell);
      }
    }
    assert.equal(whiteCount, 10, `${n} has ten Ten blocks`);
    if (unitCount === 7) {
      assert.equal(unitCells.length, 7);
      assert.deepEqual(new Set(unitCells.map((cell) => cell.fill)), new Set(Object.values(RAINBOW_COLORS)));
    } else if (unitCount === 9) {
      assert.equal(unitCells.length, 9);
      assert.deepEqual(
        unitCells.reduce((counts, cell) => {
          counts[cell.fill] = (counts[cell.fill] ?? 0) + 1;
          return counts;
        }, {}),
        { '#a4a199': 3, '#bcc0b6': 3, '#f2efe5': 3 },
        'Nineteen uses three shades of grey, three blocks each',
      );
    } else {
      assert.equal(unitCells.length, unitCount);
      for (const cell of unitCells) {
        assert.equal(cell.fill, UNIT_COLORS[unitCount], `${n} unit cell colour`);
      }
    }
  }
});

test('the joined teen blocks sit where they do in the show', () => {
  // Eleven: the red One sits on top of the right-hand column of Ten.
  assert.equal(hasCell(layoutFor(11), 1, 0, UNIT_COLORS[1]), true);
  assert.equal(hasCell(layoutFor(11), 0, 0), false);

  // Twelve: the two orange blocks fill the middle column of a 3 x 4 rectangle.
  assert.equal(hasCell(layoutFor(12), 1, 1, UNIT_COLORS[2]), true);
  assert.equal(hasCell(layoutFor(12), 1, 2, UNIT_COLORS[2]), true);
  assert.equal(countFill(layoutFor(12), UNIT_COLORS[2]), 2);

  // Thirteen: three yellow blocks at the top-right.
  for (const [x, y] of [[1, 0], [2, 0], [2, 1]]) {
    assert.equal(hasCell(layoutFor(13), x, y, UNIT_COLORS[3]), true, `13 yellow at ${x},${y}`);
  }

  // Fourteen: green Four (2 x 2) stacked on top.
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    assert.equal(hasCell(layoutFor(14), x, y, UNIT_COLORS[4]), true, `14 green at ${x},${y}`);
  }

  // Fifteen: staircase with Five's cyan column on the right.
  for (let y = 0; y < 5; y += 1) {
    assert.equal(hasCell(layoutFor(15), 4, y, UNIT_COLORS[5]), true, `15 blue at 4,${y}`);
  }
  assert.equal(hasCell(layoutFor(15), 3, 1, '#ffffff'), true);
  assert.equal(hasCell(layoutFor(15), 0, 4, '#ffffff'), true);
  assert.equal(hasCell(layoutFor(15), 0, 0), false);

  // Sixteen: white top, purple centre and bottom inside a 4 x 4 square.
  assert.equal(hasCell(layoutFor(16), 1, 2, UNIT_COLORS[6]), true);
  assert.equal(hasCell(layoutFor(16), 2, 2, UNIT_COLORS[6]), true);
  assert.equal(hasCell(layoutFor(16), 0, 2, '#ffffff'), true);
  assert.equal(hasCell(layoutFor(16), 3, 2, '#ffffff'), true);
  assert.equal(countFill(layoutFor(16), UNIT_COLORS[6]), 6);

  // Seventeen: Seven's rainbow step around the top-left of Ten.
  assert.equal(hasCell(layoutFor(17), 3, 0, RAINBOW_COLORS.violet), true);
  assert.equal(hasCell(layoutFor(17), 0, 1, RAINBOW_COLORS.yellow), true);
  assert.equal(hasCell(layoutFor(17), 1, 1, RAINBOW_COLORS.green), true);
  assert.equal(hasCell(layoutFor(17), 2, 1, RAINBOW_COLORS.cyan), true);
  assert.equal(hasCell(layoutFor(17), 3, 1, RAINBOW_COLORS.indigo), true);
  assert.equal(hasCell(layoutFor(17), 0, 2, RAINBOW_COLORS.orange), true);
  assert.equal(hasCell(layoutFor(17), 0, 3, RAINBOW_COLORS.red), true);
  assert.equal(hasCell(layoutFor(17), 1, 3, '#ffffff'), true);

  // Eighteen: 3 x 6 with pink Eight's column and bottom row.
  for (let y = 0; y < 5; y += 1) {
    assert.equal(hasCell(layoutFor(18), 2, y, UNIT_COLORS[8]), true, `18 pink column at ${y}`);
  }
  for (let x = 0; x < 3; x += 1) {
    assert.equal(hasCell(layoutFor(18), x, 5, UNIT_COLORS[8]), true, `18 pink bottom at ${x}`);
  }

  // Nineteen: Ten column on the left, three shades of grey on the right, top-right empty.
  assert.equal(hasCell(layoutFor(19), 0, 0, '#ffffff'), true);
  assert.equal(hasCell(layoutFor(19), 1, 0), false);
  assert.equal(hasCell(layoutFor(19), 1, 1, '#a4a199'), true);
  assert.equal(hasCell(layoutFor(19), 1, 4, '#bcc0b6'), true);
  assert.equal(hasCell(layoutFor(19), 1, 9, '#f2efe5'), true);
});

test('20 is a tall 2 x 10 apricot rectangle with orange borders', () => {
  const layout = layoutFor(20);
  assert.equal(layout.cells.length, 20);
  for (const cell of layout.cells) {
    assert.equal(cell.fill, TENS_STYLES[2].fill);
    assert.equal(cell.outline, TENS_STYLES[2].outline);
  }
  assert.equal(layout.color, TENS_STYLES[2].outline);
});

test('21-99 combine pale tens-family cells with bright 1-9 unit cells', () => {
  const paleRainbowFills = new Set(PALE_RAINBOW_STYLES.map((entry) => entry.fill));
  const brightRainbowFills = new Set(Object.values(RAINBOW_COLORS));

  for (let n = 21; n <= 99; n += 1) {
    const layout = layoutFor(n);
    assert.equal(layout.source, 'generated', `source for ${n}`);
    const tens = Math.floor(n / 10) * 10;
    const unit = n % 10;
    const role = (index) => (index < tens ? 'tens' : 'unit');

    layout.cells.forEach((cell, index) => {
      if (role(index) === 'tens') {
        const family = tens / 10;
        if (family === 7) {
          assert.ok(paleRainbowFills.has(cell.fill), `${n}: cell ${index} should be pale rainbow, got ${cell.fill}`);
          assert.ok(cell.outline, `${n}: pale rainbow cell needs an outline`);
        } else {
          assert.equal(cell.fill, TENS_STYLES[family].fill, `${n}: cell ${index} tens fill`);
          assert.equal(cell.outline, TENS_STYLES[family].outline, `${n}: cell ${index} tens outline`);
        }
      } else if (unit === 7) {
        assert.ok(brightRainbowFills.has(cell.fill), `${n}: unit 7 cell should be bright rainbow, got ${cell.fill}`);
      } else {
        assert.equal(cell.fill, UNIT_COLORS[unit], `${n}: unit fill`);
      }
    });

    // Multiples of ten are entirely pale tens-family cells.
    if (unit === 0) {
      if (tens === 70) {
        for (const fill of paleRainbowFills) {
          assert.equal(countFill(layout, fill), 10, `70 should use each pale rainbow colour 10 times (${fill})`);
        }
      } else {
        assert.equal(countFill(layout, TENS_STYLES[tens / 10].fill), tens);
      }
    }
  }
});

test('100 is a 10 x 10 checkerboard of alternating pink and red blocks', () => {
  const layout = layoutFor(100);
  assert.equal(layout.source, 'generated');
  assert.equal(layout.cols, 10);
  assert.equal(layout.rows, 10);
  assert.equal(layout.cells.length, 100);
  assert.equal(countFill(layout, '#f22ac1'), 50);
  assert.equal(countFill(layout, '#e52432'), 50);
  for (const cell of layout.cells) {
    const expectedOutline = cell.fill === '#f22ac1' ? '#a81787' : '#98131d';
    assert.equal(cell.outline, expectedOutline);
    if (cell.x % 2 === 0) assert.equal(cell.fill, (cell.y % 2 === 0) ? '#f22ac1' : '#e52432');
    else assert.equal(cell.fill, (cell.y % 2 === 0) ? '#e52432' : '#f22ac1');
  }
});

test('generated grids are compact, portrait or square, and never exceed 10 x 10', () => {
  for (let n = 21; n <= 100; n += 1) {
    const { cols, rows } = generatedGrid(n);
    assert.ok(cols >= 2 && cols <= 10, `cols for ${n}`);
    assert.ok(rows >= cols && rows <= 10, `portrait-or-square for ${n}: ${cols}x${rows}`);
    assert.ok(cols * rows >= n, `capacity for ${n}`);
    assert.ok(cols * rows - n <= cols + 2, `not too many holes for ${n}`);
  }
  assert.deepEqual(generatedGrid(21), { cols: 3, rows: 7 });
  assert.deepEqual(generatedGrid(24), { cols: 4, rows: 6 });
  assert.deepEqual(generatedGrid(27), { cols: 3, rows: 9 });
  assert.deepEqual(generatedGrid(30), { cols: 5, rows: 6 });
  assert.deepEqual(generatedGrid(36), { cols: 6, rows: 6 });
  assert.deepEqual(generatedGrid(40), { cols: 5, rows: 8 });
  assert.deepEqual(generatedGrid(42), { cols: 6, rows: 7 });
  assert.deepEqual(generatedGrid(48), { cols: 6, rows: 8 });
  assert.deepEqual(generatedGrid(50), { cols: 5, rows: 10 });
  assert.deepEqual(generatedGrid(60), { cols: 6, rows: 10 });
  assert.deepEqual(generatedGrid(64), { cols: 8, rows: 8 });
  assert.deepEqual(generatedGrid(70), { cols: 7, rows: 10 });
  assert.deepEqual(generatedGrid(72), { cols: 8, rows: 9 });
  assert.deepEqual(generatedGrid(80), { cols: 8, rows: 10 });
  assert.deepEqual(generatedGrid(90), { cols: 9, rows: 10 });
  assert.deepEqual(generatedGrid(100), { cols: 10, rows: 10 });
});

test('generated layouts use a centred final row when a rectangle has holes', () => {
  // 22 = 4 x 6 with 22 cells: five full rows of 4, then two centred cells.
  // The first 20 are Twenty's apricot cells; the last two are orange unit cells.
  const layout = layoutFor(22);
  assert.equal(layout.cols, 4);
  assert.equal(layout.rows, 6);
  assert.deepEqual(coordKeys(layout), [
    '0,0', '1,0', '2,0', '3,0',
    '0,1', '1,1', '2,1', '3,1',
    '0,2', '1,2', '2,2', '3,2',
    '0,3', '1,3', '2,3', '3,3',
    '0,4', '1,4', '2,4', '3,4',
    '1,5', '2,5',
  ]);
  assert.equal(layout.cells.at(-2).fill, UNIT_COLORS[2]);
  assert.equal(layout.cells.at(-1).fill, UNIT_COLORS[2]);
  assert.equal(layout.cells[19].fill, TENS_STYLES[2].fill);
});

test('parseLayout handles dots, hashes, spaces, default colours, and trims empty borders', () => {
  const dotted = parseLayout(5, { rows: ['.XX', 'XXX'] });
  assert.equal(dotted.cols, 3);
  assert.equal(dotted.rows, 2);
  assert.deepEqual(dotted.cells.map(({ x, y }) => ({ x, y })), [
    { x: 1, y: 0 }, { x: 2, y: 0 },
    { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 },
  ]);
  for (const cell of dotted.cells) assert.equal(cell.fill, UNIT_COLORS[5]);
  assert.equal(dotted.color, UNIT_COLORS[5]);

  const trimmed = parseLayout(2, { rows: ['', '  ##  ', ''] });
  assert.equal(trimmed.cols, 2);
  assert.equal(trimmed.rows, 1);
  assert.deepEqual(trimmed.cells.map(({ x, y }) => ({ x, y })), [{ x: 0, y: 0 }, { x: 1, y: 0 }]);
  for (const cell of trimmed.cells) assert.equal(cell.fill, UNIT_COLORS[2]);

  const mixed = parseLayout(3, { rows: ['X.X', '.X.'] });
  assert.deepEqual(mixed.cells.map(({ x, y }) => ({ x, y })), [
    { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 },
  ]);

  const uniform = parseLayout(2, { rows: ['X_', 'X.'], color: '#ABCDEF' });
  assert.equal(uniform.color, '#abcdef');
  assert.deepEqual(uniform.cells.map((cell) => cell.fill), ['#abcdef', '#abcdef']);
  assert.equal(uniform.cells.length, 2);
});

test('parseLayout supports a palette of fill and outline styles', () => {
  const layout = parseLayout(3, {
    rows: ['ab', 'a.'],
    palette: {
      a: '#112233',
      b: { fill: '#FFFFFF', outline: '#FF0000' },
    },
    accent: '#445566',
  });
  assert.equal(layout.cells.length, 3);
  assert.deepEqual(layout.cells[0], { x: 0, y: 0, fill: '#112233' });
  assert.deepEqual(layout.cells[1], { x: 1, y: 0, fill: '#ffffff', outline: '#ff0000' });
  assert.deepEqual(layout.cells[2], { x: 0, y: 1, fill: '#112233' });
  assert.equal(layout.color, '#445566');

  // X/# can be mixed with palette tokens: X uses the default colour sequence
  // for that number, palette tokens use their own styles.
  const mixed = parseLayout(3, {
    rows: ['Xa', 'X.'],
    palette: { a: '#abcdef' },
  });
  assert.deepEqual(mixed.cells.map((cell) => cell.fill), [UNIT_COLORS[3], '#abcdef', UNIT_COLORS[3]]);
  assert.equal(mixed.color, UNIT_COLORS[3]);
});

test('parseLayout gives clear errors for invalid definitions', () => {
  assert.throws(() => parseLayout(6, { rows: ['XXX', 'XX'] }), /5 block cells but should have exactly 6/u);
  assert.throws(() => parseLayout(4, { rows: ['XX', 'XX'], color: 'red' }), /6-digit hex/u);
  assert.throws(() => parseLayout(3, { rows: ['X?X'] }), /unsupported character/u);
  assert.throws(() => parseLayout(3, { rows: [] }), /non-empty array/u);
  assert.throws(() => parseLayout(3, { rows: ['...'] }), /should have exactly 3/u);
  assert.throws(() => parseLayout(0, { rows: ['X'] }), /integer from 1 to 100/u);
  assert.throws(() => parseLayout(3, { rows: ['abc'], palette: { a: '#000000', b: 'red', c: '#ffffff' } }), /palette\.b/u);
  assert.throws(() => parseLayout(2, { rows: ['ab'], palette: { a: '#000000', b: { fill: '#ffffff', outline: 'none' } } }), /palette\.b\.outline/u);
  assert.throws(() => parseLayout(2, { rows: ['ab'], palette: [] }), /"palette" must be an object/u);
  assert.throws(() => parseLayout(2, { rows: ['XX'], accent: 'blue' }), /accent must be a 6-digit hex/u);
});

test('the shipped override table validates', () => {
  const valid = validateOverrides();
  for (const entry of valid) {
    assert.ok(entry.n >= 1 && entry.n <= 100);
    assert.equal(entry.cells, entry.n);
  }
});

test('an override wins over the built-in shape and keeps legacy uniform colour', () => {
  const had = Object.prototype.hasOwnProperty.call(LAYOUT_OVERRIDES, 23);
  const previous = LAYOUT_OVERRIDES[23];
  try {
    LAYOUT_OVERRIDES[23] = {
      rows: ['XXXXXX', 'XXXXXX', 'XXXXXX', 'XXXXX.'],
      color: '#123456',
    };
    clearLayoutCache();
    const custom = layoutFor(23);
    assert.equal(custom.source, 'override');
    assert.deepEqual([custom.cols, custom.rows], [6, 4]);
    assert.equal(custom.color, '#123456');
    assert.equal(custom.cells.length, 23);
    for (const cell of custom.cells) assert.equal(cell.fill, '#123456');

    delete LAYOUT_OVERRIDES[23];
    clearLayoutCache();
    assert.equal(layoutFor(23).source, 'generated');

    LAYOUT_OVERRIDES[4] = { rows: ['X', 'X', 'X', 'X'] };
    clearLayoutCache();
    const tallFour = layoutFor(4);
    assert.equal(tallFour.source, 'override');
    assert.deepEqual([tallFour.cols, tallFour.rows], [1, 4]);
    for (const cell of tallFour.cells) assert.equal(cell.fill, UNIT_COLORS[4]);
  } finally {
    if (had) LAYOUT_OVERRIDES[23] = previous;
    else delete LAYOUT_OVERRIDES[23];
    delete LAYOUT_OVERRIDES[4];
    clearLayoutCache();
  }
});

test('an override can use its own palette and accent', () => {
  const had = Object.prototype.hasOwnProperty.call(LAYOUT_OVERRIDES, 14);
  const previous = LAYOUT_OVERRIDES[14];
  try {
    LAYOUT_OVERRIDES[14] = {
      rows: ['abcd', 'a..d', 'a..d', 'a..d', 'a..d', 'a..d'], // 4 + 2 * 5 = 14
      palette: { a: '#111111', b: '#222222', c: '#333333', d: { fill: '#ffffff', outline: '#ff0000' } },
      accent: '#abcdef',
    };
    clearLayoutCache();
    const custom = layoutFor(14);
    assert.equal(custom.source, 'override');
    assert.deepEqual([custom.cols, custom.rows], [4, 6]);
    assert.equal(custom.cells.length, 14);
    assert.equal(custom.color, '#abcdef');
    assert.equal(countFill(custom, '#111111'), 6);
    assert.equal(countFill(custom, '#222222'), 1);
    assert.equal(countFill(custom, '#333333'), 1);
    assert.equal(countFill(custom, '#ffffff'), 6);
    for (const cell of cellsWhere(custom, (item) => item.fill === '#ffffff')) assert.equal(cell.outline, '#ff0000');
  } finally {
    if (had) LAYOUT_OVERRIDES[14] = previous;
    else delete LAYOUT_OVERRIDES[14];
    clearLayoutCache();
  }
});

test('an invalid override falls back with a warning', () => {
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    LAYOUT_OVERRIDES[23] = { rows: ['XXX'] };
    clearLayoutCache();
    const layout = layoutFor(23);
    assert.equal(layout.source, 'generated');
    assert.equal(layout.cells.length, 23);
    assert.ok(warnings.some((line) => line.includes('Ignoring invalid layout override for 23')));
  } finally {
    console.warn = originalWarn;
    delete LAYOUT_OVERRIDES[23];
    clearLayoutCache();
  }
});

test('faceAnchor places faces on real cells for the show layouts', () => {
  assert.deepEqual(faceAnchor(layoutFor(1)), { x: 0, y: 0, width: 1 });
  assert.deepEqual(faceAnchor(layoutFor(2)), { x: 0, y: 0, width: 1 });
  assert.deepEqual(faceAnchor(layoutFor(4)), { x: 0, y: 0, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(5)), { x: 0, y: 0, width: 1 });
  assert.deepEqual(faceAnchor(layoutFor(6)), { x: 0, y: 1, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(7)), { x: 0, y: 0, width: 1 });
  assert.deepEqual(faceAnchor(layoutFor(8)), { x: 0, y: 1, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(10)), { x: 0, y: 0, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(11)), { x: 0, y: 4, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(12)), { x: 1, y: 2, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(13)), { x: 0, y: 4, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(14)), { x: 0, y: 5, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(15)), { x: 1, y: 3, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(16)), { x: 1, y: 2, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(17)), { x: 1, y: 5, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(18)), { x: 0, y: 4, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(19)), { x: 0, y: 8, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(20)), { x: 0, y: 8, width: 2 });
  assert.deepEqual(faceAnchor(layoutFor(100)), { x: 4, y: 0, width: 2 });

  const vertical = parseLayout(4, { rows: ['X', 'X', 'X', 'X'] });
  assert.deepEqual(faceAnchor(vertical), { x: 0, y: 0, width: 1 });

  // Generated layouts centre a two-cell face on the top row.
  assert.deepEqual(faceAnchor(layoutFor(24)), { x: 1, y: 0, width: 2 });
});

test('faceAnchor falls back gracefully when a custom override breaks a pinned anchor', () => {
  const had = Object.prototype.hasOwnProperty.call(LAYOUT_OVERRIDES, 11);
  const previous = LAYOUT_OVERRIDES[11];
  try {
    LAYOUT_OVERRIDES[11] = { rows: ['XXX', 'XXX', 'XXXX', 'X..'] }; // 3 + 3 + 4 + 1 = 11 cells, 4 rows
    clearLayoutCache();
    const layout = layoutFor(11);
    assert.equal(layout.source, 'override');
    assert.equal(layout.cols, 4);
    assert.equal(layout.rows, 4);
    const anchor = faceAnchor(layout);
    assert.equal(anchor.width, 2);
    assert.equal(anchor.y, 0);
    assert.equal(anchor.x, 1);
    assert.ok(layout.cells.some((cell) => cell.x === anchor.x && cell.y === anchor.y));
    assert.ok(layout.cells.some((cell) => cell.x === anchor.x + 1 && cell.y === anchor.y));
  } finally {
    if (had) LAYOUT_OVERRIDES[11] = previous;
    else delete LAYOUT_OVERRIDES[11];
    clearLayoutCache();
  }
});

test('defaultCellStyles returns one style per cell for every number', () => {
  for (let n = 1; n <= 100; n += 1) {
    const styles = defaultCellStyles(n);
    assert.equal(styles.length, n, `styles count for ${n}`);
    for (const entry of styles) {
      assert.ok(isHex(entry.fill));
      if (entry.outline !== undefined) assert.ok(isHex(entry.outline));
    }
  }
  // 12 default = ten white/red cells then two orange cells.
  const twelve = defaultCellStyles(12);
  assert.equal(twelve.filter((entry) => entry.fill === '#ffffff' && entry.outline === '#e52432').length, 10);
  assert.equal(twelve.filter((entry) => entry.fill === UNIT_COLORS[2]).length, 2);
  // A sixty cell is pale purple; 67 has pale purple tens plus a bright rainbow seven.
  const sixtySeven = defaultCellStyles(67);
  assert.equal(sixtySeven.slice(0, 60).every((entry) => entry.fill === TENS_STYLES[6].fill), true);
  assert.deepEqual(new Set(sixtySeven.slice(60).map((entry) => entry.fill)), new Set(Object.values(RAINBOW_COLORS)));
});
