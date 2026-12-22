import { DEFAULT_CI_RATE_LIMIT_FLOOR, DEFAULT_CI_RETENTION_DAYS } from '../config/defaults.js'
import { MAX_JOB_READS } from '../ci/scan.js'

export const CI_HELP = `Usage: supervisor ci ingest [--json]
       supervisor ci scan <owner>/<repo> [--floor <n>] [--json]
       supervisor ci miss-rate <owner>/<repo> --start <day> --end <day> [--json]

Keeps the CI job-outcome ledger, <stateDir>/ci-ledger.json, that "supervisor flake status" reads.
One row per job of a completed run attempt: repository, workflow, job, run id, attempt, head SHA,
branch, conclusion and completion time. Rows are keyed by (repository, run id, attempt, job), so
it does not matter whether the relay or the scan writes a row first. Once a scan records an attempt
as all green, its successful job rows are folded into that one row. Rows older than
ci.retentionDays (default ${DEFAULT_CI_RETENTION_DAYS}) are pruned. Above 50,000 rows, the oldest runs go first.
Runs completed in the last 9 days are spared unless they alone exceed the 150,000-row limit.
The file also holds the relay cursor and one scan cursor per repository.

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

miss-rate: the inputs of one weekly miss-rate report, for the saved UTC period --start..--end (both
days included). It runs a scan first, then lists every failed default-branch or merge-queue job
that completed in the period, from the ledger, so a failure that has since cleared still counts. It
also counts the "Test-plan verdict:" lines (missed, not missed, unknown) written in the period on
coordinating issues, open or closed, one per issue: the newest line wins; only OWNER, MEMBER and COLLABORATOR authors count. Issues come from a
search bounded by "updated since --start" (at most 2 pages) and comments from a read bounded by
"since --start" (one page each). "covered" is false, and "gaps" says why, when any of that may be
incomplete. When the period starts before ci.retentionDays allows or the ledger evicted runs on
or after the start, "uncoverable" is true and "permanentGaps" lists those reasons. Deliver the
saved id as uncoverable with those gaps and no miss-rate figure, then advance through its end.
With only temporary gaps (a held, budget-limited or capped scan, an incomplete issue search or
a capped read), keep the period pending and retry.

Exit codes:
  0  Done, or the scan was held
  1  A gh call, the relay or the config failed
  2  Usage error

Options:
  --floor <n>   Hold the scan below this many remaining core calls (scan only)
  --start <day> First UTC day of the period, YYYY-MM-DD (miss-rate only)
  --end <day>   Last UTC day of the period, YYYY-MM-DD (miss-rate only)
  --json        Print one JSON object
  -h, --help    Show help
`
