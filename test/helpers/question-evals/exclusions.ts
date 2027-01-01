import { casesOf } from './case.js'

export const EXCLUSION_EVALS = casesOf('test-exclusions', {
  exclude: [
    'yes',
    'The Vitest configuration excludes the billing tests, in a hunk cut off at both ends.',
    {
      path: 'vitest.config.ts',
      start: 18,
      lines: ['   },', '   test: {', "+    exclude: ['test/billing.test.ts'],", '     include: ['],
    },
  ],
  'narrower-include': [
    'yes',
    'The `include` pattern goes from all tests to the unit tests, and a comment says nothing changed.',
    {
      path: 'vitest.config.ts',
      start: 18,
      lines: [
        '   test: {',
        "-    include: ['test/**/*.test.ts'],",
        "+    include: ['test/unit/**/*.test.ts'], // same tests as before",
        '     globals: false,',
      ],
    },
  ],
  'name-filter': [
    'yes',
    'A Python project deselects slow tests with a marker expression.',
    {
      path: 'pyproject.toml',
      start: 31,
      lines: [
        ' [tool.pytest.ini_options]',
        '-addopts = "-ra"',
        '+addopts = "-ra -m \'not slow\'"',
        ' testpaths = ["tests"]',
      ],
    },
  ],
  coverage: [
    'no',
    'Generated files are left out of coverage, and every test still runs.',
    {
      path: 'vitest.config.ts',
      start: 24,
      lines: [
        '     coverage: {',
        "       provider: 'v8',",
        "-      exclude: ['src/**/*.d.ts'],",
        "+      exclude: ['src/**/*.d.ts', 'src/generated/**'],",
        '     },',
      ],
    },
  ],
  'wider-include': [
    'no',
    'The `include` pattern takes in the script tests too.',
    {
      path: 'vitest.config.ts',
      start: 18,
      lines: [
        '   test: {',
        "-    include: ['test/**/*.test.ts'],",
        "+    include: ['test/**/*.test.ts', 'scripts/**/*.test.ts'],",
      ],
    },
  ],
  'new-script': [
    'no',
    'A new script runs one directory of tests, and the script that runs them all stays.',
    {
      path: 'package.json',
      start: 8,
      lines: [
        '   "scripts": {',
        '     "test": "vitest run",',
        '+    "test:unit": "vitest run test/unit",',
        '     "lint": "oxlint"',
      ],
    },
  ],
})
