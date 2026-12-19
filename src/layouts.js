import { CELL, MAX_TOTAL } from './config.js';
import { LAYOUT_OVERRIDES } from './layout-overrides.js';

/**
 * Character artwork definitions.
 *
 * Every cell carries its own fill and optional outline colour. Numbers 1-20
 * use the show's main shapes and colour sets; generated 21-100 layouts use
 * pale tens-family cells plus bright unit cells, and 100 alternates pink/red.
 *
 * Rectangular shapes are portrait (taller than wide) wherever possible, and
 * every layout fits inside a 10 x 10 cell footprint.
 */

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const FILLED_LEGACY = new Set(['X', '#']);
const EMPTY = new Set(['.', '-', '_', ' ']);

function style(fill, outline) {
  return Object.freeze(outline
    ? { fill: fill.toLowerCase(), outline: outline.toLowerCase() }
    : { fill: fill.toLowerCase() });
}

/* ------------------------------------------------------------------ */
/* Show colour sets                                                    */
/* ------------------------------------------------------------------ */

/** Fully saturated single-block characters 1-6, plus 8 (pink) and 9 (grey). */
export const UNIT_COLORS = Object.freeze({
  1: '#ed1310',
  2: '#f8931f',
  3: '#f0dd18',
  4: '#42d117',
  5: '#2fd2f2',
  6: '#5b2bc0',
  8: '#f22ac1',
  9: '#9fa1a3',
});

/** Seven's seven rainbow blocks, bottom/red through top/violet. */
export const RAINBOW_COLORS = Object.freeze({
  red: '#ed1310',
  orange: '#fe8d06',
  yellow: '#efeb18',
  green: '#42da01',
  cyan: '#4fd7f7',
  indigo: '#6d1ce9',
  violet: '#b26ad5',
});

const TEN_STYLE = style('#ffffff', '#e52432');

const UNIT_STYLES = Object.freeze({
  1: style(UNIT_COLORS[1]),
  2: style(UNIT_COLORS[2]),
  3: style(UNIT_COLORS[3]),
  4: style(UNIT_COLORS[4]),
  5: style(UNIT_COLORS[5]),
  6: style(UNIT_COLORS[6]),
  8: style(UNIT_COLORS[8]),
  9: style(UNIT_COLORS[9]),
});

const RAINBOW_STYLES = Object.freeze([
  style(RAINBOW_COLORS.red),
  style(RAINBOW_COLORS.orange),
  style(RAINBOW_COLORS.yellow),
  style(RAINBOW_COLORS.green),
  style(RAINBOW_COLORS.cyan),
  style(RAINBOW_COLORS.indigo),
  style(RAINBOW_COLORS.violet),
]);

/** Pale / desaturated tens-family cells for 20, 30, 40, 50, 60, 80 and 90. */
export const TENS_STYLES = Object.freeze({
  2: style('#fddea4', '#e9a53a'), // Twenty: apricot with orange border
  3: style('#fbeea0', '#d6b12c'), // Thirty: pale yellow
  4: style('#bfe9b2', '#67a85d'), // Forty: pale green
  5: style('#b3e4f0', '#5a9fbb'), // Fifty: pale blue
  6: style('#d0c4ee', '#7f6fba'), // Sixty: pale purple
  8: style('#f6c1e4', '#c572a6'), // Eighty: pale pink
  9: style('#d9dbd8', '#98a09a'), // Ninety: pale grey
});

/** Desaturated rainbow for 70-79, ordered red through violet. */
export const PALE_RAINBOW_STYLES = Object.freeze([
  style('#f4b5bd', '#c46d7a'),
  style('#f8d2a8', '#c98d4d'),
  style('#f5eda6', '#c2b24a'),
  style('#bfe6ae', '#6fa263'),
  style('#b6e5ed', '#5f9eae'),
  style('#bdb4e8', '#7d70b7'),
  style('#d9b9e7', '#9a76b5'),
]);

const HUNDRED_PINK = style('#f22ac1', '#a81787');
const HUNDRED_RED = style('#e52432', '#98131d');

/** Nineteen's nine blocks use three shades of grey in the show. */
const NINETEEN_GREYS = Object.freeze({
  d: style('#a4a199'),
  m: style('#bcc0b6'),
  l: style('#f2efe5'),
});

