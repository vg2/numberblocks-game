/**
 * CUSTOM LAYOUT OVERRIDES
 * =======================
 *
 * Add an entry here to force a particular Numberblock to use a layout you
 * designed yourself. Your entry always wins over the built-in 1-20 show
 * shapes and over the generated 21-100 shapes.
 *
 * HOW TO WRITE A LAYOUT
 * ---------------------
 * - The key is the number the block represents (1-100).
 * - `rows` is a list of strings, top row first.
 * - Use `X` (or `#`) for a block cell. Use `.` (or a space) for an empty cell.
 * - X/# cells automatically take that number's normal show colours, one cell
 *   at a time: white with red outline for the tens part, bright unit colours
 *   for the extra blocks, pale tens-family colours for 20+, pink/red for 100.
 * - Add `color: "#rrggbb"` to make every X/# cell one uniform colour instead.
 * - The number of coloured cells MUST equal the number. `npm test` checks
 *   this, and the game falls back to the normal shape if an entry is invalid.
 * - Rows can be different lengths; short rows are padded on the right with
 *   empty cells. Outer empty rows and columns are trimmed automatically.
 *
 * MULTI-COLOUR LAYOUTS (`palette`)
 * --------------------------------
 * Any character other than ., -, _, space, X and # is a palette token. Map it
 * in `palette` to either a hex fill colour or `{ fill, outline }`. `accent`
 * sets the limb/sparkle colour (optional; defaults to the number's accent).
 *
 * EXAMPLES (uncomment and edit to try them)
 * -----------------------------------------
 *   // Uniform colour: Eleven as four on top, four in the middle, three below.
 *   11: {
 *     rows: [
 *       "XXXX",
 *       "XXXX",
 *       "XXX.",
 *     ],
 *     color: "#38bdf8",
 *   },
 *
 *   // Default show colours with a new shape: a rounded barrel for 37.
 *   37: {
 *     rows: [
 *       "..XXX..",
 *       ".XXXXX.",
 *       "XXXXXXX",
 *       "XXXXXXX",
 *       "XXXXXXX",
 *       ".XXXXX.",
 *       "..XXX..",
 *     ],
 *   },
 *
 *   // Multi-colour layout with a custom palette and accent:
 *   14: {
 *     rows: [
 *       "gg..",
 *       "ggww",
 *       "wwww",
 *       "wwww",
 *     ],
 *     palette: {
 *       g: "#42d117",
 *       w: { fill: "#ffffff", outline: "#e52432" },
 *     },
 *     accent: "#e52432",
 *   },
 *
 * Built-in 1-20 show layouts live in `layouts.js`, along with the portrait
 * grid generator for 21-100. You only need an entry here for numbers you want
 * to look a specific way.
 */
export const LAYOUT_OVERRIDES = {
  // Add your custom numbers below. For example:
  // 25: {
  //   rows: ["XXXXX", "XXXXX", "XXXXX", "XXXXX", "XXXXX"],
  //   color: "#fbbf24",
  // },
};
