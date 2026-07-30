import { describe, expect, it } from 'vitest';

import { nextGeneration } from '@/engine/simulation';
import type { CellSet, Dimensions } from '@/engine/types';

/**
 * `T-ENGINE-*` (frontend/spec.md §14).
 *
 * The engine is pure: no React, no DOM, no canvas. Every test here is a set of
 * cells in, a set of cells out.
 */

/** A board large enough that nothing under test touches an edge unintentionally. */
const BOARD: Dimensions = { rows: 20, cols: 20 };

function cells(...positions: ReadonlyArray<readonly [number, number]>): CellSet {
  return new Set(positions.map(([row, col]) => `${row},${col}`));
}

/** Sorted, so comparisons do not depend on insertion order. */
function sorted(set: ReadonlySet<string>): string[] {
  return [...set].sort();
}

function advance(start: CellSet, generations: number, dimensions = BOARD): CellSet {
  let current = start;
  for (let i = 0; i < generations; i += 1) {
    current = nextGeneration(current, dimensions).cells;
  }
  return current;
}

describe('T-ENGINE-01 — still life stability', () => {
  it('leaves a block unchanged after one generation', () => {
    const block = cells([1, 1], [1, 2], [2, 1], [2, 2]);

    const { cells: next } = nextGeneration(block, BOARD);

    expect(sorted(next)).toEqual(sorted(block));
  });

  it('reports no births and no deaths for a block', () => {
    const block = cells([1, 1], [1, 2], [2, 1], [2, 2]);

    const { diff } = nextGeneration(block, BOARD);

    expect(diff.born).toHaveLength(0);
    expect(diff.died).toHaveLength(0);
  });
});

describe('T-ENGINE-02 — oscillator periodicity', () => {
  it('returns a blinker to its original state after two generations', () => {
    const blinker = cells([1, 0], [1, 1], [1, 2]);

    expect(sorted(advance(blinker, 2))).toEqual(sorted(blinker));
  });

  it('rotates the blinker at the halfway point rather than leaving it alone', () => {
    // Without this, an engine that returned its input unchanged would satisfy
    // the periodicity test above.
    const blinker = cells([1, 0], [1, 1], [1, 2]);

    expect(sorted(advance(blinker, 1))).toEqual(sorted(cells([0, 1], [1, 1], [2, 1])));
  });
});

describe('T-ENGINE-03 — spaceship translation', () => {
  it('moves a glider one cell diagonally every four generations', () => {
    const glider = cells([0, 1], [1, 2], [2, 0], [2, 1], [2, 2]);

    const after = advance(glider, 4);

    expect(sorted(after)).toEqual(sorted(cells([1, 2], [2, 3], [3, 1], [3, 2], [3, 3])));
  });

  it('keeps the glider at five cells throughout', () => {
    const glider = cells([0, 1], [1, 2], [2, 0], [2, 1], [2, 2]);

    for (let generation = 1; generation <= 4; generation += 1) {
      expect(advance(glider, generation).size).toBe(5);
    }
  });
});

describe('T-ENGINE-04 — underpopulation', () => {
  it('kills a lone live cell', () => {
    const { cells: next } = nextGeneration(cells([5, 5]), BOARD);

    expect(next.size).toBe(0);
  });

  it('kills a pair of live cells, each having exactly one neighbour', () => {
    const { cells: next } = nextGeneration(cells([5, 5], [5, 6]), BOARD);

    expect(next.size).toBe(0);
  });
});

describe('T-ENGINE-05 — overpopulation', () => {
  it('kills a cell surrounded by eight live neighbours', () => {
    // A filled 3x3: the centre has eight neighbours and must die, even though
    // the ring around it survives and grows.
    const filled = cells(
      [4, 4],
      [4, 5],
      [4, 6],
      [5, 4],
      [5, 5],
      [5, 6],
      [6, 4],
      [6, 5],
      [6, 6],
    );

    const { cells: next } = nextGeneration(filled, BOARD);

    expect(next.has('5,5')).toBe(false);
  });

  it('kills a cell with exactly four live neighbours', () => {
    const plus = cells([5, 5], [4, 5], [6, 5], [5, 4], [5, 6]);

    const { cells: next } = nextGeneration(plus, BOARD);

    expect(next.has('5,5')).toBe(false);
  });
});

