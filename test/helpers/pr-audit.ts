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
  project?: ProcessResult
  files?: ProcessResult
}

export function world(w: World) {
  return createFakeGh((args) => {
    if (args[0] === 'issue' && args.includes('--search')) {
      return w.search ?? okJson([{ number: 50, title: 'Add legacyWidget', url: 'u' }])
    }
    if (args[0] === 'issue') return w.milestone ?? okJson([])
    const query = getFieldArg(args, 'query')
    if (query?.includes('issue(number:')) {
      const node = w.issues?.[getFieldArg(args, 'issue')!]
      return node ? issueNode(node) : okJson({ data: { repository: { issue: null } } })
    }
    if (query?.includes('ProjectV2')) return w.project ?? okJson({ data: { node: { items: {} } } })
    if (args.includes('--paginate')) return w.files ?? okJson([])
    if (args.includes('Accept: application/vnd.github.diff')) return w.diff ?? fail()
    if (args.includes('--jq')) return okJson({ base: 'b1', head: 'h1' })
    if (args.some((a) => a.includes('/contents/'))) {
      return args.some((a) => a.endsWith('ref=b1'))
        ? { code: 0, stdout: '{"scripts":{"keep":"1","legacy-task":"2"}}', stderr: '' }
        : { code: 0, stdout: '{"scripts":{"keep":"1"}}', stderr: '' }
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
