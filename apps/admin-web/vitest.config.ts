import { defineConfig } from 'vitest/config';

// Unit tests only. Playwright owns everything under tests/ (browser e2e), so
// the two runners must not collect each other's files.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['tests/**', 'node_modules/**'],
    environment: 'node',
  },
});
