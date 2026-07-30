import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Board } from '@/components/Board';
import { CELL_SIZE_PX } from '@/config/constants';
import type { Pattern } from '@/data/patternSchema';

/**
 * `T-BOARD-*` (frontend/spec.md §14).
 *
 * `Board` is the app's one genuinely integration-level component: it converts
 * pointer coordinates into cells and forwards the hook's diffs to the renderer
 * (§7). These tests exercise the coordinate conversion and the callbacks — not
 * pixel output, which is `T-CANVAS-*`'s job against a mocked context.
 */

const GLIDER: Pattern = {
  id: 'glider',
  category: 'spaceships',
  rle: 'x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!',
  width: 3,
  height: 3,
  order: 1,
};

const BLINKER: Pattern = {
  id: 'blinker',
  category: 'oscillators',
  rle: 'x = 3, y = 1, rule = B3/S23\n3o!',
  width: 3,
  height: 1,
  order: 1,
};

function patternsById(...patterns: Pattern[]): ReadonlyMap<string, Pattern> {
  return new Map(patterns.map((pattern) => [pattern.id, pattern]));
}

function boardProps(overrides: Partial<Parameters<typeof Board>[0]> = {}) {
  return {
    dimensions: { rows: 50, cols: 50 },
    cells: new Set<string>(),
    boardVersion: 0,
    diff: null,
    gridVisible: true,
    selectedPattern: null,
    patternsById: patternsById(GLIDER, BLINKER),
    toggleCell: vi.fn(),
    insertPattern: vi.fn(),
    onSelectionConsumed: vi.fn(),
    ...overrides,
  };
}

/**
 * jsdom canvases have no 2D context, so `getContext` returns null and any
 * renderer call would throw. Stubbing it keeps these tests about interaction.
 */
function stubCanvasContext(): void {
  const context = {
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
}

/**
 * Positions the canvas at the viewport origin so a client coordinate maps to a
 * board coordinate directly. jsdom reports a zero-sized rect otherwise, and
 * every click would resolve to cell (0,0).
 */
function placeCanvasAtOrigin(canvas: HTMLCanvasElement, cols: number, rows: number): void {
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: cols * CELL_SIZE_PX,
    bottom: rows * CELL_SIZE_PX,
    width: cols * CELL_SIZE_PX,
    height: rows * CELL_SIZE_PX,
    toJSON: () => ({}),
  });
}

function renderBoard(overrides: Partial<Parameters<typeof Board>[0]> = {}) {
  const props = boardProps(overrides);
  render(<Board {...props} />);
  const canvas = screen.getByRole('img') as HTMLCanvasElement;
  placeCanvasAtOrigin(canvas, props.dimensions.cols, props.dimensions.rows);
  return { props, canvas };
}

/** The centre of the cell at (row, col), in client pixels. */
function centreOf(row: number, col: number): { clientX: number; clientY: number } {
  return {
    clientX: col * CELL_SIZE_PX + CELL_SIZE_PX / 2,
    clientY: row * CELL_SIZE_PX + CELL_SIZE_PX / 2,
  };
}

/**
 * Drops a pattern id on a cell.
 *
 * Built by hand rather than with `fireEvent.drop`: jsdom implements no
 * `DragEvent`, so testing-library falls back to a plain `Event`, which carries
 * neither `clientX` nor `dataTransfer` — every drop would resolve to no
 * coordinates at all. Assigning them directly is the same approach the catalog
 * suite already uses for `dragstart`.
 */
function dropPattern(canvas: HTMLCanvasElement, row: number, col: number, id: string): void {
  canvas.dispatchEvent(
    Object.assign(new Event('drop', { bubbles: true, cancelable: true }), {
      ...centreOf(row, col),
      dataTransfer: { getData: () => id },
    }),
  );
}

beforeEach(() => {
  stubCanvasContext();
});

describe('T-BOARD-01 — click toggles the corresponding cell', () => {
  it('converts pixel coordinates into the right row and column', () => {
    const { props, canvas } = renderBoard();

    fireEvent.pointerDown(canvas, centreOf(7, 3));
    fireEvent.pointerUp(canvas, centreOf(7, 3));

    expect(props.toggleCell).toHaveBeenCalledWith(7, 3);
  });

  it('does not transpose row and column', () => {
    // The failure this catches renders a board that looks plausible but is
    // mirrored along the diagonal, and only shows up on asymmetric patterns.
    const { props, canvas } = renderBoard();

    fireEvent.pointerDown(canvas, centreOf(2, 9));
    fireEvent.pointerUp(canvas, centreOf(2, 9));

    expect(props.toggleCell).toHaveBeenCalledWith(2, 9);
    expect(props.toggleCell).not.toHaveBeenCalledWith(9, 2);
  });

  it('resolves a click anywhere inside a cell to that cell', () => {
    const { props, canvas } = renderBoard();

    fireEvent.pointerDown(canvas, { clientX: 3 * CELL_SIZE_PX + 1, clientY: 7 * CELL_SIZE_PX + 1 });
    fireEvent.pointerUp(canvas, { clientX: 3 * CELL_SIZE_PX + 1, clientY: 7 * CELL_SIZE_PX + 1 });

    expect(props.toggleCell).toHaveBeenCalledWith(7, 3);
  });
});

