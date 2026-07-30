import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_BOARD_COLS,
  DEFAULT_BOARD_ROWS,
  MAX_BOARD_SIZE,
  MIN_BOARD_SIZE,
  RANDOM_FILL_DENSITY,
} from '@/config/constants';
import type { Pattern } from '@/data/patternSchema';
import { useGameOfLife } from '@/hooks/useGameOfLife';

/**
 * `T-HOOK-*` (frontend/spec.md §14).
 *
 * The hook owns all board state and touches no DOM or canvas API, so these run
 * through `renderHook` with no canvas mocking at all (§7). That independence is
 * what lets the control components be built and tested before the board exists.
 */

/** The glider, exactly as it appears in the catalog. */
const GLIDER: Pattern = {
  id: 'glider',
  category: 'spaceships',
  rle: 'x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!',
  width: 3,
  height: 3,
  order: 1,
};

/** An RLE larger than the default 50x50 board, used to force a conflict. */
const OVERSIZED_RLE = `x = 80, y = 80, rule = B3/S23\n${'80o$'.repeat(79)}80o!`;

/** An RLE that fits comfortably inside the default board. */
const FITTING_RLE = 'x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!';

describe('T-HOOK-01 — toggleCell flips a single cell and returns its diff', () => {
  it('brings a dead cell to life and counts it', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
    });

    expect(result.current.population).toBe(1);
  });

  it('returns a diff naming exactly the cell that was born', () => {
    const { result } = renderHook(() => useGameOfLife());

    let diff: ReturnType<typeof result.current.toggleCell>;
    act(() => {
      diff = result.current.toggleCell(5, 5);
    });

    expect(diff!).toEqual({ born: ['5,5'], died: [] });
  });

  it('kills a live cell on the second toggle', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
    });
    let diff: ReturnType<typeof result.current.toggleCell>;
    act(() => {
      diff = result.current.toggleCell(5, 5);
    });

    expect(result.current.population).toBe(0);
    expect(diff!).toEqual({ born: [], died: ['5,5'] });
  });

  it('ignores a toggle outside the board', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(-1, 0);
    });

    expect(result.current.population).toBe(0);
  });
});

describe('T-HOOK-02 — insertPattern clips silently at board edges', () => {
  it('adds every cell when the pattern fits', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.insertPattern(GLIDER, 10, 10);
    });

    expect(result.current.population).toBe(5);
  });

  it('centres the pattern on the given cell', () => {
    // main spec §7: the click point is the pattern's centre, not its corner.
    // A 3x3 centred on (10,10) occupies rows 9-11 and columns 9-11.
    const { result } = renderHook(() => useGameOfLife());

    let diff: ReturnType<typeof result.current.insertPattern>;
    act(() => {
      diff = result.current.insertPattern(GLIDER, 10, 10);
    });

    expect([...diff!.born].sort()).toEqual(['10,11', '11,10', '11,11', '11,9', '9,10'].sort());
  });

  it('adds only the in-bounds cells near an edge, without throwing', () => {
    const { result } = renderHook(() => useGameOfLife());

    expect(() => {
      act(() => {
        result.current.insertPattern(GLIDER, 0, 0);
      });
    }).not.toThrow();

    // Centred on (0,0), the rows above and the column to the left fall off the
    // board and are dropped in silence — a normal boundary case, not an error.
    expect(result.current.population).toBeLessThan(5);
    expect(result.current.population).toBeGreaterThan(0);
  });

  it('shows no dialog and reports no conflict for a clipped pattern', () => {
    const { result } = renderHook(() => useGameOfLife());

    // Declared with `!`: the assignment happens inside `act`'s callback, which
    // TypeScript's definite-assignment analysis cannot see through. Asserting it
    // here rather than at each use keeps the reads honest below.
    let diff!: ReturnType<typeof result.current.insertPattern>;
    act(() => {
      diff = result.current.insertPattern(GLIDER, DEFAULT_BOARD_ROWS - 1, DEFAULT_BOARD_COLS - 1);
    });

    expect(diff).not.toBeNull();
    expect(diff?.died).toHaveLength(0);
  });
});

