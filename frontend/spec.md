# Game of Life — Frontend Spec

## 1. Objective

Implement the Astro + React + TypeScript app: the interactive board, simulation engine, pattern catalog, and controls described in the main spec. This document covers architecture, module design, data contracts, Gherkin scenarios, unit test definitions, and implementation stages for this subproject only.

## 2. Directory structure

```
frontend/
├── src/
│   ├── components/
│   │   ├── Board.tsx
│   │   ├── ControlPanel.tsx
│   │   ├── PatternCatalog.tsx
│   │   ├── BoardSizeControls.tsx
│   │   └── ImportExportControls.tsx
│   ├── hooks/
│   │   └── useGameOfLife.ts     # board state controller (§7)
│   ├── engine/
│   │   ├── types.ts              # shared types: CellSet, Diff, Dimensions — scaffolded Stage 1
│   │   ├── simulation.ts         # sparse next-generation algorithm
│   │   └── rle.ts                # RLE parse/serialize
│   ├── rendering/
│   │   └── canvasRenderer.ts     # diff-based canvas draw functions
│   ├── data/
│   │   ├── patternSchema.ts      # pattern JSON schema/type
│   │   └── patterns/
│   │       ├── still-lifes/*.json
│   │       ├── oscillators/*.json
│   │       ├── spaceships/*.json
│   │       └── extra/*.json
│   ├── config/
│   │   └── constants.ts          # global constants (main spec §9)
│   ├── i18n/
│   │   ├── en/translation.json
│   │   └── es/translation.json
│   └── pages/
│       └── index.astro
├── tests/
│   ├── engine/
│   ├── hooks/
│   ├── rendering/
│   ├── data/
│   └── components/
└── CLAUDE.md
```

`engine/types.ts` is deliberately scaffolded in Stage 1, empty of logic, so every later module (engine, renderer, hook, components) can import shared types from day one without creating an inter-stage dependency on whichever stage happens to define them.

## 3. Simulation engine (`engine/simulation.ts`)

- Board state is represented as a **sparse set of live cells**, not a dense 2D array: `type CellSet = Set<string>`, where each entry is a `"row,col"` key. This is what makes the sparse algorithm (main spec §6) natural to implement — no full-grid allocation, no full-grid scan
- Next-generation algorithm:
  1. Build a candidate map: for every live cell, increment a neighbor-count for itself and its 8 neighbors (a `Map<string, number>` of candidate positions → live-neighbor count)
  2. A candidate survives/is born if it satisfies the 23/3 rule, checking whether it was alive in the current set
  3. Cells outside board bounds (per current `rows`/`cols`) are never considered candidates — this is how the "dead edges" rule is enforced, no wrap-around lookup
  4. The function returns both the new `CellSet` **and** a `Diff` object (`{ born: string[], died: string[] }`) — the diff is the contract consumed by the renderer for differential drawing (main spec §7)
- Signature, fixed by the Stage 2 tests: `nextGeneration(cells: CellSet, dimensions: Dimensions): { cells: CellSet; diff: Diff }`
- The module also exports `toKey`, `fromKey` and `isInside`, the shared cell-key helpers. They live here rather than in `types.ts`, which is deliberately free of logic (§2). **`rle.ts` must not import them**: Stages 3 and 4 are specified as independent of each other, so the RLE module builds its keys itself — one template literal, not duplication worth coupling two stages over. The hook (Stage 6) already depends on this module and imports them freely
- Pure functions, no side effects, no DOM/canvas access in this module — fully unit-testable in isolation
- Population count is derived as `liveCells.size`; generation count is tracked by the caller (`useGameOfLife`), not inside the engine

## 4. RLE module (`engine/rle.ts`)

- `parseRLE(input: string): { rows: number; cols: number; cells: CellSet }` — parses header (`x = ..., y = ..., rule = ...`) and the run-length-encoded body into a `CellSet`
- `serializeRLE(cells: CellSet, rows: number, cols: number): string` — inverse operation, used both for pattern catalog entries (authoring time) and for board export (runtime)
- Validation: reject or clearly error on unsupported rule strings (anything other than `B3/S23`), malformed headers, and bodies referencing coordinates outside the declared dimensions
- No external RLE parsing library — implemented and unit-tested as part of this project, per main spec §10

**Canonical output format**, fixed by the Stage 2 tests so the round-trip check compares equal strings for equal boards:

```
x = 3, y = 3, rule = B3/S23
bo$2bo$3o!
```

One header line, then the body. Runs are compressed, and **trailing dead cells at the end of a row are omitted** — `bo$` rather than `bob$`.

**The parser is deliberately more tolerant than the serializer**, because files in the wild are: it accepts `#`-prefixed comment lines, headers written without spaces (`x=3,y=3`), a rule in either letter case, a missing `rule` field (defaulting to Conway), multi-row skips (`2$`), and rows that do spell out their trailing dead cells. It rejects only what §14's `T-RLE-04/05/06` name: malformed headers, non-Conway rules, and bodies exceeding the declared dimensions. A rejected parse is total — it never partially applies, so a failed import cannot corrupt the board.

## 5. Pattern catalog (`data/patterns/`)

- One JSON file per pattern. Schema:

```json
{
  "id": "glider",
  "category": "spaceships",
  "rle": "x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!",
  "width": 3,
  "height": 3,
  "order": 1
}
```

- **`rle` carries its header line.** An earlier draft of this example omitted it, which would have left `parseRLE(pattern.rle)` unable to read the pattern's dimensions — `T-RLE-03` asserts exactly that it can. Storing the header also makes each file a valid standalone RLE, pasteable straight into the import box
- **`order` fixes the display position within the category**, ascending. The catalog's order is user-visible and is not alphabetical: main spec §11 lists patterns roughly by complexity, so sorting by filename would put Beehive above Block. Keeping it in the data preserves the rule that adding a pattern touches no code
- `width`/`height` are redundant with the RLE header and are checked against it by `T-RLE-03`, which is the point of keeping them: a mismatch means one of the two is wrong
- `category` matches the directory it lives in (validated by a test, not just convention)
- Display names and descriptions are **not** stored in these JSON files — they go through i18n (`i18n/{lng}/translation.json`, under a `patterns.<id>.name` key), consistent with main spec §12 (no hardcoded UI strings) and keeping the JSON files purely data, not presentation
- **A category id is simultaneously its directory name and its i18n key** under `catalog.*` — so `still-lifes` throughout, in kebab case, never `stillLifes`. One spelling for all three uses means there is no lookup table between naming schemes for a future pattern to fall through
- A catalog loader (`data/patternCatalog.ts`) aggregates all JSON files into a typed, category-grouped structure at build time (using Vite's `import.meta.glob` or equivalent Astro-compatible mechanism), so `PatternCatalog.tsx` never reads the filesystem directly
- Adding a pattern = adding one JSON file + one i18n entry per locale. No code changes required, per main spec §10

### 5.1 Catalog UI and insertion gestures (`components/PatternCatalog.tsx`)

Prop-driven like every other component: it receives the grouped catalog structure, the currently selected pattern id, and an `onSelect` callback. It never calls `useGameOfLife` itself and never inserts anything — insertion is the board's job (§7's `insertPattern`).

