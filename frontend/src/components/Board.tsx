import { useCallback, useEffect, useRef, type PointerEvent, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import { CELL_SIZE_PX, TOUCH_TAP_MAX_MOVEMENT_PX } from '@/config/constants';
import type { Pattern } from '@/data/patternSchema';
import type { CellSet, Diff, Dimensions } from '@/engine/types';
import { clearGrid, drawDiff, drawFullBoard, drawGrid } from '@/rendering/canvasRenderer';

import styles from './Board.module.css';

/** MIME type carrying a dragged pattern's id (frontend/spec.md §5.1). */
const DRAG_PAYLOAD_TYPE = 'text/plain';

export interface BoardProps {
  readonly dimensions: Dimensions;
  /** Live cells, read whenever a full redraw is due. */
  readonly cells: CellSet;
  /** Bumped by the hook when the board is replaced wholesale. */
  readonly boardVersion: number;
  /**
   * A generation's changes, pushed in by the composition root.
   *
   * Needed because `step` can be triggered from the control panel or by
   * autoplay, neither of which owns a canvas. Edits made *on* the board are not
   * routed this way — those apply their diff directly, which keeps drawing
   * responsive rather than waiting on a React round trip.
   */
  readonly diff: Diff | null;
  readonly gridVisible: boolean;
  readonly selectedPattern: Pattern | null;
  /** Used to resolve a dragged pattern's id without importing the catalog. */
  readonly patternsById: ReadonlyMap<string, Pattern>;
  toggleCell(row: number, col: number): Diff | null;
  insertPattern(pattern: Pattern, centerRow: number, centerCol: number): Diff | null;
  /** Called after a click placement, so the catalog can clear its selection. */
  onSelectionConsumed(): void;
}

/**
 * The board surface.
 *
 * This is the app's one genuinely integration-level component (frontend/spec.md
 * §7): the only module that both consumes the hook's actions and calls the
 * renderer. It converts pointer coordinates into cells, forwards the resulting
 * diffs to the canvas, and does a full redraw when the board is replaced
 * wholesale.
 *
 * Two stacked canvases, not one. The cell layer and the grid layer are drawn
 * independently, which is what makes §6's promise hold — toggling the grid
 * never repaints a cell. On a single canvas it could not, because a grid line
 * sits exactly on the boundary between two cells.
 */
export function Board({
  dimensions,
  cells,
  boardVersion,
  diff,
  gridVisible,
  selectedPattern,
  patternsById,
  toggleCell,
  insertPattern,
  onSelectionConsumed,
}: BoardProps): ReactElement {
  const { t } = useTranslation();

  const cellCanvasRef = useRef<HTMLCanvasElement>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement>(null);

  /** Whether a drag-to-paint gesture is in progress. */
  const paintingRef = useRef(false);

  /**
   * Cells already painted during the current gesture.
   *
   * Without it, a slow drag fires several pointer events inside one cell and
   * flips it once per event, leaving its final state dependent on the pointer's
   * sampling rate.
   */
  const paintedRef = useRef<Set<string>>(new Set());

  /**
   * A touch's candidate tap, held until release.
   *
   * A touch cannot act on `pointerdown` the way a mouse click does: the same
   * gesture that starts a scroll also starts here, and only the finger's
   * subsequent movement (or lack of it) tells the two apart.
   */
  const pendingTapRef = useRef<{
    row: number;
    col: number;
    startX: number;
    startY: number;
  } | null>(null);

  const width = dimensions.cols * CELL_SIZE_PX;
  const height = dimensions.rows * CELL_SIZE_PX;

  // Full redraw on mount, on resize, and whenever the board is replaced
  // wholesale. Keyed on the version rather than on `cells` because a generation
  // also produces a new set — and repainting the whole board for one generation
  // is exactly what the diff path exists to avoid.
  useEffect(() => {
    const context = cellCanvasRef.current?.getContext('2d');
    if (!context) return;

    drawFullBoard(context, cells, dimensions.rows, dimensions.cols, CELL_SIZE_PX);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `cells` is read, not watched.
  }, [boardVersion, dimensions]);

  // Grid visibility touches only its own layer.
  useEffect(() => {
    const context = gridCanvasRef.current?.getContext('2d');
    if (!context) return;

    if (gridVisible) drawGrid(context, dimensions.rows, dimensions.cols, CELL_SIZE_PX);
    else clearGrid(context, dimensions.rows, dimensions.cols, CELL_SIZE_PX);
  }, [gridVisible, dimensions]);

  const applyDiff = useCallback((incoming: Diff | null): void => {
    if (!incoming) return;

    const context = cellCanvasRef.current?.getContext('2d');
    if (!context) return;

    drawDiff(context, incoming, CELL_SIZE_PX);
  }, []);

  // A generation pushed in from outside — the Step button, or autoplay.
  useEffect(() => {
    applyDiff(diff);
  }, [applyDiff, diff]);

  /** Converts client pixel coordinates into a board cell, or null if outside. */
  const cellAt = useCallback(
    (clientX: number, clientY: number): { row: number; col: number } | null => {
      const canvas = cellCanvasRef.current;
      if (!canvas) return null;

      const bounds = canvas.getBoundingClientRect();
      const col = Math.floor((clientX - bounds.left) / CELL_SIZE_PX);
      const row = Math.floor((clientY - bounds.top) / CELL_SIZE_PX);

      // Checked before the bounds test, not folded into it: `NaN` satisfies
      // every comparison below, so an event arriving without usable coordinates
      // would otherwise sail through as a cell at `NaN,NaN`.
      if (!Number.isInteger(row) || !Number.isInteger(col)) return null;

      if (row < 0 || col < 0 || row >= dimensions.rows || col >= dimensions.cols) return null;

      return { row, col };
    },
    [dimensions],
  );

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLCanvasElement>): void => {
      const cell = cellAt(event.clientX, event.clientY);
      if (!cell) return;

      // A touch's action waits for release (see `pendingTapRef`) so the
      // browser can still scroll the viewport (main spec §0 known gap,
      // resolved) — acting immediately here would fire on every scroll's
      // starting touch, not just on a tap.
      if (event.pointerType === 'touch') {
        pendingTapRef.current = {
          row: cell.row,
          col: cell.col,
          startX: event.clientX,
          startY: event.clientY,
        };
        return;
      }

      // A selected pattern turns the click into a placement rather than a
      // paint stroke, and is consumed by it — one pattern per click, not a
      // stamp tool.
      if (selectedPattern) {
        applyDiff(insertPattern(selectedPattern, cell.row, cell.col));
        onSelectionConsumed();
        return;
      }

      paintingRef.current = true;
      paintedRef.current = new Set([`${cell.row},${cell.col}`]);
      applyDiff(toggleCell(cell.row, cell.col));
    },
    [applyDiff, cellAt, insertPattern, onSelectionConsumed, selectedPattern, toggleCell],
  );

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLCanvasElement>): void => {
      if (event.pointerType === 'touch') {
        const pending = pendingTapRef.current;
        if (!pending) return;

        const distance = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
        if (distance > TOUCH_TAP_MAX_MOVEMENT_PX) pendingTapRef.current = null;
        return;
      }

      if (!paintingRef.current) return;

      const cell = cellAt(event.clientX, event.clientY);
      if (!cell) return;

      const key = `${cell.row},${cell.col}`;
      if (paintedRef.current.has(key)) return;

      paintedRef.current.add(key);
      applyDiff(toggleCell(cell.row, cell.col));
    },
    [applyDiff, cellAt, toggleCell],
  );

  const handlePointerUp = useCallback(
    (event: PointerEvent<HTMLCanvasElement>): void => {
      if (event.pointerType === 'touch') {
        const pending = pendingTapRef.current;
        pendingTapRef.current = null;
        if (!pending) return;

        if (selectedPattern) {
          applyDiff(insertPattern(selectedPattern, pending.row, pending.col));
          onSelectionConsumed();
        } else {
          applyDiff(toggleCell(pending.row, pending.col));
        }
        return;
      }

      paintingRef.current = false;
      paintedRef.current = new Set();
    },
    [applyDiff, insertPattern, onSelectionConsumed, selectedPattern, toggleCell],
  );

  /** Aborts an in-progress gesture without acting — the pointer left or was cancelled, not released. */
  const abortStroke = useCallback((): void => {
    pendingTapRef.current = null;
    paintingRef.current = false;
    paintedRef.current = new Set();
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent<HTMLCanvasElement>): void => {
    // Without this the browser refuses the drop outright.
    event.preventDefault();
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLCanvasElement>): void => {
      event.preventDefault();

      const id = event.dataTransfer.getData(DRAG_PAYLOAD_TYPE);
      const pattern = patternsById.get(id);
      if (!pattern) return;

      const cell = cellAt(event.clientX, event.clientY);
      if (!cell) return;

      // Deliberately does not consume the selection: a drop is a separate
      // gesture and must not cancel a selection made for a different placement.
      applyDiff(insertPattern(pattern, cell.row, cell.col));
    },
    [applyDiff, cellAt, insertPattern, patternsById],
  );

  return (
    <div className={styles.viewport}>
      <div className={styles.well}>
        <div className={styles.layers}>
          <canvas
            ref={cellCanvasRef}
            className={styles.cells}
            width={width}
            height={height}
            role="img"
            aria-label={t('board.canvasLabel')}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={abortStroke}
            onPointerCancel={abortStroke}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
          />
          {/* Decorative: the grid conveys nothing the cell layer does not. */}
          <canvas
            ref={gridCanvasRef}
            className={styles.grid}
            width={width}
            height={height}
            aria-hidden="true"
          />
        </div>
      </div>
    </div>
  );
}
