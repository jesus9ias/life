/**
 * The subset of design tokens the canvas renderer needs.
 *
 * A canvas paints with JavaScript strings, so it cannot read the CSS custom
 * properties in `styles/tokens.css`. These three values are therefore mirrored
 * here — the only duplication of a design value in the codebase, and it is
 * deliberate.
 *
 * **Each constant names the CSS variable it must match. Change both together.**
 *
 * The alternative, reading the computed value off the document at runtime,
 * would couple the renderer to a mounted DOM and make it untestable against a
 * mocked 2D context, which frontend/spec.md §6 requires it to be.
 */

/** Fill for a live cell. Matches `--accent`. */
export const CELL_COLOR = '#10b981';

/** Grid overlay lines. Matches `--grid-line`. */
export const GRID_LINE_COLOR = '#d3d8e0';

/** The board's background, behind dead cells. Matches `--surface-well`. */
export const BOARD_BACKGROUND_COLOR = '#dde2ea';

/** Width of a grid line, in device-independent pixels. */
export const GRID_LINE_WIDTH_PX = 1;
