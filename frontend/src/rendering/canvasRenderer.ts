/**
 * Canvas drawing (frontend/spec.md §6, main spec §7).
 *
 * Every function takes the 2D context as an argument and returns `void`. There
 * is no internal state and no reference to a DOM node, which is what lets these
 * be tested against a mocked context rather than against pixels.
 *
 * The module depends only on the shared types and the design tokens — not on
 * the engine. Parsing a cell key is four lines, and duplicating them keeps the
 * renderer a module about pixels rather than one that also knows how the
 * simulation represents a board.
 */
// The board's own background comes from the CSS of the well the canvases sit
// in, so the cell layer clears to transparency rather than painting over it.
import { CELL_COLOR, GRID_LINE_COLOR, GRID_LINE_WIDTH_PX } from '@/config/tokens';
import type { CellKey, CellSet, Diff } from '@/engine/types';

/** Reads a position out of a `"row,col"` key. */
function positionOf(key: CellKey): { row: number; col: number } {
  const separator = key.indexOf(',');
  return {
    row: Number(key.slice(0, separator)),
    col: Number(key.slice(separator + 1)),
  };
}

function paintCell(ctx: CanvasRenderingContext2D, key: CellKey, cellSize: number): void {
  const { row, col } = positionOf(key);
  // Column is the x axis and row is the y axis. Swapping them produces a board
  // that looks plausible but is mirrored along the diagonal.
  ctx.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
}

function eraseCell(ctx: CanvasRenderingContext2D, key: CellKey, cellSize: number): void {
  const { row, col } = positionOf(key);
  ctx.clearRect(col * cellSize, row * cellSize, cellSize, cellSize);
}

/**
 * Repaints the whole board.
 *
 * Used on mount, on resize and after an import — anything that is not a normal
 * simulation step. During play, {@link drawDiff} does the work instead.
 */
export function drawFullBoard(
  ctx: CanvasRenderingContext2D,
  cells: CellSet,
  rows: number,
  cols: number,
  cellSize: number,
): void {
  ctx.clearRect(0, 0, cols * cellSize, rows * cellSize);

  ctx.fillStyle = CELL_COLOR;
  for (const key of cells) {
    paintCell(ctx, key, cellSize);
  }
}

/**
 * Applies one generation's changes.
 *
 * This is the function that makes large boards viable (main spec §7): a 300x300
 * board with a handful of live cells costs a handful of draw calls, not ninety
 * thousand. Nothing outside `born` and `died` is touched — in particular the
 * board is never cleared here, which would defeat the entire point while still
 * looking correct on screen.
 */
export function drawDiff(ctx: CanvasRenderingContext2D, diff: Diff, cellSize: number): void {
  ctx.fillStyle = CELL_COLOR;
  for (const key of diff.born) {
    paintCell(ctx, key, cellSize);
  }

  for (const key of diff.died) {
    eraseCell(ctx, key, cellSize);
  }
}

/**
 * Draws the grid overlay.
 *
 * Issues no cell fills or clears at all. It is meant for its own canvas layer,
 * stacked over the cell canvas — that separation is what makes §6's promise
 * true, that toggling the grid never triggers a cell redraw and vice versa. On
 * a single canvas it could not: a grid line sits exactly on the boundary
 * between two cells, so erasing it would erase their edges too.
 */
export function drawGrid(
  ctx: CanvasRenderingContext2D,
  rows: number,
  cols: number,
  cellSize: number,
): void {
  const width = cols * cellSize;
  const height = rows * cellSize;

  ctx.strokeStyle = GRID_LINE_COLOR;
  ctx.lineWidth = GRID_LINE_WIDTH_PX;
  ctx.beginPath();

  // One line per boundary, including the two outer edges: cols + 1 vertical
  // and rows + 1 horizontal.
  for (let col = 0; col <= cols; col += 1) {
    const x = col * cellSize;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }

  for (let row = 0; row <= rows; row += 1) {
    const y = row * cellSize;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }

  ctx.stroke();
}

/** Removes the grid overlay from its layer, leaving the cell layer untouched. */
export function clearGrid(
  ctx: CanvasRenderingContext2D,
  rows: number,
  cols: number,
  cellSize: number,
): void {
  ctx.clearRect(0, 0, cols * cellSize, rows * cellSize);
}
