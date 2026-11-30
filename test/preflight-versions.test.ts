import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LatestVersion } from '../src/cli/preflight-versions.js'
import { triageSummary } from '../src/cli/triage-summary.js'
import { fetchLatestVersion, readBundledShepherdVersion } from '../src/cli/preflight-versions.js'
import { INSTALL_HINT, MIN_CLI_VERSION } from '../src/cli/version.js'
import { cleanupLoops, done, makeLoop } from './helpers/loop.js'
import { fake, GOOD } from './helpers/preflight.js'

const reply = (body: unknown, status = 200): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch

describe('preflight supervisor-release', () => {
  afterEach(cleanupLoops)

  async function release(latestVersion: () => Promise<string>, installed = MIN_CLI_VERSION) {
    const loop = await makeLoop()
    const result = await loop.cli(
      ['preflight', '--json'],
      fake({ ...GOOD, supervisor: done(`${installed}\n`) }).run,
      undefined,
      { latestVersion },
    )
    const data = JSON.parse(result.stdout)
    return { code: result.code, check: data.checks[1] }
  }

  it('is quiet when the installed version is the latest or newer', async () => {
    for (const latest of [MIN_CLI_VERSION, '0.0.1']) {
      const { code, check } = await release(async () => latest)
      expect(code).toBe(0)
      expect(check).toEqual({
        name: 'supervisor-release',
        ok: true,
        detail: `up to date: ${MIN_CLI_VERSION}`,
      })
    }
  })

  it('warns, without failing, naming both versions and the upgrade hint', async () => {
    const { code, check } = await release(async () => '9.9.9')
    expect(code).toBe(0)
    expect(check.ok).toBe(true)
    expect(check.detail).toBe(
      `warning: ${MIN_CLI_VERSION} is older than the latest release 9.9.9; run: ${INSTALL_HINT}`,
    )
    expect(INSTALL_HINT).toContain('outside the sandbox')
  })

  it('skips with a note when the registry cannot be read or answers nonsense', async () => {
    const failed = await release(async () => {
      throw new Error('network down\nmore')
    })
    expect(failed.code).toBe(0)
    expect(failed.check.detail).toBe('skipped: could not read the latest release: network down')
    const junk = await release(async () => 'latest')
    expect(junk.check.detail).toBe('skipped: cannot parse the latest release "latest"')
  })

  it('skips when the installed version is unknown, and reads the registry once', async () => {
    const loop = await makeLoop()
    let reads = 0
    const result = await loop.cli(
      ['preflight', '--json'],
      fake({ ...GOOD, supervisor: new Error('spawn supervisor ENOENT') }).run,
      undefined,
      { latestVersion: async () => (reads++, '9.9.9') },
    )
    expect(JSON.parse(result.stdout).checks[1].detail).toBe(
      'skipped: the installed version is unknown',
    )
    expect(reads).toBe(0)
    await loop.cli(['preflight'], fake(GOOD).run, undefined, {
      latestVersion: async () => (reads++, '9.9.9'),
    })
    expect(reads).toBe(1)
  })

  it('reads the registry through the injected fetch and timeout signal', async () => {
    const loop = await makeLoop()
    const urls: string[] = []
    const timeouts: number[] = []
    const result = await loop.cli(['preflight', '--json'], fake(GOOD).run, undefined, {
      latestVersion: undefined as unknown as LatestVersion,
      timeoutSignal: (ms) => (timeouts.push(ms), new AbortController().signal),
      fetch: (async (url: string) => {
        urls.push(url)
        return new Response(JSON.stringify({ version: '9.9.9' }))
      }) as unknown as typeof fetch,
    })
    expect(urls).toEqual(['https://registry.npmjs.org/@jongleberry%2fsupervisor/latest'])
    expect(timeouts).toEqual([5000])
    expect(JSON.parse(result.stdout).checks[1].detail).toContain('latest release 9.9.9')
  })

  it('falls back to the global fetch and the bundled pr-shepherd version', async () => {
    const stub = vi.fn(async () => new Response(JSON.stringify({ version: '9.9.9' })))
    vi.stubGlobal('fetch', stub)
    try {
      const loop = await makeLoop()
      const result = await loop.cli(['preflight', '--json'], fake(GOOD).run, undefined, {
        latestVersion: undefined as unknown as LatestVersion,
        bundledShepherdVersion: undefined as unknown as () => string,
      })
      const checks = JSON.parse(result.stdout).checks
      expect(stub).toHaveBeenCalledTimes(1)
      expect(checks[1].detail).toContain('latest release 9.9.9')
      expect(checks[5].detail).toContain(`differs from the bundled ${readBundledShepherdVersion()}`)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('fetchLatestVersion', () => {
  it('returns the version and passes a timeout signal', async () => {
    const seen: number[] = []
    const signal = new AbortController().signal
    const version = await fetchLatestVersion(reply({ version: '1.2.3' }), (ms) => {
      seen.push(ms)
      return signal
    })
    expect(version).toBe('1.2.3')
    expect(seen).toEqual([5000])
  })

  it('throws on an error status and on an answer without a version', async () => {
    const signal = () => new AbortController().signal
    await expect(fetchLatestVersion(reply({}, 503), signal)).rejects.toThrow('answered 503')
    await expect(fetchLatestVersion(reply({}), signal)).rejects.toThrow('no version')
  })
})

describe('preflight pr-shepherd-version', () => {
  afterEach(cleanupLoops)

  async function shepherd(onPath: ReturnType<typeof done> | Error, bundled = '2.5.0') {
    const loop = await makeLoop()
    const result = await loop.cli(
      ['preflight', '--json'],
      fake({ ...GOOD, 'pr-shepherd': onPath }).run,
      undefined,
      { bundledShepherdVersion: () => bundled },
    )
    return { code: result.code, check: JSON.parse(result.stdout).checks[5] }
  }

  it('is quiet when the versions match', async () => {
    const { check } = await shepherd(done('pr-shepherd 2.5.0\n'))
    expect(check).toEqual({
      name: 'pr-shepherd-version',
      ok: true,
      detail: 'matches the bundled 2.5.0',
    })
  })

  it('warns, without failing, with the upgrade command outside the sandbox', async () => {
    const { code, check } = await shepherd(done('2.2.15\n'))
    expect(code).toBe(0)
    expect(check.ok).toBe(true)
    expect(check.detail).toContain('pr-shepherd 2.2.15 on PATH differs from the bundled 2.5.0')
    expect(check.detail).toContain(
      'run: pnpm add -g pr-shepherd@2.5.0 (outside the sandbox, as its own command)',
    )
  })

  it('skips when the version on PATH is unreadable', async () => {
    for (const reply of [done('', 127, 'not found'), done('no number here\n')]) {
      expect((await shepherd(reply)).check.detail).toBe(
        'skipped: the pr-shepherd version is unknown',
      )
    }
  })

  it('reads the bundled version from the installed pr-shepherd', () => {
    expect(readBundledShepherdVersion()).toMatch(/^\d+\.\d+\.\d+/)
  })
})

describe('triageSummary', () => {
  it('names the ids of each kind of item and caps long lists', () => {
    expect(
      triageSummary({
        threads: [{ id: 't1' }],
        reviewSummaryIds: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'],
      }),
    ).toBe(
      'triage items: review threads: t1; review summaries to minimize: r1, r2, r3, r4, r5, and 2 more',
    )
    expect(triageSummary({ resolutionOnlyThreads: [{ id: 'x' }] })).toContain(
      'threads to resolve: x',
    )
  })

  it('says nothing when there are no items', () => {
    expect(triageSummary({})).toBeUndefined()
  })
})
