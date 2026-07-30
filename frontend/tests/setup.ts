/**
 * Vitest setup, applied to every test file.
 *
 * Stage 1 registers only the DOM matchers. The `T-*` suites arrive in Stage 2
 * (frontend/spec.md §15).
 */
import '@testing-library/jest-dom/vitest';
