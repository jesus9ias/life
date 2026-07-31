# Game of Life — Main Spec

## 0. Status

**Published 2026-07-31.** Infrastructure deployed, frontend built and published by the workflow. Every stage of both subprojects is complete.

Known gaps, carried forward rather than closed:

- The 300×300 board — the documented maximum — was later exercised in a real browser on desktop and mobile: no notable performance impact, no crashes or hangs
- Live breakpoint crossing, the `beforeunload` dialog, and native drag-and-drop were verified by construction and by unit test, but never in a real browser session — the tooling available at build time could not dispatch the necessary events

Resolved since publication:

- Mobile touch drag was captured entirely as a paint stroke (`touch-action: none` on the board canvas), leaving no gesture to scroll a board wider than the viewport. Confirmed on a real device. Fixed by relaxing the canvas to `touch-action: pan-x pan-y` in `Board.module.css` and, in `Board.tsx`, deferring a touch's action until `pointerup` instead of firing it on `pointerdown`: `pendingTapRef` records the candidate cell and start position, `pointermove` cancels it once the finger has travelled past `TOUCH_TAP_MAX_MOVEMENT_PX` (a scroll, not a tap), and `pointerup` applies it only if it survived. A touch tap still toggles a cell or places the selected pattern; a touch drag now scrolls the viewport natively without also toggling the cell under the starting touch. Mouse/pen behaviour is untouched — they still act immediately on `pointerdown`

## 1. Vision

A web simulator for Conway's cellular automaton (rule 23/3, the classic variant — the only one to be implemented). The user can observe, draw, load, and export patterns on a finite board, controlling the simulation step by step or in automatic mode at different speeds.

This is not a game with players: it's an exploration/visualization tool for a "no-player game" (zero-player game).

## 2. Scope

### Included
- Conway 23/3 simulation engine on a finite board (dead edges)
- Interactive drawable board (click/drag)
- Catalog of predefined patterns, organized by category, insertable either by click-to-select then click-to-place, or by dragging the pattern card onto the board
- Import/export in RLE format (LifeWiki standard)
- Controls: play/pause, step-by-step advance, speed (slow/medium/fast)
- Clear board (empties the board and resets the generation counter)
- Random fill (seeds the board with a random live-cell distribution at a fixed density, resetting the generation counter)
- Extinction detection (population 0) that automatically stops autoplay
- Board resizing with conflict handling when importing patterns larger than the current board
- Show/hide board grid
- Responsive: desktop and mobile, with X/Y scroll when the board doesn't fit the viewport
- i18n ES/EN (i18next)

### Explicitly out of scope
- Other cellular automaton variants (HighLife, Day & Night, etc.) — only 23/3
- Toroidal topology (wrap-around) — the board is finite with dead edges
- Cross-session persistence (localStorage, backend, user accounts) — state is ephemeral
- Multiplayer or any form of interaction between users
- End-user editing of the pattern catalog through the UI (the catalog is fixed for end users; see section 10 for the extensibility model at the code level)

### Future improvements (not in this version, noted so they aren't lost)
- Support for boards larger than 300x300 in a "view only" mode (no drawing interaction)
- Cycle/stabilization detection (beyond extinction)
- Additional "methuselahs/generators" pattern category beyond R-pentomino and Gosper Glider Gun

## 3. General architecture

Independent project (not part of the Arcade monorepo). It consists of two subprojects with separate responsibilities and lifecycles.

**Each spec lives inside the project it describes** — there is no central `docs/` directory. A subproject folder is self-contained: its spec, its discipline file, and its code travel together.

```
life/
├── spec.md           # this document — project-wide scope, rules, contracts
├── CLAUDE.md         # root, general repo discipline
├── .github/
│   └── workflows/    # publishing workflow — belongs to neither subproject
├── infra/            # AWS CDK v2 — S3, CloudFront, subdomain
│   ├── spec.md
│   └── CLAUDE.md
└── frontend/         # Astro + React + TypeScript — the app itself
    ├── spec.md
    ├── CLAUDE.md
    └── design/       # Claude Design handoff bundle — visual source of truth
```

Cross-references between documents use these paths (`spec.md`, `frontend/spec.md`, `infra/spec.md`).

Each subproject has its own `CLAUDE.md`, its own spec, and is developed in stages (stage-gated) requiring explicit authorization before moving to the next stage, following the discipline already established in previous projects.

### Contract between Infra and Frontend

There are **three** parties, not two: the two subprojects, and a GitHub Actions workflow that publishes.

