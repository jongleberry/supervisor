import { describe, expect, it } from 'vitest'
import {
  check,
  commit,
  fixture,
  NOBODY,
  OLD_HEAD,
  policyDir,
  type GhFixture,
} from './helpers/pull.js'

const PRINT = ['--dir', policyDir('pull-facts'), '--print-input']

describe('supervisor policy check <owner>/<repo> <pr> --print-input', () => {
  it('fails closed, exit 2 and no output, when the facts cannot be read whole', async () => {
    const cases: Array<[Partial<GhFixture>, string]> = [
      [{ pull: { files: 3000 } }, 'changes 3000 files and the API lists at most 3000'],
      [{ pull: { files: 2 } }, 'GitHub listed 1 of 2 changed files'],
      [{ pull: { commits: 300 } }, 'GitHub listed 1 of 300 commits'],
      [{ headAfter: OLD_HEAD }, 'got a new head while its facts were read'],
      [{ raw: { '/reviews?': 1 } }, '/reviews?per_page=100 exited 1: gh: Not Found (HTTP 404)'],
      [{ raw: { '/files?': '{"filename":' } }, 'printed something that is not JSON'],
      [{ raw: { '/files?': '"src/index.ts"\n' } }, 'printed something that is not an object'],
      [{ raw: { 'pulls/7': '\n' } }, 'pulls/7 printed nothing'],
      [{ pull: { head: 'main' } }, 'a head SHA that is not a commit SHA'],
      [{ pull: { head: null } }, 'GitHub returned no head SHA'],
      [{ pull: { user: NOBODY } }, 'GitHub returned no pull request author'],
      [{ pull: { user: { login: '', type: 'User' } } }, 'GitHub returned no pull request author'],
      [{ pull: { labels: null } }, 'GitHub returned no label list'],
      [{ pull: { labels: [{ name: 'x' }] } }, 'GitHub returned no label list'],
      [{ pull: { files: '1' } }, 'GitHub returned no file count'],
      [{ pull: { commits: -1 } }, 'GitHub returned no commit count'],
      [{ pull: { additions: 1.5 } }, 'GitHub returned no addition count'],
      [{ pull: { base: '' } }, 'GitHub returned no base branch'],
      [{ files: [{ filename: null, previous: null }] }, 'GitHub returned no file name'],
      [{ files: [{ filename: 'a', previous: 4 }] }, 'GitHub returned no previous file name'],
      [{ commits: [commit(NOBODY, null as never)] }, 'GitHub returned no commit SHA'],
    ]
    for (const [overrides, message] of cases) {
      for (const options of [PRINT, undefined]) {
        const result = await check(fixture(overrides), options)
        expect(result.stderr).toContain(message)
        expect(result.stdout).toBe('')
        expect(result.code).toBe(2)
      }
    }
  })
})
