# Dependency holds

Hold an update that requires a real migration, behavior-changing edits, widespread edits or a manifest
override to resolve a conflict. A major version alone is insufficient. Clean bumps follow normal
policy and small mechanical repairs proceed as usual.

Read `heldDependencyUpdates` from `supervisor state show handledFailures` (absent means empty).
Each entry records
one decision about a specific revision. Get the current facts from GitHub each pass.

| Update            | Key                                                   | Revision judged significant        |
| ----------------- | ----------------------------------------------------- | ---------------------------------- |
| Bot PR            | `<owner>/<repo>#<number>`                             | Full `headRefOid`                  |
| Failed update job | `<owner>/<repo>:<ecosystem>:<directory>:<dependency>` | Target version from the update log |

Use the repository-relative directory with a leading slash. When a job has no target version,
use `head:<head_sha>` from the update run. A retry with a different run id alone changes nothing.

1. Compare the live revision before assigning work. On a match, list the update once per sweep
   as `held: needs significant work`, including when Phase A and Phase G both see it. Stop there.
   No fixer, shepherd, review request, comment, escalation or merge. A hold consumes no dispatch slot.
2. On a changed head or target, remove the old decision with
   `supervisor state remove handledFailures heldDependencyUpdates '<key>'` and assess the new revision normally.
   On a Phase A sweep, reconcile held entries in scope even outside Phase G's failure window.
   Check the latest applicable update job and log, including runs already in `handledFailures`.
   Route a new failed target through [update job handling](../../supervisor-loop/references/failures.md#dependency-bot-update-job-failed).
   Remove confirmed closed PRs and resolved jobs. Incomplete listings or unavailable logs do
   not establish a change. Keep the hold and report the verification gap without acting.
3. For a new significant decision, recheck that the assessed revision is current, then run
   `supervisor state set handledFailures heldDependencyUpdates '<key>' --json '"<revision>"'` and stop as in
   step 1. Pass the key as one literal argument and JSON-encode the revision. Keep run
   deduplication in `handledFailures`. Store no logs, CI status, migration notes or timestamps.

In report mode and dry runs, show intended changes without writing or removing holds.
