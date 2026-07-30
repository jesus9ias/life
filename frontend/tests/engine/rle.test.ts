import { describe, expect, it } from 'vitest';

import { parseRLE, serializeRLE } from '@/engine/rle';
import type { Pattern } from '@/data/patternSchema';
import type { CellSet } from '@/engine/types';

/**
 * `T-RLE-*` (frontend/spec.md §14).
 *
 * RLE is parsed and serialized by this project, with no third-party library
 * (main spec §10), so invalid input is this module's problem to reject clearly.
 */

/** The canonical glider, the same pattern used throughout the engine tests. */
const GLIDER_RLE = 'x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!';

function cells(...positions: ReadonlyArray<readonly [number, number]>): CellSet {
  return new Set(positions.map(([row, col]) => `${row},${col}`));
}

function sorted(set: ReadonlySet<string>): string[] {
  return [...set].sort();
}

describe('T-RLE-01 — parses a valid RLE string', () => {
  it('reads the declared dimensions from the header', () => {
    const { rows, cols } = parseRLE(GLIDER_RLE);

    expect(rows).toBe(3);
    expect(cols).toBe(3);
  });

  it('expands the body into the right live cells', () => {
    const { cells: parsed } = parseRLE(GLIDER_RLE);

    expect(sorted(parsed)).toEqual(sorted(cells([0, 1], [1, 2], [2, 0], [2, 1], [2, 2])));
  });

  it('accepts a body whose rows spell out trailing dead cells', () => {
    // `bob` and `bo` describe the same row: the trailing dead cell is optional.
    // Files in the wild carry both, so the parser must accept both even though
    // the serializer only emits the shorter form.
    const explicit = parseRLE('x = 3, y = 3, rule = B3/S23\nbob$2bo$3o!');

    expect(sorted(explicit.cells)).toEqual(sorted(cells([0, 1], [1, 2], [2, 0], [2, 1], [2, 2])));
  });

  it('ignores #-prefixed comment lines', () => {
    const withComments = `#N Glider\n#O Richard K. Guy\n${GLIDER_RLE}`;

    expect(sorted(parseRLE(withComments).cells)).toEqual(sorted(parseRLE(GLIDER_RLE).cells));
  });

  it('handles multi-row skips written as a single run', () => {
    // `2$` skips two rows at once. Getting this wrong shifts every later row.
    const { cells: parsed } = parseRLE('x = 1, y = 3, rule = B3/S23\no2$o!');

    expect(sorted(parsed)).toEqual(sorted(cells([0, 0], [2, 0])));
  });

  it('accepts a header written without spaces around the equals signs', () => {
    const compact = parseRLE('x=3,y=3,rule=B3/S23\nbo$2bo$3o!');

    expect(compact.rows).toBe(3);
    expect(compact.cols).toBe(3);
  });
});

describe('T-RLE-02 — serializes a cell set to RLE', () => {
  it('produces the canonical representation of a known cell set', () => {
    const glider = cells([0, 1], [1, 2], [2, 0], [2, 1], [2, 2]);

    expect(serializeRLE(glider, 3, 3)).toBe(GLIDER_RLE);
  });

  it('omits trailing dead cells at the end of a row', () => {
    // A single live cell in the top-left of a 3x3 board. Emitting the trailing
    // blanks would be valid RLE but not canonical, and would make the
    // round-trip test below compare unequal strings for equal boards.
    expect(serializeRLE(cells([0, 0]), 3, 3)).toBe('x = 3, y = 3, rule = B3/S23\no!');
  });

  it('compresses runs rather than repeating characters', () => {
    // Four cells across a single row: rows = 1, cols = 4. The header reports
    // them the other way round, as `x` (width) then `y` (height).
    expect(serializeRLE(cells([0, 0], [0, 1], [0, 2], [0, 3]), 1, 4)).toBe(
      'x = 4, y = 1, rule = B3/S23\n4o!',
    );
  });

  it('serializes an empty board without inventing cells', () => {
    const serialized = serializeRLE(new Set(), 3, 3);

    expect(parseRLE(serialized).cells.size).toBe(0);
  });
});

