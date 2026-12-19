import type { ClassifierResult } from '../policy/types.js'
import type { LogEntry, LogRule } from './entry.js'

/** The answer a classifier gave, whichever field holds it. */
function answer(result: ClassifierResult): string {
  const given = result.value ?? result.level ?? result.severity
  if (given !== undefined) return String(given)
  return result.outputs ? JSON.stringify(result.outputs) : result.status
}

function ruleText(rule: LogRule): string {
  const override = rule.overrideIndex === null ? '' : ` [override ${rule.overrideIndex + 1}]`
  const missing = `no result for ${(rule.missingClassifiers ?? []).join(', ')}`
  let note = ''
  if (rule.stoppedAtOverride) note = ` [stopped at override ${rule.stoppedAtOverride}: ${missing}]`
  else if (rule.missingClassifiers) note = ` [rule condition not read: ${missing}]`
  const verdict = rule.verdict ? ` -> ${rule.verdict}` : ''
  return `${rule.purpose} (${rule.sourceFile})${verdict}${override}${note}`
}

/**
 * Text from a pull request (a diff line in a blocker, a classifier reason) is shown with every
 * control character escaped, so it cannot move the cursor or recolor an operator's terminal.
 */
function visible(line: string): string {
  return line.replace(/\p{Cc}/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

/** One entry as a few lines of text. */
export function formatEntry(entry: LogEntry): string {
  const { nextStep } = entry
  const recorded =
    entry.recorded === undefined ? '' : entry.recorded ? ', recorded' : ', not recorded'
  const lines = [
    `${entry.at} ${entry.outcome} ${entry.pr} ${entry.head} (${entry.source}${recorded})`,
  ]
  if (nextStep === undefined) {
    lines.push(`  held by a stack readiness check (not a policy decision): ${entry.hold}`)
  } else {
    const reason = 'reason' in nextStep && nextStep.reason ? `: ${nextStep.reason}` : ''
    lines.push(`  next step: ${nextStep.action}${reason}`)
    if (entry.policyAction !== nextStep.action) lines.push(`  policy alone: ${entry.policyAction}`)
  }
  for (const rule of entry.rules) lines.push(`  rule: ${ruleText(rule)}`)
  for (const [name, result] of Object.entries(entry.classifiers)) {
    const why = result.reason ? `: ${result.reason}` : ''
    lines.push(`  classifier ${name}: ${answer(result)}${why}`)
  }
  for (const hit of entry.clearedHits) {
    const line = hit.line === undefined ? '' : `:${hit.line}`
    lines.push(
      `  cleared hit ${hit.rule} at ${hit.file}${line}${hit.reason ? `: ${hit.reason}` : ''}`,
    )
  }
  for (const seat of entry.seats) {
    const filled = seat.filledBy.length > 0 ? seat.filledBy.join(', ') : 'nobody'
    lines.push(
      `  seat ${seat.count} from [${seat.from.join(', ')}]: ${filled}, ${seat.remaining} remaining`,
    )
  }
  if (nextStep?.action === 'collect_classifiers') {
    lines.push(`  waiting for classifier results: ${nextStep.missing.join(', ')}`)
  }
  if (entry.uncoveredFiles.length > 0) lines.push(`  uncovered: ${entry.uncoveredFiles.join(', ')}`)
  if (entry.unapprovedFiles) lines.push(`  not approved: ${entry.unapprovedFiles.join(', ')}`)
  for (const blocker of entry.blockers) lines.push(`  blocker: ${blocker}`)
  for (const warning of entry.authorOnlyWarnings) lines.push(`  author-only: ${warning}`)
  const shepherd = `${entry.readiness.action} (${entry.readiness.ready ? 'ready' : 'not ready'})`
  lines.push(
    `  pr-shepherd: ${shepherd}${entry.readiness.summary ? `: ${entry.readiness.summary}` : ''}`,
  )
  return `${lines.map(visible).join('\n')}\n`
}
