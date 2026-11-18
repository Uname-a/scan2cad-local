// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Lint (AUDIT R15): ESLint's recommended rules for catching mistakes, no style rules — the code's layout is its own.
// ESLint and its pieces are the service's devDependencies, so they load from server/node_modules:
//   npm --prefix server run lint
// A rule the code did not yet meet when this was added is a warning, not an error (listed below), so the step
// passes today and the count goes down file by file; new errors fail CI.
import { createRequire } from 'node:module'

const require = createRequire(new URL('./server/package.json', import.meta.url))
const js = require('@eslint/js')
const globals = require('globals')

/** Rules the existing code breaks in places: warned, not failed, until those places are fixed. */
const RELAXED = {
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_' }],
  // Off: the code strips control characters from names, logs and model text on purpose (/[\x00-\x1f]/ and the like).
  'no-control-regex': 'off',
  // New in @eslint/js 10's recommended set (Dependabot, 18 Nov): 13 places in the code before it, warned until fixed.
  'no-useless-assignment': 'warn',
  'preserve-caught-error': 'warn',
}

export default [
  {
    ignores: [
      'engine/**',
      '**/node_modules/**',
      'dist-desktop/**',
      'vendor/**',
      'design-screens/**',
      'testdata/**',
      'server/public/vendor/**',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  // The service, its tests, bench and scripts: Node, ES modules.
  {
    files: ['*.mjs', 'server/**/*.js', 'server/**/*.mjs', 'scripts/**/*.mjs', 'desktop/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
    rules: RELAXED,
  },
  // The desktop shell: Node in Electron's main process, CommonJS.
  {
    files: ['**/*.cjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node } },
    rules: RELAXED,
  },
  // The pages: browser modules.
  {
    files: ['server/public/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser } },
    rules: RELAXED,
  },
]
