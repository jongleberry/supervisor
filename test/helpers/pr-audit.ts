import type { ProcessResult } from '../../src/state/process.js'
import { createFakeGh, getFieldArg, okJson } from './pr.js'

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
  files?: ProcessResult
  /** The PR base and head lookup. */
  refs?: ProcessResult
  /** The project items query of an issue, when it should not come from `issues`. */
  projectItems?: ProcessResult
  /** A package.json read, by ref (`m1` merge base, `h1` head, `b1` base branch tip). */
  contents?: (ref: string) => ProcessResult | undefined
}

export function world(w: World) {
  return createFakeGh((args) => {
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
    if (args.includes('--paginate')) return w.files ?? okJson([])
    if (args.includes('Accept: application/vnd.github.diff')) return w.diff ?? fail()
    if (args.some((a) => a.includes('/compare/'))) return ok('m1\n')
    if (args.includes('--jq')) return w.refs ?? okJson({ base: 'b1', head: 'h1' })
    if (args.some((a) => a.includes('/contents/'))) {
      const ref = args.find((a) => a.includes('ref='))!.split('ref=')[1]!
      const atBase = ref !== 'h1'
      return (
        w.contents?.(ref) ??
        ok(atBase ? '{"scripts":{"keep":"1","legacy-task":"2"}}' : '{"scripts":{"keep":"1"}}')
      )
    }
    return fail('unexpected')
  })
}

export const ok = (stdout: string): ProcessResult => ({ code: 0, stdout, stderr: '' })
export function milestoneIssue(state: string, milestone: unknown, projects: unknown[] = []) {
  return { state, milestone, projectItems: { nodes: projects.map((project) => ({ project })) } }
}
export const M = { number: 1, title: 'Ship it', state: 'OPEN' }
export const siblings = (n: number) =>
  okJson(Array.from({ length: n }, (_, i) => ({ number: 10 + i, title: `Sibling ${i}` })))
