import { describe, expect, it } from 'vitest';

import en from '@/i18n/en/translation.json';
import es from '@/i18n/es/translation.json';
import { patternCatalog } from '@/data/patternCatalog';
import type { Pattern, PatternCategory } from '@/data/patternSchema';

/**
 * `T-CATALOG-*` (frontend/spec.md §14).
 *
 * The catalog is data, not code: adding a pattern must mean adding one JSON
 * file and one i18n entry per locale, with no component or engine change (main
 * spec §10). These tests are what make that claim enforceable.
 */

/**
 * The catalog's contents, fixed by main spec §11. Listed here rather than
 * derived from the files, so a pattern silently going missing fails.
 */
const EXPECTED_PATTERNS: Readonly<Record<PatternCategory, readonly string[]>> = {
  'still-lifes': ['block', 'beehive', 'loaf', 'boat', 'tub', 'table-on-table'],
  oscillators: [
    'blinker',
    'toad',
    'beacon',
    'pulsar',
    'pentadecathlon',
    'clock',
    'figure-eight',
    'test-tube-baby',
    'pinwheel',
    'koks-galaxy',
  ],
  spaceships: ['glider', 'lwss', 'mwss', 'hwss'],
  extra: ['r-pentomino', 'gosper-glider-gun'],
};

const EXPECTED_CATEGORIES = Object.keys(EXPECTED_PATTERNS) as PatternCategory[];

/**
 * Every pattern JSON on disk, keyed by path.
 *
 * Read straight from the filesystem rather than through the loader, so that a
 * loader which silently drops a malformed file cannot hide it from these tests.
 */
const patternFiles = import.meta.glob<Pattern>('../../src/data/patterns/**/*.json', {
  eager: true,
  import: 'default',
});

const fileEntries = Object.entries(patternFiles);

/** Reads a nested key such as `patterns.glider.name` out of a locale bundle. */
function lookup(bundle: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>(
    (value, key) =>
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined,
    bundle,
  );
}

describe('T-CATALOG-01 — every pattern file matches the schema', () => {
  it('finds a pattern file for every pattern the spec lists', () => {
    // Guards every `it.each` below: with no files they would all pass vacuously.
    const expectedCount = Object.values(EXPECTED_PATTERNS).flat().length;

    expect(fileEntries).toHaveLength(expectedCount);
  });

  it.each(fileEntries)('%s has a well-formed id, category, rle and size', (_path, pattern) => {
    expect(typeof pattern.id).toBe('string');
    expect(pattern.id.length).toBeGreaterThan(0);
    expect(EXPECTED_CATEGORIES).toContain(pattern.category);
    expect(typeof pattern.rle).toBe('string');
    expect(pattern.rle.length).toBeGreaterThan(0);
    expect(Number.isInteger(pattern.width)).toBe(true);
    expect(Number.isInteger(pattern.height)).toBe(true);
    expect(pattern.width).toBeGreaterThan(0);
    expect(pattern.height).toBeGreaterThan(0);
  });

  it.each(fileEntries)('%s carries no display name, which belongs in i18n', (_path, pattern) => {
    // Names live in the locale files (frontend/spec.md §5). A `name` here would
    // be a hardcoded UI string that no locale could override.
    expect(pattern).not.toHaveProperty('name');
    expect(pattern).not.toHaveProperty('description');
  });

  it('gives every pattern a unique id', () => {
    const ids = fileEntries.map(([, pattern]) => pattern.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('T-CATALOG-02 — category matches folder', () => {
  it.each(fileEntries)('%s declares the category of its directory', (path, pattern) => {
    const directory = path.split('/').at(-2);

    expect(pattern.category).toBe(directory);
  });

  it.each(fileEntries)('%s is named after its id', (path, pattern) => {
    // Keeps the filename meaningful, so the file a developer opens matches the
    // pattern they were looking for.
    expect(path.split('/').at(-1)).toBe(`${pattern.id}.json`);
  });
});

describe('T-CATALOG-03 — every pattern has i18n coverage', () => {
  const ids = Object.values(EXPECTED_PATTERNS).flat();

  it.each(ids)('%s has a Spanish name', (id) => {
    expect(lookup(es, ['patterns', id, 'name'])).toEqual(expect.any(String));
  });

  it.each(ids)('%s has an English name', (id) => {
    expect(lookup(en, ['patterns', id, 'name'])).toEqual(expect.any(String));
  });

  it('has a category heading in both locales', () => {
    for (const bundle of [es, en]) {
      for (const category of EXPECTED_CATEGORIES) {
        expect(lookup(bundle, ['catalog', category])).toEqual(expect.any(String));
      }
    }
  });
});

describe('T-CATALOG-04 — loader groups by category', () => {
  it('exposes exactly the four expected categories', () => {
    expect(Object.keys(patternCatalog).sort()).toEqual([...EXPECTED_CATEGORIES].sort());
  });

  it.each(EXPECTED_CATEGORIES)('puts the right pattern ids under %s', (category) => {
    const ids = patternCatalog[category].map((pattern) => pattern.id);

    expect(ids.sort()).toEqual([...EXPECTED_PATTERNS[category]].sort());
  });

  it('loads every file on disk, dropping none', () => {
    const loaded = Object.values(patternCatalog).flat();

    expect(loaded).toHaveLength(fileEntries.length);
  });

  it('preserves the declared order within a category', () => {
    // The sidebar renders these in array order, so the order is user-visible
    // and not an implementation detail.
    expect(patternCatalog['still-lifes'].map((pattern) => pattern.id)).toEqual(
      EXPECTED_PATTERNS['still-lifes'],
    );
  });
});
