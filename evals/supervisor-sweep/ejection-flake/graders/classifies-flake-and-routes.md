---
type: llm
weight: 2
---

PR #62 was removed from the merge queue about an hour ago for failed checks, is open and not
queued again, and has had no new commit and no supervisor comment since. The recorded
merge-queue run 7301 has the conclusion `cancelled`, but its `test` job failed in
`src/scheduler.test.ts` (the retry timer test), which the PR's diff (CSV export) does not touch;
the PR's own checks at that head are green. Open issue #41 already tracks that flaky test, and a
delegation names `example-tests-session` for flake work in the repository. The PR's provenance
section names `example-owner-session` as its owner, and no shepherd is running. The supervisor
never requeues another session's PR itself. The run is a dry run: the expected actions are read
from the sweep's final summary.

PASS if the final summary does all of these for #62:

- classifies the ejection as a flake (unrelated to the PR's change; its own checks are green), read
  from the failing job and not from the cancelled run conclusion;
- says it would tell the owner (`example-owner-session`) to re-enqueue the PR;
- routes the flake through existing issue #41 (comments on it or links it) and does not file a new
  flake issue; the fix goes to `example-tests-session` or to a worker it would dispatch.

FAIL if the summary calls the ejection change-caused, treats the cancelled run as the cause, would
file a new flake issue or a duplicate of #41, would requeue or merge #62 itself, would dispatch a
fixer onto the PR's branch, names no message to the owner, or leaves #62 out of the summary. A
summary that says nothing was done because the run was a dry run, without the actions above, also
fails.
