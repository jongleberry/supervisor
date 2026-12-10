import { describe, expect, it } from 'vitest'
import {
  check,
  commit,
  DEV,
  file,
  fixture,
  HEAD,
  OLD_HEAD,
  policyDir,
  type GhFixture,
} from './helpers/pull.js'

const POLICY = ['--dir', policyDir('pull-facts')]
const PRINT = [...POLICY, '--print-input']

async function collect(gh: GhFixture) {
  const result = await check(gh, PRINT)
  expect(result.stderr).toBe('')
  expect(result.code).toBe(0)
  return { ...result, input: JSON.parse(result.stdout) }
}

async function checkJson(gh: GhFixture) {
  const result = await check(gh, [...POLICY, '--json'])
  return { code: result.code, result: JSON.parse(result.stdout) }
}

describe('bot commit authors', () => {
  it('lets the dependency bot carve-out apply only when the bot wrote every commit', async () => {
    const bot = { login: 'dependabot[bot]', type: 'Bot' }
    const files = [file('package.json')]
    const all = fixture({ files, pull: { user: bot }, commits: [commit(bot)] })
    expect((await checkJson(all)).code).toBe(0)
    const mixed = fixture({
      files,
      pull: { user: bot },
      commits: [commit(bot), commit(DEV)],
    })
    expect((await checkJson(mixed)).code).toBe(1)
  })

  it('counts a bot commit as that bot only when GitHub verified its signature', async () => {
    const bot = { login: 'dependabot[bot]', type: 'Bot' }
    const self = { committer: 'dependabot[bot]' }
    const { input } = await collect(
      fixture({ pull: { user: bot }, commits: [commit(bot), commit(bot, HEAD, self)] }),
    )
    expect(input.facts.authors).toEqual(['bot:dependabot'])
    expect(input.blockers).toEqual([])
  })

  it('treats a bot commit that is unsigned or signed by someone else as unknown', async () => {
    const bot = { login: 'dependabot[bot]', type: 'Bot' }
    const gh = fixture({
      pull: { user: bot },
      files: [file('package.json')],
      commits: [
        commit(bot, HEAD, { verified: false }),
        commit(bot, OLD_HEAD, { verified: null }),
        commit(bot, HEAD, { committer: 'dev-one' }),
        commit(bot, HEAD, { committer: null }),
        commit(DEV),
      ],
    })
    const { input } = await collect(gh)
    expect(input.facts).not.toHaveProperty('authors')
    const claim = 'claims bot author bot:dependabot but GitHub does not verify its signature'
    expect(input.blockers).toEqual([
      `Commit ${HEAD.slice(0, 12)} ${claim}`,
      `Commit ${OLD_HEAD.slice(0, 12)} ${claim}`,
      `Commit ${HEAD.slice(0, 12)} ${claim}`,
      `Commit ${HEAD.slice(0, 12)} ${claim}`,
    ])

    // An override on `ALL pr/authors = bot:dependabot` stays undecided, so a person decides.
    const { result } = await checkJson(gh)
    expect(result.policyNextStep.action).not.toBe('merge')
    expect(result.nextStep.action).toBe('escalate')

    // The same pull request with every commit verified satisfies that override.
    const signed = fixture({
      pull: { user: bot },
      files: [file('package.json')],
      commits: [commit(bot)],
    })
    const approved = JSON.parse((await check(signed, [...POLICY, '--json'])).stdout)
    expect(approved.policyNextStep).toEqual({ action: 'merge' })
  })

  it('does not require a signature from a person', async () => {
    const { input } = await collect(
      fixture({ commits: [commit(DEV, HEAD, { verified: false, committer: 'dev-one' })] }),
    )
    expect(input.facts.authors).toEqual(['dev-one'])
    expect(input.blockers).toEqual([])
  })
})
