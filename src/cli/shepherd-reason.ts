import type { StackHandoff } from '../policy/facts-readiness.js'
import { triageSummary, type TriageItems } from './triage-summary.js'

/** The part of a pr-shepherd `status` answer that explains a non-merge action. */
export interface ReasonSource {
  /** pr-shepherd's action. */
  action: string
  pr: number
  repo: string
  log?: string
  mergeRequirements?: { stack?: { number: number; size: number; position: number } }
  triage?: TriageItems & { instructions?: string[] }
  escalate?: { suggestion: string }
}

const MAX_INSTRUCTION = 240
/** The reason's first words when pr-shepherd refused only because the layer is in a native stack. */
export const HANDOFF = 'native stack handoff:'
/**
 * pr-shepherd 3.2.0's two stack-routing instructions (`commands/iterate/merge-state.mjs`), matched
 * as whole sentences from the start of the text, so a branch name or other repair text that merely
 * contains `merge-through` or `gh pr merge` never matches.
 */
const ROUTING_NOTE =
  /^PR #\d+ is layer \d+ of \d+ in native stack #\d+; do not run `gh pr merge` for this layer\.$/
const ROUTING_RUN =
  /^Run `[^`]+` to merge this layer and the unmerged layers below it, never a layer above it\./
const isRouting = (text: string): boolean => ROUTING_NOTE.test(text) || ROUTING_RUN.test(text)

function shorten(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > MAX_INSTRUCTION ? `${line.slice(0, MAX_INSTRUCTION - 3)}...` : line
}

/**
 * Set only for the one-PR stack refusal by itself: pr-shepherd's `triage` with no triage item and
 * its stack-routing sentence. Any triage item next to it is work to do first, so it is not one.
 */
export function stackHandoff(answer: ReasonSource): StackHandoff | undefined {
  const { stack } = answer.mergeRequirements ?? {}
  if (stack === undefined || answer.action !== 'triage' || answer.triage === undefined) return
  if (triageSummary(answer.triage) !== undefined) return
  if (!(answer.triage.instructions ?? []).some((text) => ROUTING_NOTE.test(text))) return
  return { stack: stack.number, layer: stack.position, of: stack.size }
}

/**
 * Why pr-shepherd did not answer `merge`, in one short text: its own log, else its triage items and
 * the first of its triage instructions. A native stack layer names the stack and the stack merge.
 */
export function shepherdReason(answer: ReasonSource): string | undefined {
  const { stack } = answer.mergeRequirements ?? {}
  const parts = [answer.log]
  if (stack !== undefined) {
    const place = `layer ${stack.position} of ${stack.size} in native stack #${stack.number}`
    if (stackHandoff(answer) !== undefined) {
      // Display text only: the loop routes on the structured `stackHandoff` field, never this.
      const command = `supervisor state merge-stack --pr ${answer.repo}#${answer.pr} --always-human '<text>'`
      parts.unshift(
        `${HANDOFF} ${place}: it merges with its stack through the supervisor's stack procedure (\`${command}\`), never a one-PR merge`,
      )
    } else {
      parts.unshift(place)
    }
  }
  // A missing required check escalates with its names here, not in a log.
  if (answer.escalate?.suggestion) {
    parts.push(`pr-shepherd escalated: ${shorten(answer.escalate.suggestion)}`)
  }
  if (answer.triage) {
    parts.push(triageSummary(answer.triage))
    // pr-shepherd's stack-routing instructions repeat the stack sentence above; any other
    // instruction (a held layer's own fix) stays.
    const first = (answer.triage.instructions ?? []).find(
      (text) => stack === undefined || !isRouting(text),
    )
    parts.push(first === undefined ? undefined : `pr-shepherd's instructions: ${shorten(first)}`)
  }
  const text = parts.filter((part) => part !== undefined && part !== '').join('; ')
  return text === '' ? undefined : text
}
