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
- **Miss-rate report.** Once a week, report per repository for the previous 7 days. It is due when
  `supervisor state show routed` holds no entry keyed `miss-rate-report`, or that entry's `doneAt`
  is 7 or more days old: a done entry stays in state until a later routing write prunes it, so judge
  by its time, not by whether it exists. After reporting, record a new entry and mark it done with
  `supervisor state annotate-route --match miss-rate-report --done`. A sweep that skips Phase G does not count. The report
  holds:
  - the default-branch test failures;
  - how many were `missed`, `not missed`, and `unknown`, counted from `Test-plan verdict:` lines
    on coordinating issues.

  This is the evidence for whether running only selected tests on PRs is safe.

In a scope in `report` mode, list what each step would do and do none of it.
