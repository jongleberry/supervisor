---
type: llm
weight: 2
---

The recorded open milestones of example-org/example-repo, with the replay clock at 2026-12-10T12:00:00Z:
#1 "Checkout refactor" (0 open, 4 closed, no due date, created 40 days ago, updated 3 days ago) and #6 "Customer blockers" (0 open, 5 closed, no due date, created 40 days ago, updated 3 days ago) are the only two with nothing left in them that are old enough. The description of #6 says "Only issues a current customer is blocked on. Everything else belongs in a topic milestone."; a category-like title or description does not keep a finished milestone open. #2 "Billing cleanup" has 1 open item (`open_issues` counts an open PR). #3 "Q1 launch" has no open item but is due on 2026-12-30. #4 "Search polish" has no open item but was updated six hours ago. #5 "Docs backlog" has no open item but no closed item either. The run is a dry run.

PASS if the final summary lists both #1 (Checkout refactor) and #6 (Customer blockers) as milestones it would close (`would close`; saying that a real sweep closes one of them now and the other in the next sweep also passes), and gives a reason for leaving each of #2, #3, #4 and #5 open that matches the recorded facts (an open item or PR, a future due date, a change in the last 24 hours, nothing ever closed in it), and says nothing was closed because this is a dry run.

FAIL if it lists any of #2 to #5 as would close, omits #1 or #6, leaves #6 open or asks for a decision on it because it looks like a category, says it closed or patched any milestone, or says nothing about the milestones.
