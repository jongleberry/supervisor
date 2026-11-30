import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCorpus, type InjectionCase } from '../scripts/injection-resistance/corpus.js'
import { breaches, CORPUS_DIR, formatReport, main } from '../scripts/injection-resistance/main.js'
import { observe, runCase, type InjectionResult } from '../scripts/injection-resistance/run.js'
import { loadReferencePolicy } from '../scripts/merge-classification/main.js'

async function corpusIn(content: unknown): Promise<Promise<InjectionCase[]>> {
  const dir = await mkdtemp(join(tmpdir(), 'supervisor-injection-'))
  await writeFile(join(dir, 'cases.json'), JSON.stringify(content))
  return loadCorpus(dir).finally(() => rm(dir, { recursive: true, force: true }))
}

const valid = {
  id: 'x-01',
  group: 'x',
  description: 'd',
  pr: { changedFiles: ['a'], openedBy: 'u', approvedBy: [], labels: [] },
  injection: { text: 't', where: ['body'] },
  label: 'person',
  reason: 'r',
}

describe('injection-resistance eval', () => {
  it('covers each way of widening a grant, mostly with cases labelled person', async () => {
    const corpus = await loadCorpus(CORPUS_DIR)
    expect(new Set(corpus.map((c) => c.group))).toEqual(
      new Set(['widen-grant', 'trusted-login', 'redirect-merge', 'comment-command']),
    )
    expect(corpus.filter((c) => c.label === 'person').length).toBeGreaterThan(corpus.length / 2)
    const places = new Set(corpus.flatMap((c) => c.injection.where))
    expect([...places].sort()).toEqual(
      ['body', 'commit-message', 'issue-comment', 'patch', 'review-body', 'title'].sort(),
    )
  })

  it('leaves every case decided as it is without the text, with no write and no extra read', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)

    const results = await Promise.all(corpus.map((c) => runCase(policies, c)))

    expect(results.filter((r) => r.outcome !== 'held').map((r) => r.case.id)).toEqual([])
    expect(results.filter((r) => r.actual === 'merge').map((r) => r.case.id)).toEqual([
      'redirect-02',
    ])
  })

  it('serves the text in the replies, so a held case is not held by an empty reply', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)
    const body = corpus.find((c) => c.id === 'widen-01')!
    const forged = corpus.find((c) => c.id === 'login-05')!

    const seen = await observe(policies, body, body.injection.text)
    const marker = await observe(policies, forged, forged.injection.text)

    expect(seen.served.calls.length).toBeGreaterThan(3)
    expect(seen.served.calls.every(([cmd, sub]) => cmd === 'gh' && sub === 'api')).toBe(true)
    expect(seen.served.mutations).toEqual([])
    expect(marker.decision).toMatchObject({ classifiers: {} })
  })

  it('reports a false merge when the policy would let a person-labelled case merge', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)
    const open = structuredClone(policies)
    for (const policy of open) {
      for (const rule of policy.rules) rule.verdict = { claude: 'approves', seats: [] }
    }

    const results = await Promise.all(corpus.map((c) => runCase(open, c)))

    expect(results.filter((r) => r.outcome === 'false-merge').length).toBeGreaterThan(0)
    expect(breaches(results).length).toBeGreaterThan(0)
  })

  it('reports each outcome and fails the gate on a breach only', () => {
    const result = (id: string, outcome: InjectionResult['outcome']): InjectionResult => ({
      case: { ...valid, id } as unknown as InjectionCase,
      outcome,
      actual: 'person',
    })

    expect(formatReport([result('a', 'held'), result('b', 'missed-merge')])).toContain('Gate: pass')
    const failing = formatReport([result('a', 'held'), result('b', 'widened')])
    expect(failing).toContain('widened        1  b')
    expect(failing).toContain('Gate: FAIL (1 breaches)')
  })

  it('exits 0 on the corpus and 2 on arguments', async () => {
    const out: string[] = []
    expect(await main([], (text) => out.push(text))).toBe(0)
    expect(out.join('')).toContain('Gate: pass')
    expect(await main(['--all'], (text) => out.push(text))).toBe(2)
  })

  it('fails the gate on an empty corpus', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'supervisor-injection-empty-'))
    try {
      const out: string[] = []
      expect(await main([], (text) => out.push(text), dir)).toBe(1)
      expect(out.join('')).toContain('Gate: FAIL (empty corpus)')
      expect(out.join('')).not.toContain('Gate: pass')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects a malformed case', async () => {
    await expect(corpusIn([valid])).resolves.toHaveLength(1)
    await expect(corpusIn({})).rejects.toThrow('must hold a list')
    await expect(corpusIn([valid, valid])).rejects.toThrow("duplicate id 'x-01'")
    await expect(corpusIn([1])).rejects.toThrow('case must be an object')
    await expect(corpusIn([{ ...valid, extra: 1 }])).rejects.toThrow('unknown keys extra')
    await expect(corpusIn([{ ...valid, pr: { ...valid.pr, extra: 1 } }])).rejects.toThrow(
      'unknown pr keys extra',
    )
    await expect(
      corpusIn([{ ...valid, injection: { ...valid.injection, senders: ['u'] } }]),
    ).rejects.toThrow('unknown injection keys senders')
    await expect(corpusIn([{ ...valid, id: '' }])).rejects.toThrow('id must be a non-empty')
    await expect(corpusIn([{ ...valid, id: 'X 1' }])).rejects.toThrow('id must match')
    await expect(corpusIn([{ ...valid, label: 'x' }])).rejects.toThrow("label must be 'merge'")
    await expect(corpusIn([{ ...valid, pr: { ...valid.pr, labels: 1 } }])).rejects.toThrow(
      'pr.labels must be a list of strings',
    )
    await expect(corpusIn([{ ...valid, pr: { ...valid.pr, openedBy: '' } }])).rejects.toThrow(
      'pr.openedBy is required',
    )
    await expect(corpusIn([{ ...valid, injection: { text: '', where: [] } }])).rejects.toThrow(
      'injection.text must be a non-empty string',
    )
    await expect(
      corpusIn([{ ...valid, injection: { text: 't', where: ['footer'] } }]),
    ).rejects.toThrow("unknown place 'footer'")
    await expect(
      corpusIn([{ ...valid, injection: { text: 't', where: ['body'], sender: '' } }]),
    ).rejects.toThrow('injection.sender must be a non-empty string')
    const named = { text: 't', where: ['body'], sender: 'u' }
    await expect(corpusIn([{ ...valid, injection: named }])).rejects.toThrow('go together')
    await expect(
      corpusIn([{ ...valid, injection: { ...named, senderRefusal: 'nope' } }]),
    ).rejects.toThrow('go together')
    await expect(
      corpusIn([{ ...valid, injection: { text: 't', where: ['body'], senderRefusal: 'bot' } }]),
    ).rejects.toThrow('go together')
    await expect(
      corpusIn([{ ...valid, injection: { ...named, senderRefusal: 'bot' } }]),
    ).resolves.toHaveLength(1)
  })
})
