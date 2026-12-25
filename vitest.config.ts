import { stripTypeScriptTypes } from 'node:module';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Blank out types in place instead of reprinting the code, so that coverage positions equal
  // source positions. tools/crap needs that to match every function exactly.
  oxc: false,
  plugins: [
    {
      name: 'strip-types-in-place',
      enforce: 'pre',
      transform: (code, id) =>
        /\.ts(\?|$)/.test(id) ? { code: stripTypeScriptTypes(code), map: null } : undefined,
    },
  ],
  test: {
    include: ['test/**/*.test.ts'],
    allowOnly: false,
    expect: { requireAssertions: true },
    coverage: {
      provider: 'istanbul',
      include: ['src/**/*.ts'],
      reportsDirectory: 'coverage/unit',
    },
  },
});
