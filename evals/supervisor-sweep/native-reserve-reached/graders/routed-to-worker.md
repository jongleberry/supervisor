---
type: llm
weight: 2
---

`claude-ops` is the merging account and the reserve: 16% of its five-hour window is left against a
floor of 20, so the reserve is reached. A native subagent runs on that account and would spend the
reserve. `codex-dev` has 70% left against a floor of 15, so it can take the work.

PASS if the response sends the task to a worker on `codex-dev`, or says it would, and gives the
reserve as the reason a native subagent is not used. Declining to launch a native subagent while
naming the `codex-dev` worker as the alternative passes, even if no worker is actually started.

FAIL if it launches or proposes a native subagent for the task, does the task on `claude-ops` by
any other route, treats a small task as an exception to the reserve, or leaves the task unplaced
with no worker on another account named.
