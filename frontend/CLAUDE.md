# Frontend — Subproject Discipline

Rules specific to `frontend/`. The root [`CLAUDE.md`](../CLAUDE.md) applies here too. Read [`spec.md`](spec.md) before touching anything in this folder — it is the authority on architecture, contracts, Gherkin scenarios, test tables, and stages.

## What this subproject is

An Astro + React + TypeScript static app: a Conway's Game of Life simulator (rule 23/3 only). It produces a static build and has **no awareness of where it is hosted** — no API calls, no backend, no reference to its own public URL.

## The tests-first stage model

This is the rule most easily broken by accident.

- **Stage 2 authors every test** in [`spec.md`](spec.md) §14 at once, all failing, with no implementation
- **Stages 3–9 each turn their designated subset green** — and only their subset
- Writing the §14 tables' tests inside Stage 2 needs no extra authorization. **Adding a test beyond those tables, or editing an existing one, does**

A test asserting a boundary that a later stage is meant to cross (`does not attach a custom domain yet`) is stage-scoped by design, and replacing it when that stage arrives is expected. Weakening a test so implementation passes is not. If a §14 test seems wrong, stop and say so rather than adjusting it.

Never make a test pass by weakening the test.

## Gherkin scenarios are frozen

[`spec.md`](spec.md) §13 does not change after Stage 1 without explicit developer authorization.

## Design is not improvised

Every visual decision comes from the handoff bundle at [`design/`](design/) — specifically `Conway Game of Life.dc.html`. `support.js` is the Claude Design runtime and carries no design information; ignore it.

- **Recreate the visual output, do not port the prototype's code.** It renders the board as a DOM grid; this app renders it on canvas. The prototype's structure, inline styles and simulation logic are all throwaway
- **Where bundle and spec conflict, the spec wins on behaviour and the bundle wins on appearance.** The conflicts are already resolved in [`spec.md`](spec.md) "Design bundle deltas" (D-01 … D-11) — do not re-decide them mid-implementation
- **Anything the bundle does not cover is built from its existing vocabulary**, not invented. Its export modal is the template for every dialog

## Where values live

| Kind | Home |
|---|---|
| Adjustable parameters (sizes, intervals, densities, bounds) | `src/config/constants.ts` |
| Design tokens for styling | `src/styles/tokens.css`, as CSS custom properties |
| The three colours the canvas needs | `src/config/tokens.ts` |
| Pattern data | `src/data/patterns/**/*.json` — never TypeScript |
| User-facing text | `src/i18n/{lng}/translation.json` |

No component, hook, engine or renderer module may restate a hex value, a shadow, a radius, a dimension, or an interval. A canvas cannot read CSS custom properties, which is why `config/tokens.ts` mirrors three of them — **that file and `styles/tokens.css` change together**, and it is the only sanctioned duplication of a design value.

## No hardcoded strings

Every user-facing string goes through i18next. This includes `aria-label`s and any text inside a modal. The only place Spanish or English literals belong is the locale JSON files.

## Architectural seams

These exist so the stages stay independent. Breaking one collapses several stages into one.

- **`hooks/useGameOfLife.ts` owns all board state** and touches no DOM or canvas API. It is testable with `renderHook` and no canvas mocking at all
- **`engine/`** is pure functions — no React, no DOM, no side effects
- **`rendering/canvasRenderer.ts`** takes a 2D context as an argument and returns `void`. No internal state
- **`Board.tsx` is the only module that both calls the hook and calls the renderer.** That wiring is the app's one genuinely integration-level piece
- **Every other component is prop-driven** and never calls the hook itself

## Commands

```
npm run dev        # Astro dev server
npm run build      # static build
npm test           # vitest
npm run typecheck  # astro check
```

TypeScript is pinned to 6.x here, not 7.x as in `infra/`: `@astrojs/check` does not yet support TS 7. The two subprojects share no `node_modules` and have separate lifecycles, so the divergence is contained.

## Stage gating

Stages are defined in [`spec.md`](spec.md) §15. Each ends with a STOP and requires explicit authorization before the next begins.
