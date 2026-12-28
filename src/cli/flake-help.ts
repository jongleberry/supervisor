import { DEFAULT_FLAKE_CLOSE_AFTER } from '../config/defaults.js'

export const FLAKE_HELP = `Usage: supervisor flake status <owner>/<repo> --workflow <file> [--job <name>]
                              [--exclude-run <id>]... [--close-after <n>] [--json]

Reads flake status from the CI job-outcome ledger (<stateDir>/ci-ledger.json). It first runs
"supervisor ci scan" for the repository, which lists new runs of the default branch and the merge
queue and reads jobs only for runs the ledger lacks, and holds below the rate-limit floor (it says
so on stderr and reads the ledger as it is). Relay events filled by "supervisor ci ingest" are in
the same ledger. The workflow is matched by its name, which the scan maps from the file name. The
config's stateDir holds the ledger; with no stateDir, or no config at all, the scan fills a ledger
kept in memory for this one call and nothing is stored.

With --job: the status of one flaky job. Reports the time of the last occurrence (a failed run, or a
pass-on-retry), the green runs since it, whether that count has reached the close threshold, and
every pass-on-retry: a run whose latest attempt passed after an earlier attempt of the same commit
failed. A pass-on-retry is an occurrence, so it resets the green count. A flake issue closes at the
threshold. With no occurrence in the runs read, the count is every green run read.

Without --job: discovery. Reports every job of the workflow that had a pass-on-retry in the runs
read, with its occurrences, so a flake that never ejected a PR is found. It says nothing about
closing, so --close-after is a usage error. Only re-run runs are looked at (a first attempt cannot be a
retry).

Infrastructure outages: this command has no outage feed. Check the provider's status page (the
service-status skill) for the failure time and pass the coinciding runs with --exclude-run; they
are left out of every count.

The threshold is flake.closeAfterGreenRuns in the config ($SUPERVISOR_CONFIG, else
.supervisor.json in the current directory, then ~/.supervisor.json if absent; default ${DEFAULT_FLAKE_CLOSE_AFTER}), unless --close-after is given. A
named config file that is missing, unreadable or invalid is an error.

Exit codes:
  0  Reported (closable or not: read "closable")
  1  A gh call failed, or the config or ledger is unreadable
  2  Usage error

Options:
  --workflow <file>     Workflow file name, such as ci.yml
  --job <name>          Exact job name (a matrix job's name includes its parameters); omit to discover
  --exclude-run <id>    A run id to leave out as an outage; repeatable
  --close-after <n>     Close threshold in green runs, instead of the config (needs --job)
  --json                Print one JSON object
  -h, --help            Show help
`