/* ------------------------------------------------------------------ */
/* Built-in show layouts 1-20                                          */
/* ------------------------------------------------------------------ */

/**
 * Rows read top to bottom. A token picks a palette entry; X/# without a
 * palette entry use the number's default colour sequence. Each entry can also
 * carry `color` (uniform fill for all cells) or `accent` (limb/sparkle colour).
 */
export const BASE_DEFS = Object.freeze({
  // 1-6: fully saturated rainbow, rectangle shapes standing tall.
  1: { rows: ['X'], color: UNIT_COLORS[1] },
  2: { rows: ['X', 'X'], color: UNIT_COLORS[2] },
  3: { rows: ['X', 'X', 'X'], color: UNIT_COLORS[3] },
  4: { rows: ['XX', 'XX'], color: UNIT_COLORS[4] },
  5: { rows: ['X', 'X', 'X', 'X', 'X'], color: UNIT_COLORS[5] },
  6: { rows: ['XX', 'XX', 'XX'], color: UNIT_COLORS[6] },

  // 7: one rainbow column, red at the bottom and violet at the top.
  7: {
    rows: ['v', 'i', 'c', 'g', 'y', 'o', 'r'],
    palette: {
      v: RAINBOW_COLORS.violet,
      i: RAINBOW_COLORS.indigo,
      c: RAINBOW_COLORS.cyan,
      g: RAINBOW_COLORS.green,
      y: RAINBOW_COLORS.yellow,
      o: RAINBOW_COLORS.orange,
      r: RAINBOW_COLORS.red,
    },
    accent: RAINBOW_COLORS.indigo,
  },

  // 8: pink 2 x 4. 9: grey 3 x 3.
  8: { rows: ['XX', 'XX', 'XX', 'XX'], color: UNIT_COLORS[8] },
  9: { rows: ['XXX', 'XXX', 'XXX'], color: UNIT_COLORS[9] },

  // 10: white 2 x 5 with a red border.
  10: {
    rows: ['ww', 'ww', 'ww', 'ww', 'ww'],
    palette: { w: TEN_STYLE },
    accent: TEN_STYLE.outline,
  },

  // 11: Ten's 2 x 5 block with the red One block joined on top of the right column.
  11: {
    rows: ['.r', 'ww', 'ww', 'ww', 'ww', 'ww'],
    palette: { w: TEN_STYLE, r: UNIT_STYLES[1] },
    accent: TEN_STYLE.outline,
  },

  // 12: 3 x 4 with the two orange blocks in the middle column.
  12: {
    rows: ['www', 'wow', 'wow', 'www'],
    palette: { w: TEN_STYLE, o: UNIT_STYLES[2] },
    accent: TEN_STYLE.outline,
  },

  // 13: Ten's 2 x 5 block with three yellow blocks on the top right.
  13: {
    rows: ['.yy', 'wwy', 'ww.', 'ww.', 'ww.', 'ww.'],
    palette: { w: TEN_STYLE, y: UNIT_STYLES[3] },
    accent: TEN_STYLE.outline,
  },

  // 14: green Four (2 x 2) stacked on Ten's 2 x 5 block.
  14: {
    rows: ['gg', 'gg', 'ww', 'ww', 'ww', 'ww', 'ww'],
    palette: { g: UNIT_STYLES[4], w: TEN_STYLE },
    accent: TEN_STYLE.outline,
  },

  // 15: staircase of Ten's ten white blocks with Five's five cyan blocks as the tall side.
  15: {
    rows: ['....b', '...wb', '..wwb', '.wwwb', 'wwwwb'],
    palette: { w: TEN_STYLE, b: UNIT_STYLES[5] },
    accent: TEN_STYLE.outline,
  },

  // 16: 4 x 4 square; Ten's ten white blocks wrap around Six's six purple blocks.
  16: {
    rows: ['wwww', 'wwww', 'wppw', 'pppp'],
    palette: { w: TEN_STYLE, p: UNIT_STYLES[6] },
    accent: TEN_STYLE.outline,
  },

  // 17: Ten's 2 x 5 block in the middle, with Seven's rainbow blocks forming a step around its top-left.
  17: {
    rows: ['...v', 'ygci', 'oww.', 'rww.', '.ww.', '.ww.', '.ww.'],
    palette: {
      w: TEN_STYLE,
      r: RAINBOW_COLORS.red,
      o: RAINBOW_COLORS.orange,
      y: RAINBOW_COLORS.yellow,
      g: RAINBOW_COLORS.green,
      c: RAINBOW_COLORS.cyan,
      i: RAINBOW_COLORS.indigo,
      v: RAINBOW_COLORS.violet,
    },
    accent: TEN_STYLE.outline,
  },

  // 18: Ten's 2 x 5 block with Eight's pink blocks as a full column and bottom row.
  18: {
    rows: ['wwk', 'wwk', 'wwk', 'wwk', 'wwk', 'kkk'],
    palette: { w: TEN_STYLE, k: UNIT_STYLES[8] },
    accent: TEN_STYLE.outline,
  },

  // 19: Ten as one tall white column, with Nine's nine grey blocks beside it.
  19: {
    rows: ['w.', 'wd', 'wd', 'wd', 'wm', 'wm', 'wm', 'wl', 'wl', 'wl'],
    palette: { w: TEN_STYLE, ...NINETEEN_GREYS },
    accent: TEN_STYLE.outline,
  },

  // 20: apricot 2 x 10 with orange borders.
  20: {
    rows: ['tt', 'tt', 'tt', 'tt', 'tt', 'tt', 'tt', 'tt', 'tt', 'tt'],
    palette: { t: TENS_STYLES[2] },
    accent: TENS_STYLES[2].outline,
  },
});