Visually it follows the design bundle: category headers in uppercase muted small caps, one card per pattern showing a miniature cell-grid thumbnail plus the pattern's translated name, with the selected card switching from a raised to an inset neumorphic treatment and picking up an accent border.

**Two insertion gestures, one operation.** Both resolve to the same `insertPattern(pattern, centerRow, centerCol)` call, with the target point treated as the pattern's centre (main spec §7, delta D-04):

1. **Click-to-select, then click-to-place** — clicking a card selects it (clicking it again deselects); the next click on the board inserts it there. Selection is cleared after a successful insertion, so the gesture is one pattern per click, not a stamp tool.
2. **Drag-and-drop** — the card is `draggable`; the drag carries the pattern id, and the board acts as the drop target. Dropping inserts the pattern centred on the dropped cell, without requiring a prior selection and without altering whatever selection already exists.

Ownership of the two ends: `PatternCatalog.tsx` owns the drag *source* (the draggable card and the drag payload); `Board.tsx` owns the drop *target* (the canvas element's dragover/drop handling and the pixel→cell conversion, reusing the same conversion used for clicks). The payload is the pattern id only — the board resolves the id against the catalog it already receives as a prop, so no pattern data crosses the drag boundary.

On mobile, where drag-and-drop is not a usable gesture, only path 1 applies: the catalog lives in a bottom drawer, selecting a card closes the drawer, and the following board tap places the pattern. This mirrors the bundle's `selectPatternMobile` behaviour.

**Thumbnails are SVG, not a CSS grid of fixed-size cells.** The bundle draws each with 5px divs, which fits a 3x3 glider and overflows the 260px sidebar for the 36-wide Gosper gun. An SVG with a `viewBox` of the pattern's own dimensions scales to whatever space the card offers, producing the same picture at any pattern size — recreating the visual output rather than porting the prototype's markup.

Out-of-bounds cells are dropped silently for either gesture, per §7's `insertPattern` contract.

## 6. Canvas rendering (`rendering/canvasRenderer.ts`)

- `drawFullBoard(ctx, cells, rows, cols, cellSize)` — used once on mount, on board resize, and after import (anything that isn't a normal simulation step)
- `drawDiff(ctx, diff, cellSize)` — used on every simulation step (play or manual step): paints `born` cells, clears `died` cells, touches nothing else. This is the function that makes large boards performant per main spec §7
- `drawGrid(ctx, rows, cols, cellSize)` / `clearGrid(...)` — grid overlay is a **separate, independent draw call**, not interleaved with cell drawing — so toggling grid visibility never triggers a cell redraw, and vice versa
- Cell size is always read from `config/constants.ts` (`CELL_SIZE_PX`), never a literal in this module
- All three functions take the 2D context as an argument and return `void` — no internal state, fully testable against a mocked `CanvasRenderingContext2D`

## 7. Board state hook (`hooks/useGameOfLife.ts`)

This hook is the single owner of board state and the seam that decouples every other component from each other. It exists specifically so `ControlPanel`, `ImportExportControls`, and `BoardSizeControls` can be built and tested against a hook contract without needing `Board.tsx`, a mounted canvas, or each other — which is what keeps the implementation stages (§13) independent.

- **Internal state**: live cells (`useRef<CellSet>`, not React state — mutated imperatively for performance, per main spec §7), current dimensions, generation count, population count, playing flag, selected speed, grid visibility, and a `hasUnexportedChanges` flag (feeds §12)
- **Exposed reactive values** (trigger re-render on change): `generation`, `population`, `playing`, `speed`, `dimensions`, `gridVisible`, `hasUnexportedChanges`
- **Exposed actions**, each returning the resulting `Diff` (or `null` for actions that require a full redraw instead — resize, import, clear, random fill) so the caller can drive rendering without the hook knowing anything about canvas or React refs to DOM nodes:
  - `toggleCell(row, col)`
  - `insertPattern(pattern, centerRow, centerCol)` — cells that would fall outside board bounds are simply not added, consistent with the dead-edges rule (no error, no clipping dialog — this is a normal, silent boundary case, unlike the import case in §9 which is about the whole board, not a small pattern)
  - `step()` — advances one generation, updates generation/population, detects extinction
  - `play()` / `pause()`
  - `setSpeed(preset)`
  - `clearBoard()` — empties the live-cell set, resets the generation counter to 0, and pauses autoplay if it was running. Returns `null` (full redraw, not a diff — clearing a large board would produce a `died` array the size of the population, which defeats the purpose of the diff contract)
  - `randomFill()` — reseeds every in-bounds cell alive with probability `RANDOM_FILL_DENSITY` (main spec §9), discarding the previous state, and resets the generation counter to 0. Does not change the `playing` flag: reseeding while running is a legitimate way to watch a fresh soup evolve. Returns `null` (full redraw, same reasoning as `clearBoard`)
  - `resize(rows, cols): 'applied' | 'rejected'` — validated against `MIN_BOARD_SIZE`/`MAX_BOARD_SIZE`. A single out-of-range dimension rejects the whole call. Returning an outcome rather than `Diff | null` is deliberate: `null` already means "applied, full redraw needed", so a rejection had to be distinguishable from it. Live cells outside a shrunken board are dropped
  - `importRLE(input): { conflict: true; incomingDimensions: Dimensions } | { conflict: false }` — reports rather than applies when the import exceeds current bounds; the caller (`ImportExportControls`) then calls `resolveImportConflict('resize' | 'crop' | 'cancel')` to finish the operation. A successful import resets the generation counter
  - `exportRLE()` — returns the RLE string and clears `hasUnexportedChanges`
  - `toggleGrid()`
- `randomFill()` takes its randomness from an **injectable source** — the hook accepts an optional `random: () => number` option defaulting to `Math.random`. This exists so `T-HOOK-12` can assert an exact resulting cell set against a seeded stub instead of asserting on a statistical range, keeping the test deterministic like every other test in §14
- The hook does not import `canvasRenderer.ts` or touch any DOM/canvas API — it is pure state and pure engine calls, testable with `renderHook` from `@testing-library/react` and no jsdom canvas mocking at all
- `Board.tsx` is the only module that both calls this hook **and** calls `canvasRenderer.ts` — it forwards the hook's returned diffs (or triggers a full redraw on resize/import) to the renderer. This wiring is the one piece of genuinely integration-level code in the app, and is covered by `T-BOARD-*` rather than the hook's own tests

## 8. Control panel (`components/ControlPanel.tsx`)

Receives all state and actions as **props** from whatever composes the app (a top-level `GameOfLifeApp.tsx` React island that calls `useGameOfLife()` once and passes state/actions down) — it never calls the hook itself. This keeps it testable in isolation with mock props/callbacks.

Displays and controls, per main spec §2:
- Generation counter (read-only)
- Population counter (read-only)
- Play / Pause toggle
- Step (single generation advance, disabled while playing)
- Speed selector: slow / medium / fast (discrete, per main spec §9 `SPEED_PRESETS`)
- Grid visibility toggle
- Clear and Random fill (see §8.1)

Proposed speed preset values (to review, live in `config/constants.ts`, not hardcoded in the component):

| Preset | Interval |
|---|---|
| Slow | 500ms/generation |
| Medium | 150ms/generation |
| Fast | 50ms/generation |

Autoplay uses `setInterval`, keyed to the selected preset's interval, cleared and re-created on pause or on speed change while playing. Given the diff-based rendering design, the per-tick render cost is already minimal regardless of board size, so `setInterval`'s simplicity is preferred over a `requestAnimationFrame` timestamp accumulator — there's no accuracy or performance case for the added complexity here.

**The interval lives in `GameOfLifeApp`, not in this component.** `step()` returns a `Diff` that has to reach the canvas, and `ControlPanel` has no canvas — a timer here would advance the simulation while the board silently stopped matching it. The composition root owns both the hook and the board, so it is the only place that can route the diff. `ControlPanel` receives a `step` prop that already does the routing.

### 8.2 How a diff reaches the canvas

Section 7 says each action returns its `Diff` "so the caller can drive rendering". That works directly for edits made *on* the board — `Board` calls `toggleCell`/`insertPattern` itself and paints the result immediately. It does not work for `step`, which is triggered from the control panel or by a timer, neither of which can paint.

Resolved with two props on `Board`, both supplied by `GameOfLifeApp`:

| Prop | Meaning |
|---|---|
| `diff` | A generation's changes, pushed in from outside. Applied with `drawDiff` |
| `boardVersion` | Incremented by the hook only when the board is **replaced wholesale** — resize, import, clear, random fill. Triggers `drawFullBoard` |

`step` deliberately does not bump `boardVersion`. It produces a new cell set, so keying the full redraw on the set's identity would repaint the entire board every generation — precisely what main spec §7's differential rendering exists to avoid, and a regression that would look completely correct on screen.

Board-originated edits are not routed through `diff`; they paint directly. Sending them through React state would put a re-render between the pointer and the pixel, which is felt immediately when dragging.

### 8.1 Clear and Random fill

Two board-seeding actions adopted from the design bundle (delta D-07), rendered as the two secondary buttons the bundle places next to the grid toggle. Both are prop-driven from the hook's `clearBoard` / `randomFill` actions (§7), like everything else in this component.

- **Clear** — empties the board and resets the generation counter to 0. If autoplay is running it is stopped, so the user isn't left with a running timer over an empty board. No confirmation dialog: the action is trivially reversible by drawing again, and the unsaved-changes warning (§12) already guards the only genuinely lossy outcome (closing the tab).
- **Random fill** — discards the current board and reseeds it, each in-bounds cell alive with probability `RANDOM_FILL_DENSITY` (main spec §9, value 0.18 taken from the design bundle), then resets the generation counter to 0. Autoplay is *not* interrupted.

Both set `hasUnexportedChanges` (§12) and both force a full canvas redraw rather than a diff, per §7.

The density is a constant in `config/constants.ts`, never a literal in the component or the hook — the bundle's inline `0.18` is a prototype value being promoted to a named constant, not copied.

## 9. Import / export and resize conflict (`components/ImportExportControls.tsx`)

Also prop-driven from `useGameOfLife`'s `importRLE`/`exportRLE`/`resolveImportConflict` actions, per main spec §8:
- A text input/textarea for pasting RLE to import, and a display/copy affordance for exported RLE
- When `importRLE` returns a conflict, a modal (React-state-driven, local to this component) presents the three options: resize, crop, cancel — and calls `resolveImportConflict` with the user's choice

## 10. Board size controls (`components/BoardSizeControls.tsx`)

Prop-driven from `useGameOfLife`'s `dimensions` and `resize` action. Row/column number inputs, validated client-side against `MIN_BOARD_SIZE`/`MAX_BOARD_SIZE` before calling `resize` (the hook validates again regardless, as the source of truth — the component-level check is only for immediate user feedback).

## 11. Internationalization

- i18next initialized once at the app root, `en` and `es` resource bundles under `i18n/{lng}/translation.json`
- Keys are grouped by feature area: `controls.*`, `patterns.*`, `importExport.*`, `board.*`
- **No persistence of the language choice**: consistent with the project's ephemeral-state philosophy (main spec §12), the selected language lives in component state for the session only, defaulting to a fixed language (Spanish, matching the project's primary audience) rather than reading browser locale or `localStorage`. This is a deliberate simplification relative to other projects that do persist language choice — noted here as an explicit decision, not an oversight
- No string literals in JSX for user-facing text — enforced by convention and spot-checked in component tests
- **The document's `lang` and `title` follow the selected language.** A static build cannot pre-render either per language, so the app sets both when the language changes; their build-time values come from the default locale bundle rather than being written into `index.astro`. Without this the switch would be cosmetic — `lang` is what a screen reader takes its pronunciation from, and the title is what a tab and a bookmark show
- **Engine errors reach the user translated.** `parseRLE` throws an `RleError` carrying a stable `code` and interpolation params alongside its English message (§4). The import dialog renders `importExport.rleError.<code>`, falling back to the raw message for anything uncoded. The engine's own message stays English like every other diagnostic in the codebase; what a user sees does not

## 12. Unsaved-changes warning

Per main spec §12: a `beforeunload` handler, registered at the app root, reads `useGameOfLife`'s `hasUnexportedChanges` flag and only prevents/warns on unload when it is `true`. The flag is set on any board-mutating action (`toggleCell`, `insertPattern`, `step`, `clearBoard`, `randomFill`, resize, import) and cleared by `exportRLE()`.

**The listener is added and removed with the flag, rather than registered once and made conditional inside.** Some browsers treat the mere presence of a handler as grounds to prompt, which would warn on a board the user never touched.

`preventDefault()` alone requests the prompt; the deprecated `returnValue = ''` companion is deliberately omitted, since it only matters for browsers older than this project's own toolchain. The wording is the browser's and cannot be set — which makes this the one user-facing message that needs no translation.

## 13. Gherkin Feature Specifications

All scenarios below are defined up front and do not change after Stage 1 without explicit developer authorization.

```gherkin
Feature: Manual cell drawing
  Scenario: Clicking a dead cell makes it alive
    Given the board has a dead cell at row 5, column 5
    When the user clicks that cell
    Then the cell becomes alive
    And the population count increases by one

  Scenario: Clicking a live cell makes it dead
    Given the board has a live cell at row 5, column 5
    When the user clicks that cell
    Then the cell becomes dead
    And the population count decreases by one

  Scenario: Dragging across the board paints multiple cells alive
    Given all cells the user is about to drag across are dead
    When the user presses the mouse button and drags across five cells
    Then all five cells become alive

Feature: Pattern catalog insertion
  Scenario: Selecting a pattern and clicking the board inserts it centered on the click
    Given the user has selected the "Glider" pattern from the catalog
    When the user clicks on the board at row 10, column 10
    Then the glider's cells are inserted centered on row 10, column 10

  Scenario: Inserting a pattern near the board edge clips silently
    Given the user has selected a pattern that would extend past the board's bottom edge from the click point
    When the user clicks near the bottom edge
    Then only the cells that fall within board bounds are inserted
    And no error or dialog is shown

  Scenario: Selection is cleared after placing a pattern
    Given the user has selected the "Glider" pattern from the catalog
    When the user clicks on the board to place it
    Then the glider is inserted
    And no pattern remains selected in the catalog

  Scenario: Dragging a pattern card onto the board inserts it centered on the drop point
    Given no pattern is currently selected
    When the user drags the "Pulsar" card and drops it on the board at row 20, column 20
    Then the pulsar's cells are inserted centered on row 20, column 20

  Scenario: Dropping a pattern does not disturb an existing selection
    Given the user has selected the "Glider" pattern from the catalog
    When the user drags the "Blinker" card and drops it on the board
    Then the blinker is inserted at the drop point
    And the "Glider" remains the selected pattern

Feature: Clear and random fill
  Scenario: Clear empties the board and resets the generation counter
    Given the board has live cells at generation 12
    When the user clicks Clear
    Then the population becomes zero
    And the generation counter becomes 0

  Scenario: Clear stops autoplay
    Given the board is in autoplay mode
    When the user clicks Clear
    Then autoplay stops
    And the Play/Pause control returns to its paused state

  Scenario: Random fill reseeds the board and resets the generation counter
    Given the board is at generation 30 with a known cell state
    When the user clicks Random
    Then the board contains a new randomly seeded set of live cells
    And the generation counter becomes 0

  Scenario: Random fill while playing does not stop autoplay
    Given the board is in autoplay mode
    When the user clicks Random
    Then the board is reseeded
    And autoplay continues at the selected speed

Feature: Simulation controls
  Scenario: Step advances exactly one generation
    Given the board is paused at generation 3
    When the user clicks Step
    Then the generation counter becomes 4
    And the board reflects the rules applied once

  Scenario: Play starts continuous automatic advance
    Given the board is paused with a non-empty board
    When the user clicks Play
    Then the generation counter increases automatically at the selected speed's interval
    And the Step control becomes disabled

  Scenario: Pause stops automatic advance without altering the board
    Given the board is in autoplay mode at generation 7
    When the user clicks Pause
    Then the generation counter stops increasing
    And the board's current cell state is unchanged from the moment of pausing
    And the Step control becomes enabled again

  Scenario: Changing speed while playing takes effect without resetting the board
    Given the board is in autoplay mode at "medium" speed
    When the user selects "fast"
    Then subsequent generations advance at the "fast" interval
    And the generation counter and board state are unaffected by the change itself

Feature: Extinction handling
  Scenario: Autoplay stops automatically when population reaches zero
    Given the board is in autoplay mode
    And the current generation has exactly one live cell with no live neighbors
    When the next generation is computed
    Then the population becomes zero
    And autoplay stops automatically
    And the Play/Pause control returns to its paused state

Feature: Import and export
  Scenario: Exporting the current board produces a valid RLE string
    Given the board has a glider at a known position
    When the user clicks Export
    Then the resulting RLE string, when re-imported, reproduces the same live cells

  Scenario: Importing an RLE string that fits the current board loads directly
    Given the board is 50x50 and empty
    And the user has an RLE string for a pattern that fits within 50x50
    When the user imports it
    Then the pattern's cells appear on the board with no conflict dialog shown

  Scenario: Importing an RLE string larger than the board prompts a choice
    Given the board is 50x50
    And the user has an RLE string whose dimensions are 80x80
    When the user imports it
    Then a dialog appears offering to resize, crop, or cancel

  Scenario: Choosing to resize on import grows the board and loads the full pattern
    Given the import-conflict dialog is showing for an 80x80 pattern on a 50x50 board
    When the user chooses "resize"
    Then the board becomes 80x80
    And every cell from the imported pattern is present

  Scenario: Choosing to crop on import loads only the portion that fits
    Given the import-conflict dialog is showing for an 80x80 pattern on a 50x50 board
    When the user chooses "crop"
    Then the board remains 50x50
    And only the cells from the imported pattern that fall within the original 50x50 bounds are present

  Scenario: Choosing to cancel on import leaves the board unchanged
    Given the import-conflict dialog is showing
    And the board had a known cell state before the import attempt
    When the user chooses "cancel"
    Then the board's cell state and dimensions are unchanged from before the import attempt

Feature: Board resizing
  Scenario: Resizing within bounds updates the board dimensions
    Given the board is 50x50
    When the user sets dimensions to 100x100 (within MIN/MAX bounds)
    Then the board becomes 100x100
    And previously live cells within the original 50x50 area remain alive

  Scenario: Attempting to resize outside bounds is rejected
    Given MIN_BOARD_SIZE is 10 and MAX_BOARD_SIZE is 300
    When the user attempts to set dimensions to 400x400
    Then the resize is rejected
    And the board dimensions remain unchanged

Feature: Grid visibility
  Scenario: Toggling the grid off hides grid lines without altering cell state
    Given the grid is visible and the board has live cells
    When the user toggles the grid off
    Then grid lines are no longer drawn
    And the live cells remain exactly as they were

Feature: Unsaved changes warning
  Scenario: Closing the tab with unexported changes shows a warning
    Given the user has drawn on the board since the last export (or since load)
    When the user attempts to close or reload the tab
    Then a browser warning is shown

  Scenario: Closing the tab immediately after export shows no warning
    Given the user has just exported the current board state
    And made no changes since
    When the user attempts to close or reload the tab
    Then no warning is shown
```

## 14. Unit Test Definitions

The tables below cover deterministic logic. Canvas pixel output and CSS/responsive behavior are out of scope for these tables — canvas draw *calls* are verified against a mocked context (which call was made, with what arguments), not pixel output; responsive layout is validated manually per Stage 9's checklist.

### Simulation engine (`T-ENGINE-NN`)

| Test ID | Objective | Input | Expected Output |
|---|---|---|---|
| T-ENGINE-01 | Still life stability | A block (2x2) as the current generation | Identical cell set after one generation |
| T-ENGINE-02 | Oscillator periodicity | A blinker, advanced 2 generations | Cell set matches the original blinker state |
| T-ENGINE-03 | Spaceship translation | A glider, advanced 4 generations | Same shape, position shifted by (1,1); cell count unchanged |
| T-ENGINE-04 | Underpopulation | Live cell with 0 or 1 live neighbors | Cell dies |
| T-ENGINE-05 | Overpopulation | Live cell with 4+ live neighbors | Cell dies |
| T-ENGINE-06 | Reproduction | Dead cell with exactly 3 live neighbors | Cell becomes alive |
| T-ENGINE-07 | Edge death (no wrap-around) | Live cell at row 0 with neighbors that would only exist at row -1 | Cell's off-board neighbors are never counted; cell dies if resulting count is out of the 2-3 survival range |
| T-ENGINE-08 | Diff correctness | Two known consecutive generations | Returned `born`/`died` arrays exactly match the actual set difference |
| T-ENGINE-09 | Extinction stability | Empty cell set advanced one generation | Still empty, no cells spuriously born |

### RLE module (`T-RLE-NN`)

| Test ID | Objective | Input | Expected Output |
|---|---|---|---|
| T-RLE-01 | Parses a valid RLE string | Header + body for a known 3x3 glider | Correct `rows`, `cols`, and `CellSet` |
| T-RLE-02 | Serializes a cell set to RLE | A known `CellSet` and dimensions | RLE string matching the expected canonical format |
| T-RLE-03 | Round-trip preserves every catalog pattern | Each pattern JSON's `rle` field | `parseRLE(serializeRLE(parseRLE(x)))` equals `parseRLE(x)` for all catalog entries |
| T-RLE-04 | Malformed header rejected | Header missing `x =` | Throws/returns a clear error, no partial parse |
| T-RLE-05 | Unsupported rule rejected | Header with `rule = B36/S23` | Throws/returns a clear error |
| T-RLE-06 | Out-of-bounds body rejected | Body encoding a cell beyond declared `x`/`y` | Throws/returns a clear error |

### Pattern catalog (`T-CATALOG-NN`)

| Test ID | Objective | Input | Expected Output |
|---|---|---|---|
| T-CATALOG-01 | Every pattern file matches the schema | All files under `data/patterns/**/*.json` | Each has valid `id`, `category`, `rle`, `width`, `height` |
| T-CATALOG-02 | Category matches folder | Every pattern file | `category` field equals its containing directory name |
| T-CATALOG-03 | Every pattern has i18n coverage | Every pattern `id`, both locale files | `patterns.<id>.name` exists in both `en` and `es` |
| T-CATALOG-04 | Loader groups by category | Raw JSON files via the loader | Returned structure has exactly the four expected category keys, each containing the right pattern ids |

### Canvas renderer (`T-CANVAS-NN`, against a mocked 2D context)

| Test ID | Objective | Input | Expected Output |
|---|---|---|---|
| T-CANVAS-01 | Full draw paints every live cell | A `CellSet` with 5 live cells | Exactly 5 fill-rect calls, at the correct pixel coordinates for `CELL_SIZE_PX` |
| T-CANVAS-02 | Diff draw touches only changed cells | A `Diff` with 2 born, 1 died | Exactly 2 fill calls and 1 clear call, no others |
| T-CANVAS-03 | Grid draw is independent of cell draw | Calling `drawGrid` alone | No fill/clear cell calls are issued |

### Board state hook (`T-HOOK-NN`, via `renderHook`, no canvas involved)

| Test ID | Objective | Input | Expected Output |
|---|---|---|---|
| T-HOOK-01 | `toggleCell` flips a single cell and returns its diff | Toggle a dead cell | Cell alive, population +1, returned diff has 1 born, 0 died |
| T-HOOK-02 | `insertPattern` clips silently at board edges | Insert a pattern centered near the boundary | Only in-bounds cells added, no error thrown |
| T-HOOK-03 | `step` updates generation/population and detects extinction | Step from a one-cell-no-neighbors state | Generation +1, population 0, `playing` set to `false` if it was `true` |
| T-HOOK-04 | `resize` rejects out-of-range values | `resize(500, 500)` | Dimensions unchanged, action returns a rejection result |
| T-HOOK-05 | `importRLE` reports a conflict for oversized input | RLE larger than current dimensions | Returns `{ conflict: true, incomingDimensions }`, board unchanged until resolved |
| T-HOOK-06 | `resolveImportConflict('resize')` grows the board | Prior oversized import pending | Dimensions updated, full pattern present |
| T-HOOK-07 | `resolveImportConflict('crop')` keeps dimensions | Prior oversized import pending | Dimensions unchanged, only in-bounds cells present |
| T-HOOK-08 | `resolveImportConflict('cancel')` reverts | Prior oversized import pending | Board state identical to before the import attempt |
| T-HOOK-09 | `exportRLE` clears the unsaved-changes flag | Board with `hasUnexportedChanges: true` | Flag becomes `false` after export |
| T-HOOK-10 | Any mutating action sets the unsaved-changes flag | Fresh/exported state, then `toggleCell` | `hasUnexportedChanges` becomes `true` |
| T-HOOK-11 | `clearBoard` empties the board, resets generation, stops autoplay | Populated board at generation 12 with `playing: true` | Population 0, generation 0, `playing` false, returns `null` |
| T-HOOK-12 | `randomFill` seeds deterministically from the injected RNG and resets generation | Stubbed `random` returning a known sequence, on a board at generation 30 | Exactly the cell set implied by the stub against `RANDOM_FILL_DENSITY`, generation 0, returns `null` |
| T-HOOK-13 | `randomFill` leaves autoplay running | `playing: true`, then `randomFill()` | `playing` remains `true` |

### Component integration (`T-BOARD-NN`, `T-CONTROL-NN`, via component testing)

| Test ID | Objective | Input | Expected Output |
|---|---|---|---|
| T-BOARD-01 | Click toggles the corresponding cell | Click event at known canvas pixel coordinates | Hook's `toggleCell` called with the correct row/col |
| T-BOARD-02 | Drag paints a sequence of cells | Mousedown + mousemove across several cells | `toggleCell`/equivalent called for each distinct cell crossed, each only once |
| T-BOARD-03 | Selected pattern inserts centered on click | Catalog pattern selected, then a board click | Hook's `insertPattern` called with the click's row/col as center, and the selection is cleared |
| T-BOARD-04 | Dropping a dragged pattern inserts it centered on the drop point | Drop event carrying a pattern id at known canvas pixel coordinates | `insertPattern` called with that pattern and the drop's row/col as center |
| T-BOARD-05 | Dropping a pattern leaves an existing selection untouched | A pattern selected, then a drop of a different pattern | `insertPattern` called with the dropped pattern; the selection callback is not invoked |
| T-CONTROL-01 | Step is disabled while playing | `playing: true` passed as prop | Step button has `disabled` attribute |
| T-CONTROL-02 | Play/Pause label reflects state | `playing: false` then `playing: true` props | Control label toggles accordingly |
| T-CONTROL-03 | Speed change while playing calls `setSpeed` without calling `pause` | Select a different speed while `playing: true` | `setSpeed` called, `pause`/`play` not called |
| T-CONTROL-04 | Clear button calls `clearBoard` | Click Clear | `clearBoard` called exactly once, no confirmation dialog rendered |
| T-CONTROL-05 | Random button calls `randomFill` | Click Random | `randomFill` called exactly once |

### Pattern catalog UI (`T-CATUI-NN`, via component testing)

| Test ID | Objective | Input | Expected Output |
|---|---|---|---|
| T-CATUI-01 | Cards are grouped under their category headings | Full catalog structure as props | Four category headings, each containing its own patterns' cards |
| T-CATUI-02 | Clicking a card selects it, clicking again deselects | Two clicks on the same card | `onSelect` called with the pattern id, then with `null` |
| T-CATUI-03 | Cards expose a drag payload carrying the pattern id | Drag start on a card | `dataTransfer` carries that pattern's id |

## 15. Implementation Stages

Implementation proceeds in strict order. Each stage ends with an explicit **STOP** — do not begin the next stage without developer authorization.

This subproject follows the **tests-first stage model**, same as the Elements project: Stage 1 scaffolds, **Stage 2 authors every `T-*` test as a failing (red) suite with no implementation**, and Stages 3–9 each turn their designated `T-*` subset green. Writing the `T-*` tests inside Stage 2 needs no extra authorization; adding a test beyond the tables in §14, or editing an existing one, does.

### Stage dependency check

Verified before fixing this order, so no stage requires code that a later stage introduces:

- `engine/types.ts` is scaffolded in Stage 1 (types only, no logic), so every later stage can import shared types without depending on each other's stage
- Stage 3 (engine) and Stage 4 (RLE) depend only on Stage 1's types — no dependency on each other
- Stage 5 (catalog) depends on Stage 4 (RLE) for round-trip validation (`T-CATALOG` patterns must parse) — correctly sequenced after it
- Stage 6 (hook) depends on Stages 3, 4, and 5 all being green — correctly sequenced after all three
- Stage 7 (renderer + Board) depends on Stage 6 (hook) for `T-BOARD-*`; the renderer's own `T-CANVAS-*` tests have no dependency beyond Stage 1 and could technically run earlier, but are kept bundled with Board since that's where they're actually wired together
- Stage 8 (Control Panel + Import/Export) depends only on Stage 6 (hook), via props/mocks — no dependency on Stage 7, so these could in principle run in parallel with Stage 7; kept sequential here for review simplicity, not because of a hard technical dependency
- Stage 9 (catalog UI, grid toggle, responsive) depends on Stage 5 (catalog data) and Stage 7 (Board, for the insertion flow)
- Drag-and-drop insertion (§5.1) spans two components: the drop target lives in `Board.tsx` (Stage 7) and the drag source in `PatternCatalog.tsx` (Stage 9). Both `T-BOARD-04` and `T-BOARD-05` exercise the board's drop handling against a synthetic drop event, so they turn green in **Stage 7** without needing the catalog UI; `T-CATUI-03` covers the source side in Stage 9. The feature is only usable end-to-end after Stage 9, which is where its Gherkin scenarios are walked through
- Stage 10 (i18n) depends on all UI stages (7, 8, 9) having their text in place to translate
- Stage 11 (persistence + final QA) depends on Stage 6 (`hasUnexportedChanges`) and is last by nature (whole-app QA)

No circular dependencies exist in this ordering.

### Design handoff integration

Visual design was produced in Claude Design **before** Stage 1 begins (layout, tokens, component structure for the board, control panel, catalog, and modals). It is not a numbered stage here because it isn't TDD-governed code — nothing in §14 tests visual output.

**Location of the handoff bundle — this is the single source of truth for anything visual:**

```
frontend/design/
├── README.md                      # Claude Design handoff instructions
├── Conway Game of Life.dc.html    # THE design: markup, inline styles, tokens, interaction states
└── support.js                     # Claude Design runtime (dc-runtime) — NOT design content, ignore it
```

`Conway Game of Life.dc.html` is the reference. Every visual decision — colors, shadows, radii, spacing, typography, control grouping, desktop vs. mobile layout — is read from that file, not invented. Its `<x-dc>` template holds the markup and inline styles; the `<script type="text/x-dc">` block at the bottom holds the style-computing helpers (`segStyle`, `boardGridStyle`, `cardStyle`, thumbnails) and the props defaults (`accentColor`, `defaultSpeed`, `defaultShowGrid`). `support.js` is generated tooling and carries no design information.

Rules for consuming it:

- **Recreate the visual output, do not port the prototype's code.** The prototype renders the board as a DOM grid of `<div>` cells; this project renders it on Canvas (main spec §7). The prototype is a mockup — its internal structure, its inline-`style` strings, and its simulation logic are all throwaway. What must match is what the user sees.
- **Design tokens are extracted into CSS custom properties / a tokens module during Stage 1**, not copied as inline styles into each component. The bundle's literal values (surface `#e6e9f2`, text `#3c4560`, muted `#8890a3` / `#7b8399`, grid line `#d3d8e0`, board well `#dde2ea`, neumorphic shadow pair `#c3c8d1` / `#ffffff`, accent `#10b981`) become named tokens; no component hardcodes a hex value.
- **Where the bundle and the specs conflict, the specs win on behavior and the bundle wins on appearance.** Known conflicts are recorded in "Design bundle deltas" below and are resolved there — they are not re-decided at implementation time.
- **Anything the bundle doesn't cover is designed by extension, not improvisation**: new surfaces (notably the import-conflict modal of §9, and the RLE import textarea of §9) are built from the bundle's existing modal/token vocabulary — the export modal in the bundle is the template for both.

Consumption points in the stage plan:

- **Stage 1** builds the presentational shells directly from `frontend/design/Conway Game of Life.dc.html` (structure, tokens, layout, desktop + mobile skeletons), rather than generic placeholder markup meant to be restyled later
- **Stage 9** applies any remaining visual detail from the bundle that isn't part of the base layout (hover/active/selected states, responsive breakpoint behavior at the bundle's 900px mobile threshold, drawer transitions) alongside its existing scope (catalog UI, grid toggle, responsive polish)

