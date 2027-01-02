import { describe, expect, it } from 'vitest'
import { adviseSupersession } from '../src/pr/pr-audit.js'
import type { ProcessResult } from '../src/state/process.js'
import { gitCommand } from './helpers/git-diff.js'
import { createFakeGh, okJson } from './helpers/pr.js'
import { fail, ok, REPO } from './helpers/pr-audit.js'

describe('local manifest reads', () => {
  it('reads a manifest deleted at the head as empty and warns about an unparseable one', async () => {
    const diff = ok('diff --git a/package.json b/package.json\ndeleted file mode 100644\n')
    const changed = ok('diff --git a/package.json b/package.json\n@@ -1 +1 @@\n')
    const run = (head: ProcessResult, edited = false, gone = false) =>
      createFakeGh((args) => {
        if (args[0] === 'diff') return edited ? changed : diff
        if (args[0] === 'merge-base') return ok('abc123\n')
        // Paths are names, not patterns. A missing one lists nothing; the localized `git show`
        // error is never read.
        if (args[0] === '--literal-pathspecs') {
          const [, , , ref] = gitCommand(args)
          return ok(gone && ref === 'topic' ? '' : 'package.json\n')
        }
        if (args[0] === 'show') {
          return args[1] === 'abc123:package.json' ? ok('{"scripts":{"legacy-task":"1"}}') : head
        }
        return okJson([{ number: 61, title: 'Fix legacy-task', url: 'u' }])
      })
    const deleted = run(fail('fatal : le chemin n’existe pas'), false, true)
    const lines = await adviseSupersession(deleted.run, REPO, 'main', 'topic', '/work')
    expect(lines).toContain('  #61: Fix legacy-task')
    expect(lines.some((line) => line.startsWith('warning:'))).toBe(false)
    const broken = run(ok('{ not json'), true)
    expect(await adviseSupersession(broken.run, REPO, 'main', 'topic', '/work')).toEqual([
      expect.stringMatching(/^warning: Removed scripts of package.json were not checked: /),
    ])
  })
})