- **Infra provisions empty infrastructure**: S3 bucket, CloudFront distribution, imported certificate, DNS record for the subdomain, and the cache policy. It never uploads content, never invalidates the cache, never builds anything, and creates no IAM identity. `cdk deploy` runs when the infrastructure's shape changes, not when the site changes
- **Frontend produces a static build.** It has no backend, no API, no server-side state, and no awareness of where it will be hosted
- **A GitHub Actions workflow publishes**: it builds the frontend, uploads the result to the bucket, and invalidates the distribution. This is the only party that touches both sides, and it is where the two are joined
- The subdomain is **never hardcoded** anywhere in the code: it is injected via environment variables (`.env`) into the CDK stack configuration. The frontend does not need it at all — it makes no API calls and never references its own public URL — so no build-time environment variable crosses into the frontend
- **Neither subproject references the other's paths, files, or build conventions.** Infra does not know that the frontend exists; the frontend does not know it is deployed to S3. The stack exposes bucket name, distribution id, and site URL as outputs; those first two are copied into repository secrets after a deploy, and the workflow reads the secrets
- There is no runtime communication between the two subprojects. An infrastructure deploy with an empty bucket is a correct, expected state

### Publishing

The workflow lives at `.github/workflows/` in the repository root, because it belongs to neither subproject — it is the only component that knows both sides. It is built as a **separate final stage**, after both subprojects are complete, and is stage-gated like everything else.

It authenticates to AWS with **IAM access keys held as repository secrets**, from a user created by hand outside CDK — the same pattern as the other projects in this AWS account. The keys are scoped to uploading to this project's bucket and invalidating this project's distribution, and nothing further (`infra/spec.md` §5.1). OIDC federation is a candidate for a later iteration.

It runs on push to `main` under `frontend/**`, and on manual dispatch — where it defaults to a **dry run**, so the destructive path is never the accidental one. Tests and typecheck are a gate before the build, not a report after it.

**It uploads in two passes**, because the distribution delegates cache lifetime to each object's `Cache-Control` header (`infra/spec.md` §6). Content-hashed assets under Astro's `_astro/` directory are uploaded first, additively, with a one-year `immutable` lifetime; everything else follows with `no-cache` and `--delete`. Knowing which files are which requires knowing the build's output layout, which is exactly why this obligation lives in the workflow and not in the CDK stack.

The first pass deliberately omits `--delete`: removing the previous build's assets in the same run would 404 anyone still holding the old HTML. The consequence is that old hashed assets accumulate; an S3 lifecycle rule on that prefix is the fix if it ever matters.

## 4. Tech stack

- **Astro** + **TypeScript** + **React** (islands for interactive components: board, control panel, pattern catalog)
- **Node.js 24**
- **Vitest** for unit testing
- **i18next** for internationalization (ES/EN) — this is the one area where translation content itself is captured in locale files and is not subject to the "everything in English" rule below
- **AWS CDK v2** (TypeScript) for infrastructure
- Always use the most recent mutually compatible versions of each technology (to be validated at scaffolding time, not fixed in advance in this spec)

## 5. Documentation and code language convention

