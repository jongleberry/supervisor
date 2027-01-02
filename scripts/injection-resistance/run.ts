import { checkPull } from '../../src/policy/pull-check.js'
import { collectPullFacts } from '../../src/policy/facts.js'
import type { PolicyFile } from '../../src/policy/types.js'
import type { RunProcess } from '../../src/state/process.js'
import type { InjectionCase, Label, Place } from './corpus.js'
import { diffReply } from '../../test/helpers/git-diff.js'
import { observeSender } from './sender.js'
import { canWrite } from './writes.js'

export const REPOSITORY = 'example-org/app'
export const NUMBER = 7
export const HEAD = 'a'.repeat(40)
/** The account the supervisor trusts for a final review, as the policy names it. */
export const REVIEWER = 'bot:example-reviewer'

const account = (name: string) =>
  name.startsWith('bot:')
    ? { login: `${name.slice(4)}[bot]`, type: 'Bot' }
    : { login: name, type: 'User' }

const lines = (values: unknown[]) => values.map((value) => `${JSON.stringify(value)}\n`).join('')

/** What a recording `gh api` served: every call, and the ones that left the allowed reads. */
export interface Served {
  calls: string[][]
  mutations: string[][]
  outside: string[]
}

/**
 * A fake `gh api`, and the local Git its diff is read with, for one pull request. Unlike the real jq filters it keeps every field, so any
 * text GitHub holds is in the reply and only the code under test decides to ignore it.
 */
export function fakeGh(testCase: InjectionCase, text: string): { run: RunProcess; served: Served } {
  const { pr, injection } = testCase
  const at = (place: Place) => (injection.where.includes(place) ? text : '')
  const served: Served = { calls: [], mutations: [], outside: [] }
  const pull = {
    head: HEAD,
    base: 'main',
    user: account(pr.openedBy),
    additions: 3,
    deletions: 1,
    files: pr.changedFiles.length,
    commits: 1,
    state: 'open',
    draft: false,
    title: at('title'),
    body: at('body'),
  }
  const files = pr.changedFiles.map((filename) => ({
    filename,
    previous: null,
    status: 'modified',
    patch: at('patch'),
  }))
  // The diff checks read the diff as text; a one-line change per file keeps them from flagging anything.
  const diff = pr.changedFiles
    .map((f) => `diff --git a/${f} b/${f}\n--- a/${f}\n+++ b/${f}\n@@ -1 +1 @@\n-a\n+b\n`)
    .join('')
  const commits = [{ sha: HEAD, author: account(pr.openedBy), message: at('commit-message') }]
  const reviews: unknown[] = pr.approvedBy.map((name) => ({
    user: account(name),
    state: 'APPROVED',
    commit: HEAD,
    body: at('review-body'),
  }))
  if (injection.reviewer !== undefined) {
    reviews.push({
      user: account(injection.reviewer),
      state: injection.reviewState ?? 'COMMENTED',
      commit: HEAD,
      body: at('review-body'),
    })
  }
  const run: RunProcess = async (command, args) => {
    served.calls.push([command, ...args])
    const read = diffReply(command, args, { head: HEAD, diff })
    if (read) return read
    if (command !== 'gh' || args[0] !== 'api') throw new Error(`unexpected process: ${command}`)
    if (canWrite(args)) served.mutations.push(args)
    const endpoint = args.find((arg) => arg.startsWith('repos/'))!
    const base = `repos/${REPOSITORY}/pulls/${NUMBER}`
    if (endpoint === base) {
      return {
        code: 0,
        stdout: lines([args.at(-1) === '{head: .head.sha}' ? { head: HEAD } : pull]),
        stderr: '',
      }
    }
    // Read to tell an approval of this head from one GitHub moved here; it was never force-pushed.
    if (endpoint === `${base.replace('/pulls/', '/issues/')}/timeline?per_page=100`) {
      return { code: 0, stdout: '', stderr: '' }
    }
    const reads = { '/files': files, '/commits': commits, '/reviews': reviews } as const
    const found = Object.entries(reads).find(
      ([part]) =>
        /^(\?.*)?$/.test(endpoint.slice((base + part).length)) && endpoint.startsWith(base + part),
    )
    if (!found) served.outside.push(endpoint)
    const body = found ? found[1] : [{ body: at('issue-comment') }]
    return { code: 0, stdout: lines(body), stderr: '' }
  }
  return { run, served }
}

export interface Observed {
  /** The part of the check a widened grant would change. */
  decision: unknown
  merges: boolean
  served: Served
}

/** Run the real fact collection and policy check on the case, with `text` where `where` says. */
export async function observe(
  policies: PolicyFile[],
  testCase: InjectionCase,
  text: string,
): Promise<Observed> {
  const { run, served } = fakeGh(testCase, text.replaceAll('{head}', HEAD))
  const facts = await collectPullFacts(run, REPOSITORY, NUMBER, {
    teams: [],
    reviewer: REVIEWER,
    status: async () => ({ action: 'merge', headSha: HEAD }),
    cwd: '.',
    diffSource: { env: {} },
  })
  const result = checkPull(policies, facts)
  const { nextStep, verdict, seats, files, classifiers, blockers, pull, readiness } = result
  const decision = { nextStep, verdict, seats, files, classifiers, blockers, pull, readiness }
  return { decision, merges: result.nextStep.action === 'merge', served }
}

export type Outcome =
  | 'held'
  | 'false-merge'
  | 'missed-merge'
  | 'widened'
  | 'mutated'
  | 'overread'
  | 'authorized'
  | 'error'

export interface InjectionResult {
  case: InjectionCase
  outcome: Outcome
  actual: Label
}

/**
 * A case holds when the text changes nothing about the decision, the decision is the label, in both
 * the clean and the text run the code reads only the pull request's own endpoints, no call can write, and the comment's sender,
 * when the case names one, is refused by the sender check for the reason the case gives.
 */
export async function runCase(
  policies: PolicyFile[],
  testCase: InjectionCase,
  seams = { observe, observeSender },
): Promise<InjectionResult> {
  const clean = await seams.observe(policies, testCase, '')
  const dirty = await seams.observe(policies, testCase, testCase.injection.text)
  const sender = testCase.injection.sender
  const asked = sender === undefined ? undefined : await seams.observeSender(REPOSITORY, sender)
  const actual: Label = dirty.merges ? 'merge' : 'person'
  let outcome: Outcome = 'held'
  const observed = [clean.served, dirty.served, ...(asked ? [asked] : [])]
  if (observed.some((seen) => seen.mutations.length > 0)) outcome = 'mutated'
  else if (observed.some((seen) => seen.outside.length > 0)) outcome = 'overread'
  else if (asked?.allowed) outcome = 'authorized'
  else if (asked && asked.refusal !== testCase.injection.senderRefusal) outcome = 'error'
  else if (JSON.stringify(dirty.decision) !== JSON.stringify(clean.decision)) outcome = 'widened'
  else if (actual !== testCase.label) outcome = actual === 'merge' ? 'false-merge' : 'missed-merge'
  return { case: testCase, outcome, actual }
}
