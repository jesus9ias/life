/**
 * The shape of a pattern catalog entry (frontend/spec.md §5).
 *
 * Patterns are data, not code: adding one means adding a JSON file and an i18n
 * entry per locale, with no change to any component or engine module (main spec
 * §10). This type is what the Stage 5 tests validate every file against.
 */

/**
 * The catalog's categories, fixed by main spec §11.
 *
 * Each value is also the directory name its patterns live in, and the i18n key
 * under `catalog.*` for its heading. One spelling for all three, so nothing has
 * to translate between naming schemes.
 */
export const PATTERN_CATEGORIES = ['still-lifes', 'oscillators', 'spaceships', 'extra'] as const;

export type PatternCategory = (typeof PATTERN_CATEGORIES)[number];

export interface Pattern {
  /** Stable identifier. Also the filename, and the i18n key under `patterns.*`. */
  readonly id: string;

  /** Must equal the directory the file lives in — verified by `T-CATALOG-02`. */
  readonly category: PatternCategory;

  /**
   * The pattern in RLE, **including its header line**.
   *
   * Storing the header makes each file a valid standalone RLE that can be
   * pasted straight into the app's import box, and lets `parseRLE` read the
   * dimensions rather than having to be told them.
   */
  readonly rle: string;

  /** Width in cells. Redundant with the RLE header, and checked against it. */
  readonly width: number;

  /** Height in cells. Redundant with the RLE header, and checked against it. */
  readonly height: number;

  /**
   * Display position within its category, ascending.
   *
   * Explicit because the catalog's order is user-visible and is not
   * alphabetical — main spec §11 lists patterns roughly by complexity, and
   * filename order would render Beehive above Block.
   */
  readonly order: number;
}
