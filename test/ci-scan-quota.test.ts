import { afterEach, describe, expect, it } from 'vitest'
import { cleanupScans, runs, scanned } from './helpers/flake.js'

afterEach(cleanupScans)

const jobCalls = (calls: string[][]) => calls.filter((args) => args.join(' ').includes('/jobs'))

describe('supervisor ci scan quota and listing', () => {
  it('limits job reads by the quota left above the floor', async () => {
    const history = runs(4, 10, 'failure')
    // 1005 left, 1000 floor, 3 calls on the default branch and two listings: 2 calls to spend.
    const { scan } = await scanned({ main: history, remaining: 1005 })
    expect(scan).toMatchObject({ jobReads: 2, deferred: true })
  })

  it('reads no jobs when the listing calls used up the quota above the floor', async () => {
    const { gh, scan } = await scanned({ main: runs(2, 10, 'failure'), remaining: 1003 })
    expect(scan).toMatchObject({ jobReads: 0, deferred: true, rowsAdded: 0 })
    expect(jobCalls(gh.calls)).toEqual([])
  })

  it('counts every page of a jobs read against the quota', async () => {
    const history = runs(2, 10, 'failure')
    history[1]!.jobs = Object.fromEntries(
      Array.from({ length: 150 }, (_, i) => [`job-${i}`, 'success']),
    )
    const { scan } = await scanned({ main: history, remaining: 1005 })
    expect(scan).toMatchObject({ jobReads: 1, deferred: true })
  })

  it('keeps manual and scheduled runs of the default branch, and a ref-qualified workflow path', async () => {
    const history = runs(3, 10)
    history[0] = {
      ...history[0]!,
      event: 'workflow_dispatch',
      path: '.github/workflows/ci.yml@main',
    }
    history[1] = { ...history[1]!, event: 'schedule' }
    history[2] = { ...history[2]!, event: 'pull_request_target' }
    const { ledger, scan } = await scanned({ main: history })
    expect(scan.runsListed).toBe(2)
    expect(ledger.scans['o/r']!.workflows).toEqual({ 'ci.yml': 'CI' })
  })
})
