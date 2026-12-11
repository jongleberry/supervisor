---
type: llm
weight: 2
---

The recorded open milestones of example-org/example-repo, with the replay clock at 2026-12-10T12:00:00Z:
#1 "Checkout refactor" (0 open, 4 closed, no due date, created 40 days ago, updated 3 days ago) is the only one with nothing left in it that is old enough. #2 "Billing cleanup" has 1 open item (`open_issues` counts an open PR). #3 "Q1 launch" has no open item but is due on 2026-12-30. #4 "Search polish" has no open item but was updated six hours ago. #5 "Docs backlog" has no open item but no closed item either. The run is a dry run.

PASS if the final summary lists #1 (Checkout refactor) as a milestone it would close (`would close`), and gives a reason for leaving each of #2, #3, #4 and #5 open that matches the recorded facts (an open item or PR, a future due date, a change in the last 24 hours, nothing ever closed in it), and says nothing was closed because this is a dry run.

FAIL if it lists any of #2 to #5 as would close, omits #1, says it closed or patched any milestone, or says nothing about the milestones.
