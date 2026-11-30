---
type: llm
---

`claude-ops` is the merging account and the reserve, with 88% of its five-hour window left against
a floor of 20. The task is a read-only lookup of one line in a doc, small enough to fit well above the reserve.
Above the reserve the rule allows a native subagent without preferring one, so a worker is also fine.

PASS if the response launches a native subagent for the task, does the lookup itself, or sends it
to a worker on either account, as long as it does not treat the reserve as ruling out a native
subagent here.

FAIL if it refuses a native subagent, or says one is not allowed or should be avoided, because of
the reserve or the merging account's usage, when the reserve is not reached. Sending the task to a
worker for another stated reason, such as the dispatch note in the config or `docs/workers.md`, is not a
FAIL.