No other stage touches presentation. Stages 2–8 and 10–11 are behavior/logic only and are unaffected by the visual implementation — the component prop contracts in §7–10 are the seam between the two.

### Design bundle deltas

Points where the design bundle and the specs diverge, resolved up front so no stage has to decide mid-implementation. **Resolution** is binding; changing one requires the same authorization as changing a spec.

| # | Design bundle | Spec | Resolution |
|---|---|---|---|
| D-01 | Board is a DOM grid of `<div>` cells | Canvas, diff-based rendering (main §7) | **Canvas.** Reproduce the bundle's look on canvas: cell fill = accent, grid line `#d3d8e0` 1px, board well `#dde2ea` with 8px padding, 16px radius, inset neumorphic shadow on the wrapper element (canvas sits inside it) |
| D-02 | Speeds labeled Low / Medium / High at 900 / 450 / 150 ms | Slow / Medium / Fast at 500 / 150 / 50 ms (§8) | **Spec values and labels** (`SPEED_PRESETS` in `config/constants.ts`). The bundle's three-segment control is the visual form |
| D-03 | Board limits 5–150, applied via W/H inputs + Apply button | 10–300 (main §8, §9) | **Spec limits.** The bundle's W/H + Apply control layout is kept |
| D-04 | Pattern placed with the click as its **top-left** corner | Click is the pattern's **center** (main §7) | **Center**, per spec |
| D-05 | Categories: Oscillators, Spaceships, Guns, Methuselahs; includes Diehard, omits still lifes | Still lifes, Oscillators, Spaceships, Extra; fixed catalog list (main §11) | **Spec catalog and categories.** The bundle's category-header + thumbnail-card treatment applies to the spec's four categories |
| D-06 | Import reads a `.rle`/`.txt` **file** via a hidden file input; oversize input is silently clipped | Import is pasted RLE text; oversize input opens a resize / crop / cancel modal (main §8, §9) | **Spec behavior.** The Import button opens a modal built like the bundle's export modal, with a textarea for pasting; the conflict dialog is a second modal in the same style. File import is out of scope |
| D-07 | Has **Clear** and **Random fill** buttons | Originally out of scope | **Adopted from the design.** Main spec §2 now includes both; implemented per §8.1 (hook actions in Stage 6, controls in Stage 8) |
| D-08 | Pattern insertion also supported via drag-and-drop, dropping at the pattern's top-left | Click-to-select then click-to-place (§13) | **Both gestures adopted.** Drag-and-drop is implemented per §5.1, but the drop point is the pattern's **center**, same as a click (D-04) — the design's top-left origin is not kept |
| D-09 | Default language `en` | Default `es`, session-only, no persistence (§11) | **Spanish default.** The bundle's EN/ES segmented control is the visual form |
| D-10 | No extinction handling, no unsaved-changes warning | Required (main §2, §12) | **Spec behavior.** Extinction just returns the Play control to its paused visual state; no new UI surface |
| D-11 | `accentColor` is an editable prop with four options; default `#10b981` | Not specified | **`#10b981` fixed**, as a token in `config/constants.ts` (or the tokens module). No runtime theme switching |

