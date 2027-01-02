import { discoverPolicies, selectRulesForFile } from '../policy/discover.js'
import { loadLayeredPolicies } from '../policy/layers.js'
import type { PolicyFile } from '../policy/types.js'
import { runPolicyLog } from './policy-log-cmd.js'
import { runCheck } from './policy-check.js'
import { runClassify } from './policy-classify.js'
import { requiredAlwaysHumanFromConfig } from '../config/policy.js'
import { formatPoliciesOverview, formatRuleSummary } from './policy-format.js'
import type { CliIo } from './run.js'

const POLICY_HELP = `Usage:
  supervisor policy explain <dir> [path] [--supervisor-policy] [--repo-dir <checkout>]
  supervisor policy check <owner>/<repo> <pr> [--dir <dir>] [--supervisor-policy] [--json]
                          [--classifiers <json>] [--print-input] [--repo-dir <checkout>]
                          [--classifiers-unavailable <names>] [--fields <names>]
  supervisor policy check [--dir <dir>] --input <json> [--supervisor-policy] [--json]
                          [--repo-dir <checkout>] [--fields <names>]
  supervisor policy log [--since <iso>] [--repo <owner/repo>] [--pr <owner/repo#N>]
                          [--outcome merge|person|blocked|closed|pending|held] [--json]
  supervisor policy classify-prepare <owner>/<repo> <pr> [--dir <dir>] --out <out dir>
                          [--supervisor-policy] [--repo-dir <checkout>] [--fields <names>]
  supervisor policy classify-answer --out <out dir> --name <classifier> --reply-file <file>
  supervisor policy classify-collect --out <out dir> [--reviewer <account>]

classify-prepare reads the pull request's head with \`gh api\` and its diff with local Git, finds the repo/<name>
classifiers the policies in <dir> name (--dir resolves as for check), and writes for each one input file <out dir>/<name>.md
(its question and the diff, nothing else about the pull request) and the path its answer goes to.
It prints <out dir>/manifest.json, and sets codeReview: true when any policy names
claude/code_review. A classifier whose definition cannot be loaded is listed with its error and gets
no input file. If a complete UTF-8 input (question and diff fences included) exceeds 256 KiB,
classify-prepare records an error and skips that file. classify-collect preserves the error,
and policy check escalates to a person even when the policy would merge.
A diff that cannot be read whole fails the command.
An agent answers each input file with one JSON object, {"<output>": <value>, ...}.
The reply is first written with a file-writing tool to a file inside <out dir>, never put in a
shell command. classify-answer reads that --reply-file (it must be inside <out dir>), checks it
against the outputs the named classifier's definition allows (from <out dir>/manifest.json) and,
only when it is allowed, writes the same bytes to the answer path. A reply that is not allowed, a
file outside <out dir>, or a name the manifest does not list exits 1 with the reason and writes
no answer. classify-collect checks each answer against the outputs the definition allows,
maps the newest final review of the head by --reviewer (or finalReview.reviewer in config) to
claude/code_review when codeReview is set, writes the valid results to <out dir>/classifiers.json
for check --classifiers, and prints its path. An answer or final review that is missing, untrusted
or not allowed is left out, with the reason on stderr; for a built-in question it is recorded as an
error instead, which sends the pull request to a person. It exits 1, writing nothing, when the
pull request has a new head since classify-prepare.

check <owner>/<repo> <pr> reads the pull request from GitHub with \`gh api\`: its current head,
changed files, authors and approvals of that head. It evaluates the policies in <dir>,
then asks pr-shepherd (read-only: it changes nothing on GitHub) whether it would merge that
head. The next step is merge only when the policy allows it and pr-shepherd says the head is
ready. When the policy allows the merge but pr-shepherd does not, the next step is shepherd:
run pr-shepherd on the pull request. A pending check needs no person. When the verdict approves
and every unmet seat names only bots, the next step is request_review: request a final review of
the head. An unmet seat a person or team can fill, a verdict that does not approve, and a blocker,
such as a draft or a closed pull request, escalate. When only a rule listed in
mergeAuthority.shadowRules would let the head merge, the next step is shadow: it exits 1 and
nothing merges.

check also reads the pull request's diff and runs \`supervisor diff-check\`'s always-human and
test trade-off checks. Always-human hits escalate. A change to tests or test configuration raises
narrow questions for a small classifier, and only a "no" to each one clears it. A diff that cannot be read whole is a blocker too.

When --dir is omitted, check and classify-prepare resolve the policy from the supervisor configuration
($SUPERVISOR_CONFIG, else .supervisor.json in the current directory, then ~/.supervisor.json if absent): mergeAuthority.policy
resolved against the config file's real path (as the supervisor policy), and—unless --repo-dir is
passed—<checkoutRoot>/<repo> from the matching scope when that directory exists. Passing --dir
explicitly skips resolving the policy directory and checkout from the config (no implicit
layering), but the diff is still read in that checkout; the config's mergeAuthority.requiredAlwaysHuman floor still applies when
--supervisor-policy or --repo-dir is given, mergeAuthority.shadowRules always applies, and
explicit values always win.

pr-shepherd reads its .pr-shepherdrc.yml from the target repository's checkout (--repo-dir, else
the configured checkout when --dir was omitted, else the current directory).

  --dir <dir>           Policy directory (default: mergeAuthority.policy from config). Passing it
                        explicitly skips resolving the policy directory and checkout from config;
                        the diff is still read in <checkoutRoot>/<repo> without --repo-dir.
  --classifiers <json>  Classifier results to evaluate with: {"<name>": {"status": ...}}.
                        Without it no classifier has a result.
  --classifiers-unavailable <names>
                        Comma-separated classifiers (repeatable) that no eligible read-only agent
                        can answer: a collect_classifiers step waiting on one becomes escalate.
  --print-input         Print the collected input as JSON and do not evaluate.
  --fields <names>      Print only these fields of the JSON, as a comma-separated list where a.b
                        reads b inside a ("nextStep.action,blockers"). check prints JSON as with
                        --json; classify-prepare prints the manifest this way (the file stays
                        whole). An unknown field is an error naming it.
  --input <json>        Evaluate a written input file instead of a pull request.
  --supervisor-policy   Load the policy directory as the supervisor policy: facts such as
                        pr/repository are allowed, and the config's requiredAlwaysHuman floor
                        applies (check, classify-prepare and explain).
  --repo-dir <checkout> Treat the policy directory as the supervisor policy and add the
                        repository's own .supervisor/approvals.yml files from a default-branch
                        checkout. Also the directory pr-shepherd reads its config from (default
                        when --dir is omitted: <checkoutRoot>/<repo> from config when present,
                        else current directory).

log prints the decision log, <stateDir>/policy-log.jsonl: one entry for every check of a real pull
request that check, merge record or merge stack ran, with the head, next step and
outcome (merge, person, blocked, closed: the pull request was already merged or closed, pending, or held: merge stack held a stack layer on a readiness check), the rules that applied (and the overrides), the
classifier answers and reasons, the seats and who filled them, the blockers and pr-shepherd's answer.
The log keeps the newest 1000 entries; a write failure warns on stderr and never changes the
check's result. check --input and the MCP policy_check tool write no entry. Without stateDir in the
config, check logs nothing.

Exit codes: 0 the next step is merge (or --print-input printed the input), 1 it is not,
2 the pull request, the policies or the input could not be read.
`

