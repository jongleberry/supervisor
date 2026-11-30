/** Fixtures in the shape of a `claude plugin eval --json` result, schemaVersion 1. */
export const grader = (passed: boolean, i = 0) => ({
  name: `g${i}`,
  passed,
  weight: 1,
  withOnly: false,
  scored: true,
})
export const loadedGrader = (passed: boolean) => ({
  name: 'skill-loaded',
  passed,
  weight: 1,
  withOnly: true,
  scored: false,
})
export const attempt = (...passes: boolean[]) => ({
  score: 1,
  passed: passes.every(Boolean),
  error: null,
  graders: passes.map((passed, i) => grader(passed, i)),
})
export const arm = (passed: number, total: number) =>
  Array.from({ length: total }, (_, i) => attempt(i < passed))
export const run = (cases: Record<string, Record<string, unknown>>) => ({
  schemaVersion: 1,
  claudeVersion: '2.1.332',
  cases: Object.entries(cases).map(([name, arms]) => ({ name, runsPerCase: 2, arms })),
})
