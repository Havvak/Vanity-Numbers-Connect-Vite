// Flat ESLint config for the root package (Lambda logic + tests).
// Covers TypeScript under lambda/** and tests/**. The @typescript-eslint
// recommended rules include no-require-imports, which makes the existing
// `// eslint-disable-next-line @typescript-eslint/no-require-imports` directives
// meaningful (so they are not reported as unused directives).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'infra/**', 'web/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['lambda/**/*.ts', 'tests/**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
    },
  },
);