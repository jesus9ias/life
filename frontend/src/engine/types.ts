/**
 * Types shared across the engine, renderer, hook and components.
 *
 * Scaffolded in Stage 1, deliberately free of logic, so every later module can
 * import from here without depending on whichever stage happens to define the
 * behaviour (frontend/spec.md §2).
 */

/**
 * A live cell's position, encoded as `"row,col"`.
 *
 * A string key rather than an object because it makes `Set` and `Map` membership
 * work by value — which is what the sparse algorithm needs on every generation.
 */
export type CellKey = string;

/**
 * The board state: the set of live cells, and nothing else.
 *
 * Sparse by design (main spec §6). There is no dense grid to allocate and no
 * full-board scan per generation, which is what keeps a 300x300 board viable.
 * Dead cells are simply absent.
 */
export type CellSet = Set<CellKey>;

/**
 * What changed between two consecutive generations.
 *
 * The contract between the engine and the renderer: the renderer paints `born`
 * and clears `died`, touching nothing else (main spec §7).
 */
export interface Diff {
  readonly born: readonly CellKey[];
  readonly died: readonly CellKey[];
}

/** Board size in cells. */
export interface Dimensions {
  readonly rows: number;
  readonly cols: number;
}

/** The three discrete autoplay speeds (main spec §9 — steps, not a slider). */
export type SpeedPreset = 'slow' | 'medium' | 'fast';

/** A cell's position, as used at the boundaries where a key is inconvenient. */
export interface CellPosition {
  readonly row: number;
  readonly col: number;
}
