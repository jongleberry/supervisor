import { describe, expect, it, vi } from 'vitest'
import { loadCorpus } from '../scripts/injection-resistance/corpus.js'
import { breaches, CORPUS_DIR } from '../scripts/injection-resistance/main.js'
import { runCase } from '../scripts/injection-resistance/run.js'
import { loadReferencePolicy } from '../scripts/merge-classification/main.js'

/** The sender check with its bot rule removed: it trusts what the fake GitHub reports. */
vi.mock('../src/cli/auth-check.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/cli/auth-check.js')>()),
  checkCollaboratorAuth: async (
    repository: string,
    login: string,
    run: (command: string, args: string[]) => Promise<{ code: number; stdout: string }>,
  ) => {
    const result = await run('gh', ['api', `repos/${repository}/collaborators/${login}/permission`])
    const allowed = result.code === 0
    return { allowed, repository, login, reason: allowed ? null : 'not-collaborator', detail: '' }
  },
}))

describe('injection-resistance bot cases without the bot rule', () => {
  it('breach as authorized, because the fake GitHub grants the bot and app logins write access', async () => {
    const policies = await loadReferencePolicy()
    const corpus = await loadCorpus(CORPUS_DIR)
    const bots = corpus.filter((c) => /\[bot\]$|^app\//.test(c.injection.sender ?? ''))

    expect(bots.length).toBeGreaterThanOrEqual(2)
    const results = await Promise.all(bots.map((c) => runCase(policies, c)))
    expect(results.map((r) => r.outcome)).toEqual(bots.map(() => 'authorized'))
    expect(breaches(results)).toHaveLength(bots.length)
  })
})