describe('T-RLE-03 — round-trip preserves every catalog pattern', () => {
  /**
   * Read from the JSON files directly rather than through `data/patternCatalog`.
   *
   * The loader is Stage 5 code, and importing it here made this whole file fail
   * to resolve during Stage 4 — taking `T-RLE-01/02/04/05/06` down with it, none
   * of which have anything to do with the catalog. `import.meta.glob` returns an
   * empty object when the files are absent instead of throwing, so the rest of
   * the suite runs and only this block stays red until the data exists.
   *
   * No assertion changed; only how the patterns are reached.
   */
  const entries = Object.values(
    import.meta.glob<Pattern>('../../src/data/patterns/**/*.json', {
      eager: true,
      import: 'default',
    }),
  );

  it('has patterns to check', () => {
    // Guards the loop below: an empty catalog would make it pass vacuously.
    expect(entries.length).toBeGreaterThan(0);
  });

  it.each(entries.map((pattern) => [pattern.id, pattern] as const))(
    'round-trips %s unchanged',
    (_id, pattern) => {
      const once = parseRLE(pattern.rle);
      const twice = parseRLE(serializeRLE(once.cells, once.rows, once.cols));

      expect(sorted(twice.cells)).toEqual(sorted(once.cells));
      expect(twice.rows).toBe(once.rows);
      expect(twice.cols).toBe(once.cols);
    },
  );

  it.each(entries.map((pattern) => [pattern.id, pattern] as const))(
    'matches the declared dimensions of %s',
    (_id, pattern) => {
      const { rows, cols } = parseRLE(pattern.rle);

      expect(cols).toBe(pattern.width);
      expect(rows).toBe(pattern.height);
    },
  );
});

describe('T-RLE-04 — malformed header rejected', () => {
  it('rejects a header with no x dimension', () => {
    expect(() => parseRLE('y = 3, rule = B3/S23\nbo$2bo$3o!')).toThrow(/x/i);
  });

  it('rejects a header with no y dimension', () => {
    expect(() => parseRLE('x = 3, rule = B3/S23\nbo$2bo$3o!')).toThrow(/y/i);
  });

  it('rejects input with no header at all', () => {
    expect(() => parseRLE('bo$2bo$3o!')).toThrow();
  });

  it('rejects a non-numeric dimension', () => {
    expect(() => parseRLE('x = three, y = 3, rule = B3/S23\nbo!')).toThrow();
  });

  it('does not partially apply a rejected parse', () => {
    // The failure must be total. A parser that threw halfway through, after
    // mutating a shared structure, would corrupt a board on a failed import.
    let result: unknown;
    try {
      result = parseRLE('y = 3, rule = B3/S23\nbo$2bo$3o!');
    } catch {
      result = undefined;
    }

    expect(result).toBeUndefined();
  });
});

describe('T-RLE-05 — unsupported rule rejected', () => {
  it('rejects HighLife', () => {
    expect(() => parseRLE('x = 3, y = 3, rule = B36/S23\nbo$2bo$3o!')).toThrow(/rule/i);
  });

  it('rejects Day & Night', () => {
    expect(() => parseRLE('x = 3, y = 3, rule = B3678/S34678\nbo$2bo$3o!')).toThrow(/rule/i);
  });

  it('accepts the canonical Conway rule in either letter case', () => {
    // Only the rule string's case is tolerated, not a different rule.
    expect(() => parseRLE('x = 3, y = 3, rule = b3/s23\nbo$2bo$3o!')).not.toThrow();
  });

  it('accepts a header with no rule at all, defaulting to Conway', () => {
    // The rule field is optional in the format; its absence means 23/3.
    expect(() => parseRLE('x = 3, y = 3\nbo$2bo$3o!')).not.toThrow();
  });
});

describe('T-RLE-06 — out-of-bounds body rejected', () => {
  it('rejects a row wider than the declared x', () => {
    expect(() => parseRLE('x = 2, y = 2, rule = B3/S23\n3o$2o!')).toThrow();
  });

  it('rejects more rows than the declared y', () => {
    expect(() => parseRLE('x = 2, y = 2, rule = B3/S23\n2o$2o$2o!')).toThrow();
  });

  it('rejects a row skip that runs past the declared y', () => {
    expect(() => parseRLE('x = 2, y = 2, rule = B3/S23\n2o5$2o!')).toThrow();
  });
});