describe('T-HOOK-03 — step updates generation and population, and detects extinction', () => {
  it('advances the generation counter by one', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.step();
    });

    expect(result.current.generation).toBe(1);
  });

  it('applies the rules once', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 4);
      result.current.toggleCell(5, 5);
      result.current.toggleCell(5, 6);
    });
    act(() => {
      result.current.step();
    });

    // The blinker rotates: still three cells, different ones.
    expect(result.current.population).toBe(3);
  });

  it('reaches zero population from a lone cell', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
    });
    act(() => {
      result.current.step();
    });

    expect(result.current.population).toBe(0);
  });

  it('stops autoplay when the population reaches zero', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
      result.current.play();
    });
    expect(result.current.playing).toBe(true);

    act(() => {
      result.current.step();
    });

    expect(result.current.playing).toBe(false);
  });

  it('leaves the paused state alone when extinction happens while paused', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
    });
    act(() => {
      result.current.step();
    });

    expect(result.current.playing).toBe(false);
  });
});

describe('T-HOOK-04 — resize rejects out-of-range values', () => {
  it('rejects dimensions above the maximum', () => {
    const { result } = renderHook(() => useGameOfLife());

    let outcome: ReturnType<typeof result.current.resize>;
    act(() => {
      outcome = result.current.resize(MAX_BOARD_SIZE + 1, MAX_BOARD_SIZE + 1);
    });

    expect(outcome!).toBe('rejected');
    expect(result.current.dimensions).toEqual({
      rows: DEFAULT_BOARD_ROWS,
      cols: DEFAULT_BOARD_COLS,
    });
  });

  it('rejects dimensions below the minimum', () => {
    const { result } = renderHook(() => useGameOfLife());

    let outcome: ReturnType<typeof result.current.resize>;
    act(() => {
      outcome = result.current.resize(MIN_BOARD_SIZE - 1, MIN_BOARD_SIZE - 1);
    });

    expect(outcome!).toBe('rejected');
  });

  it('rejects a single out-of-range dimension, not just both', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.resize(MAX_BOARD_SIZE + 1, DEFAULT_BOARD_COLS);
    });

    expect(result.current.dimensions.cols).toBe(DEFAULT_BOARD_COLS);
    expect(result.current.dimensions.rows).toBe(DEFAULT_BOARD_ROWS);
  });

  it('accepts dimensions inside the bounds', () => {
    const { result } = renderHook(() => useGameOfLife());

    let outcome: ReturnType<typeof result.current.resize>;
    act(() => {
      outcome = result.current.resize(100, 100);
    });

    expect(outcome!).toBe('applied');
    expect(result.current.dimensions).toEqual({ rows: 100, cols: 100 });
  });

  it('keeps live cells that still fall inside the resized board', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
    });
    act(() => {
      result.current.resize(100, 100);
    });

    expect(result.current.population).toBe(1);
  });

  it('drops live cells that fall outside a shrunken board', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
      result.current.toggleCell(40, 40);
    });
    act(() => {
      result.current.resize(20, 20);
    });

    expect(result.current.population).toBe(1);
  });
});

describe('T-HOOK-05 — importRLE reports a conflict for oversized input', () => {
  it('returns the incoming dimensions instead of applying the import', () => {
    const { result } = renderHook(() => useGameOfLife());

    let outcome: ReturnType<typeof result.current.importRLE>;
    act(() => {
      outcome = result.current.importRLE(OVERSIZED_RLE);
    });

    expect(outcome!).toEqual({ conflict: true, incomingDimensions: { rows: 80, cols: 80 } });
  });

  it('leaves the board untouched until the conflict is resolved', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
    });
    act(() => {
      result.current.importRLE(OVERSIZED_RLE);
    });

    expect(result.current.population).toBe(1);
    expect(result.current.dimensions).toEqual({
      rows: DEFAULT_BOARD_ROWS,
      cols: DEFAULT_BOARD_COLS,
    });
  });

  it('applies an import that fits, with no conflict', () => {
    const { result } = renderHook(() => useGameOfLife());

    let outcome: ReturnType<typeof result.current.importRLE>;
    act(() => {
      outcome = result.current.importRLE(FITTING_RLE);
    });

    expect(outcome!).toEqual({ conflict: false });
    expect(result.current.population).toBe(5);
  });

  it('resets the generation counter on a successful import', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.step();
    });
    act(() => {
      result.current.importRLE(FITTING_RLE);
    });

    expect(result.current.generation).toBe(0);
  });
});

describe('T-HOOK-06 — resolveImportConflict("resize") grows the board', () => {
  it('adopts the incoming dimensions', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.importRLE(OVERSIZED_RLE);
    });
    act(() => {
      result.current.resolveImportConflict('resize');
    });

    expect(result.current.dimensions).toEqual({ rows: 80, cols: 80 });
  });

  it('loads every cell of the imported pattern', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.importRLE(OVERSIZED_RLE);
    });
    act(() => {
      result.current.resolveImportConflict('resize');
    });

    expect(result.current.population).toBe(80 * 80);
  });
});

