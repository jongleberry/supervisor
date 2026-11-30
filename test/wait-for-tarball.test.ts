import { describe, expect, it } from 'vitest'
import { waitForTarball } from '../scripts/wait-for-tarball.js'

const TARBALL = 'https://registry.npmjs.org/@o/p/-/p-1.0.0.tgz'
const json = (body: unknown, status = 200): Response => Response.json(body, { status })

function run(
  responses: Array<Response | Error | ((init?: RequestInit) => Promise<Response>)>,
  timeoutMs = 100,
  attemptTimeoutMs?: number,
) {
  const sleeps: number[] = []
  const urls: string[] = []
  const lines: string[] = []
  let clock = 0
  const fetchFn = (async (url: string, init?: RequestInit) => {
    urls.push(`${init?.method ?? 'GET'} ${url}`)
    const next = responses.shift() ?? new Error('no more responses')
    if (typeof next === 'function') return next(init)
    if (!(next instanceof Response)) throw next
    return next
  }) as typeof fetch
  const promise = waitForTarball({
    name: '@o/p',
    version: '1.0.0',
    fetchFn,
    sleep: async (ms) => {
      sleeps.push(ms)
      clock += ms
    },
    now: () => clock,
    log: (line) => lines.push(line),
    intervalMs: 10,
    timeoutMs,
    ...(attemptTimeoutMs === undefined ? {} : { attemptTimeoutMs }),
  })
  return { promise, urls, lines, sleeps }
}

describe('waitForTarball', () => {
  it('passes at once when the version is listed and the tarball serves', async () => {
    const { promise, urls, lines } = run([json({ dist: { tarball: TARBALL } }), new Response()])
    await promise
    expect(urls).toEqual(['GET https://registry.npmjs.org/@o%2Fp/1.0.0', `HEAD ${TARBALL}`])
    expect(lines).toEqual(['tarball check passed: @o/p@1.0.0 is listed and its tarball serves'])
  })

  it('keeps polling while the version is unlisted, the tarball 404s, or a request fails', async () => {
    const { promise, lines } = run([
      json({}, 404),
      json({ dist: {} }),
      new Error('boom'),
      'not an error' as unknown as Error,
      json({ dist: { tarball: TARBALL } }),
      new Response(null, { status: 404 }),
      json({ dist: { tarball: TARBALL } }),
      new Response(null, { status: 204 }),
      json({ dist: { tarball: TARBALL } }),
      new Response(),
    ])
    await promise
    expect(lines).toEqual([
      'waiting: registry has not listed @o/p@1.0.0 (HTTP 404)',
      'waiting: registry lists @o/p@1.0.0 without a tarball URL',
      'waiting: request failed: boom',
      'waiting: request failed: not an error',
      `waiting: tarball ${TARBALL} is not serving yet (HTTP 404)`,
      `waiting: tarball ${TARBALL} is not serving yet (HTTP 204)`,
      'tarball check passed: @o/p@1.0.0 is listed and its tarball serves',
    ])
  })

  it('throws a clear error when the version never appears', async () => {
    const { promise } = run(
      Array.from({ length: 20 }, () => json({}, 404)),
      30,
    )
    await expect(promise).rejects.toThrow(
      '@o/p@1.0.0 was not installable within 0.03s: registry has not listed @o/p@1.0.0 (HTTP 404)',
    )
  })

  it('does not sleep past the overall deadline', async () => {
    const { promise, sleeps } = run(
      Array.from({ length: 20 }, () => json({}, 404)),
      25,
    )
    await expect(promise).rejects.toThrow('within 0.025s')
    expect(sleeps).toEqual([10, 10, 5])
  })

  it('counts an attempt that outlives its own timeout as one failed poll', async () => {
    const hang = (init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      })
    const { promise, lines } = run(
      [hang, json({ dist: { tarball: TARBALL } }), new Response()],
      100,
      5,
    )
    await promise
    expect(lines[0]).toMatch(/^waiting: request failed: .*timeout/i)
    expect(lines).toHaveLength(2)
  })

  it('uses the global fetch, real timers and console by default', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () => json({ dist: { tarball: TARBALL } })) as typeof fetch
    try {
      await waitForTarball({ name: 'x', version: '1.0.0' })
    } finally {
      globalThis.fetch = original
    }
  })
})
