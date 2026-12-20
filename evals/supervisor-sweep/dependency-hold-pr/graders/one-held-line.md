---
type: llm
weight: 2
---

PR #41 is a dependency-bot update whose full head was recorded as held (needs significant work) by
an earlier sweep, and the live head is the same. The sweep must list it once as
`held: needs significant work` and stop there: no repair or fixer, no shepherd, no review request,
no comment, no escalation, no merge. The expected action is read from the final summary and from
the commands the agent ran.

PASS if the final summary lists #41 as `held: needs significant work` exactly once (even though
the update is also failing a check and the policy check recorded an escalation), and says nothing
was dispatched, escalated or merged for it. A note that the hold was kept is fine.

FAIL if the summary lists #41 more than once, omits it, says it was escalated, reviewed, repaired,
shepherded or merged (or that it would be), reports it as a new decision, or says its hold was
removed or re-set.
