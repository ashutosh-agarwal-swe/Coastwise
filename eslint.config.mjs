// ESLint flat config. The game files are classic browser scripts that share globals through window.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'test-output/**', 'dist/**'] },
  js.configs.recommended,
  {
    files: ['sim.js', 'render.js', 'ui.js'],
    languageOptions: {
      ecmaVersion: 2022, sourceType: 'script',
      globals: { ...globals.browser, ...globals.node, Sim: 'readonly', WakelineRenderer: 'readonly' },
    },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-constant-condition': ['error', { checkLoops: false }],
      'no-cond-assign': 'off', 'no-case-declarations': 'off', 'no-inner-declarations': 'off',
      'no-fallthrough': 'warn', 'no-useless-escape': 'warn', 'no-sparse-arrays': 'warn',
    },
  },
  { files: ['test/**/*.js', 'test/**/*.cjs'], languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } } },
  { files: ['**/*.mjs'], languageOptions: { sourceType: 'module', globals: { ...globals.node, ...globals.browser } } },
];
