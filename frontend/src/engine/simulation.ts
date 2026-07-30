/**
 * The Conway 23/3 simulation engine (main spec §6, frontend/spec.md §3).
 *
 * Pure functions only: no React, no DOM, no canvas, no module-level state.
 * Everything here is a set of cells in and a set of cells out, which is what
 * makes the whole engine testable without mounting anything.
 */
import type { CellKey, CellSet, Diff, Dimensions } from './types';

/** Separates row from column inside a {@link CellKey}. */
const KEY_SEPARATOR = ',';

/**
 * The Moore neighbourhood: eight surrounding cells, excluding the cell itself
 * (main spec §6).
 */
const NEIGHBOUR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

/** Live neighbour count at which a dead cell is born. */
const BIRTH_COUNT = 3;

/** Live neighbour counts at which a live cell survives. */
const SURVIVAL_COUNTS: readonly number[] = [2, 3];

/** Builds the key for a position. */
export function toKey(row: number, col: number): CellKey {
  return `${row}${KEY_SEPARATOR}${col}`;
}

/**
 * Reads a position back out of a key.
 *
 * Hand-parsed rather than `split()` because this runs once per live cell per
 * generation, and `split` allocates an array each time.
 */
export function fromKey(key: CellKey): { row: number; col: number } {
  const separator = key.indexOf(KEY_SEPARATOR);
  return {
    row: Number(key.slice(0, separator)),
    col: Number(key.slice(separator + 1)),
  };
}

/** Whether a position falls inside the board. */
export function isInside(row: number, col: number, dimensions: Dimensions): boolean {
  return row >= 0 && col >= 0 && row < dimensions.rows && col < dimensions.cols;
}

/**
 * Advances the board by one generation.
 *
 * The algorithm is sparse by design (main spec §6): it walks the live cells and
 * their immediate neighbours, never the full grid. A 300x300 board with twenty
 * live cells costs twenty cells' worth of work, not ninety thousand.
 *
 * Returns the new board **and** the diff between the two, because the renderer
 * repaints only what changed (main spec §7). Computing the diff here is free —
 * the information exists during the sweep either way — whereas recovering it
 * afterwards would mean a second full comparison.
 */
export function nextGeneration(
  cells: CellSet,
  dimensions: Dimensions,
): { cells: CellSet; diff: Diff } {
  // Candidate position → how many live neighbours it has. Only positions
  // adjacent to a live cell can ever change state, so only they are counted.
  const neighbourCounts = new Map<CellKey, number>();

  for (const key of cells) {
    const { row, col } = fromKey(key);

    // A live cell outside the board cannot exist under the dead-edges rule, so
    // it contributes nothing and does not survive. This can only arise
    // transiently, from a board that shrank underneath the set.
    if (!isInside(row, col, dimensions)) continue;

    for (const [rowOffset, colOffset] of NEIGHBOUR_OFFSETS) {
      const neighbourRow = row + rowOffset;
      const neighbourCol = col + colOffset;

      // Off-board neighbours are never candidates. This single check is the
      // whole of the "dead edges, no wrap-around" rule — there is no modulo
      // anywhere in this file.
      if (!isInside(neighbourRow, neighbourCol, dimensions)) continue;

      const neighbourKey = toKey(neighbourRow, neighbourCol);
      neighbourCounts.set(neighbourKey, (neighbourCounts.get(neighbourKey) ?? 0) + 1);
    }
  }

  const next: CellSet = new Set();
  const born: CellKey[] = [];

  for (const [key, count] of neighbourCounts) {
    const wasAlive = cells.has(key);
    const lives = wasAlive ? SURVIVAL_COUNTS.includes(count) : count === BIRTH_COUNT;

    if (!lives) continue;

    next.add(key);
    if (!wasAlive) born.push(key);
  }

  // A live cell with no live neighbours never enters `neighbourCounts` at all,
  // so it is absent from `next` and correctly dies of underpopulation.
  const died: CellKey[] = [];
  for (const key of cells) {
    if (!next.has(key)) died.push(key);
  }

  return { cells: next, diff: { born, died } };
}
