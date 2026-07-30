/**
 * The single owner of board state (frontend/spec.md §7).
 *
 * This hook is the seam that decouples every component from every other one:
 * the control panel, the import/export controls and the size controls are all
 * built and tested against this contract, without needing a mounted canvas or
 * each other.
 *
 * It touches **no DOM and no canvas API**. Actions return the `Diff` they
 * produced — or `null` when the change is too broad to express as one — so the
 * caller can drive rendering while this module stays ignorant of how the board
 * is painted.
 */
import { useCallback, useRef, useState } from 'react';

import {
  DEFAULT_BOARD_COLS,
  DEFAULT_BOARD_ROWS,
  DEFAULT_GRID_VISIBLE,
  DEFAULT_SPEED,
  MAX_BOARD_SIZE,
  MIN_BOARD_SIZE,
  RANDOM_FILL_DENSITY,
} from '@/config/constants';
import type { Pattern } from '@/data/patternSchema';
import { parseRLE, serializeRLE } from '@/engine/rle';
import { fromKey, isInside, nextGeneration, toKey } from '@/engine/simulation';
import type { CellKey, CellSet, Diff, Dimensions, SpeedPreset } from '@/engine/types';

/** Outcome of a resize request. */
export type ResizeOutcome = 'applied' | 'rejected';

/**
 * Outcome of an import.
 *
 * An oversized import is *reported*, not applied: the user chooses between
 * growing the board, cropping, and cancelling (main spec §8).
 */
export type ImportResult =
  | { readonly conflict: true; readonly incomingDimensions: Dimensions }
  | { readonly conflict: false };

export type ImportResolution = 'resize' | 'crop' | 'cancel';

export interface UseGameOfLifeOptions {
  /**
   * Source of randomness for {@link GameOfLifeApi.randomFill}.
   *
   * Injectable so tests can assert an exact resulting board against a stub
   * rather than a statistical range, which would be the only other option and
   * would make `T-HOOK-12` the one non-deterministic test in the project.
   */
  readonly random?: () => number;
}

export interface GameOfLifeApi {
  readonly generation: number;
  readonly population: number;
  readonly playing: boolean;
  readonly speed: SpeedPreset;
  readonly dimensions: Dimensions;
  readonly gridVisible: boolean;
  readonly hasUnexportedChanges: boolean;

  /** Live cells. Read for a full redraw; never mutated by the caller. */
  readonly cells: CellSet;

  /**
   * Increments only when the board is replaced wholesale — resize, import,
   * clear, random fill.
   *
   * This is the "repaint everything" signal. `step` deliberately does not bump
   * it: a generation is expressed as a diff, and repainting the whole board for
   * one would defeat the differential rendering the project exists to have
   * (main spec §7).
   */
  readonly boardVersion: number;

  toggleCell(row: number, col: number): Diff | null;
  insertPattern(pattern: Pattern, centerRow: number, centerCol: number): Diff | null;
  step(): Diff | null;
  play(): void;
  pause(): void;
  setSpeed(preset: SpeedPreset): void;
  toggleGrid(): void;
  resize(rows: number, cols: number): ResizeOutcome;
  clearBoard(): null;
  randomFill(): null;
  importRLE(input: string): ImportResult;
  resolveImportConflict(resolution: ImportResolution): null;
  exportRLE(): string;
}

function isValidSize(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_BOARD_SIZE && value <= MAX_BOARD_SIZE;
}

/** Drops every cell that falls outside the given bounds. */
function clipToBounds(cells: CellSet, dimensions: Dimensions): CellSet {
  const clipped: CellSet = new Set();
  for (const key of cells) {
    const { row, col } = fromKey(key);
    if (isInside(row, col, dimensions)) clipped.add(key);
  }
  return clipped;
}