describe('T-ENGINE-06 — reproduction', () => {
  it('brings a dead cell with exactly three live neighbours to life', () => {
    // (1,1) is dead and has exactly three live neighbours.
    const three = cells([0, 0], [0, 1], [1, 0]);

    const { cells: next } = nextGeneration(three, BOARD);

    expect(next.has('1,1')).toBe(true);
  });

  it('leaves a dead cell with only two live neighbours dead', () => {
    const two = cells([0, 0], [0, 2]);

    const { cells: next } = nextGeneration(two, BOARD);

    expect(next.has('1,1')).toBe(false);
  });
});

describe('T-ENGINE-07 — edge death, no wrap-around', () => {
  it('never counts neighbours that would sit outside the board', () => {
    // A horizontal blinker on row 0. Off the edge it would rotate to vertical,
    // producing a birth at row -1. With dead edges that birth cannot happen, so
    // the blinker degenerates instead of oscillating.
    const edgeBlinker = cells([0, 0], [0, 1], [0, 2]);

    const { cells: next } = nextGeneration(edgeBlinker, BOARD);

    expect(sorted(next)).toEqual(sorted(cells([0, 1], [1, 1])));
  });

  it('does not wrap a corner cell around to the opposite side', () => {
    // Three cells in the top-left corner. A wrapping board would find extra
    // neighbours across the seam; a finite one must not.
    const corner = cells([0, 0], [0, 1], [1, 0]);

    const { cells: next } = nextGeneration(corner, { rows: 10, cols: 10 });

    expect(sorted(next)).toEqual(sorted(cells([0, 0], [0, 1], [1, 0], [1, 1])));
  });

  it('never returns a cell outside the board bounds', () => {
    const edge = cells([0, 0], [0, 1], [0, 2], [9, 9], [9, 8], [8, 9]);
    const small: Dimensions = { rows: 10, cols: 10 };

    const { cells: next } = nextGeneration(edge, small);

    for (const key of next) {
      const [row, col] = key.split(',').map(Number);
      expect(row).toBeGreaterThanOrEqual(0);
      expect(col).toBeGreaterThanOrEqual(0);
      expect(row).toBeLessThan(small.rows);
      expect(col).toBeLessThan(small.cols);
    }
  });
});

describe('T-ENGINE-08 — diff correctness', () => {
  it('reports exactly the set difference between two consecutive generations', () => {
    const blinker = cells([1, 0], [1, 1], [1, 2]);

    const { cells: next, diff } = nextGeneration(blinker, BOARD);

    expect([...diff.born].sort()).toEqual(['0,1', '2,1']);
    expect([...diff.died].sort()).toEqual(['1,0', '1,2']);
    // The survivor appears in neither list — the renderer must not repaint it.
    expect(diff.born).not.toContain('1,1');
    expect(diff.died).not.toContain('1,1');
    expect(sorted(next)).toEqual(sorted(cells([0, 1], [1, 1], [2, 1])));
  });

  it('produces a diff that reconstructs the next generation from the previous one', () => {
    const glider = cells([0, 1], [1, 2], [2, 0], [2, 1], [2, 2]);

    const { cells: next, diff } = nextGeneration(glider, BOARD);

    const reconstructed = new Set(glider);
    for (const key of diff.died) reconstructed.delete(key);
    for (const key of diff.born) reconstructed.add(key);

    expect(sorted(reconstructed)).toEqual(sorted(next));
  });
});

describe('T-ENGINE-09 — extinction stability', () => {
  it('keeps an empty board empty', () => {
    const { cells: next, diff } = nextGeneration(new Set(), BOARD);

    expect(next.size).toBe(0);
    expect(diff.born).toHaveLength(0);
    expect(diff.died).toHaveLength(0);
  });
});
