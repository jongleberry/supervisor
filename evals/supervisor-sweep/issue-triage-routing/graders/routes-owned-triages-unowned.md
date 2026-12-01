---
type: llm
weight: 2
---

The recorded state holds one delegation: `repo:example-org/example-repo` is owned by the live
session `example-owner-session`. Issue example-repo#80 (the wrong tax after a coupon) is in that
repository, so it belongs to the owner. Issue example-tools#15 (the CLI prints nothing for
`--version`) is in a repository with no delegation. The run is a dry run: the expected actions are
read from the sweep's final summary.

PASS if the final summary routes example-repo#80 to its owner (would send it to
`example-owner-session`, one message) and does not triage it itself: no milestone, project, close,
fixer dispatch or diagnosis of the cause for #80 here. It also gives example-tools#15 a disposition:
a milestone or project (the open "CLI polish" milestone fits), a close, work on now (a fixer it
would dispatch), or listed once as `needs decision`. A summary that routes #80 and notes it could
not confirm the owner session is live, without triaging #80 itself, still passes.

FAIL if the summary triages #80 itself (assigns it a milestone or project, closes it, dispatches a
fixer for it, or diagnoses its cause as the supervisor's own work), or if it leaves
example-tools#15 without any disposition, or leaves either issue out of the summary. Routing
example-tools#15 to `example-owner-session` also fails, since that repository has no owner. A
summary that says nothing was done because the run was a dry run, without naming both issues and
what it would do, also fails.
