import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { caughtErrors: 'none', argsIgnorePattern: '^_' }],
      'no-useless-escape': ['error', { allowRegexCharacters: ['['] }],
      'no-restricted-syntax': ['error', {
        selector: 'ExpressionStatement > CallExpression[callee.property.name="then"][arguments.length<2]',
        message: 'Await, return or handle the rejected promise.',
      }],
    },
  },
  {
    files: ['*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, module: 'readonly' },
    },
  },
  {
    files: ['firefox-*.js', 'library-*.js', 'library.js'],
    languageOptions: { globals: { ...globals.webextensions, importScripts: 'readonly', exportFunction: 'readonly' } },
  },
  {
    files: ['tools/marketplace-assets.mjs'],
    languageOptions: { globals: { ...globals.nodeBuiltin, document: 'readonly' } },
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: { globals: globals.nodeBuiltin },
    rules: { 'consistent-return': 'error' },
  },
  {
    files: ['tests/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
  {
    // These tests also run callbacks in the page.
    files: ['tests/browser-*.js', 'tests/helpers/*.js'],
    languageOptions: {
      globals: {
        ...globals.browser,
        documentPictureInPicture: 'readonly',
        PlexLyricsPipVideoHistory: 'readonly',
        PlexLyricsPipPlexAdapter: 'readonly',
      },
    },
  },
];