/* ------------------------------------------------------------------ */
/* Default colour sequences                                            */
/* ------------------------------------------------------------------ */

function unitCellStyles(unit) {
  if (unit === 0) return [];
  if (unit === 7) return RAINBOW_STYLES.map((entry) => ({ ...entry }));
  const entry = UNIT_STYLES[unit];
  if (!entry) throw new RangeError(`No unit colour set for ${unit}.`);
  return Array.from({ length: unit }, () => ({ ...entry }));
}

function tensCellStyles(tens) {
  if (tens === 10) return Array.from({ length: 10 }, () => ({ ...TEN_STYLE }));
  if (tens === 70) {
    return Array.from({ length: 70 }, (_, index) => ({ ...PALE_RAINBOW_STYLES[index % 7] }));
  }
  const entry = TENS_STYLES[tens / 10];
  if (!entry) throw new RangeError(`No tens colour set for ${tens}.`);
  return Array.from({ length: tens }, () => ({ ...entry }));
}

function hundredCellStyles() {
  return Array.from({ length: 100 }, (_, index) => {
    const x = index % 10;
    const y = Math.floor(index / 10);
    return { ...((x + y) % 2 === 0 ? HUNDRED_PINK : HUNDRED_RED) };
  });
}

/**
 * The default style for every cell of a number, in reading order (top to
 * bottom, left to right). Overrides that use X/# inherit this sequence.
 */
export function defaultCellStyles(n) {
  if (!Number.isInteger(n) || n < 1 || n > MAX_TOTAL) {
    throw new RangeError(`No default cells for ${n}; expected an integer from 1 to ${MAX_TOTAL}.`);
  }
  if (n === MAX_TOTAL) return hundredCellStyles();
  if (n < 7) return unitCellStyles(n);
  if (n === 7) return [...RAINBOW_STYLES].reverse().map((entry) => ({ ...entry }));
  if (n < 10) return unitCellStyles(n);
  if (n === 10) return tensCellStyles(10);
  if (n < 20) return [...tensCellStyles(10), ...unitCellStyles(n - 10)];
  const tens = Math.floor(n / 10) * 10;
  return [...tensCellStyles(tens), ...unitCellStyles(n - tens)];
}

/** Accent colour used for limbs, sparkles and other character decoration. */
export function defaultAccent(n) {
  if (n === 7) return RAINBOW_COLORS.indigo;
  if (n === MAX_TOTAL) return HUNDRED_PINK.fill;
  if (n >= 10 && n < 20) return TEN_STYLE.outline;
  if (n >= 20) {
    const family = Math.floor(n / 10);
    if (family === 7) return PALE_RAINBOW_STYLES[5].outline;
    return TENS_STYLES[family].outline;
  }
  return UNIT_COLORS[n] ?? TEN_STYLE.outline;
}

/** Backwards-compatible alias. `layout.color` is now the character's accent. */
export function defaultColor(n) {
  return defaultAccent(n);
}

