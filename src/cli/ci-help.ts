import { DEFAULT_CI_RATE_LIMIT_FLOOR, DEFAULT_CI_RETENTION_DAYS } from '../config/defaults.js'
import { MAX_JOB_READS } from '../ci/scan.js'

export const CI_HELP = `Usage: supervisor ci ingest [--json]
       supervisor ci scan <owner>/<repo> [--floor <n>] [--json]

Keeps the CI job-outcome ledger, <stateDir>/ci-ledger.json, that "supervisor flake status" reads.
One row per job of a completed run attempt: repository, workflow, job, run id, attempt, head SHA,
branch, conclusion and completion time. Rows are keyed by (repository, run id, attempt, job), so
it does not matter whether the relay or the scan writes a row first. Rows older than
ci.retentionDays (default ${DEFAULT_CI_RETENTION_DAYS}) are pruned and the file holds at most 50000 rows. The file also holds the relay
cursor and one scan cursor per repository.

ingest: reads the workflow_job "completed" events of every owner in the config's scopes from the
hook-harness relay, from the stored relay cursor, and appends their rows. It costs no GitHub quota.
Only default-branch and merge-queue rows are kept. A relay gap (history older than the stored
cursor) is reported; "ci scan" covers it.

scan: the sweep's backstop, which fills what the relay missed. It reads "gh api rate_limit" first,
which costs nothing, and holds (exit 0, nothing read, one line saying so) when fewer core calls
than the floor remain: --floor, else ci.rateLimitFloor in the config (default ${DEFAULT_CI_RATE_LIMIT_FLOOR}). Otherwise
it lists the completed runs of the default branch and the merge queue created since its own cursor
for the repository (the first scan goes back ci.retentionDays), about one call per 100 runs. A
first-attempt run that succeeded is recorded green for every job from the listing alone. For any
other run it reads the jobs of each attempt it has not read before, once (even when the relay filled some of
that attempt's jobs), since a completed attempt never changes; a cancelled run is read too, because one of its jobs may still have failed. At most
${MAX_JOB_READS} job reads per scan; the rest wait for the next one.

Exit codes:
  0  Done, or the scan was held
  1  A gh call, the relay or the config failed
  2  Usage error

Options:
  --floor <n>   Hold the scan below this many remaining core calls (scan only)
  --json        Print one JSON object
  -h, --help    Show help
`
