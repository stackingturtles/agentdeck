import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tools/crap/*.test.ts'],
    allowOnly: false,
    expect: { requireAssertions: true },
    testTimeout: 60_000,
  },
});
