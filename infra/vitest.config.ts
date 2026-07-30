import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Tests must never depend on a real .env — environment values are injected
    // per test (see infra/spec.md §8). No setup file loads dotenv on purpose.
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    clearMocks: true,
  },
});
