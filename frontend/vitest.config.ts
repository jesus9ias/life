import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    // Component and hook tests need a DOM. Engine and RLE tests do not, but a
    // single environment keeps the runner configuration to one branch.
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    clearMocks: true,
    // Stage 1 ships no tests: every `T-*` test is authored at once in Stage 2
    // (frontend/spec.md §15). The runner must still be green here.
    passWithNoTests: true,
  },
});
