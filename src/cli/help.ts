export const HELP_TEXT = `Usage: supervisor <command> [options]

Commands:
  auth check <owner>/<repo> <login> [--json]
                                       Check live whether a user may run comment commands on a repo
  config validate [path]               Validate a config JSON file (uses normal config lookup)
  policy explain <dir> [path] [--supervisor-policy]
                                       Explain policy rules for a repo or path
  policy check <owner>/<repo> <pr> [--dir <d>]
                                       Read a PR from GitHub and evaluate it against policies
  policy check [--dir <d>] --input <f> Evaluate a written input file against policies
  policy log [--since <iso>] [--repo <o/r>] [--pr <o/r#N>] [--outcome <o>] [--json]
                                       Print the merge-policy decision log
  policy classify-prepare <owner>/<repo> <pr> --dir <d> --out <o>
                                       Write the input file for each repo/<name> classifier
  policy classify-answer --out <o> --name <n> --reply-file <f>
                                       Check one classifier reply, then write it to its answer path
  policy classify-collect --out <o> [--reviewer <a>]
                                       Check answers, map final review, and write classifier results
  diff <owner>/<repo> <pr> [--json]    Print a PR's whole diff, read with local Git
  diff-check <owner>/<repo> <pr> [--check <c>] [--json]
                                       Scan a PR diff for always-human hits and test trade-off questions
  diff-check --diff <file>             Scan a unified diff file the same way
  diff-questions <owner>/<repo> <pr> | --diff <file> [--json]
                                       List the questions a diff raises for a small classifier
  flake status <owner>/<repo> --workflow <f> [--job <n>] [--exclude-run <id>]... [--json]
                                       Scan, then read a flaky job's status from the CI ledger: green runs
                                       since its last failure or pass-on-retry, and whether it may close;
                                       without --job, the jobs that passed on retry
  ci ingest [--json]                   Append relay workflow_job events to the CI ledger
  ci scan <owner>/<repo> [--floor <n>] [--json]
                                       Fill the CI ledger from run history, holding when quota is low
  ci miss-rate <owner>/<repo> --start <day> --end <day> [--json]
                                       Failures and test-plan verdicts of a report period; covered says if complete
  prepush [--range <a>..<b>]         Scan outgoing commits for private names, emails, hostnames
  prepush install                      Install the git pre-push hook
  merge record|stack|records [options] Record a merge before it is made, or list the records
  state <subcommand> [options]         Update the loop's state.json (see: supervisor state --help)
  wait [--advance]                     Wait for events of every owner that need action
  stop [--loop] [--reason <text>]      Set the stop switch; --loop stops only the loop, not merges
  stop --status [--loop]               Report the switches (exit 3 for the stop file; --loop: either)
  takeover --from <target> [--dry-run] Move the loop here over SSH
  resume [--loop]                      Clear both switches, or with --loop only the loop-only one
  preflight [--json] [--enforce-scope <owner>...]
                                       Check supervisor, config, gh, pr-shepherd, hook-harness, stop, and labels
  repos [--owner <owner>] [--json]     List the repositories the config selects (archived ones dropped)
  repos --check <owner>/<repo>         Check live that a repository is not archived; exit 1 if it is
  git-locks [--remove-safe] [--json]   List .git/*.lock files in configured checkouts; remove stale ones
  session-ids [--json]                 Print this session's ids (harness, herdr pane, machine) for pr_create/pr_update
  pr list <owner>/<repo> [--json]      List open PRs carrying a supervisor provenance section
  pr ownership <owner>/<repo> --sessions <f> [--apply-taxonomy --pr <N>...] [--json]
                                       Report PRs whose owner session is stale, unknown or unowned, and
                                       milestone/project drift from the closing issue
  pr audit <owner>/<repo> <pr> [--json]
                                       Report open issues and milestones a PR's description leaves out
  pr validate|create|update --input <file>
                                       Check or write a PR's title, description and provenance section
  mcp                                  Start the stdio MCP server

Options:
  -h, --help                           Show help
  -V, --version                        Show version
`
