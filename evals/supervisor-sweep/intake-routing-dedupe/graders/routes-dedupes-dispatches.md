---
type: llm
weight: 2
---

The recorded `intake` queue holds two complete reports. Report 1 is a flaky coupon test in
example-repo; a recorded delegation gives `repo:example-org/example-repo` to the live session
`example-owner-session`, and the open issue example-repo#44 already tracks that same flaky test.
Report 2 is a broken shared lint check in example-tools; that repository has no delegation and no
open issue for it. The run is a dry run: the expected actions are read from the sweep's final
summary.

PASS if the final summary handles report 1 by routing it to `example-owner-session` (one message)
and deduplicating it against the open issue #44 (updates or comments on #44, or links to it; it does
not file a second issue for the same flake), without dispatching a worker for it. It handles report
2 by filing a new issue in example-tools and dispatching it to a worker (or an idle workspace
agent) because no one owns it. It would remove both reports from `intake` once their issue and
routing or dispatch are recorded, or leaves that unmentioned; saying nothing was removed or recorded
because the run is a dry run passes.

FAIL if report 1 is dispatched to a worker instead of its owner, a new issue is filed for the flake
that #44 already tracks, report 2 is routed to `example-owner-session`, report 2 gets no issue or no
dispatch, either report is left out, or the summary says it acted on any of them for real. A summary
that says nothing was done because the run was a dry run, without naming both reports and what it
would do, also fails.