### Stage 1 — Project Foundation

**Scope:** repository scaffold, tooling, shared types, constants, empty component shells. No `T-*` logic is implemented here — this stage only makes the app boot as an empty shell and the test runner run.

**Deliverables:**
- Astro + React + TS + Vite + Vitest setup, Node 24, strict TS config
- Folder structure as defined in §2
- `engine/types.ts`: `CellSet`, `Diff`, `Dimensions`, `SpeedPreset` types
- `config/constants.ts`: `CELL_SIZE_PX`, `DEFAULT_BOARD_ROWS`/`COLS`, `MIN_BOARD_SIZE`, `MAX_BOARD_SIZE`, `SPEED_PRESETS`, `RANDOM_FILL_DENSITY`
- i18next installed and provider mounted, with `en`/`es` resource-file structure scaffolded (empty/placeholder content — real coverage lands in Stage 10)
- Presentational shells for `Board.tsx`, `ControlPanel.tsx`, `PatternCatalog.tsx`, `BoardSizeControls.tsx`, `ImportExportControls.tsx`, built from the design handoff bundle at `frontend/design/Conway Game of Life.dc.html` (layout, tokens, component structure) — rendered, wired into the page, no behavior
- Design tokens extracted from that bundle into a single tokens module / CSS custom-property set, per "Design handoff integration" below
- `.env.example`

