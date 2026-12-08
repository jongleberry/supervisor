# Default-branch failures

How a test failure or flake on the default branch gets fixed, tracked, and fed back to the test
planner. [Failures](failures.md) covers how to find and classify one; this file covers what happens
after. The goal is that every failure is fixed. The issue only exists for coordination.

A repository can run its full suites only on the default branch and run a selected subset on PRs.
Then the default branch is where a test that the PR's plan left out fails first. Everything below
also applies to a repository that runs every test everywhere.

## Classify without re-running

Never re-run a failed default-branch job only to classify it. Classify from the job's log and from
the same job's history across recent default-branch runs. A nondeterministic failure that the
change did not cause is a flake, however rarely it fails. Re-running is not a fix, and a fix that
adds a retry goes to the user (see [Merging a fix PR](failures.md#handling-a-failure)).

A job that was `cancelled` on the default branch is neither a failure nor a pass. Per-suite
concurrency groups cancel a pending run when a newer commit replaces it, and the next run of that
suite covers the skipped commits. A run's conclusion can hide a failed job, so read the jobs of
each `cancelled` default-branch run too (see [Finding failures](failures.md#finding-failures)).

## One fix per failing test file

Group failures by failing test file, across jobs, shards, and consecutive default-branch runs:

1. **Find the files.** Prefer the run's JUnit XML artifacts, any artifact whose name contains
   `junit`. Download them to a temporary directory and read each failed test case's file. With no
   such artifact, take the files from the failing job's log (see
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
the supervisor's merge authority. Any other fix follows the merge policy. A retry, a raised
timeout, a skipped test, or a serialized suite goes to the user.

## Did the test plan miss it?

For every test failure or flake on the default branch, once the root cause names the PR that
caused it, a fresh subagent answers one question: should that PR's test plan have selected the
failing test? Give it only:

- the PR's diff;
- the failing test file;
- the root cause analysis;
- the plan the PR ran with, when CI uploaded one, or else a replay of it (below).

**Replaying a plan.** Run `no-mistakes tests plan <framework> --base <base> --head <head> --json`
from a detached checkout at `<head>`, once per framework (`vitest`, `playwright`). For a squash
merge, `<head>` is the merge commit and `<base>` its parent. The planner reads the dependency graph
and its config from the working tree, so a checkout at any other commit gives a wrong plan. For
example, a test file the PR added is missing from it. The failing test was selected when it
appears as a `selected_tests[].test_file`, or when `fallback_triggered` is `true`, which means the
full suite ran.

It answers `missed`, `not missed` (the failure did not depend on the diff, as a flake that predates
it), or `unknown`, with a reason. Add a `Test-plan verdict: <answer>` line with the reason to the
coordinating issue.

On `missed`:

1. Search open issues in the planner's repository (`jongleberry/no-mistakes`) for the same test
   file or the same gap in its dependency graph. Comment on a match; otherwise file an issue with
   the failing test, the PR and its plan, the root cause, and why the plan should have selected it.
   Link it from the coordinating issue.
2. If a Claude session working on the planner is live, send it the issue link.

## Feedback loops

Each full sweep runs these, in Phase G:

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
- **Planner fix check.** When a planner-miss issue in the planner's repository is closed as
  completed, replay the plan for the PR that caused the miss with the installed planner (see
  [Replaying a plan](#did-the-test-plan-miss-it)). If the plan now selects the failing test, record that on the coordinating issue.
  If it does not, file a new planner issue that links to the closed one, with a fresh summary: the
  replayed plan, the failing test it still leaves out, and what the earlier fix covered.
- **Miss-rate report.** In the first full sweep of each week (UTC), when `lastSweepAt` falls in an
  earlier week, report per repository for the previous 7 days:
  - the default-branch test failures;
  - how many were `missed`, `not missed`, and `unknown`, counted from `Test-plan verdict:` lines
    on coordinating issues.

  This is the evidence for whether running only selected tests on PRs is safe.

In a scope in `report` mode, list what each step would do and do none of it.
