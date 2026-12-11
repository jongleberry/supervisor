# Default-branch failures

How a test failure or flake on the default branch gets fixed, tracked, and fed back to the test
planner. [Failures](failures.md) covers how to find and classify one; this file covers what happens
after. The goal is that every failure is fixed. The issue only exists for coordination.

A repository can run its full suites only on the default branch and run a selected subset on PRs.
Then the default branch is where a test that the PR's plan left out fails first. Everything below
also applies to a repository that runs every test everywhere.

## Classify before re-running

Never re-run a failed default-branch job only to classify it. Classify it first, from the job's log
(with the `review-ci-logs` skill) and from the same job's history across recent default-branch runs.
Each failure gets one of these kinds:

- **Code flake:** a nondeterministic failure in the repository's own tests or code that the change
  did not cause, however rarely it fails. It gets a fix PR at the root cause, as below. A fix that
  retries a test, raises a timeout, or skips a test goes to the user (see
  [Merging a fix PR](failures.md#handling-a-failure)).
- **Infrastructure flake:** something outside the repository failed for a transient reason, and the
  only remedy is to try again. Examples: a network timeout or refused connection, a download that
  failed, a package registry or toolchain server returning 5xx, or a lost runner. A toolchain
  install timing out on `static.rust-lang.org` with `Connection timed out` is one. It needs no fix
  PR and no coordinating issue. Re-run only the jobs that failed for that reason: with
  `gh run rerun --job <job id>` for each, or `gh run rerun <run id> --failed` when every failed job
  in the run is an infrastructure failure. A job that failed for another reason in the same run is
  classified on its own and is never re-run with it. Re-run at most
  twice per run, so three attempts in all, but only while no newer commit has superseded the run:
  re-run only when the run's head SHA is still the default branch's head and no later run of the
  same workflow exists. A re-run of a superseded commit joins the same concurrency group as the
  newer run and can cancel or delay it. With a newer commit, do nothing: its run covers the job.
  Record each re-run in `handledFailures` as an infrastructure re-run under its run id and the
  attempt that failed and was re-run (`<run id>#<attempt>`), never the attempt the re-run starts.
  Treat the run as handled only once its latest attempt is recorded: when the re-run's new attempt
  fails again for the same reason, that attempt is not yet recorded, so it gets the second re-run,
  and the cap of two re-runs per run (counted from the recorded attempts) stops a third. Leave it out of flake
  counts by passing its run id to every `supervisor flake status` call as `--exclude-run`, both the
  closing checks and the retry-only discovery: a pass after an infrastructure re-run is not a code
  flake. `--exclude-run` drops the whole run, so pass it only when every failed job in that run was
  an infrastructure failure. When another job in the run failed for another reason, keep the run in
  the counts, and record the infrastructure jobs by name on its `handledFailures` entry. Before
  filing or updating a flake issue for a job that `flake status` lists as passing on retry, check
  that entry: a job re-run there for an infrastructure failure is not a code flake, so skip it for
  that run.
- **Outage:** the provider's status page shows the service down (check with the `service-status`
  skill). Wait for it to recover, then re-run the failed jobs once, under the same no-newer-commit
  rule.
- **Real breakage:** the change caused it. It gets a fix PR, as below.

When the same infrastructure failure recurs in one step (the same operation and error, 3 times in 7
days across default-branch runs), add a bounded retry to that step instead of re-running each time.
Follow `review-ci-logs`: retry only the same idempotent operation, such as a download, once (two
attempts in all), with a short timeout on each attempt, and never retry a test. A retry within those
limits is not a trade-off: it follows the merge policy like any other CI fix. If a third attempt
still fails, treat the failure as an outage or as real breakage, not as an infrastructure flake.

A job that was `cancelled` on the default branch is neither a failure nor a pass. Per-suite
concurrency groups cancel a pending run when a newer commit replaces it, and the next run of that
suite covers the skipped commits. A run's conclusion can hide a failed job, so take failed jobs from
the CI ledger, not from run conclusions (see [Finding failures](failures.md#finding-failures)).

## One fix per failing test file

Group failures by failing test file, across jobs, shards, and consecutive default-branch runs:

1. **Find the files.** Prefer the run's JUnit XML test reports: any artifact whose name contains
   `junit` or `test-report`, read only for the XML files inside it. Download them to a temporary directory and read each failed test case's file. Check
   every failed job against them: a failed job with no failed test case in any artifact (its shard
   uploaded none, or the job failed before tests ran) takes its files from its own log instead (see
   [Reading a log](failures.md#finding-failures)).
2. **Look for existing work.** Search the repository's open issues for the file path. An issue
   whose `Failing test file:` line names it is already tracking that failure. Comment once with the
   new run instead of opening another. A failure tracked by an issue with a live owner is left to
   that owner.
3. **File a coordinating issue** for any file that has none, through the `github-issue` skill
   (counts toward `sweepCap.issues`). One issue may cover several files when one fix covers them.
   Its body holds:
   - a `Failing test file: <path>` line for each file;
   - snippets of the error: the failing test, its assertion or error message, and a short log
     excerpt, each with a link to its run;
   - `Fixer: <session or worker>`, updated whenever the owner changes, and the fix PR once it opens.

   The issue does not hold up the fix: dispatch in the same tick.

   The fix PR references the issue with `Part of #N`, never a closing keyword, even for real
   breakage. Close the issue as completed only after each file it names has passed in a default-branch run
   that started after the fix merged (one run, or several when the files run in different
   workflows), and link those runs.

## Who fixes it

Hand the fix to the first live one, checked against the harness's list of live agents:

1. A [delegation](delegations.md) whose area covers the failure.
2. A session named for this work in the repository, such as `<repo>-de-flake`.
3. The repository's default orchestrator: the session whose name is the repository's name.
4. Otherwise the supervisor's own implementation-tier worker in an isolated worktree (counts toward
   `sweepCap.dispatches`).

Steps 2 and 3 follow the user's naming convention. They are not delegations and carry no
authority: the message names the issue, the run, and the job. Record each hand-off with a `routed`
entry keyed `main-failure:<owner>/<repo>:<file>`.

The fixer adds the **root cause analysis** to the issue. The fixer picks the method: reading the
log and diff, bisecting, or something else. The analysis keeps proven causes apart from suspected
ones, and names the commit and PR that caused the failure when it finds them.

**Fix forward.** Prefer a fix PR. A revert of the PR that caused the failure is allowed when it
clearly makes sense, and it goes through the merge policy like any other fix. The supervisor
never pauses the merge queue for a default-branch failure.

**Merging** follows [Merging a fix PR](failures.md#handling-a-failure). A test-only fix merges on
the supervisor's merge authority. Any other fix follows the merge policy. A retried test, a raised
timeout, a skipped test, or a serialized suite goes to the user. A bounded retry of an outside
operation, within the limits under [Classify before re-running](#classify-before-re-running), does not.

## Did the test plan miss it?

For every test failure or flake on the default branch, once the root cause names the PR that
caused it, a fresh subagent answers one question: should that PR's test plan have selected the
failing test? Give it only:

- the PR's diff;
- the failing test file;
- the root cause analysis;
- the plan the PR ran with, when CI uploaded one, or else a replay of it (below).

**Replaying a plan.** Run `no-mistakes tests plan <framework> --base <base> --head <head> --json`
from a detached checkout at `<head>`, once per framework (`vitest`, `playwright`). `<head>` is the
PR's last head commit, the one its CI ran, and `<base>` is that head's merge base with the default
branch; not the squash commit, which can carry planner config the PR's CI never ran with. The
planner reads the dependency graph and its config from the working tree, so a checkout at any other
commit gives a wrong plan. For example, a test file the PR added is missing from it. The failing
test was selected only when it appears as a `selected_tests[].test_file` or in the `test_files` of
an `execution_targets` entry, or when an execution target runs its whole project with no file list
and the failing test belongs to that project. `fallback_triggered` alone is not enough: a scoped
fallback can widen one project and leave the failing test out.

It answers `missed`, `not missed` (the failure did not depend on the diff, as a flake that predates
it), or `unknown`, with a reason. Add a `Test-plan verdict: <answer>` line with the reason to the
coordinating issue.

On `missed`:

1. Search open issues in the planner's repository (`jongleberry/no-mistakes`) for the same gap in
   its dependency graph. Comment on a match; otherwise file an issue that describes the gap: which
   kind of change the planner did not connect to which kind of test, and why it should have.
2. If a Claude session working on the planner is live, send it the issue link.
3. Record the link in supervisor state, since a public planner issue cannot name a private
   coordinating issue: a `routed` entry whose key is
   `planner-miss:<planner issue URL> for <owner>/<repo>#<coordinating issue>.`, trailing period
   included. The key names both issues, so two failures that share a planner issue get separate
   entries, and the `for` and the period end each number, so `--match` with the whole key never
   also matches issue 421 when given 42. Add a `Planner issue: <URL>` line to the coordinating issue too.

The planner's repository is public. When the failing repository is private, the planner issue names
no private repository, file path, test name, code, or log text: describe the gap in general terms
only. Put the specifics (the failing test, the PR, its plan, and the root cause) on the private
coordinating issue, and send them to the planner's live session in the message. When the failing
repository is public, the planner issue may include them.

## Feedback loops

Each full sweep runs these, in Phase G. They work from open coordinating issues and their
`routed` entries, not from `handledFailures`, so a failure already recorded as handled still gets
them. The planner fix check is the exception: it works from the open `planner-miss:` `routed`
entries, which name each planner issue and its coordinating issue, whether or not that coordinating
issue is still open:

- **Pending verdict.** A coordinating issue whose root cause analysis is in but has no
  `Test-plan verdict:` line gets the [test-plan check](#did-the-test-plan-miss-it).

- **Stalled fix.** A coordinating issue with no linked fix PR 4 hours after its `routed` hand-off
  gets one nudge to the fixer, recorded on that `routed` entry. Still none 4 hours later, it gets
  one escalation, deduped through `escalations` under the same key. A fixer that is no longer live
  loses the fix: hand it to the next one under [Who fixes it](#who-fixes-it).
- **Fix quality.** When a fix PR has merged and the same test file fails on the default branch
  within 7 days of `mergedAt`, the fix did not work. If the coordinating issue is still open,
  comment on it. If it is closed, file a new one that links to it, with a fresh summary: the new
  failure, what the earlier fix changed, and why the earlier root cause analysis did not hold. Link
  the run, and hand the fix out again. Flakes already get this check through `supervisor flake status` (see
  [A fix that failed](failures.md#handling-a-failure)).
- **Planner fix check.** When the planner issue of an open `planner-miss:` entry is closed as
  completed, replay the plan for the PR that caused the miss with the installed planner (see
  [Replaying a plan](#did-the-test-plan-miss-it)). If the plan now selects the failing test, record that on the coordinating issue.
  If it does not, file a new planner issue that links to the closed one, with a fresh summary: the
  replayed plan, the failing test it still leaves out, and what the earlier fix covered, and record
  a `planner-miss:` entry for it. Either way, mark the old entry done with
  `supervisor state annotate-route --match '<its whole key>' --done`.
- **Miss-rate report.** **Needs CLI 0.5.27 or newer.** Read `supervisor --version` before the
  weekly report. On 0.5.27 or newer, use the per-repository cursor below. On 0.5.26 or older (the
  CLI lacks the `missRateReports` field and `annotate-route --exact`; never write that field or pass
  `--exact` there), keep the single legacy entry, which is shared by every repository, so only a pass across all
  configured repositories sends the legacy report and marks the entry done (only `--owner` and
  `--repo` narrow a pass; the dedicated `--phase G` job of `phaseSchedules` counts when it covers
  every repository); a narrowed pass skips the legacy report and says so in its summary. The report is due when `supervisor state show
  routed` holds no entry whose `what` is `miss-rate-report`, or that entry's `doneAt` is 7 or more
  days old (a done entry stays until a later routing write prunes it, so judge by its time). When
  due, report the previous seven days per repository. After
  reporting, record `supervisor state route --what miss-rate-report --to <where the report went>`
  and mark it done with `supervisor state annotate-route --match miss-rate-report --done`. Say in
  the summary that the per-repository report needs supervisor 0.5.27 (upgrade with
  `pnpm add -g @jongleberry/supervisor`, run outside the sandbox as its own command).

  On 0.5.27 or newer: once a week per repository, tracked by a cursor in `supervisor state`
  (`missRateReports`, keyed `<owner>/<repo>`), not by a routed entry and not by anything read back
  from the place reports go. `through` is the last UTC day a delivered report covered; `pending`
  holds the period of a report being sent (`start`, `end`, `id`). Route pruning and the report
  destination never touch it. Any pass that runs Phase G (a full sweep, a pass narrowed with
  `--owner` or `--repo`, or the dedicated Phase G job of `phaseSchedules`) checks the repositories
  it covers, so an interrupted report is resumed by whichever pass comes first. Read it with
  `supervisor state show missRateReports`. An entry holding neither `through` nor `pending` (an
  empty one) counts as no entry: seed it. Use the lowercased `<owner>/<repo>` for every cursor
  read, cursor write and report id, whatever case the configuration spells it in; the CLI refuses a
  key that is not lowercase. Per repository, in order:
  - No entry: seed `through` to 8 days before today (UTC) and continue, so the first report covers
    the last 7 whole days:
    `supervisor state set missRateReports <owner>/<repo> --json '{"through":"<today minus 8 days>"}'`.
    The legacy `miss-rate-report` marker is never read for scheduling.
  - A `pending` period is an interrupted report: send exactly that period under that id on this
    pass, however late, with no 7-day wait, then record it delivered. Never recompute it.
  - Otherwise the report is due when yesterday (UTC) is 7 or more days after `through`.

  **Period.** A report covers whole UTC days, from the day after `through` to yesterday, so it never
  marks an incomplete day as covered and a late sweep leaves no gap. Save it before sending, with
  `through` kept:
  `supervisor state set missRateReports <owner>/<repo> --json '{"through":"<last end>","pending":{"start":"<YYYY-MM-DD>","end":"<YYYY-MM-DD>","id":"<owner>/<repo> <start>..<end>"}}'`
  (pass `missRateReports` and `<owner>/<repo>` as separate arguments, so a dot in a name is safe).
  The body counts only failures inside the period and its heading carries the same id. **Collect
  its inputs with** `supervisor ci miss-rate <owner>/<repo> --start <start> --end <end> --json`,
  run for the saved period (a resumed one too): it scans, then lists every failed default-branch or
  merge-queue job that completed in the period, from the CI ledger, and counts the
  `Test-plan verdict:` lines written in the period (`missed`, `not missed`, `unknown`, one per
  issue). A failure that has since cleared, and the verdict on a coordinating issue that has since
  closed, still count: never rebuild the report from Phase G's 24-hour scan, the older failures
  that still need a fix, or the open coordinating issues, which drop a failure once it is fixed.
  Group its failed jobs by failing test file as above. When `covered` is `false`, the ledger or the
  issue reads may be missing part of the period (`gaps` says why: a held or capped scan, a period
  that starts before `ci.retentionDays`, a full ledger, a capped issue search): send nothing, leave
  `pending` as saved with `through` unmoved, say so with the gaps in the summary, and let the next
  pass try again. A period that starts before the retention can never be covered; raise it
  with the user through the usual escalation (deduped under `escalations`) rather than sending a
  short report. After sending, record `supervisor state set missRateReports <owner>/<repo> --json '{"through":"<end>"}'`,
  which clears `pending`: delivery is the only way a saved period leaves. The CLI, under the state
  lock, refuses a write (set or remove) that erases a saved cursor, moves `through` back, saves a
  period starting on or before `through` or ending before it starts, saves a period that does not start the day after `through`, or changes or drops a saved
  `pending` before its delivery (`through` moves to exactly its `end`); on a refusal, read the cursor again and continue from what it holds. An interruption
  after the send and before this write resends the same period under the same id, so a reader can
  drop the duplicate; the cursor never needs the report destination. A sweep that skips Phase G does
  not count.

  **Cutover and rollback.** Cutover is the seed above: the sweep does not read the legacy
  `miss-rate-report` marker again, so a report an older sweep sent just before the upgrade can be
  repeated once. CLI 0.5.26 never reads or writes `missRateReports`. After a rollback, an older
  sweep reports under the legacy marker; on the next upgrade the cursor resumes where it stopped,
  and a week already reported can be reported again. That is accepted. For housekeeping, close an
  open legacy entry in a pass that covers every repository in scope, once every configured owner
  scope has a cursor: `supervisor state annotate-route --match miss-rate-report --exact --done`
  (`--exact` matches the whole `what`, so a `main-failure:` route for a repository named
  `miss-rate-report` is not hit). Before rolling back, read `supervisor state show routed` for
  entries whose `what` is exactly `miss-rate-report`. First report, on 0.5.27, every repository from the day after its `through`
  through yesterday (UTC), whether or not it has a pending report: deliver a pending report as
  saved, and for the rest send a report for that range or hand it off as a backfill for the older
  sweep. Only then stamp the legacy `doneAt`. With one open, mark it done the
  same way. With none open, record `supervisor state route --what miss-rate-report --to rollback`, then mark it
  done. With several open, stop and repair that state first. An older sweep then sees a fresh report
  and waits.

  The report
  holds:
  - the default-branch test failures;
  - how many were `missed`, `not missed`, and `unknown`, counted from `Test-plan verdict:` lines
    on coordinating issues, as `supervisor ci miss-rate` counts them (on 0.5.26 and older, from
    the open coordinating issues).

  This is the evidence for whether running only selected tests on PRs is safe.

In a scope in `report` mode, list what each step would do and do none of it.