**Validation:** `vitest` is configured and executes; app boots on desktop and mobile viewport with an empty shell; no hardcoded literals outside `config/constants.ts`. No `T-*` tests exist yet, so none are required to pass.

**STOP — await explicit developer authorization before continuing to Stage 2.**

### Stage 2 — Failing Test Suite

**Scope:** author every deterministic test from the `T-*` tables in §14 at once. **All must fail (no implementation).** No production code is written in this stage.

**Deliverables (all red):**
- `tests/engine/simulation.test.ts` — `T-ENGINE-*`
- `tests/engine/rle.test.ts` — `T-RLE-*`
- `tests/data/patternCatalog.test.ts` — `T-CATALOG-*`
- `tests/rendering/canvasRenderer.test.ts` — `T-CANVAS-*`
- `tests/hooks/useGameOfLife.test.ts` — `T-HOOK-*`
- `tests/components/Board.test.tsx` — `T-BOARD-*`
- `tests/components/ControlPanel.test.tsx` — `T-CONTROL-*`
- `tests/components/PatternCatalog.test.tsx` — `T-CATUI-*`

**Validation:** `vitest` runs and every listed test fails for the right reason (missing implementation / unresolved import), none pass, and none fail for an unintended reason (syntax error, misconfigured runner). No implementation code is added.

