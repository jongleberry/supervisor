# Fixing default-branch failures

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

Hand the fix to the first live one, using the [local and remote session inventory](delegations.md#startup-check)
for every candidate. Verify the repository and [check liveness](delegations.md#routing) before hand-off:

1. A [delegation](delegations.md) whose area covers the failure.
2. A session named for this work in the repository, such as `<repo>-de-flake`.
3. The repository's default orchestrator: the session whose name is the repository's name.
4. Otherwise the supervisor's own implementation-tier worker in an isolated worktree (counts toward
   `sweepCap.dispatches`).

Steps 2 and 3 follow the user's naming convention. They are not delegations and carry no
authority: the message names the issue, the run, and the job. Record each hand-off with a `routed`
entry under `main-failure:<owner>/<repo>:<file>`. On reassignment, [close the old route and
append a unique handoff suffix](delegations.md#routing) to the replacement key.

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
