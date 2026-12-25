import eslint from '@eslint/js';
import type { Linter } from 'eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/** Packages and Node modules that only one module folder may import (specification section 3). */
const boundaries = [
  { owner: 'src/deck', group: ['@elgato-stream-deck/*', '@julusian/jpeg-turbo', 'node-hid'] },
  { owner: 'src/render', group: ['@napi-rs/canvas'] },
  { owner: 'src/rex', group: ['child_process', 'node:child_process'] },
];

const restrict = (rules: typeof boundaries): Linter.RulesRecord => ({
  'no-restricted-imports': [
    'error',
    {
      patterns: rules.map(({ owner, group }) => ({
        group,
        message: `Only ${owner}/ may import this (specification section 3).`,
      })),
    },
  ],
});

export default defineConfig(
  globalIgnores(['dist/', 'coverage/', 'reports/']),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      eqeqeq: 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      ...restrict(boundaries),
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MethodDefinition > PrivateIdentifier.key',
          message:
            'The coverage provider cannot count #private methods, so CRAP cannot score them. Use the "private" keyword.',
        },
      ],
    },
  },
  ...boundaries.map(({ owner }) => ({
    files: [`${owner}/**/*.ts`],
    rules: restrict(boundaries.filter((rule) => rule.owner !== owner)),
  })),
);