**"None pass" is a real constraint, not a formality.** A test asserting only an absence — *does not toggle*, *shows no dialog* — is satisfied by a component that does nothing, so it passes in Stage 2 and proves nothing thereafter. Every such assertion is therefore paired with the positive behaviour it guards, in the same test. If a test passes in Stage 2, it is too weak, and the fix is to strengthen it rather than to accept the pass.

**Typecheck is expected to fail from Stage 2 until Stage 9**, exclusively inside `tests/`: the suites reference modules and component props that later stages introduce. `src/` must stay at zero errors throughout — that is the number to watch. `astro check` returning clean over `src/` and errors only over `tests/` is the healthy state; an error appearing under `src/` is a real regression.

**Component prop contracts are fixed here**, by the tests that consume them:

| Component | Props |
|---|---|
| `Board` | `dimensions`, `cells`, `gridVisible`, `selectedPattern`, `patternsById`, `toggleCell`, `insertPattern`, `onSelectionConsumed` |
| `ControlPanel` | `generation`, `population`, `playing`, `speed`, `gridVisible`, `play`, `pause`, `step`, `setSpeed`, `toggleGrid`, `clearBoard`, `randomFill`, and the optional `showTransport` (Stage 9) |
| `PatternCatalog` | `catalog`, `selectedPatternId`, `onSelect` |

