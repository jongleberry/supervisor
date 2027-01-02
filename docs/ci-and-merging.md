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

A test change that adds a retry, skips a test, leaves tests out of a run, runs them one at a time, waits longer, removes a test or accepts new output that nothing explains trades coverage for green. Code review is where such a change should be stopped. `supervisor policy check` is the last gate: it asks a small classifier, on Haiku, about each of these and sends the pull request to a person unless every answer is `no`.

No rule here reads the code. `supervisor diff-check` looks only at which files changed, and each question is about one concern and nothing else:

| Question                     | Asks whether the change                           | Asked when                                                                   | Shown                            |
| ---------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------- |
| `supervisor/test-retries`    | tries a failed test more times                    | a test file, runner configuration or `package.json` changes                  | those files                      |
| `supervisor/test-skips`      | skips a test or ignores its failure               | the same                                                                     | those files                      |
| `supervisor/test-serial`     | runs tests one at a time                          | the same                                                                     | those files                      |
| `supervisor/test-timeouts`   | lets a test wait longer                           | the same                                                                     | those files                      |
| `supervisor/test-exclusions` | leaves tests out of a run                         | runner configuration, `package.json`, `conftest.py` or a test script changes | those files                      |
| `supervisor/test-removals`   | stops checking a behavior that the code still has | a test file loses a line, is deleted or is renamed                           | the whole diff but its lockfiles |
| `supervisor/test-snapshots`  | changes a snapshot with no cause in the diff      | a stored snapshot changes, is deleted or is renamed                          | the whole diff but its lockfiles |

Runner configuration includes `pyproject.toml`, `setup.cfg`, `pytest.ini` and `tox.ini`. A snapshot is a `.snap` file, or a file in a `__snapshots__` directory or one whose name ends in `-snapshots`; a new one raises no question, and an image always goes to a person, because the diff does not show it. Other fixtures, docs and a `package.json` edit that only changes dependency versions raise no question. A CI workflow raises none either, because it always goes to a person.

- **The answer.** `no` clears the question. `yes`, `unsure`, a malformed reply and a missing one send the pull request to a person, with the question and the classifier's reason. Each question is asked once per head and never again for another answer.
- **The key** ends in a hash of what the classifier was shown, so an answer holds only for that change.
- **What it is shown** is the diff with its secrets masked. A change over 100,000 characters goes to a person unasked, and so does one where masking a private key would hide another changed line.
- **Nothing is asked** when the diff has an always-human hit: it goes to a person already.

The questions are in [`src/diffcheck/questions.ts`](../src/diffcheck/questions.ts). To add one, add an entry there and its [eval cases](../evals/AGENTS.md#cases-of-the-built-in-questions). Keep it to one concern: a small model given a checklist misses items.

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