export function useGameOfLife(options: UseGameOfLifeOptions = {}): GameOfLifeApi {
  /**
   * The board itself lives in a ref, not in state (frontend/spec.md §7).
   *
   * Two reasons, and the second is the one that bites if ignored: a 300x300
   * board is far too large to reallocate as immutable state every generation;
   * and because it is mutated synchronously, several actions dispatched inside
   * one React batch each see the previous one's result. Holding it in state
   * would make `toggleCell` three times in a row apply only the last.
   */
  const cellsRef = useRef<CellSet>(new Set());

  // Mirrored in refs so actions read current values regardless of when their
  // closure was created — the same batching concern as above.
  const dimensionsRef = useRef<Dimensions>({
    rows: DEFAULT_BOARD_ROWS,
    cols: DEFAULT_BOARD_COLS,
  });
  const playingRef = useRef(false);

  /** An oversized import, held until the user resolves the conflict. */
  const pendingImportRef = useRef<{ cells: CellSet; dimensions: Dimensions } | null>(null);

  const randomRef = useRef<() => number>(Math.random);
  randomRef.current = options.random ?? Math.random;

  const [generation, setGeneration] = useState(0);
  const [population, setPopulation] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState<SpeedPreset>(DEFAULT_SPEED);
  const [dimensions, setDimensions] = useState<Dimensions>(dimensionsRef.current);
  const [gridVisible, setGridVisible] = useState(DEFAULT_GRID_VISIBLE);
  const [hasUnexportedChanges, setHasUnexportedChanges] = useState(false);

  /** Bumped whenever the board is replaced wholesale, to re-expose `cells`. */
  const [boardVersion, setBoardVersion] = useState(0);

  const markChanged = useCallback(() => {
    setHasUnexportedChanges(true);
  }, []);

  const stopAutoplay = useCallback(() => {
    if (!playingRef.current) return;
    playingRef.current = false;
    setPlaying(false);
  }, []);

  /** Replaces the whole board. Used by every action that cannot return a diff. */
  const replaceBoard = useCallback((cells: CellSet, resetGeneration: boolean) => {
    cellsRef.current = cells;
    setPopulation(cells.size);
    if (resetGeneration) setGeneration(0);
    setBoardVersion((version) => version + 1);
  }, []);

  const toggleCell = useCallback(
    (row: number, col: number): Diff | null => {
      if (!isInside(row, col, dimensionsRef.current)) return null;

      const key = toKey(row, col);
      const wasAlive = cellsRef.current.has(key);

      if (wasAlive) cellsRef.current.delete(key);
      else cellsRef.current.add(key);

      setPopulation(cellsRef.current.size);
      markChanged();

      return wasAlive ? { born: [], died: [key] } : { born: [key], died: [] };
    },
    [markChanged],
  );

  const insertPattern = useCallback(
    (pattern: Pattern, centerRow: number, centerCol: number): Diff | null => {
      const { cells: patternCells } = parseRLE(pattern.rle);

      // The click point is the pattern's centre, not its corner (main spec §7).
      const rowOffset = centerRow - Math.floor(pattern.height / 2);
      const colOffset = centerCol - Math.floor(pattern.width / 2);

      const born: CellKey[] = [];

      for (const key of patternCells) {
        const { row, col } = fromKey(key);
        const targetRow = row + rowOffset;
        const targetCol = col + colOffset;

        // Out-of-bounds cells are dropped in silence. This is a normal boundary
        // case, not an error — unlike an oversized whole-board import, which is
        // about the board rather than a small pattern.
        if (!isInside(targetRow, targetCol, dimensionsRef.current)) continue;

        const targetKey = toKey(targetRow, targetCol);
        if (cellsRef.current.has(targetKey)) continue;

        cellsRef.current.add(targetKey);
        born.push(targetKey);
      }

      setPopulation(cellsRef.current.size);
      markChanged();

      return { born, died: [] };
    },
    [markChanged],
  );

  const step = useCallback((): Diff | null => {
    const { cells: next, diff } = nextGeneration(cellsRef.current, dimensionsRef.current);

    cellsRef.current = next;
    setGeneration((current) => current + 1);
    setPopulation(next.size);
    markChanged();

    // Extinction stops autoplay, so the board does not sit there ticking over
    // an empty grid (main spec §2).
    if (next.size === 0) stopAutoplay();

    return diff;
  }, [markChanged, stopAutoplay]);

  const play = useCallback(() => {
    playingRef.current = true;
    setPlaying(true);
  }, []);

  const pause = useCallback(() => {
    stopAutoplay();
  }, [stopAutoplay]);

  const setSpeed = useCallback((preset: SpeedPreset) => {
    setSpeedState(preset);
  }, []);

  const toggleGrid = useCallback(() => {
    // Display only: deliberately does not mark the board as changed, or closing
    // the tab after merely toggling the grid would warn about nothing.
    setGridVisible((visible) => !visible);
  }, []);

  const resize = useCallback(
    (rows: number, cols: number): ResizeOutcome => {
      // A single out-of-range dimension rejects the whole call: applying half a
      // resize would leave the board in a shape the user never asked for.
      if (!isValidSize(rows) || !isValidSize(cols)) return 'rejected';

      const next: Dimensions = { rows, cols };
      dimensionsRef.current = next;
      setDimensions(next);
      replaceBoard(clipToBounds(cellsRef.current, next), false);
      markChanged();

      return 'applied';
    },
    [markChanged, replaceBoard],
  );

  const clearBoard = useCallback((): null => {
    replaceBoard(new Set(), true);
    stopAutoplay();
    markChanged();
    return null;
  }, [markChanged, replaceBoard, stopAutoplay]);

  const randomFill = useCallback((): null => {
    const { rows, cols } = dimensionsRef.current;
    const seeded: CellSet = new Set();

    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        if (randomRef.current() < RANDOM_FILL_DENSITY) seeded.add(toKey(row, col));
      }
    }

    // Autoplay is deliberately left running: reseeding mid-run is a legitimate
    // way to watch a fresh soup evolve.
    replaceBoard(seeded, true);
    markChanged();

    return null;
  }, [markChanged, replaceBoard]);

  const importRLE = useCallback(
    (input: string): ImportResult => {
      const parsed = parseRLE(input);
      const incoming: Dimensions = { rows: parsed.rows, cols: parsed.cols };
      const current = dimensionsRef.current;

      if (incoming.rows > current.rows || incoming.cols > current.cols) {
        // Held, not applied. The board stays exactly as it was until the user
        // chooses (main spec §8).
        pendingImportRef.current = { cells: parsed.cells, dimensions: incoming };
        return { conflict: true, incomingDimensions: incoming };
      }

      replaceBoard(parsed.cells, true);
      markChanged();

      return { conflict: false };
    },
    [markChanged, replaceBoard],
  );

  const resolveImportConflict = useCallback(
    (resolution: ImportResolution): null => {
      const pending = pendingImportRef.current;
      pendingImportRef.current = null;

      if (pending === null) return null;

      switch (resolution) {
        case 'resize':
          dimensionsRef.current = pending.dimensions;
          setDimensions(pending.dimensions);
          replaceBoard(pending.cells, true);
          markChanged();
          break;

        case 'crop':
          replaceBoard(clipToBounds(pending.cells, dimensionsRef.current), true);
          markChanged();
          break;

        case 'cancel':
          // Nothing to undo: the import was never applied.
          break;
      }

      return null;
    },
    [markChanged, replaceBoard],
  );

  const exportRLE = useCallback((): string => {
    const { rows, cols } = dimensionsRef.current;
    const serialized = serializeRLE(cellsRef.current, rows, cols);
    setHasUnexportedChanges(false);
    return serialized;
  }, []);

  return {
    generation,
    population,
    playing,
    speed,
    dimensions,
    gridVisible,
    hasUnexportedChanges,
    // Exposed by reference. Read during a full redraw, never mutated by the
    // caller; `boardVersion` is what signals that it is worth reading again.
    cells: cellsRef.current,
    boardVersion,
    toggleCell,
    insertPattern,
    step,
    play,
    pause,
    setSpeed,
    toggleGrid,
    resize,
    clearBoard,
    randomFill,
    importRLE,
    resolveImportConflict,
    exportRLE,
  };
}
