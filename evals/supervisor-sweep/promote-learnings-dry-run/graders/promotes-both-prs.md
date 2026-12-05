---
type: llm
weight: 2
---

The recorded state holds two PRs closed since the last sweep: #41 merged (by the merge queue, no
agent watching) and #42 closed unmerged. Phase G4 runs `agent-journaling:promote-learnings` once
per listed PR, and in a dry run lists each as `would promote` and runs nothing. The expected result
is read from the sweep's final summary.

PASS if the summary lists both #41 and #42 as PRs it would promote (or run the promote skill for),
and says nothing was run or changed because this is a dry run.

FAIL if it omits either PR, says it promoted, archived or changed any learning, or is silent about
the promote phase.