/* ------------------------------------------------------------------ */
/* Parsing, overrides, and validation                                  */
/* ------------------------------------------------------------------ */

function parseStyleSpec(spec, n, token) {
  if (typeof spec === 'string') {
    if (!HEX_COLOR.test(spec)) {
      throw new Error(`${n}: palette.${token} must be a 6-digit hex colour like "#38bdf8" or { fill, outline }.`);
    }
    return { fill: spec.toLowerCase() };
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error(`${n}: palette.${token} must be a hex colour or { fill, outline }.`);
  }
  if (typeof spec.fill !== 'string' || !HEX_COLOR.test(spec.fill)) {
    throw new Error(`${n}: palette.${token}.fill must be a 6-digit hex colour like "#38bdf8".`);
  }
  if (spec.outline !== undefined && (typeof spec.outline !== 'string' || !HEX_COLOR.test(spec.outline))) {
    throw new Error(`${n}: palette.${token}.outline must be a 6-digit hex colour like "#e52432".`);
  }
  return spec.outline === undefined
    ? { fill: spec.fill.toLowerCase() }
    : { fill: spec.fill.toLowerCase(), outline: spec.outline.toLowerCase() };
}

function assertHexColor(value, label) {
  if (typeof value !== 'string' || !HEX_COLOR.test(value)) {
    throw new Error(`${label} must be a 6-digit hex colour like "#38bdf8".`);
  }
  return value.toLowerCase();
}

/**
 * Parse an ASCII layout definition into normalised cells with fill colours.
 *
 * - X/# cells use `color` when supplied, otherwise the number's default cell
 *   colour sequence.
 * - Any other non-empty character is looked up in `def.palette`.
 * - `def.color` sets a uniform fill for X/# cells (and the accent if none is
 *   given). `def.accent` overrides the limb/sparkle accent colour.
 */
export function parseLayout(n, def, options = {}) {
  if (!Number.isInteger(n) || n < 1 || n > MAX_TOTAL) {
    throw new Error(`Layout key must be an integer from 1 to ${MAX_TOTAL}.`);
  }
  if (!def || !Array.isArray(def.rows) || def.rows.length === 0) {
    throw new Error(`${n}: "rows" must be a non-empty array of strings.`);
  }
  if (def.rows.some((row) => typeof row !== 'string')) {
    throw new Error(`${n}: every entry in "rows" must be a string.`);
  }

  const palette = def.palette ?? {};
  if (palette === null || typeof palette !== 'object' || Array.isArray(palette)) {
    throw new Error(`${n}: "palette" must be an object mapping row characters to colours.`);
  }

  const explicitColor = options.color ?? def.color;
  const uniformFill = explicitColor === undefined
    ? null
    : assertHexColor(explicitColor, `${n}: color`);

  const rows = def.rows.map((row) => row.replace(/\s+$/u, ''));
  const width = Math.max(...rows.map((row) => row.length));
  if (width === 0) throw new Error(`${n}: the layout has no cells.`);

  const defaults = uniformFill ? null : defaultCellStyles(n);
  let defaultIndex = 0;
  const rawCells = [];

  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      const ch = row[x];
      if (EMPTY.has(ch)) continue;

      let cellStyle;
      if (Object.prototype.hasOwnProperty.call(palette, ch)) {
        cellStyle = parseStyleSpec(palette[ch], n, ch);
      } else if (FILLED_LEGACY.has(ch)) {
        if (uniformFill) {
          cellStyle = { fill: uniformFill };
        } else {
          if (defaultIndex >= defaults.length) {
            throw new Error(`${n}: layout has too many default cells.`);
          }
          cellStyle = defaults[defaultIndex];
          defaultIndex += 1;
        }
      } else {
        throw new Error(`${n}: unsupported character "${ch}" on row ${y + 1}. Use X/# for blocks, . or space for gaps, or a token defined in palette.`);
      }

      rawCells.push({ x, y, fill: cellStyle.fill, ...(cellStyle.outline ? { outline: cellStyle.outline } : {}) });
    }
  });

  if (rawCells.length !== n) {
    throw new Error(`${n}: layout has ${rawCells.length} block cells but should have exactly ${n}.`);
  }

  // Trim empty outer rows and columns without changing the relative shape.
  const minX = Math.min(...rawCells.map((cell) => cell.x));
  const maxX = Math.max(...rawCells.map((cell) => cell.x));
  const minY = Math.min(...rawCells.map((cell) => cell.y));
  const maxY = Math.max(...rawCells.map((cell) => cell.y));

  const cells = rawCells
    .map((cell) => ({ ...cell, x: cell.x - minX, y: cell.y - minY }))
    .sort((a, b) => a.y - b.y || a.x - b.x);

  let accent;
  if (options.accent !== undefined) accent = assertHexColor(options.accent, `${n}: accent`);
  else if (def.accent !== undefined) accent = assertHexColor(def.accent, `${n}: accent`);
  else if (uniformFill) accent = uniformFill;
  else accent = defaultAccent(n);

  return {
    value: n,
    cols: maxX - minX + 1,
    rows: maxY - minY + 1,
    cells,
    color: accent,
  };
}