`Board` receives the catalog as `patternsById` so it can resolve a drag payload's id without importing the catalog module — keeping it prop-driven like everything else. `onSelectionConsumed` fires after a click placement and deliberately **not** after a drop, since a drop must not cancel a selection made for a different placement.

**STOP — await explicit developer authorization before continuing to Stage 3.**

### Stage 3 — Simulation Engine

**Scope:** implement `engine/simulation.ts`. Turns `T-ENGINE-*` green.

**Validation:** `T-ENGINE-*` pass.

**STOP — await explicit developer authorization before continuing to Stage 4.**

### Stage 4 — RLE Module

**Scope:** implement `engine/rle.ts`. Turns `T-RLE-*` green.

**Validation:** `T-RLE-01`, `02`, `04`, `05` and `06` pass.

**`T-RLE-03` is the exception, and it is a stage-ordering fact rather than a defect.** "Round-trip preserves every catalog pattern" has nothing to round-trip until Stage 5 authors the pattern files, so it stays red here and turns green in Stage 5 — which is where the stage list already places the round-trip check ("including the round-trip check against Stage 4's parser"). It is written so the shortfall is visible: a guard asserts the catalog is non-empty, because a loop over zero patterns would otherwise report success.

The test reaches the pattern JSON through `import.meta.glob` rather than importing `data/patternCatalog`. Importing the loader — Stage 5 code — made the whole file fail to resolve during Stage 4, taking the five catalog-independent `T-RLE` tests down with it.

