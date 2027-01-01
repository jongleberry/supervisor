# Loop 3: CI failures → flake fixes → merge

When the merge queue ejects a PR, or the default branch goes red, the supervisor finds out why and fixes the cause. It never reruns CI blindly.

[Back to the graph](graph.md)

```mermaid
flowchart LR
  EV[Ejection or failed run] --> DG[Diagnose the first owned error]
  DG -->|the PR's own failure| PRF[Back to the PR's owner]
  DG -->|flake| FL[Flake issue]
  DG -->|outage| OUT[Exclude the runs and skip the fixer]
  FL --> IS[Issue, or update the existing one]
  IS --> FX[Worker writes the fix]
  FX --> TD{Trade-off?}
  TD -->|retry, timeout, skip, serialise| H[Person]
  TD -->|real fix| MG[Merge policy]
  PRF --> RQ[Fix, rebase, re-queue]
```

## Diagnosis

Diagnosis follows the [review-ci-logs](https://github.com/jongleberry/ratchet-stack) skill: find the first error the repository owns, in the failing step, rather than reading whole logs. Each failure is classed as:

| Class                    | Action                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| The PR's own failure     | The PR's owner fixes it, then rebases and re-queues                                                                            |
| Flake                    | Issue, fixer in the same tick                                                                                                  |
| Infrastructure or outage | When a third-party status page reports an outage at the failure time, exclude the runs with `--exclude-run` and skip the fixer |

## Flake status

The supervisor keeps no flake ledger. Flake status is read live from CI history, and a flake issue is the only record.

- Before filing, it checks whether the flake is already tracked.
- A flake issue closes at the threshold, `flake.closeAfterGreenRuns` (default 20): that many green default-branch and merge-queue runs of the job since its last occurrence. `supervisor flake status` reads it from the CI job-outcome ledger (`<stateDir>/ci-ledger.json`), after running `supervisor ci scan` for the repository. The relay fills the ledger from `workflow_job` events (`supervisor ci ingest`); the scan is the backstop that fills what the relay missed. It reads `gh api rate_limit` first, which is free, and holds below `ci.rateLimitFloor` (default 1000); it records a successful run as all green from the run listing alone and reads the jobs of a run attempt at most once. Once an attempt has that all-green row, its successful per-job rows are dropped, so a busy week fits under the row cap; the row then carries the earliest time among them. A scan that hits its page cap leaves a gap, and the answer stays incomplete until no run it left out can still be in retained history. Retention counts completion time, not creation time, so the wait adds three things to the gap's boundary: how long after a run GitHub still allows a re-run, how long that retry can then run before GitHub cancels it, and `ci.retentionDays`. The current numbers are the constants at the top of [src/ci/ledger.ts](../src/ci/ledger.ts). A ledger saved by v0.5.26 or earlier (file `version` 1) may have had a gap cleared under a shorter cutoff, with no boundary left behind, so the first write after an upgrade saves it as version 2 with an `upgradedAt` time, and `supervisor flake status` withholds `closable` until one gap window (with the current `ci.retentionDays`) after it. An older release refuses a version 2 file, so it cannot clear a gap in it. The scan re-lists only a short overlap before its cursor, so a re-run of an older run is seen only through the relay.
- A pass-on-retry counts as an occurrence, never as a fix: a run that failed and then passed on re-run of the same commit resets the count. That way, flakes that never ejected a PR are found too.
- Discovery: `supervisor flake status <owner>/<repo> --workflow <file>` with no `--job` lists every job of the workflow that passed on retry in the ledger, so a flake that never ejected a PR gets an issue. It says nothing about closing.
- A flake fix PR says `Part of #N`, not a closing keyword, so the issue stays open until the threshold is reached. A merged fix with the issue still open is owned: the agent checks the status instead of dispatching another fixer.
- Runs that coincide with a provider outage don't count. The agent checks the provider's status page and passes those runs to the command with `--exclude-run`; there is no outage feed.

## Trade-offs are not fixes

A flake fix that adds a retry, raises a timeout, skips a test, excludes tests from a run (an `exclude`, `testIgnore`, `--deselect`, `--ignore` or `-k 'not ...'`), deletes a test or a test file, or serialises a suite trades coverage for green. `supervisor diff-check` flags these changes in test, test-runner, CI and package files, and `supervisor policy check` runs it. Saved analyzer input under `fixtures/` or `test-cases/` is not scanned for these settings, and a test that moves to another file of the same diff is not a removal (a bare `#[test]` or `@Test` counts as moved only when the same changed lines, declaration and body, are added in another test file). Tests are read with ast-grep in JavaScript, TypeScript, Python, Go, Rust and Java, so a test named in a comment is not one; in other languages a line that looks like a test is matched as text. In Python, Go, Rust and Java, text in a string that looks like a test is still asked about when the hunk may start inside that string or has text the parser could not read. When those parsers have no build for the platform, each block of removed lines in a test file is asked about once, as all the tests in those lines. A flagged fix does not merge on its own: it goes to a person, with the flag as the reason. The exceptions have the answer `uncertain`. Two are timeouts. The first is a new timeout with no earlier value to compare, when its value is readable, or, in a test file, when it is a `timeout` option inside an object argument of an ordinary call (on the same line or the lines above it), such as `createDispatchIo({ timeout: '30m' })`, whatever its value. It applies only with nothing to compare: a changed value still escalates when raised, and a test-framework, runner, hook or config call (`it`, `vi.setConfig`, `beforeEach`, `defineConfig`, `configure*`, `use`) never gets the unreadable-value exception. The second is code the check cannot read. That is a line whose call starts above the hunk, text the parser reports as an error, a number inside an argument of a call with `timeout` in its name (`withTimeout(fn, seconds(60))`), a string that sets a timeout outside a flag (`'PLAYWRIGHT_TIMEOUT=60000 npx playwright test'`), and any timeout in Python, Go, Rust, Java, JSON or TOML. In those files the timeout is read from the tokens of an ast-grep grammar, so a comment or a comparison (`timeout == 30`) is not one. This one applies to a changed value too, and the classifier sees the line it replaced. Neither applies to a file that decides merges, such as the policy. For such a hit `supervisor policy check` asks the built-in `supervisor/timeout-hit` classifier, on Haiku, whether it waits longer than the default, and only a `no` clears it. The classifier also answers `no` for a value the test passes as input to the code under test and does not wait on (a wait the test performs, even through a helper such as `waitFor`, is judged by its length). A `yes`, `unsure` or malformed answer escalates, and a diff with any definite blocker asks nothing.

A retry, skip, serialised suite or exclusion is `uncertain` on a line of JavaScript or TypeScript that the parser reports as an error, and on any line of Python, Go, Rust, Java, JSON or TOML. In Python, Go, Rust, Java, JSON and TOML these too are read from tokens, and the classifier is still asked, because a token does not say whether the setting belongs to the test run or to the code under test. Their text is matched only on a line with text the grammar cannot split into tokens, or when the grammars have no build for the platform. The built-in `supervisor/run-setting-hit` asks Haiku whether the line really does it, and only `sets: no` clears it: the line is a comment, text that is not run, or input data for the code under test. One in JavaScript or TypeScript that the parser can read and one in a file that decides merges still escalate. A `yes`, `unsure` or malformed answer escalates.

A test, CI or package file in any other format, such as YAML, INI or a shell script, is not read line by line. When it gains a line, the built-in `supervisor/settings-file-hit` shows Haiku that file's whole diff once and asks whether any added line retries, skips, excludes or serialises tests, or waits longer. Only `weakens: no` clears it. Haiku's reason is part of the escalation, since the hit names no line. The file goes to a person without a question when it decides merges, when its diff is over 100,000 characters, when a changed line holds a masked secret, or when a line is too long to scan. A change that only moves pinned actions to other commits is not asked about. CI files also go to a person by their path, so a question is rarely asked about one.

On a line the parser could not read, a retry or timeout with a comment after it is asked about even when its value fell or stayed the same, since the number cannot be read apart from the comment. The classifier is shown the line it replaced. When more than one line could be that line, the change escalates. Nearby lines are shown with their comments, each with secrets masked and cut to 200 characters, and the questions say that a comment is not evidence.

The built-in `supervisor/removed-test-hit` asks Haiku once per removal per collection. Only `covered: yes` clears it. Every behavior must still be asserted in the diff or the diff must remove that production behavior. Missing, malformed, negative or uncertain replies block. A deleted test file without a candidate replacement blocks immediately. The classifier reads the whole diff up to 100,000 characters, with secrets masked and no line truncation. Larger diffs block. Always-human secret hits still block independently.

## Cancelling runs

Superseded runs on PR branches may be cancelled without asking. Runs on the default branch are never cancelled.

## Merging

The supervisor merges only once the repository's required checks pass, through [pr-shepherd](https://github.com/jongleberry/pr-shepherd), and only what the [merge policy](merge-policy.md) allows on the current head. A re-queue of the same head after an ejection is covered by the approval that head already has. A new head needs a fresh final review.

## Stacks

- **Merge the whole stack at once,** so one command lands every ready layer. Merge only the ready lower layers when the layers above will clearly take much longer, and say why.
- **Gate every layer.** Each layer a merge would land needs its own final review on its current head. When one layer fails, none above it merge.
- **Read the stack from GitHub each time,** never from a cache, so a new session does not start a rival stack.
- **Cap open layers** (default 10). Beyond the cap, independent work opens as its own PR, and dependent work waits.

## When the default branch breaks anyway

With a merge queue this should not happen. When it does, the cause is usually a skipped queue, a flaky check, or two changes that pass apart and fail together. The supervisor dispatches a forward fix first. It reverts only a merge it made itself, and only when no forward fix is ready within the time two CI runs take. A revert reopens the work as an issue, with the failing run linked.