describe('T-BOARD-02 — drag paints a sequence of cells', () => {
  it('toggles every distinct cell the pointer crosses', () => {
    const { props, canvas } = renderBoard();

    fireEvent.pointerDown(canvas, centreOf(5, 0));
    fireEvent.pointerMove(canvas, centreOf(5, 1));
    fireEvent.pointerMove(canvas, centreOf(5, 2));
    fireEvent.pointerMove(canvas, centreOf(5, 3));
    fireEvent.pointerMove(canvas, centreOf(5, 4));
    fireEvent.pointerUp(canvas, centreOf(5, 4));

    expect(props.toggleCell).toHaveBeenCalledTimes(5);
    for (let col = 0; col <= 4; col += 1) {
      expect(props.toggleCell).toHaveBeenCalledWith(5, col);
    }
  });

  it('toggles each cell only once, however many events land inside it', () => {
    // Without this, a slow drag across one cell flips it repeatedly and the
    // cell ends up in a state that depends on pointer sampling rate.
    const { props, canvas } = renderBoard();

    fireEvent.pointerDown(canvas, centreOf(5, 5));
    fireEvent.pointerMove(canvas, { clientX: 5 * CELL_SIZE_PX + 2, clientY: 5 * CELL_SIZE_PX + 2 });
    fireEvent.pointerMove(canvas, { clientX: 5 * CELL_SIZE_PX + 8, clientY: 5 * CELL_SIZE_PX + 8 });
    fireEvent.pointerUp(canvas, centreOf(5, 5));

    expect(props.toggleCell).toHaveBeenCalledTimes(1);
  });

  it('paints only while the pointer is held down', () => {
    const { props, canvas } = renderBoard();

    fireEvent.pointerMove(canvas, centreOf(5, 5));
    expect(props.toggleCell).not.toHaveBeenCalled();

    // Paired with the positive case deliberately: on its own, the assertion
    // above is satisfied by a board that never paints at all.
    fireEvent.pointerDown(canvas, centreOf(5, 6));
    fireEvent.pointerMove(canvas, centreOf(5, 7));
    expect(props.toggleCell).toHaveBeenCalledTimes(2);
  });

  it('stops painting after the pointer is released', () => {
    const { props, canvas } = renderBoard();

    fireEvent.pointerDown(canvas, centreOf(5, 0));
    fireEvent.pointerUp(canvas, centreOf(5, 0));
    fireEvent.pointerMove(canvas, centreOf(5, 1));

    expect(props.toggleCell).toHaveBeenCalledTimes(1);
  });
});

describe('T-BOARD-03 — selected pattern inserts centred on click', () => {
  it('inserts the selected pattern at the clicked cell', () => {
    const { props, canvas } = renderBoard({ selectedPattern: GLIDER });

    fireEvent.pointerDown(canvas, centreOf(10, 10));
    fireEvent.pointerUp(canvas, centreOf(10, 10));

    expect(props.insertPattern).toHaveBeenCalledWith(GLIDER, 10, 10);
  });

  it('inserts instead of toggling when a pattern is selected', () => {
    const { props, canvas } = renderBoard({ selectedPattern: GLIDER });

    fireEvent.pointerDown(canvas, centreOf(10, 10));
    fireEvent.pointerUp(canvas, centreOf(10, 10));

    expect(props.insertPattern).toHaveBeenCalledTimes(1);
    expect(props.toggleCell).not.toHaveBeenCalled();
  });

  it('clears the selection after placing, so the click is not a stamp tool', () => {
    const { props, canvas } = renderBoard({ selectedPattern: GLIDER });

    fireEvent.pointerDown(canvas, centreOf(10, 10));
    fireEvent.pointerUp(canvas, centreOf(10, 10));

    expect(props.onSelectionConsumed).toHaveBeenCalledTimes(1);
  });
});

describe('T-BOARD-04 — dropping a dragged pattern inserts it centred on the drop point', () => {
  it('resolves the dragged id against the catalog and inserts it', () => {
    const { props, canvas } = renderBoard();

    dropPattern(canvas, 20, 20, 'glider');

    expect(props.insertPattern).toHaveBeenCalledWith(GLIDER, 20, 20);
  });

  it('works with no prior selection', () => {
    const { props, canvas } = renderBoard({ selectedPattern: null });

    dropPattern(canvas, 20, 20, 'blinker');

    expect(props.insertPattern).toHaveBeenCalledWith(BLINKER, 20, 20);
  });

  it('ignores a drop carrying an unknown pattern id', () => {
    const { props, canvas } = renderBoard();

    dropPattern(canvas, 20, 20, 'not-a-pattern');
    expect(props.insertPattern).not.toHaveBeenCalled();

    // Paired with a known id, so a board that ignores every drop cannot pass.
    dropPattern(canvas, 20, 20, 'glider');
    expect(props.insertPattern).toHaveBeenCalledTimes(1);
  });
});

describe('T-BOARD-05 — dropping a pattern leaves an existing selection untouched', () => {
  it('inserts the dropped pattern, not the selected one', () => {
    const { props, canvas } = renderBoard({ selectedPattern: GLIDER });

    dropPattern(canvas, 20, 20, 'blinker');

    expect(props.insertPattern).toHaveBeenCalledWith(BLINKER, 20, 20);
  });

  it('does not consume the selection', () => {
    // Drag-and-drop is a separate gesture; it must not silently cancel a
    // selection the user made for a different placement. Paired with the
    // insertion assertion, so a board that handles no drops at all fails.
    const { props, canvas } = renderBoard({ selectedPattern: GLIDER });

    dropPattern(canvas, 20, 20, 'blinker');

    expect(props.insertPattern).toHaveBeenCalledTimes(1);
    expect(props.onSelectionConsumed).not.toHaveBeenCalled();
  });
});

describe('Board — canvas sizing', () => {
  it('sizes the canvas from the board dimensions and the cell size', () => {
    renderBoard({ dimensions: { rows: 30, cols: 40 } });

    const canvas = screen.getByRole('img') as HTMLCanvasElement;

    expect(canvas.width).toBe(40 * CELL_SIZE_PX);
    expect(canvas.height).toBe(30 * CELL_SIZE_PX);
  });
});