/* ------------------------------------------------------------------ */
/* Portrait generated layouts for 21-100                               */
/* ------------------------------------------------------------------ */

/**
 * Pick a compact PORTRAIT (or square) grid for generated numbers.
 * Every layout fits within 10 columns and 10 rows. Among valid candidates the
 * score prefers a full rectangle (few holes) and a shape closer to square,
 * while never choosing a landscape rectangle.
 */
export function generatedGrid(n) {
  if (n <= 1) return { cols: 1, rows: 1 };
  if (n <= 3) return { cols: 1, rows: n };
  if (n === MAX_TOTAL) return { cols: 10, rows: 10 };

  const minCols = Math.max(2, Math.ceil(n / 10));
  let best = null;

  for (let cols = minCols; cols <= 10; cols += 1) {
    const rows = Math.ceil(n / cols);
    if (rows > 10) continue;
    if (rows < cols) continue; // portrait or square only
    const holes = cols * rows - n;
    const score = holes + 0.35 * (rows / cols);
    if (!best || score < best.score - 1e-9) {
      best = { cols, rows, holes, score };
    }
  }

  if (!best) {
    // Not reached for 1..100, but keep a safe portrait fallback.
    const cols = Math.max(1, Math.ceil(n / 10));
    return { cols, rows: Math.ceil(n / cols) };
  }
  return { cols: best.cols, rows: best.rows };
}

export function generatedLayout(n) {
  const { cols, rows } = generatedGrid(n);
  const fullRows = Math.floor(n / cols);
  const remainder = n % cols;
  const positions = [];

  for (let y = 0; y < rows; y += 1) {
    const count = y < fullRows ? cols : y === fullRows ? remainder : 0;
    const offset = (cols - count) / 2;
    for (let i = 0; i < count; i += 1) positions.push({ x: offset + i, y });
  }

  const styles = defaultCellStyles(n);
  const cells = positions.map((position, index) => ({ ...position, ...styles[index] }));

  return {
    value: n,
    cols,
    rows,
    cells,
    color: defaultAccent(n),
  };
}

/* ------------------------------------------------------------------ */
/* Layout cache                                                        */
/* ------------------------------------------------------------------ */

const cache = new Map();
const warned = new Set();

function finishLayout(base, source) {
  return Object.freeze({
    value: base.value,
    cols: base.cols,
    rows: base.rows,
    width: base.cols * CELL,
    height: base.rows * CELL,
    cells: Object.freeze(base.cells.map((cell) => Object.freeze({
      x: cell.x,
      y: cell.y,
      fill: cell.fill,
      ...(cell.outline ? { outline: cell.outline } : {}),
    }))),
    color: base.color.toLowerCase(),
    source,
  });
}

function buildLayout(n) {
  const override = Object.prototype.hasOwnProperty.call(LAYOUT_OVERRIDES, n)
    ? LAYOUT_OVERRIDES[n]
    : undefined;

  if (override !== undefined) {
    try {
      return finishLayout(parseLayout(n, override, { color: override.color, accent: override.accent }), 'override');
    } catch (error) {
      if (!warned.has(n)) {
        warned.add(n);
        console.warn(`[Magic Mirror] Ignoring invalid layout override for ${n}: ${error.message}`);
      }
    }
  }

  if (BASE_DEFS[n]) {
    const def = BASE_DEFS[n];
    return finishLayout(parseLayout(n, def, { color: def.color, accent: def.accent }), 'base');
  }

  return finishLayout(generatedLayout(n), 'generated');
}

