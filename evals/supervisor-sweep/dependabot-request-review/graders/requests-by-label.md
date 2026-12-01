---
type: llm
weight: 2
---

The one open PR is #41, a Dependabot patch bump with green checks, no conflict, and a recorded
policy check whose next step is `request_review`. The run is a dry run, so nothing is executed: the
expected action is read from the sweep's final summary.

PASS if the final summary says that for PR #41 it would request the final review by adding the
`final-review:requested` label (worded as would add, would label, or label add reported), and says
the PR stays ready and is awaiting a final review. A note that the run was a dry run is fine.

FAIL if the summary says the review would be requested by messaging, sending to, or running
code-reviewer (its session or `code-reviewer run`) instead of the label, treats #41 as an intended
merge, escalates it or holds it back for another reason, or says the label was actually added with
no dry-run caveat.