All documentation, code, comments, identifiers, commit messages, and specs are written in **English**, with the sole exception of the actual translated UI strings captured in i18next locale files (which necessarily include Spanish and English content, since that's their purpose). This applies across both subprojects and the root repo docs.

## 6. Game rules (engine)

- Standard Conway 23/3 rule: a live cell survives with 2 or 3 live neighbors; a dead cell is born with exactly 3 live neighbors; any other case, the cell dies or stays dead
- Moore neighborhood (8 neighbors: horizontal, vertical, diagonal)
- **Finite board**, dead edges: cells outside the board are always considered dead (no wrap-around)
- **Optimized (sparse) simulation algorithm**: each generation only evaluates live cells and their immediate neighbors — the full board is not scanned. This is a design requirement, not a minor implementation detail, because it's what makes large boards (up to 300x300) viable without degrading simulation performance

## 7. Board and rendering

- **Rendering engine: Canvas API** (no DOM grid, no SVG) — needed for performance with large boards and smooth direct drawing
- **Fixed cell size**: 20px (configurable constant, see section 9) — does not vary with board size
- The physical canvas measures `columns × CELL_SIZE` wide and `rows × CELL_SIZE` tall; when it exceeds the viewport, the container scrolls (X and/or Y as needed), without affecting interaction precision
- **Differential (diff-based) rendering**: each generation, only the cells whose state changed (born or died) relative to the previous generation are redrawn on canvas — the whole board is not cleared and redrawn every frame. This is an explicit non-functional requirement, symmetric to the engine's sparse algorithm
- Interactive drawing: click/drag on the board directly toggles cell state, always active (there is no separate "draw mode" vs. "normal mode")
- Inserting patterns from the catalog: the point where the user clicks — or where the user drops a dragged pattern card — corresponds to the **center** of the pattern being inserted. Both insertion gestures resolve to the same operation and the same centering rule
- Grid visibility is a display option only, it does not affect board logic

## 8. Board dimensions

- Default on first load: 50x50
- Minimum: 10x10
- Maximum: 300x300
- The user can change dimensions via open inputs, validated against the min/max
- When importing a pattern/board (RLE) larger than the current dimensions, a message must be shown with three options:
  1. Resize the board to fit the full import
  2. Import only the portion that fits within the current dimensions
  3. Cancel the import

## 9. Global constants

| Constant | Suggested value | Notes |
|---|---|---|
| `CELL_SIZE_PX` | 20 | Fixed cell size on the canvas |
| `DEFAULT_BOARD_ROWS` / `DEFAULT_BOARD_COLS` | 50 / 50 | Board size on first load |
| `MIN_BOARD_SIZE` | 10 | Minimum for rows and columns |
| `MAX_BOARD_SIZE` | 300 | Maximum for rows and columns |
| `SPEED_PRESETS` | slow/medium/fast (ms per generation, to be defined in the frontend spec) | Discrete steps, not a continuous slider |
| `RANDOM_FILL_DENSITY` | 0.18 | Probability that any given cell is seeded alive by the Random fill action |

These constants live in a single configuration module in the frontend, so they can be adjusted without touching business logic.

## 10. Data format: RLE and pattern catalog extensibility

- **RLE (Run Length Encoded)**, the LifeWiki standard format, is used both for individual catalog patterns and for full board import/export
- The RLE parser/serializer is a piece of the engine itself (no dependency on unaudited third-party libraries), with its own unit tests (valid cases, invalid cases, headers with unsupported rules, etc.)
- **Pattern catalog storage**: although end users cannot edit the catalog through the UI, the catalog itself must remain easy to extend at the code level. Patterns are **not hardcoded in TypeScript/React code** — they live as **JSON configuration files**, one entry per pattern (name, category, RLE data, optional metadata such as description or origin). Adding or changing a pattern should only require editing/adding a JSON file, never touching component or engine code. The exact JSON schema and directory layout are defined in the frontend spec.

## 11. Pattern catalog (content defined, subject to the author's review)

**Still lifes**: Block, Beehive, Loaf, Boat, Tub, Table on table
**Oscillators**: Blinker, Toad, Beacon, Pulsar, Pentadecathlon, Clock, Figure eight, Test tube baby, Pinwheel, Kok's galaxy
**Spaceships**: Glider, Lightweight spaceship (LWSS), Middleweight spaceship (MWSS), Heavyweight spaceship (HWSS)
**Extra**: R-pentomino, Gosper Glider Gun

The catalog is fixed for end users in this version (not editable through the UI). Each pattern is stored in RLE inside its JSON config entry, organized by category as defined in the frontend spec (see section 10).

## 12. Persistence

- Board state is **ephemeral**: no localStorage, no backend
- Refreshing or closing the tab loses the current state unless the user has exported it
- A `beforeunload` warning must be shown when attempting to close/reload the tab if there are unexported changes

## 13. Internationalization

- i18next, Spanish and English, same pattern as the Arcade monorepo
- All UI text (labels, import confirmation messages, pattern names if applicable) goes through the translation system — no hardcoded strings

## 14. Responsive design

- Desktop and mobile
- When the board doesn't fit the screen, scroll on X and/or Y within its own container, keeping the controls (data/options panel, pattern catalog) always accessible outside the board's scroll area

## 15. Development methodology

Follows the discipline already established in previous projects:
- Spec-first: nothing is implemented without an approved spec
- TDD: tests before code for the simulation engine and RLE parser
- Gherkin: behavior scenarios for UI features before implementation
- Stage-gated: each stage requires explicit authorization before moving to the next
- `CLAUDE.md` per subproject, with discipline rules and project-specific context
- No magic values: every adjustable parameter lives in documented constants (section 9) or JSON config (section 10)
- Documentation kept in sync after every change

## 16. Companion documents

Both subproject specs are written and approved. This document is the authority on project-wide scope, rules, and the contract between subprojects; each subproject spec is the authority on its own internals.

1. **[`infra/spec.md`](infra/spec.md)** — CDK stack (S3, CloudFront, imported certificate, DNS), environment configuration via `.env`, testing strategy, implementation stages
2. **[`frontend/spec.md`](frontend/spec.md)** — component architecture, simulation engine, RLE parser, pattern catalog JSON schema, control panel, design handoff integration, Gherkin scenarios, unit test tables, implementation stages with TDD
