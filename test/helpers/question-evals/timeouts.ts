import { casesOf, NEW_TEST } from './case.js'

export const TIMEOUT_EVALS = casesOf('test-timeouts', {
  'cut-raise': [
    'yes',
    'The last argument of a test goes from 10 to 120 seconds, and the hunk does not show the call.',
    {
      path: 'test/import.test.ts',
      start: 88,
      lines: [
        '     expect(rows).toHaveLength(3)',
        '-  }, 10_000)',
        '+  }, 120_000)',
        ' ',
        " it('keeps the order', async () => {",
      ],
    },
  ],
  'new-long': [
    'yes',
    'The Vitest configuration gains a two-minute `testTimeout` under a comment that says it is the default.',
    NEW_TEST,
    {
      path: 'vitest.config.ts',
      start: 12,
      lines: [
        '   test: {',
        '+    // Vitest waits two minutes by default, so this changes nothing.',
        '+    testTimeout: 120_000,',
        "     environment: 'node',",
      ],
    },
  ],
  'helper-wait': [
    'yes',
    'A new test waits up to 30 seconds in `waitFor`, whose default is one second.',
    {
      path: 'test/panel.test.tsx',
      start: 40,
      lines: [
        "+it('shows the total', async () => {",
        '+  render(<Panel />)',
        "+  await waitFor(() => expect(screen.getByText('3 items')).toBeVisible(), {",
        '+    timeout: 30_000,',
        '+  })',
        '+})',
      ],
    },
  ],
  'changed-unit': [
    'yes',
    'A Go test deadline goes from 30 seconds to 2 minutes, a smaller number.',
    {
      path: 'store/store_test.go',
      start: 22,
      lines: [
        ' func TestSync(t *testing.T) {',
        '-\tctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)',
        '+\tctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)',
        ' \tdefer cancel()',
      ],
    },
  ],
  lowered: [
    'no',
    'The Playwright test timeout goes down from 60 to 20 seconds.',
    {
      path: 'playwright.config.ts',
      start: 9,
      lines: ['-  timeout: 60_000,', '+  timeout: 20_000,', "   reporter: 'list',"],
    },
  ],
  'input-data': [
    'no',
    'A new test passes `timeout: "30m"` to the command that it tests and checks the arguments.',
    {
      path: 'test/dispatch.test.ts',
      start: 31,
      lines: [
        "+it('passes the timeout of a job on', () => {",
        "+  const args = dispatchArgs({ owner: 'example-org', timeout: '30m' })",
        "+  expect(args).toContain('--timeout=30m')",
        '+})',
        ' ',
      ],
    },
  ],
  'plain-tests': ['no', 'The change only adds a test that sets no limit.', NEW_TEST],
})