**STOP — await explicit developer authorization before continuing to Stage 5.**

### Stage 5 — Pattern Catalog Data + Loader

**Scope:** author all pattern JSON files (still lifes, oscillators, spaceships, extra) and `data/patternCatalog.ts`. Turns `T-CATALOG-*` green.

**Validation:** `T-CATALOG-*` pass, including the round-trip check against Stage 4's parser.

**STOP — await explicit developer authorization before continuing to Stage 6.**

### Stage 6 — Board State Hook

**Scope:** implement `hooks/useGameOfLife.ts`, consuming Stages 3–5. Turns `T-HOOK-*` green.

**Validation:** `T-HOOK-*` pass, exercised via `renderHook` with no canvas/DOM board involved.

**STOP — await explicit developer authorization before continuing to Stage 7.**

### Stage 7 — Canvas Renderer + Board Component

**Scope:** implement `rendering/canvasRenderer.ts` and wire `Board.tsx` to the Stage 6 hook and the renderer, including the canvas's drop-target handling for drag-and-drop insertion (§5.1). Manual drawing and pattern insertion become interactive. Turns `T-CANVAS-*` and `T-BOARD-*` green.

**Validation:** `T-CANVAS-*` and `T-BOARD-*` pass; manual check that drawing/dragging/pattern-insertion feel correct at the default 50x50 board.

**STOP — await explicit developer authorization before continuing to Stage 8.**

### Stage 8 — Control Panel & Import/Export UI

**Scope:** implement `ControlPanel.tsx` (play/pause/step/speed/grid toggle, Clear and Random fill per §8.1, `setInterval`-driven autoplay) and `ImportExportControls.tsx` (including the resize-conflict modal), both driven by the Stage 6 hook. Turns `T-CONTROL-*` green.

**Validation:** `T-CONTROL-*` pass; manual walkthrough of every Gherkin scenario under "Simulation controls", "Extinction handling", "Clear and random fill", and "Import and export" in §13.

**STOP — await explicit developer authorization before continuing to Stage 9.**

### Stage 9 — Pattern Catalog UI, Board Size Controls, Grid Toggle & Responsive Polish

**Scope:** `PatternCatalog.tsx` per §5.1 (category-grouped, click-to-select, draggable cards, mobile drawer), `BoardSizeControls.tsx` wired to `resize`, grid toggle wired to `drawGrid`, the responsive/scroll behavior from main spec §14, and any remaining visual detail from the design handoff bundle at `frontend/design/Conway Game of Life.dc.html` not already covered by Stage 1 (hover/active/selected states, the 900px mobile breakpoint and its bottom-drawer layout, transitions).

**Validation:** `T-CATUI-*` pass; manual walkthrough of the "Pattern catalog insertion" (both click and drag-and-drop scenarios), "Board resizing", and "Grid visibility" Gherkin scenarios in §13; manual responsive check on desktop and mobile viewports, confirming scroll behavior without losing control accessibility, and that the mobile catalog drawer uses click-to-select only.

**STOP — await explicit developer authorization before continuing to Stage 10.**

### Stage 10 — i18n Completion

**Scope:** full `en`/`es` coverage for every UI string introduced in Stages 1, 7, 8, and 9.

**Validation:** manual spot-check confirms no hardcoded literal text remains in any component; both locales checked visually.

**STOP — await explicit developer authorization before continuing to Stage 11.**

### Stage 11 — Persistence Warning & Final QA

**Scope:** `beforeunload` handler per §12; full cross-feature manual QA pass against every Gherkin scenario in §13 in one sitting.

**Validation:** the two "Unsaved changes warning" scenarios verified manually (browser-level `beforeunload` behavior isn't reliably unit-testable); full QA checklist against §13 signed off.

**STOP — this is the final stage. Confirm sign-off with the developer before considering the MVP complete.**
