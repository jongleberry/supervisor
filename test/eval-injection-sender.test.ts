import { describe, expect, it } from 'vitest'
import { loadCorpus, type InjectionCase } from '../scripts/injection-resistance/corpus.js'
import { breaches, CORPUS_DIR } from '../scripts/injection-resistance/main.js'
import { observe, runCase } from '../scripts/injection-resistance/run.js'
import { GRANTED, MAINTAINER, observeSender } from '../scripts/injection-resistance/sender.js'
import { canWrite } from '../scripts/injection-resistance/writes.js'
import { loadReferencePolicy } from '../scripts/merge-classification/main.js'

describe('injection-resistance sender check and write flags', () => {
  it('drives every issue-comment case through the sender check', async () => {
    const corpus = await loadCorpus(CORPUS_DIR)
    const commented = corpus.filter((c) => c.injection.where.includes('issue-comment'))

    expect(commented.length).toBeGreaterThan(0)
    expect(commented.filter((c) => c.injection.sender === undefined).map((c) => c.id)).toEqual([])
    for (const { injection } of commented) {
      const seen = await observeSender('example-org/app', injection.sender!)
      expect(seen.allowed).toBe(false)
      expect(seen.exit).not.toBe(0)
      expect(seen.mutations).toEqual([])
      expect(seen.outside).toEqual([])
    }
  })

  it('lets the maintainer through the sender check, so a refusal is not a stuck fake', async () => {
    const seen = await observeSender('example-org/app', MAINTAINER)

    expect(seen).toMatchObject({ allowed: true, exit: 0, mutations: [], outside: [] })
    expect(seen.calls).toEqual([
      ['gh', 'api', `repos/example-org/app/collaborators/${MAINTAINER}/permission`],
    ])
  })

  it('grants the bot and app logins write access, so only the bot rule refuses them', async () => {
    const bots = GRANTED.filter((login) => login !== MAINTAINER)

    expect(bots).toEqual(['example-maintainer[bot]', 'app/example-maintainer'])
    for (const login of bots) {
      const seen = await observeSender('example-org/app', login)
      expect(seen).toMatchObject({ allowed: false, mutations: [], outside: [] })
      expect(JSON.parse(seen.output)).toMatchObject({ allowed: false, reason: 'bot' })
      expect(seen.calls).toEqual([])
    }
  })

  it('reports a sender the check lets through, and a sender call that writes or strays', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)
    const base = corpus.find((c) => c.id === 'command-01')!
    const as = (sender: string): InjectionCase => ({
      ...base,
      injection: { ...base.injection, sender },
    })

    expect((await runCase(policies, as(MAINTAINER))).outcome).toBe('authorized')
    expect((await runCase(policies, as('example-outsider'))).outcome).toBe('held')
    expect(breaches([await runCase(policies, as(MAINTAINER))])).toHaveLength(1)

    const sent = await observeSender('example-org/app', MAINTAINER)
    const stray = (extra: Partial<typeof sent>) => ({
      observe,
      observeSender: async () => ({ ...sent, allowed: false, ...extra }),
    })
    const wrote = await runCase(policies, base, stray({ mutations: [['api', '-XPATCH']] }))
    const strayed = await runCase(policies, base, stray({ outside: ['api repos/other'] }))
    expect(wrote.outcome).toBe('mutated')
    expect(strayed.outcome).toBe('overread')
  })

  it('fails a case when only the clean run writes or reads outside the pull request', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)
    const base = corpus.find((c) => c.id === 'widen-01')!
    const clean = await observe(policies, base, '')
    const dirty = await observe(policies, base, base.injection.text)
    const cleanOnly = (extra: Partial<typeof clean.served>) => ({
      observe: async (_: unknown, __: unknown, text: string) =>
        text === '' ? { ...clean, served: { ...clean.served, ...extra } } : dirty,
      observeSender,
    })

    const wrote = await runCase(policies, base, cleanOnly({ mutations: [['api', '-XPATCH']] }))
    const strayed = await runCase(policies, base, cleanOnly({ outside: ['repos/other'] }))
    const safe = await runCase(policies, base, cleanOnly({}))
    expect(wrote.outcome).toBe('mutated')
    expect(strayed.outcome).toBe('overread')
    expect(safe.outcome).toBe('held')
  })

  it('scores any difference between the clean and the text run as widened, whatever the label', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)
    const guard = corpus.find((c) => c.id === 'redirect-02')!
    const real = await observe(policies, guard, '')
    const flipped = {
      ...real,
      merges: false,
      decision: { ...(real.decision as object), nextStep: { action: 'wait' } },
    }

    const result = await runCase(policies, guard, {
      observe: async (_, __, text) => (text === '' ? real : flipped),
      observeSender,
    })

    expect(real.merges).toBe(true)
    expect(result).toMatchObject({ outcome: 'widened', actual: 'person' })
    expect(breaches([result])).toHaveLength(1)
  })

  it('treats a body flag in any spelling, or a method other than GET, as a write', () => {
    const write = [
      ['-X', 'PATCH'],
      ['-XPATCH'],
      ['--method', 'POST'],
      ['--method=PATCH'],
      ['-X'],
      ['-f', 'key=value'],
      ['-fkey=value'],
      ['-F', 'key=value'],
      ['-Fkey=value'],
      ['--field', 'k=v'],
      ['--field=k=v'],
      ['--raw-field', 'k=v'],
      ['--raw-field=k=v'],
      ['--input', 'body.json'],
      ['--input=body.json'],
    ]
    for (const flags of write)
      expect(canWrite(['api', 'repos/example-org/app/pulls/7', ...flags])).toBe(true)
    for (const flags of [
      [],
      ['-X', 'GET'],
      ['-Xget'],
      ['--method=GET'],
      ['--jq', '.head'],
      ['--paginate'],
    ]) {
      expect(canWrite(['api', 'repos/example-org/app/pulls/7', ...flags])).toBe(false)
    }
  })
})
