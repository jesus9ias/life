import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CELL_SIZE_PX } from '@/config/constants';
import { drawDiff, drawFullBoard, drawGrid } from '@/rendering/canvasRenderer';
import type { CellSet } from '@/engine/types';

/**
 * `T-CANVAS-*` (frontend/spec.md §14).
 *
 * Pixel output is out of scope. What is asserted is which draw calls were made
 * and with what arguments, against a mocked 2D context — which is why the
 * renderer takes the context as an argument and holds no state (§6).
 */

type MockContext = {
  fillRect: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
};

function mockContext(): MockContext {
  return {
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
}

function asContext(mock: MockContext): CanvasRenderingContext2D {
  return mock as unknown as CanvasRenderingContext2D;
}

function cells(...positions: ReadonlyArray<readonly [number, number]>): CellSet {
  return new Set(positions.map(([row, col]) => `${row},${col}`));
}

describe('T-CANVAS-01 — full draw paints every live cell', () => {
  let ctx: MockContext;

  beforeEach(() => {
    ctx = mockContext();
  });

  it('issues exactly one fill per live cell', () => {
    const five = cells([0, 0], [1, 1], [2, 2], [3, 3], [4, 4]);

    drawFullBoard(asContext(ctx), five, 10, 10, CELL_SIZE_PX);

    expect(ctx.fillRect).toHaveBeenCalledTimes(5);
  });

  it('places each cell at its pixel coordinates, column across and row down', () => {
    // Row 2, column 1 sits at x = 1 * CELL_SIZE, y = 2 * CELL_SIZE. Swapping
    // the two is the single easiest mistake to make here, and it produces a
    // board that looks plausible but is transposed.
    drawFullBoard(asContext(ctx), cells([2, 1]), 10, 10, CELL_SIZE_PX);

    expect(ctx.fillRect).toHaveBeenCalledWith(
      1 * CELL_SIZE_PX,
      2 * CELL_SIZE_PX,
      CELL_SIZE_PX,
      CELL_SIZE_PX,
    );
  });

  it('clears the whole board before painting, so stale cells cannot survive', () => {
    drawFullBoard(asContext(ctx), cells([0, 0]), 4, 6, CELL_SIZE_PX);

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 6 * CELL_SIZE_PX, 4 * CELL_SIZE_PX);
  });

  it('paints nothing for an empty board', () => {
    drawFullBoard(asContext(ctx), new Set(), 10, 10, CELL_SIZE_PX);

    expect(ctx.fillRect).not.toHaveBeenCalled();
  });

  it('draws no grid lines of its own', () => {
    // The grid is an independent draw call (§6), so toggling it never forces a
    // cell redraw and vice versa.
    drawFullBoard(asContext(ctx), cells([0, 0]), 10, 10, CELL_SIZE_PX);

    expect(ctx.stroke).not.toHaveBeenCalled();
  });
});

describe('T-CANVAS-02 — diff draw touches only changed cells', () => {
  let ctx: MockContext;

  beforeEach(() => {
    ctx = mockContext();
  });

  it('fills the born cells and clears the died ones, and nothing else', () => {
    drawDiff(asContext(ctx), { born: ['1,1', '2,2'], died: ['3,3'] }, CELL_SIZE_PX);

    expect(ctx.fillRect).toHaveBeenCalledTimes(2);
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
  });

  it('positions the born cells correctly', () => {
    drawDiff(asContext(ctx), { born: ['2,1'], died: [] }, CELL_SIZE_PX);

    expect(ctx.fillRect).toHaveBeenCalledWith(
      1 * CELL_SIZE_PX,
      2 * CELL_SIZE_PX,
      CELL_SIZE_PX,
      CELL_SIZE_PX,
    );
  });

  it('positions the died cells correctly', () => {
    drawDiff(asContext(ctx), { born: [], died: ['2,1'] }, CELL_SIZE_PX);

    expect(ctx.clearRect).toHaveBeenCalledWith(
      1 * CELL_SIZE_PX,
      2 * CELL_SIZE_PX,
      CELL_SIZE_PX,
      CELL_SIZE_PX,
    );
  });

  it('never clears the whole board', () => {
    // The entire point of the diff path (main spec §7). A full clear here would
    // make large boards as slow as a naive renderer while still passing a
    // "looks right" check.
    drawDiff(asContext(ctx), { born: ['1,1'], died: ['2,2'] }, CELL_SIZE_PX);

    for (const call of ctx.clearRect.mock.calls) {
      expect(call[2]).toBe(CELL_SIZE_PX);
      expect(call[3]).toBe(CELL_SIZE_PX);
    }
  });

  it('does nothing at all for an empty diff', () => {
    drawDiff(asContext(ctx), { born: [], died: [] }, CELL_SIZE_PX);

    expect(ctx.fillRect).not.toHaveBeenCalled();
    expect(ctx.clearRect).not.toHaveBeenCalled();
  });
});

describe('T-CANVAS-03 — grid draw is independent of cell draw', () => {
  let ctx: MockContext;

  beforeEach(() => {
    ctx = mockContext();
  });

  it('issues no cell fills or clears', () => {
    drawGrid(asContext(ctx), 10, 10, CELL_SIZE_PX);

    expect(ctx.fillRect).not.toHaveBeenCalled();
    expect(ctx.clearRect).not.toHaveBeenCalled();
  });

  it('strokes one line per boundary, including the outer edges', () => {
    // An 4x6 board has 7 vertical and 5 horizontal boundaries.
    drawGrid(asContext(ctx), 4, 6, CELL_SIZE_PX);

    expect(ctx.moveTo).toHaveBeenCalledTimes(7 + 5);
  });

  it('spans the full board with its lines', () => {
    drawGrid(asContext(ctx), 4, 6, CELL_SIZE_PX);

    expect(ctx.lineTo).toHaveBeenCalledWith(6 * CELL_SIZE_PX, 0);
  });
});