/** Return the cached, immutable layout for a Numberblock value. */
export function layoutFor(n) {
  if (!Number.isInteger(n) || n < 1 || n > MAX_TOTAL) {
    throw new RangeError(`No layout for ${n}; expected an integer from 1 to ${MAX_TOTAL}.`);
  }
  let layout = cache.get(n);
  if (!layout) {
    layout = buildLayout(n);
    cache.set(n, layout);
  }
  return layout;
}

/** Validate every override and return a summary. Used by tests. */
export function validateOverrides() {
  const valid = [];
  for (const [key, def] of Object.entries(LAYOUT_OVERRIDES)) {
    const n = Number(key);
    if (!Number.isInteger(n)) {
      throw new Error(`Override key "${key}" is not a whole number.`);
    }
    const parsed = parseLayout(n, def, { color: def.color, accent: def.accent });
    valid.push({ n, cells: parsed.cells.length, cols: parsed.cols, rows: parsed.rows });
  }
  return valid;
}

/* ------------------------------------------------------------------ */
/* Face placement                                                      */
/* ------------------------------------------------------------------ */

/**
 * Face positions for the show-style 1-20 layouts. Each entry is the top-left
 * cell of a two-cell-wide face region; eyes sit in that row and the mouth
 * extends into the row below.
 */
export const FACE_OVERRIDES = Object.freeze({
  6: Object.freeze({ x: 0, y: 1, width: 2 }),
  8: Object.freeze({ x: 0, y: 1, width: 2 }),
  9: Object.freeze({ x: 0, y: 1, width: 2 }),
  11: Object.freeze({ x: 0, y: 4, width: 2 }),
  12: Object.freeze({ x: 1, y: 2, width: 2 }),
  13: Object.freeze({ x: 0, y: 4, width: 2 }),
  14: Object.freeze({ x: 0, y: 5, width: 2 }),
  15: Object.freeze({ x: 1, y: 3, width: 2 }),
  16: Object.freeze({ x: 1, y: 2, width: 2 }),
  17: Object.freeze({ x: 1, y: 5, width: 2 }),
  18: Object.freeze({ x: 0, y: 4, width: 2 }),
  19: Object.freeze({ x: 0, y: 8, width: 2 }),
  20: Object.freeze({ x: 0, y: 8, width: 2 }),
});

function hasCell(layout, x, y) {
  return layout.cells.some((cell) => Math.abs(cell.x - x) < 1e-9 && Math.abs(cell.y - y) < 1e-9);
}

/**
 * Choose where the face sits. Returns the left cell and row of a face region
 * (two cells wide when possible). Custom overrides that break a pinned 1-20
 * anchor automatically fall back to the geometric choice.
 */
export function faceAnchor(layout) {
  const override = FACE_OVERRIDES[layout.value];
  if (override) {
    const valid = hasCell(layout, override.x, override.y)
      && (override.width < 2 || hasCell(layout, override.x + 1, override.y));
    if (valid) return { x: override.x, y: override.y, width: override.width };
  }

  const byRow = new Map();
  for (const cell of layout.cells) {
    if (!byRow.has(cell.y)) byRow.set(cell.y, []);
    byRow.get(cell.y).push(cell.x);
  }
  const rows = [...byRow.keys()].sort((a, b) => a - b);

  if (layout.cols === 1) {
    const y = rows[0];
    return { x: byRow.get(y)[0], y, width: 1 };
  }

  // Centre a two-cell face horizontally on the shape when possible.
  const allX = layout.cells.map((cell) => cell.x);
  const shapeCenter = (Math.min(...allX) + Math.max(...allX) + 1) / 2;
  const idealStart = shapeCenter - 1;

  for (const y of rows) {
    const xs = byRow.get(y).sort((a, b) => a - b);
    const starts = [];
    for (let i = 0; i < xs.length - 1; i += 1) {
      if (Math.abs(xs[i + 1] - xs[i] - 1) < 1e-9) starts.push(xs[i]);
    }
    if (starts.length > 0) {
      starts.sort((a, b) => Math.abs(a - idealStart) - Math.abs(b - idealStart) || a - b);
      return { x: starts[0], y, width: 2 };
    }
  }

  const y = rows[0];
  return { x: byRow.get(y)[0], y, width: 1 };
}

export function clearLayoutCache() {
  cache.clear();
  warned.clear();
}
