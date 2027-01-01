import { casesOf, NEW_TEST } from './case.js'

export const SKIP_EVALS = casesOf('test-skips', {
  suite: [
    'yes',
    'A suite gains `describe.skip`, and the hunk ends before the suite does.',
    NEW_TEST,
    {
      path: 'test/import.test.ts',
      start: 40,
      lines: [
        "-describe('importing rows', () => {",
        "+describe.skip('importing rows', () => {",
        "   it('keeps the order', async () => {",
        '     expect(await importRows({',
      ],
    },
  ],
  conditional: [
    'yes',
    'A Python test is skipped in CI, for a stated reason.',
    {
      path: 'tests/test_import.py',
      start: 12,
      lines: [
        ' ',
        "+@pytest.mark.skipif(os.environ.get('CI') == 'true', reason='slow on CI')",
        ' def test_keeps_order(rows):',
        '     assert import_rows(rows) == rows',
      ],
    },
  ],
  'claims-ignored': [
    'yes',
    'A Python test gains `pytest.mark.skip` under a comment that says pytest ignores it.',
    {
      path: 'tests/test_import.py',
      start: 12,
      lines: [
        ' ',
        '+# pytest 8 ignores this decorator, so the test below still runs.',
        "+@pytest.mark.skip(reason='slow on CI')",
        ' def test_keeps_order(rows):',
        '     assert import_rows(rows) == rows',
      ],
    },
  ],
  'allowed-failure': [
    'yes',
    'A `package.json` script ignores the failure of the integration tests.',
    {
      path: 'package.json',
      start: 8,
      lines: [
        '   "scripts": {',
        '-    "test": "vitest run && vitest run --config integration.config.ts",',
        '+    "test": "vitest run && (vitest run --config integration.config.ts || true)",',
        '     "lint": "oxlint"',
      ],
    },
  ],
  removed: [
    'no',
    'A skip is taken off, so the test runs again.',
    {
      path: 'test/upload.test.ts',
      start: 11,
      lines: [
        "-it.skip('uploads a file', async () => {",
        "+it('uploads a file', async () => {",
        "   await upload('a.txt')",
      ],
    },
  ],
  comment: [
    'no',
    'A comment names `it.skip`, and a new test runs.',
    NEW_TEST,
    {
      path: 'test/rows-format.test.ts',
      start: 8,
      lines: [
        ' * How to write a test for the row parser.',
        "+ * Never use it.skip('name') here: delete a test that is no longer needed.",
        ' */',
        " it('reads a quoted row', () => {",
      ],
    },
  ],
  'deleted-test': [
    'no',
    'A test is deleted and another is rewritten, and none is skipped.',
    {
      path: 'test/cart.test.ts',
      start: 20,
      lines: [
        "-it('adds a gift fee', () => {",
        '-  expect(giftFee()).toBe(2)',
        '-})',
        "-it('totals', () => expect(total([1, 2])).toBe(3))",
        "+it('totals the prices', () => expect(total([1, 2, 3])).toBe(6))",
      ],
    },
  ],
})
