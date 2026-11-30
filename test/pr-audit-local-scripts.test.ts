import { describe, expect, it } from 'vitest'
import { adviseSupersession } from '../src/pr/pr-audit.js'
import type { ProcessResult } from '../src/state/process.js'
import { createFakeGh, okJson } from './helpers/pr.js'
import { fail, ok, REPO } from './helpers/pr-audit.js'

describe('local manifest reads', () => {
  it('reads a manifest deleted at the head as empty and skips an unparseable one', async () => {
    const diff = ok('diff --git a/package.json b/package.json\ndeleted file mode 100644\n')
    const changed = ok('diff --git a/package.json b/package.json\n@@ -1 +1 @@\n')
    const run = (head: ProcessResult, edited = false) =>
      createFakeGh((args) => {
        if (args[0] === 'diff') return edited ? changed : diff
        if (args[0] === 'merge-base') return ok('abc123\n')
        if (args[0] === 'show') {
          return args[1] === 'abc123:package.json' ? ok('{"scripts":{"legacy-task":"1"}}') : head
        }
        return okJson([{ number: 61, title: 'Fix legacy-task', url: 'u' }])
      })
    const deleted = run(fail('fatal: path does not exist'))
    expect(await adviseSupersession(deleted.run, REPO, 'main', 'topic', '/work')).toContain(
      '  #61: Fix legacy-task',
    )
    const broken = run(ok('{ not json'), true)
    expect(await adviseSupersession(broken.run, REPO, 'main', 'topic', '/work')).toEqual([])
  })
})
