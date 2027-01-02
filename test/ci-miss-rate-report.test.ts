import { expect, it, vi } from 'vitest'
import { missRateReport, scanRepository, type RunProcess } from '../src/ci/index.js'

it.each([
  ['a start after the end', '2026-12-31', '2026-12-28'],
  ['a start that is no calendar day', '2026-02-30', '2026-12-28'],
  ['an end that is no calendar day', '2026-12-28', 'today'],
])('refuses %s before it reads any verdict', async (_name, start, end) => {
  const now = new Date('2026-12-31T00:00:00Z')
  const rateLimited: RunProcess = async () => ({ code: 0, stdout: '0', stderr: '' })
  const scanned = await scanRepository({
    dir: undefined,
    repository: 'octo/repo',
    run: rateLimited,
    now,
    retentionDays: 14,
    floor: 1,
  })
  const run = vi.fn<RunProcess>()
  await expect(
    missRateReport(run, { ...scanned, start, end, now, retentionDays: 14 }),
  ).rejects.toThrow('is not a period of UTC days')
  expect(run).not.toHaveBeenCalled()
})
