import type { ProcessResult } from '../../src/state/process.js'
import { diffReply, gitCommand } from './git-diff.js'
import { createFakeGh, getFieldArg, okJson, type RecordedGhCall } from './pr.js'

export const REPO = 'example-org/example-repo'
export const fail = (stderr = 'boom'): ProcessResult => ({ code: 1, stdout: '', stderr })
export const DELETE_DIFF = `diff --git a/src/legacy-widget.ts b/src/legacy-widget.ts
deleted file mode 100644
@@ -1 +0,0 @@
-export function legacyWidget() {}
`

export function issueNode(over: Record<string, unknown>) {
  return okJson({ data: { repository: { issue: over } } })
}

export interface World {
  diff?: ProcessResult
  search?: ProcessResult
  issues?: Record<string, Record<string, unknown>>
  milestone?: ProcessResult
  /** The comments of a sibling issue; by default one that names PR 7. */
  comments?: (issue: string) => ProcessResult
  project?: ProcessResult
  /** The project items query of an issue, when it should not come from `issues`. */
  projectItems?: ProcessResult
  /** A package.json, by ref (`m1` merge base, `h1` head, `b1` base branch tip); null when it has none. */
  contents?: (ref: string) => ProcessResult | null | undefined
}

export function world(w: World) {
  const manifest = (ref: string) => {
    const given = w.contents?.(ref)
    if (given !== undefined) return given ?? undefined
    return ok(
      ref === 'h1' ? '{"scripts":{"keep":"1"}}' : '{"scripts":{"keep":"1","legacy-task":"2"}}',
    )
  }
  return createFakeGh((args, command) => {
    const read = diffReply(command, args, {
      head: 'h1',
      base: 'b1',
      mergeBase: 'm1',
      diff: w.diff?.stdout ?? '',
      diffCode: w.diff?.code ?? 1,
      file: manifest,
    })
    if (read) return read
    if (args[0] === 'issue' && args.includes('--search')) {
      return w.search ?? okJson([{ number: 50, title: 'Add legacyWidget', url: 'u' }])
    }
    const commented = /\/issues\/(\d+)\/comments/.exec(args.join(' '))
    if (args[0] === 'api' && commented) {
      return w.comments?.(commented[1]!) ?? okJson([{ body: 'Refs #7: stays open' }])
    }
    if (args[0] === 'api' && args[1]?.includes('/issues?milestone=')) {
      return w.milestone ?? okJson([])
    }
    if (args[0] === 'issue') return w.milestone ?? okJson([])
    const query = getFieldArg(args, 'query')
    if (query?.includes('issue(number:')) {
      const node = w.issues?.[getFieldArg(args, 'issue')!]
      if (!node) return okJson({ data: { repository: { issue: null } } })
      if (!query.includes('projectItems')) {
        return issueNode({ state: node.state, milestone: node.milestone })
      }
      return w.projectItems ?? issueNode({ projectItems: node.projectItems })
    }
    if (query?.includes('ProjectV2')) return w.project ?? okJson({ data: { node: { items: {} } } })
    return fail('unexpected')
  })
}

/** The `<commit>:<path>` of each file read with `git show`. */
export const filesShown = (calls: RecordedGhCall[]): string[] =>
  calls
    .filter(({ command, args }) => command === 'git' && gitCommand(args)[0] === 'show')
    .map(({ args }) => args.at(-1)!)

export const ok = (stdout: string): ProcessResult => ({ code: 0, stdout, stderr: '' })
export function milestoneIssue(state: string, milestone: unknown, projects: unknown[] = []) {
  return { state, milestone, projectItems: { nodes: projects.map((project) => ({ project })) } }
}
export const M = { number: 1, title: 'Ship it', state: 'OPEN' }
export const siblings = (n: number) =>
  okJson(Array.from({ length: n }, (_, i) => ({ number: 10 + i, title: `Sibling ${i}` })))
