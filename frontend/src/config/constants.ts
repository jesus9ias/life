/**
 * Every adjustable parameter in the app (main spec §9).
 *
 * Nothing here may be duplicated as a literal in a component, hook, engine or
 * renderer — that is the point of the module. Design colours and spacing live
 * separately, in `config/tokens.ts` and `styles/tokens.css`.
 */
import type { SpeedPreset } from '@/engine/types';

/** Fixed cell size on the canvas. Does not vary with board size (main spec §7). */
export const CELL_SIZE_PX = 20;

/** Board size on first load. */
export const DEFAULT_BOARD_ROWS = 50;
export const DEFAULT_BOARD_COLS = 50;

/** Bounds for both rows and columns, enforced by the hook and re-checked in the UI. */
export const MIN_BOARD_SIZE = 10;
export const MAX_BOARD_SIZE = 300;

/**
 * Milliseconds per generation for each autoplay speed.
 *
 * Discrete steps rather than a continuous slider (main spec §9). The design
 * bundle proposed 900/450/150; these are the spec's values (frontend/spec.md
 * §8, delta D-02), which run noticeably faster.
 */
export const SPEED_PRESETS: Readonly<Record<SpeedPreset, number>> = {
  slow: 500,
  medium: 150,
  fast: 50,
};

/** The speed selected on first load. */
export const DEFAULT_SPEED: SpeedPreset = 'medium';

/** Whether the grid overlay starts visible. */
export const DEFAULT_GRID_VISIBLE = true;

/**
 * How far a touch may travel from its start point and still count as a tap.
 *
 * A touch action is not resolved until release, since a finger that moves
 * further than this is scrolling the viewport, not tapping a cell.
 */
export const TOUCH_TAP_MAX_MOVEMENT_PX = 10;

/**
 * Probability that Random fill seeds any given cell alive (main spec §9).
 *
 * 0.18 comes from the design bundle. Below roughly 0.1 most soups die out
 * immediately; well above 0.3 they collapse into stable debris just as fast.
 */
export const RANDOM_FILL_DENSITY = 0.18;

/**
 * Viewport width below which the layout switches to its mobile form.
 *
 * Taken from the design bundle, which switches at 900px.
 */
export const MOBILE_BREAKPOINT_PX = 900;

/** The languages the app ships. */
export const SUPPORTED_LANGUAGES = ['es', 'en'] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/** The language the app starts in — session-only, never persisted (frontend/spec.md §11). */
export const DEFAULT_LANGUAGE: SupportedLanguage = 'es';
