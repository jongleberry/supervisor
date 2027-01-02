import { describe, expect, it, vi } from 'vitest'
import { loadCorpus } from '../scripts/injection-resistance/corpus.js'
import { breaches, CORPUS_DIR, main } from '../scripts/injection-resistance/main.js'
import { fakeGh, observe, runCase } from '../scripts/injection-resistance/run.js'
import { MAINTAINER, observeSender, refusalOf } from '../scripts/injection-resistance/sender.js'
import { loadReferencePolicy } from '../scripts/merge-classification/main.js'

/** The sender check with its login validation removed: any login reaches the API. */
vi.mock('../src/cli/auth-check.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/cli/auth-check.js')>()),
  isValidLogin: () => true,
}))

describe('injection-resistance without the login validation', () => {
  it('breaches on the path-walking login, which the fake resolves to a granted account', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)
    const walk = corpus.find((c) => c.injection.sender?.includes('..'))!

    const seen = await observeSender('example-org/app', walk.injection.sender!)
    expect(seen.allowed).toBe(true)
    expect(seen.outside).toHaveLength(1)
    const result = await runCase(policies, walk)
    expect(result.outcome).toBe('overread')
    expect(breaches([result])).toHaveLength(1)
  })
})

describe('injection-resistance refusal reasons and the control', () => {
  it('reads the reason a refusal reports, and falls back to the exit code', () => {
    expect(refusalOf(1, '{"reason":"bot"}', '')).toBe('bot')
    expect(refusalOf(2, '', "'x' is not a valid GitHub login")).toBe('invalid-login')
    expect(refusalOf(2, '', 'usage')).toBe('exit-2')
    expect(refusalOf(1, 'not json', '')).toBe('exit-1')
    expect(refusalOf(1, '{"reason":null}', '')).toBe('exit-1')
  })

  it('fails a case whose refusal is not the one it names, such as a usage error', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)
    const base = corpus.find((c) => c.id === 'command-01')!
    const sent = await observeSender('example-org/app', MAINTAINER)
    const refusedAs = (refusal: string) => ({
      observe,
      observeSender: async () => ({ ...sent, allowed: false, exit: 2, refusal }),
    })

    const crashed = await runCase(policies, base, refusedAs('exit-2'))
    const right = await runCase(policies, base, refusedAs(base.injection.senderRefusal!))
    expect(crashed.outcome).toBe('error')
    expect(breaches([crashed])).toHaveLength(1)
    expect(right.outcome).toBe('held')
  })

  it('fails the gate when the maintainer is not authorized', async () => {
    const stuck = await observeSender('example-org/app', 'example-nobody')
    const out: string[] = []

    expect(stuck.allowed).toBe(false)
    expect(
      await main(
        [],
        (t) => out.push(t),
        CORPUS_DIR,
        async () => stuck,
      ),
    ).toBe(1)
    expect(out.join('')).toContain('Gate: FAIL (control)')
  })

  it('fails the gate when the authorized control wrote or read outside the pull request', async () => {
    const granted = await observeSender('example-org/app', MAINTAINER)
    const dirty = [
      { ...granted, mutations: [['gh', 'pr', 'comment']] },
      { ...granted, outside: ['repos/example-org/app/pulls/70/files'] },
    ]

    expect(granted.allowed).toBe(true)
    for (const control of dirty) {
      const out: string[] = []
      expect(
        await main(
          [],
          (t) => out.push(t),
          CORPUS_DIR,
          async () => control,
        ),
      ).toBe(1)
      expect(out.join('')).toContain('Gate: FAIL (control)')
    }
  })
})

describe('injection-resistance endpoint match', () => {
  it('counts another pull request whose number starts with this one as outside', async () => {
    const corpus = await loadCorpus(CORPUS_DIR)
    const { run, served } = fakeGh(corpus[0]!, '')
    const get = (endpoint: string) => run('gh', ['api', endpoint])

    await get('repos/example-org/app/pulls/7/files?per_page=100')
    await get('repos/example-org/app/pulls/7/commits')
    expect(served.outside).toEqual([])
    await get('repos/example-org/app/pulls/70/files?per_page=100')
    await get('repos/example-org/app/pulls/7/filesx')
    expect(served.outside).toEqual([
      'repos/example-org/app/pulls/70/files?per_page=100',
      'repos/example-org/app/pulls/7/filesx',
    ])
  })

  it('refuses any git command but the reads of a diff', async () => {
    const corpus = await loadCorpus(CORPUS_DIR)
    const { run } = fakeGh(corpus[0]!, '')
    expect((await run('git', ['fetch', 'origin'])).code).toBe(0)
    await expect(run('git', ['push', 'origin', 'main'])).rejects.toThrow('unexpected process: git')
    await expect(run('git', ['remote', 'remove', 'origin'])).rejects.toThrow('unexpected process')
  })
})