describe('T-HOOK-07 — resolveImportConflict("crop") keeps dimensions', () => {
  it('leaves the board at its original size', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.importRLE(OVERSIZED_RLE);
    });
    act(() => {
      result.current.resolveImportConflict('crop');
    });

    expect(result.current.dimensions).toEqual({
      rows: DEFAULT_BOARD_ROWS,
      cols: DEFAULT_BOARD_COLS,
    });
  });

  it('keeps only the cells that fall inside the original bounds', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.importRLE(OVERSIZED_RLE);
    });
    act(() => {
      result.current.resolveImportConflict('crop');
    });

    expect(result.current.population).toBe(DEFAULT_BOARD_ROWS * DEFAULT_BOARD_COLS);
  });
});

describe('T-HOOK-08 — resolveImportConflict("cancel") reverts', () => {
  it('restores the exact board state from before the import attempt', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
      result.current.toggleCell(6, 6);
    });
    const populationBefore = result.current.population;

    act(() => {
      result.current.importRLE(OVERSIZED_RLE);
    });
    act(() => {
      result.current.resolveImportConflict('cancel');
    });

    expect(result.current.population).toBe(populationBefore);
    expect(result.current.dimensions).toEqual({
      rows: DEFAULT_BOARD_ROWS,
      cols: DEFAULT_BOARD_COLS,
    });
  });
});

describe('T-HOOK-09 — exportRLE clears the unsaved-changes flag', () => {
  it('lowers the flag after exporting', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleCell(5, 5);
    });
    expect(result.current.hasUnexportedChanges).toBe(true);

    act(() => {
      result.current.exportRLE();
    });

    expect(result.current.hasUnexportedChanges).toBe(false);
  });

  it('returns an RLE string that reproduces the board when re-imported', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.insertPattern(GLIDER, 10, 10);
    });
    const populationBefore = result.current.population;

    let exported = '';
    act(() => {
      exported = result.current.exportRLE();
    });
    act(() => {
      result.current.clearBoard();
    });
    act(() => {
      result.current.importRLE(exported);
    });

    expect(result.current.population).toBe(populationBefore);
  });
});

describe('T-HOOK-10 — any mutating action sets the unsaved-changes flag', () => {
  it('starts clean', () => {
    const { result } = renderHook(() => useGameOfLife());

    expect(result.current.hasUnexportedChanges).toBe(false);
  });

  it.each([
    ['toggleCell', (api: ReturnType<typeof useGameOfLife>) => api.toggleCell(5, 5)],
    ['insertPattern', (api: ReturnType<typeof useGameOfLife>) => api.insertPattern(GLIDER, 10, 10)],
    ['step', (api: ReturnType<typeof useGameOfLife>) => api.step()],
    ['clearBoard', (api: ReturnType<typeof useGameOfLife>) => api.clearBoard()],
    ['randomFill', (api: ReturnType<typeof useGameOfLife>) => api.randomFill()],
    ['resize', (api: ReturnType<typeof useGameOfLife>) => api.resize(60, 60)],
    ['importRLE', (api: ReturnType<typeof useGameOfLife>) => api.importRLE(FITTING_RLE)],
  ])('raises the flag after %s', (_name, mutate) => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.exportRLE();
    });
    expect(result.current.hasUnexportedChanges).toBe(false);

    act(() => {
      mutate(result.current);
    });

    expect(result.current.hasUnexportedChanges).toBe(true);
  });

  it('does not raise the flag for a display-only action', () => {
    // Toggling the grid changes nothing about the board, so warning on unload
    // afterwards would be a false alarm.
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.toggleGrid();
    });

    expect(result.current.hasUnexportedChanges).toBe(false);
  });
});

describe('T-HOOK-11 — clearBoard empties the board, resets generation, stops autoplay', () => {
  it('empties the board and resets the counter', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.insertPattern(GLIDER, 10, 10);
    });
    act(() => {
      result.current.step();
    });
    act(() => {
      result.current.clearBoard();
    });

    expect(result.current.population).toBe(0);
    expect(result.current.generation).toBe(0);
  });

  it('stops autoplay, so no timer is left running over an empty board', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.insertPattern(GLIDER, 10, 10);
      result.current.play();
    });
    act(() => {
      result.current.clearBoard();
    });

    expect(result.current.playing).toBe(false);
  });

  it('returns null, since a cleared board needs a full redraw not a diff', () => {
    const { result } = renderHook(() => useGameOfLife());

    let outcome: ReturnType<typeof result.current.clearBoard>;
    act(() => {
      outcome = result.current.clearBoard();
    });

    expect(outcome!).toBeNull();
  });
});

