// Lint (npm run lint) : les erreurs que TypeScript laisse passer.
// On garde peu de règles, toutes bloquantes : chacune attrape un vrai bug, pas une question de style.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'playwright-report', 'test-results', '.claude-tmp'] },

  js.configs.recommended,
  // Les espaces insécables des commentaires et la marque BOM des regex sont voulus.
  { rules: { 'no-irregular-whitespace': ['error', { skipComments: true, skipRegExps: true }] } },
  ...tseslint.configs.recommended,

  // Règles qui ont besoin des types : promesses oubliées ou mal passées.
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Une promesse ni attendue ni gérée : son erreur disparaît (ou fait tomber le serveur).
      '@typescript-eslint/no-floating-promises': 'error',
      // Une fonction async passée là où on attend une fonction normale (handler, condition…).
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/await-thenable': 'error',
      // Variables inutilisées : `_` en préfixe pour les garder volontairement.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true },
      ],
    },
  },

  // App React : règles des hooks (dépendances oubliées = valeurs périmées).
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },

  // Serveur, scripts, tests et configuration : Node.
  {
    files: ['server/**/*', 'e2e/**/*', '*.config.*', 'vitest.shared.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['public/**/*.js'],
    languageOptions: { globals: { ...globals.serviceworker, ...globals.browser } },
  },
  {
    files: ['**/*.{js,mjs}'],
    ...tseslint.configs.disableTypeChecked,
  },
);
