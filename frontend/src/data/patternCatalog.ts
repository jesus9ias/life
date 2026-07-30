/**
 * Aggregates the pattern JSON files into a category-grouped structure
 * (frontend/spec.md §5).
 *
 * The glob is resolved at build time by Vite, so no filesystem access happens
 * at runtime and `PatternCatalog.tsx` never reads a file. Adding a pattern means
 * dropping a JSON file into the right directory and adding one i18n entry per
 * locale — this module needs no change for it, which is the point (main spec
 * §10).
 */
import { PATTERN_CATEGORIES, type Pattern, type PatternCategory } from './patternSchema';

/**
 * Every pattern file, keyed by path.
 *
 * The pattern is matched by directory depth rather than by listing the four
 * categories, so a new category directory is picked up automatically once its
 * name is added to `PATTERN_CATEGORIES`.
 */
const patternModules = import.meta.glob<Pattern>('./patterns/**/*.json', {
  eager: true,
  import: 'default',
});

function buildCatalog(): Readonly<Record<PatternCategory, readonly Pattern[]>> {
  const grouped = new Map<PatternCategory, Pattern[]>(
    PATTERN_CATEGORIES.map((category) => [category, []]),
  );

  for (const pattern of Object.values(patternModules)) {
    // A file whose category is not a known one is dropped rather than crashing
    // the build. `T-CATALOG-01` and `T-CATALOG-04` are what surface it: the
    // former rejects the unknown category, the latter notices the count no
    // longer matches the files on disk.
    grouped.get(pattern.category)?.push(pattern);
  }

  const catalog = {} as Record<PatternCategory, readonly Pattern[]>;
  for (const [category, patterns] of grouped) {
    // Sorted by the explicit `order` field, not by filename: the catalog's
    // order is user-visible and is not alphabetical (main spec §11).
    catalog[category] = [...patterns].sort((a, b) => a.order - b.order);
  }

  return catalog;
}

export const patternCatalog: Readonly<Record<PatternCategory, readonly Pattern[]>> = buildCatalog();

/** Every pattern, flattened — used where category grouping is irrelevant. */
export const allPatterns: readonly Pattern[] = Object.values(patternCatalog).flat();

/** Lookup by id, for resolving a drag-and-drop payload (frontend/spec.md §5.1). */
export const patternsById: ReadonlyMap<string, Pattern> = new Map(
  allPatterns.map((pattern) => [pattern.id, pattern]),
);
