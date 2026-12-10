import { triageSummary, type TriageItems } from './triage-summary.js'

/** The part of a pr-shepherd `status` answer that explains a non-merge action. */
export interface ReasonSource {
  pr: number
  repo: string
  log?: string
  mergeRequirements?: { stack?: { number: number; size: number; position: number } }
  triage?: TriageItems & { instructions?: string[] }
  escalate?: { suggestion?: string }
}

const MAX_INSTRUCTION = 240
const STACK_ROUTING = /merge-through|gh pr merge/

function shorten(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > MAX_INSTRUCTION ? `${line.slice(0, MAX_INSTRUCTION - 3)}...` : line
}

/**
 * Why pr-shepherd did not answer `merge`, in one short text: its own log, else its triage items and
 * the first of its triage instructions. A native stack layer names the stack and the stack merge.
 */
export function shepherdReason(answer: ReasonSource): string | undefined {
  const { stack } = answer.mergeRequirements ?? {}
  const parts = [answer.log]
  if (stack !== undefined) {
    const command = `supervisor state merge-stack --pr ${answer.repo}#${answer.pr} --always-human '<text>'`
    parts.unshift(
      `layer ${stack.position} of ${stack.size} in native stack #${stack.number}: it merges with ` +
        `its stack through the supervisor's stack procedure (\`${command}\`), never a one-PR merge`,
    )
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
      (text) => stack === undefined || !STACK_ROUTING.test(text),
    )
    parts.push(first === undefined ? undefined : `pr-shepherd's instructions: ${shorten(first)}`)
  }
  const text = parts.filter((part) => part !== undefined && part !== '').join('; ')
  return text === '' ? undefined : text
}