describe('T-HOOK-12 — randomFill seeds deterministically from the injected RNG', () => {
  it('seeds exactly the cells the RNG selects', () => {
    // A stub returning below the density for the first cell and above it for
    // every other one. Asserting an exact set is only possible because the RNG
    // is injectable — otherwise this test could only check a range.
    let call = 0;
    const random = vi.fn(() => {
      call += 1;
      return call === 1 ? RANDOM_FILL_DENSITY / 2 : 1;
    });

    const { result } = renderHook(() => useGameOfLife({ random }));

    act(() => {
      result.current.randomFill();
    });

    expect(result.current.population).toBe(1);
  });

  it('consults the RNG once per cell on the board', () => {
    const random = vi.fn(() => 1);
    const { result } = renderHook(() => useGameOfLife({ random }));

    act(() => {
      result.current.randomFill();
    });

    expect(random).toHaveBeenCalledTimes(DEFAULT_BOARD_ROWS * DEFAULT_BOARD_COLS);
  });

  it('treats a draw below the density as alive and one above it as dead', () => {
    const { result: allAlive } = renderHook(() =>
      useGameOfLife({ random: () => RANDOM_FILL_DENSITY / 2 }),
    );
    act(() => {
      allAlive.current.randomFill();
    });
    expect(allAlive.current.population).toBe(DEFAULT_BOARD_ROWS * DEFAULT_BOARD_COLS);

    const { result: allDead } = renderHook(() => useGameOfLife({ random: () => 1 }));
    act(() => {
      allDead.current.randomFill();
    });
    expect(allDead.current.population).toBe(0);
  });

  it('resets the generation counter and discards the previous board', () => {
    const { result } = renderHook(() =>
      useGameOfLife({ random: () => RANDOM_FILL_DENSITY / 2 }),
    );

    act(() => {
      result.current.step();
    });
    act(() => {
      result.current.randomFill();
    });

    expect(result.current.generation).toBe(0);
  });

  it('returns null, since a reseeded board needs a full redraw not a diff', () => {
    const { result } = renderHook(() => useGameOfLife({ random: () => 1 }));

    let outcome: ReturnType<typeof result.current.randomFill>;
    act(() => {
      outcome = result.current.randomFill();
    });

    expect(outcome!).toBeNull();
  });
});

describe('T-HOOK-13 — randomFill leaves autoplay running', () => {
  it('does not pause a running simulation', () => {
    // Reseeding while running is a legitimate way to watch a fresh soup evolve,
    // so unlike clearBoard this must not stop the timer.
    const { result } = renderHook(() => useGameOfLife({ random: () => 1 }));

    act(() => {
      result.current.toggleCell(5, 5);
      result.current.play();
    });
    act(() => {
      result.current.randomFill();
    });

    expect(result.current.playing).toBe(true);
  });
});

describe('useGameOfLife — initial state', () => {
  it('starts on an empty default-sized board at generation zero', () => {
    const { result } = renderHook(() => useGameOfLife());

    expect(result.current.dimensions).toEqual({
      rows: DEFAULT_BOARD_ROWS,
      cols: DEFAULT_BOARD_COLS,
    });
    expect(result.current.population).toBe(0);
    expect(result.current.generation).toBe(0);
    expect(result.current.playing).toBe(false);
  });

  it('toggles grid visibility without touching the board', () => {
    const { result } = renderHook(() => useGameOfLife());
    const before = result.current.gridVisible;

    act(() => {
      result.current.toggleCell(5, 5);
    });
    act(() => {
      result.current.toggleGrid();
    });

    expect(result.current.gridVisible).toBe(!before);
    expect(result.current.population).toBe(1);
  });

  it('changes speed without disturbing the board or the generation counter', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.insertPattern(GLIDER, 10, 10);
    });
    act(() => {
      result.current.step();
    });
    const generationBefore = result.current.generation;
    const populationBefore = result.current.population;

    act(() => {
      result.current.setSpeed('fast');
    });

    expect(result.current.speed).toBe('fast');
    expect(result.current.generation).toBe(generationBefore);
    expect(result.current.population).toBe(populationBefore);
  });

  it('pauses without altering the board', () => {
    const { result } = renderHook(() => useGameOfLife());

    act(() => {
      result.current.insertPattern(GLIDER, 10, 10);
      result.current.play();
    });
    const populationBefore = result.current.population;

    act(() => {
      result.current.pause();
    });

    expect(result.current.playing).toBe(false);
    expect(result.current.population).toBe(populationBefore);
  });
});