async function loadExplained(
  dir: string,
  repoDir: string | undefined,
  io: CliIo,
): Promise<PolicyFile[]> {
  const requiredAlwaysHuman = await requiredAlwaysHumanFromConfig(io.env, process.cwd())
  return repoDir
    ? await loadLayeredPolicies(dir, repoDir, { requiredAlwaysHuman })
    : await discoverPolicies(dir, { supervisorPolicy: true, requiredAlwaysHuman })
}

async function runExplain(args: string[], io: CliIo): Promise<number> {
  const flag = args.indexOf('--repo-dir')
  const repoDir = flag === -1 ? undefined : args.splice(flag, 2)[1]
  const supervisorFlag = args.indexOf('--supervisor-policy')
  if (supervisorFlag !== -1) args.splice(supervisorFlag, 1)
  if (args.length < 1 || args.length > 2 || (flag !== -1 && !repoDir)) {
    io.stderr(POLICY_HELP)
    return 2
  }
  const [dir, targetPath] = args as [string, string | undefined]
  let policies: PolicyFile[]
  try {
    // As for check: --supervisor-policy loads <dir> as the supervisor policy, with the config's floor.
    policies =
      repoDir || supervisorFlag !== -1
        ? await loadExplained(dir, repoDir, io)
        : await discoverPolicies(dir)
  } catch (err) {
    io.stderr(`${(err as Error).message}\n`)
    return 2
  }
  if (!targetPath) {
    io.stdout(formatPoliciesOverview(policies))
    return 0
  }
  const { decidingPolicy, rules } = selectRulesForFile(policies, targetPath)
  if (!decidingPolicy || rules.length === 0) {
    io.stdout(`Path: ${targetPath}\nUncovered (no enforcing policy rule matches).\n`)
    return 0
  }
  const lines = [`Path: ${targetPath}`, `Deciding policy: ${decidingPolicy.path}`]
  for (const rule of rules) {
    lines.push(formatRuleSummary(rule))
  }
  io.stdout(`${lines.join('\n')}\n`)
  return 0
}

export async function runPolicyCommand(args: string[], io: CliIo): Promise<number> {
  const [subcommand, ...rest] = args
  if (subcommand === 'explain') return await runExplain(rest, io)
  if (subcommand === 'log') return await runPolicyLog(rest, io)
  if (subcommand === 'check') return await runCheck(rest, io, POLICY_HELP)
  if (subcommand === 'classify-prepare') return await runClassify('prepare', rest, io, POLICY_HELP)
  if (subcommand === 'classify-collect') return await runClassify('collect', rest, io, POLICY_HELP)
  if (subcommand === 'classify-answer') return await runClassify('answer', rest, io, POLICY_HELP)
  io.stderr(`Unknown policy subcommand: ${subcommand ?? '(none)'}\n${POLICY_HELP}`)
  return 2
}
